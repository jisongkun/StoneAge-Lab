import { simplified } from "./localization.ts";
import type { S2CQuestLog } from "./proto.gen.ts";

export interface KnowledgeEntry {
  id: string;
  category: string;
  era: string;
  title: string;
  aliases: string[];
  summary: string;
  sections: { title: string; text: string }[];
  sources: { label: string; url: string }[];
  local?: { questLogId?: number; events?: number[] };
}

type CoverageRow = { id: string; status: string; reason?: string };
type SourceCoverage = { url: string; status: string; reason?: string };
type Fetcher = (url: string, options?: { signal: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<any> }>;
export interface KnowledgeHost {
  fetch?: Fetcher;
  questLog?: () => Pick<S2CQuestLog, "quests" | "available"> | null;
  /** Return true only for a quest whose execution path is verified by the host. */
  hasVerifiedPreset?: (entry: KnowledgeEntry) => boolean;
  runVerifiedPreset?: (entry: KnowledgeEntry) => void;
  openQuestLog?: (questLogId: number) => void;
}

type IndexedEntry = { entry: KnowledgeEntry; names: string[]; header: string; sections: { name: string; text: string }[] };
type Hit = { indexed: IndexedEntry; section?: number; rank?: number };
const pageSize = 15;
const normalize = (text: string) => simplified(text.normalize("NFKC")).toLocaleLowerCase();
const questVersion = (entry: KnowledgeEntry) => entry.era.replace(/^(?:历史|本服)\s+(\d+\.\d+)$/, "$1");

/** Mount a self-contained offline reader. `ready` settles after the local catalog loads. */
export function mountAssistantKnowledge(parent: HTMLElement, host: KnowledgeHost = {}) {
  const document = parent.ownerDocument;
  const section = document.createElement("section");
  section.className = "assistant-tool";
  const heading = document.createElement("h3");
  heading.textContent = "离线百科";
  const search = document.createElement("input");
  search.type = "search";
  search.setAttribute("aria-label", "搜索百科");
  search.setAttribute("placeholder", "搜索任务、物品、宠物或编号");
  const category = document.createElement("select");
  category.setAttribute("aria-label", "百科分类");
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const content = document.createElement("div");
  section.append(heading, search, category, status, content);
  parent.append(section);

  let entries: IndexedEntry[] = [];
  let hits: Hit[] = [];
  let page = 0;
  let browseCategory = "";
  let browseEra = "";
  let browseVolume: IndexedEntry | null = null;
  let browsePage = 0;
  let recordPage = 0;
  let coverage = new Map<string, CoverageRow>();
  let sourceCoverage = new Map<string, SourceCoverage>();
  let refreshDetail: (() => void) | null = null;
  let removed = false;
  let loaded = false;
  let generation = 0;
  let controller: AbortController | null = null;
  const fetchLocal: Fetcher = host.fetch ?? ((url, options) => fetch(url, options));
  const make = (tag: string, text: string) => {
    const element = document.createElement(tag);
    element.textContent = text;
    if (tag === "h4" || tag === "h5") element.className = "assistant-section-title";
    return element;
  };
  const button = (label: string, action: () => void) => {
    const element = make("button", label) as HTMLButtonElement;
    element.type = "button";
    element.className = "assistant-button";
    element.addEventListener("click", action);
    return element;
  };
  const stateText = (row?: { status: string; reason?: string }) => row
    ? ({ ready: "已整理", "needs-check": "待核对", unavailable: "不可用" }[row.status] ?? row.status) + (row.reason ? `：${row.reason}` : "")
    : "核对状态未知";

  function showDetail(hit: Hit, back: () => void = renderResults, backLabel = "返回结果") {
    const { entry } = hit.indexed;
    content.replaceChildren();
    const entryStatus = make("p", "");
    const record = hit.section !== undefined && entry.category !== "任务" ? entry.sections[hit.section] : null;
    content.append(button(backLabel, back), make("h4", record?.title ?? entry.title),
      make("p", `${entry.category} · ${entry.era} · ${entry.id}`));
    if (!record && entry.summary && !entry.sections.some(part => part.text === entry.summary)) content.append(make("p", entry.summary));
    content.append(entryStatus);
    const progress = entry.local && host.questLog ? make("p", "") : null;
    if (progress) {
      progress.setAttribute("aria-live", "polite");
      content.append(progress);
    }
    if (entry.local?.questLogId !== undefined && host.openQuestLog) {
      const questLogId = entry.local.questLogId;
      content.append(button("打开任务日志", () => host.openQuestLog!(questLogId)));
    }
    if (host.hasVerifiedPreset?.(entry) && host.runVerifiedPreset) {
      content.append(button("运行已验证任务", () => host.runVerifiedPreset!(entry)));
    }
    const ordered = hit.section === undefined ? entry.sections : record ? [record] : [entry.sections[hit.section], ...entry.sections.filter((_, i) => i !== hit.section)];
    for (const part of ordered) {
      if (!record) content.append(make("h5", part.title));
      content.append(make("p", part.text));
    }
    content.append(make("h5", "来源"));
    const sourceStatuses = entry.sources.map(source => {
      const line = make("p", "");
      content.append(line);
      return { source, line };
    });
    refreshDetail = () => {
      entryStatus.textContent = `条目状态：${stateText(coverage.get(entry.id))}`;
      for (const { source, line } of sourceStatuses) line.textContent = `${source.label} · ${stateText(sourceCoverage.get(source.url))}`;
      if (progress && entry.local) {
        const log = host.questLog?.();
        const local = entry.local;
        const active = log?.quests.find(row => row.id === local.questLogId);
        // The available list is keyed by event. Multi-event articles have no single availability state.
        const eventId = local.events?.length === 1 ? local.events[0] : undefined;
        const available = eventId === undefined ? undefined : log?.available.find(row => row.id === eventId);
        const status = active ?? available;
        progress.hidden = !log;
        progress.textContent = !log ? "" : status
          ? `当前角色 · ${simplified(status.state)}${status.hint ? ` · ${simplified(status.hint)}` : ""}`
          : "当前角色 · 任务日志暂无记录";
      }
    };
    refreshDetail();
  }

  function renderResults() {
    refreshDetail = null;
    content.replaceChildren();
    status.textContent = `共 ${hits.length} 条结果`;
    if (!hits.length) content.append(make("p", "没有找到相关资料"));
    for (const hit of hits.slice(page * pageSize, (page + 1) * pageSize)) {
      const { entry } = hit.indexed;
      const label = hit.section === undefined || entry.category === "任务" ? entry.title : entry.sections[hit.section].title;
      const row = document.createElement("div");
      row.append(button(label, () => showDetail(hit)), make("p", `${entry.category} · ${entry.title} · ${entry.id}`));
      content.append(row);
    }
    if (page > 0) content.append(button("上一页", () => { page--; renderResults(); }));
    if ((page + 1) * pageSize < hits.length) content.append(button("下一页", () => { page++; renderResults(); }));
  }

  // Browse state is separate from ranked search, so clearing a query returns to the same page.
  function renderBrowse() {
    refreshDetail = null;
    content.replaceChildren();
    status.textContent = "";
    const nav = document.createElement("nav");
    nav.setAttribute("aria-label", "百科目录");
    nav.className = "assistant-section";
    content.append(nav);
    const list = document.createElement("div");
    list.className = "assistant-list";
    const addPages = (count: number, current: number, change: (next: number) => void) => {
      if (current > 0) nav.append(button("上一页", () => change(current - 1)));
      if ((current + 1) * pageSize < count) nav.append(button("下一页", () => change(current + 1)));
    };
    if (!browseCategory) {
      const groups = [
        ["任务", ["任务"]],
        ["图鉴", ["物品装备", "精灵魔法", "宠物", "骑乘", "技能", "地图", "商店"]],
        ["玩法", ["料理", "合成", "融合", "职业", "转生", "家族"]],
      ] as const;
      const available = new Set(entries.map(({ entry }) => entry.category));
      const shown = new Set<string>();
      for (const [title, names] of groups) {
        const choices = names.filter(name => available.has(name));
        if (!choices.length) continue;
        nav.append(make("h4", title));
        const grid = document.createElement("div");
        grid.className = "assistant-actions";
        for (const name of choices) {
          shown.add(name);
          grid.append(button(name, () => selectCategory(name)));
        }
        nav.append(grid);
      }
      const others = [...available].filter(name => !shown.has(name)).sort();
      if (others.length) {
        nav.append(make("h4", "其他"));
        const grid = document.createElement("div");
        grid.className = "assistant-actions";
        for (const name of others) grid.append(button(name, () => selectCategory(name)));
        nav.append(grid);
      }
      return;
    }
    if (browseCategory === "任务") {
      if (!browseEra) {
        nav.append(button("返回主题目录", () => selectCategory("")), make("h4", "任务版本"));
        const eras = [...new Set(entries.filter(({ entry }) => entry.category === "任务").map(({ entry }) => questVersion(entry)))];
        eras.sort((a, b) => {
          const order = (era: string) => {
            const number = Number.parseFloat(era);
            return Number.isNaN(number) ? Infinity : number - (era.includes("以前") ? 0.001 : 0);
          };
          return order(a) - order(b) || a.localeCompare(b, "zh-CN");
        });
        const grid = document.createElement("div");
        grid.className = "assistant-actions";
        for (const era of eras) grid.append(button(era === "8.5" ? "8.5（后续版本）" : era, () => {
          browseEra = era; browsePage = 0; renderBrowse();
        }));
        nav.append(grid);
        return;
      }
      nav.append(button("返回版本目录", () => { browseEra = ""; browsePage = 0; renderBrowse(); }), make("h4", `${browseEra} 任务`));
      const quests = entries.filter(({ entry }) => entry.category === "任务" && questVersion(entry) === browseEra);
      for (const indexed of quests.slice(browsePage * pageSize, (browsePage + 1) * pageSize)) {
        list.append(button(indexed.entry.title, () => showDetail({ indexed }, renderBrowse, "返回任务列表")));
      }
      nav.append(list);
      addPages(quests.length, browsePage, next => { browsePage = next; renderBrowse(); });
      return;
    }
    if (browseVolume) {
      const volume = browseVolume;
      nav.append(button("返回分卷目录", () => { browseVolume = null; recordPage = 0; renderBrowse(); }), make("h4", volume.entry.title));
      for (let i = recordPage * pageSize; i < Math.min((recordPage + 1) * pageSize, volume.entry.sections.length); i++) {
        list.append(button(volume.entry.sections[i].title, () => showDetail({ indexed: volume, section: i }, renderBrowse, "返回记录列表")));
      }
      nav.append(list);
      addPages(volume.entry.sections.length, recordPage, next => { recordPage = next; renderBrowse(); });
      return;
    }
    nav.append(button("返回主题目录", () => selectCategory("")), make("h4", `${browseCategory}目录`));
    const volumes = entries.filter(({ entry }) => entry.category === browseCategory);
    for (const indexed of volumes.slice(browsePage * pageSize, (browsePage + 1) * pageSize)) {
      list.append(button(indexed.entry.title, () => {
        if (indexed.entry.title.includes("目录 · 编号")) {
          browseVolume = indexed; recordPage = 0; renderBrowse();
        } else showDetail({ indexed }, renderBrowse, "返回分卷目录");
      }));
    }
    nav.append(list);
    addPages(volumes.length, browsePage, next => { browsePage = next; renderBrowse(); });
  }
  function selectCategory(name: string) {
    browseCategory = name;
    browseEra = "";
    browseVolume = null;
    browsePage = 0;
    recordPage = 0;
    category.value = name;
    renderBrowse();
  }

  function update() {
    if (!loaded) return;
    const query = normalize(search.value.trim());
    const wanted = category.value;
    if (!query) { renderBrowse(); return; }
    const ranks: Hit[][] = [[], [], [], [], []];
    const numeric = /^\d+$/.test(query);
    const rankName = (name: string) => name === query ? 1 : name.startsWith(query) ? 2 : name.includes(query) ? 3 : 5;
    for (const indexed of entries) {
      const { entry } = indexed;
      if (wanted && entry.category !== wanted) continue;
      let headerRank = 5;
      for (const name of indexed.names) headerRank = Math.min(headerRank, rankName(name));
      if (indexed.header.includes(query)) headerRank = Math.min(headerRank, 4);
      let questHit: Hit | undefined = headerRank < 5 ? { indexed, rank: headerRank } : undefined;
      let questSectionRank = 5;
      indexed.sections.forEach((part, section) => {
        if (!part.text.includes(query)) return;
        const rank = numeric && part.name.endsWith(`(${query})`) ? 0 : Math.min(4, rankName(part.name.replace(/\s*\(\d+\)$/, "")));
        const hit = { indexed, section, rank };
        if (entry.category === "任务") {
          if (!questHit) questHit = { indexed, rank };
          if (rank < questHit.rank!) questHit.rank = rank;
          // Choose the strongest matching section independently of the header.
          if (rank < questSectionRank) { questHit.section = section; questSectionRank = rank; }
        } else ranks[rank].push(hit);
      });
      if (entry.category === "任务") {
        if (questHit) ranks[questHit.rank!].push(questHit);
      } else if (headerRank < 5) ranks[headerRank].push({ indexed, rank: headerRank });
    }
    hits = ranks.flat();
    page = 0;
    renderResults();
  }
  search.addEventListener("input", update);
  category.addEventListener("change", () => {
    browseCategory = category.value;
    browseEra = "";
    browseVolume = null;
    browsePage = 0;
    recordPage = 0;
    update();
  });
  async function load() {
    const current = ++generation;
    controller?.abort();
    controller = new AbortController();
    const options = { signal: controller.signal };
    loaded = false;
    coverage = new Map();
    sourceCoverage = new Map();
    refreshDetail = null;
    status.textContent = "正在加载本地资料…";
    content.replaceChildren();
    // Coverage is optional: never hold the required catalog or its error UI for it.
    void (async () => {
      try {
        const response = await fetchLocal("/knowledge/coverage.json", options);
        if (!response.ok) return;
        const data = await response.json();
        if (removed || current !== generation || data.version !== 1) return;
        const nextCoverage = new Map<string, CoverageRow>((data.entries ?? []).map((row: CoverageRow) => [row.id, row]));
        const nextSourceCoverage = new Map<string, SourceCoverage>((data.sources ?? []).map((row: SourceCoverage) => [row.url, row]));
        coverage = nextCoverage;
        sourceCoverage = nextSourceCoverage;
        refreshDetail?.();
      } catch { /* The catalog is usable without optional coverage. */ }
    })();
    try {
      const catalogResponse = await fetchLocal("/knowledge/catalog.json", options);
      if (!catalogResponse.ok) throw new Error("目录不可用");
      const catalog = await catalogResponse.json();
      if (catalog.version !== 1 || !Array.isArray(catalog.entries)) throw new Error("目录格式不受支持");
      if (removed || current !== generation) return;
      entries = (catalog.entries as KnowledgeEntry[]).map(entry => ({
        entry,
        names: [entry.id, entry.title, ...entry.aliases, String(entry.local?.questLogId ?? "")].map(normalize),
        header: normalize([entry.category, entry.era, entry.summary].join(" ")),
        sections: entry.sections.map(part => ({ name: normalize(part.title), text: normalize(`${part.title} ${part.text}`) })),
      }));
      category.replaceChildren();
      const all = document.createElement("option");
      all.value = "";
      all.textContent = "全部分类";
      category.append(all);
      for (const name of [...new Set(entries.map(({ entry }) => entry.category))]) {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        category.append(option);
      }
      loaded = true;
      update();
    } catch {
      if (removed || current !== generation) return;
      status.textContent = "本地百科加载失败，请重试。";
      content.replaceChildren(button("重试", () => { ready = load(); }));
    }
  }
  let ready = load();
  async function openEntry(id: string): Promise<boolean> {
    if (!loaded) await ready;
    if (removed || !loaded) return false;
    const indexed = entries.find(({ entry }) => entry.id === id);
    if (!indexed) return false;
    status.textContent = "";
    showDetail({ indexed }, update, "返回百科");
    return true;
  }
  return {
    get ready() { return ready; }, openEntry,
    refreshQuestProgress() { if (!removed) refreshDetail?.(); },
    destroy() { removed = true; generation++; controller?.abort(); section.remove(); },
  };
}
