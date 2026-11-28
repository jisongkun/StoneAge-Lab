import { simplified } from "./localization.ts";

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
  /** Return true only for a quest whose execution path is verified by the host. */
  hasVerifiedPreset?: (entry: KnowledgeEntry) => boolean;
  runVerifiedPreset?: (entry: KnowledgeEntry) => void;
  openQuestLog?: (questLogId: number) => void;
}

type IndexedEntry = { entry: KnowledgeEntry; names: string[]; header: string; sections: { name: string; text: string }[] };
type Hit = { indexed: IndexedEntry; section?: number; rank?: number };
const pageSize = 15;
const normalize = (text: string) => simplified(text.normalize("NFKC")).toLocaleLowerCase();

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
  let coverage = new Map<string, CoverageRow>();
  let sourceCoverage = new Map<string, SourceCoverage>();
  let refreshDetailCoverage: (() => void) | null = null;
  let removed = false;
  let loaded = false;
  let generation = 0;
  let controller: AbortController | null = null;
  const fetchLocal: Fetcher = host.fetch ?? ((url, options) => fetch(url, options));
  const make = (tag: string, text: string) => {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  };
  const button = (label: string, action: () => void) => {
    const element = make("button", label) as HTMLButtonElement;
    element.type = "button";
    element.className = "assistant-button assistant-tool-button";
    element.addEventListener("click", action);
    return element;
  };
  const stateText = (row?: { status: string; reason?: string }) => row
    ? ({ ready: "已整理", "needs-check": "待核对", unavailable: "不可用" }[row.status] ?? row.status) + (row.reason ? `：${row.reason}` : "")
    : "核对状态未知";

  function showDetail(hit: Hit) {
    const { entry } = hit.indexed;
    content.replaceChildren();
    const entryStatus = make("p", "");
    content.append(button("返回结果", renderResults), make("h4", entry.title),
      make("p", `${entry.category} · ${entry.era} · ${entry.id}`), make("p", entry.summary), entryStatus);
    if (entry.local?.questLogId !== undefined && host.openQuestLog) {
      const questLogId = entry.local.questLogId;
      content.append(button("打开任务日志", () => host.openQuestLog!(questLogId)));
    }
    if (host.hasVerifiedPreset?.(entry) && host.runVerifiedPreset) {
      content.append(button("运行已验证任务", () => host.runVerifiedPreset!(entry)));
    }
    const ordered = hit.section === undefined ? entry.sections : [entry.sections[hit.section], ...entry.sections.filter((_, i) => i !== hit.section)];
    for (const part of ordered) {
      content.append(make("h5", part.title), make("p", part.text));
    }
    content.append(make("h5", "来源"));
    const sourceStatuses = entry.sources.map(source => {
      const line = make("p", "");
      content.append(line);
      return { source, line };
    });
    refreshDetailCoverage = () => {
      entryStatus.textContent = `条目状态：${stateText(coverage.get(entry.id))}`;
      for (const { source, line } of sourceStatuses) line.textContent = `${source.label} · ${stateText(sourceCoverage.get(source.url))}`;
    };
    refreshDetailCoverage();
  }

  function renderResults() {
    refreshDetailCoverage = null;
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

  function update() {
    if (!loaded) return;
    const query = normalize(search.value.trim());
    const wanted = category.value;
    const ranks: Hit[][] = [[], [], [], [], []];
    const numeric = /^\d+$/.test(query);
    const rankName = (name: string) => name === query ? 1 : name.startsWith(query) ? 2 : name.includes(query) ? 3 : 5;
    for (const indexed of entries) {
      const { entry } = indexed;
      if (wanted && entry.category !== wanted) continue;
      if (!query) { ranks[4].push({ indexed }); continue; }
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
  category.addEventListener("change", update);
  async function load() {
    const current = ++generation;
    controller?.abort();
    controller = new AbortController();
    const options = { signal: controller.signal };
    loaded = false;
    coverage = new Map();
    sourceCoverage = new Map();
    refreshDetailCoverage = null;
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
        refreshDetailCoverage?.();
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
      content.replaceChildren(button("重试", () => { void load(); }));
    }
  }
  const ready = load();
  return { ready, destroy() { removed = true; generation++; controller?.abort(); section.remove(); } };
}
