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
type Fetcher = (url: string) => Promise<{ ok: boolean; json(): Promise<any> }>;
export interface KnowledgeHost {
  fetch?: Fetcher;
  /** Return true only for a quest whose execution path is verified by the host. */
  hasVerifiedPreset?: (entry: KnowledgeEntry) => boolean;
  runVerifiedPreset?: (entry: KnowledgeEntry) => void;
  openQuestLog?: (questLogId: number) => void;
}

type IndexedEntry = { entry: KnowledgeEntry; header: string; sections: string[] };
type Hit = { indexed: IndexedEntry; section?: number };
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
  let removed = false;
  const fetchLocal: Fetcher = host.fetch ?? (url => fetch(url));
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
    content.append(button("返回结果", renderResults), make("h4", entry.title),
      make("p", `${entry.category} · ${entry.era} · ${entry.id}`), make("p", entry.summary),
      make("p", `条目状态：${stateText(coverage.get(entry.id))}`));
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
    for (const source of entry.sources) content.append(make("p", `${source.label} · ${stateText(sourceCoverage.get(source.url))}`));
  }

  function renderResults() {
    content.replaceChildren();
    status.textContent = `共 ${hits.length} 条结果`;
    if (!hits.length) content.append(make("p", "没有找到相关资料"));
    for (const hit of hits.slice(page * pageSize, (page + 1) * pageSize)) {
      const { entry } = hit.indexed;
      const label = hit.section === undefined ? entry.title : entry.sections[hit.section].title;
      const row = document.createElement("div");
      row.append(button(label, () => showDetail(hit)), make("p", `${entry.category} · ${entry.title} · ${entry.id}`));
      content.append(row);
    }
    if (page > 0) content.append(button("上一页", () => { page--; renderResults(); }));
    if ((page + 1) * pageSize < hits.length) content.append(button("下一页", () => { page++; renderResults(); }));
  }

  function update() {
    const query = normalize(search.value.trim());
    const wanted = category.value;
    hits = [];
    const exactIds: Hit[] = [];
    for (const indexed of entries) {
      if (wanted && indexed.entry.category !== wanted) continue;
      if (!query || indexed.header.includes(query)) hits.push({ indexed });
      if (query) indexed.sections.forEach((text, section) => {
        if (!text.includes(query)) return;
        const hit = { indexed, section };
        if (/^\d+$/.test(query) && normalize(indexed.entry.sections[section].title).endsWith(`(${query})`)) exactIds.push(hit);
        else hits.push(hit);
      });
    }
    hits = exactIds.concat(hits);
    page = 0;
    renderResults();
  }
  search.addEventListener("input", update);
  category.addEventListener("change", update);
  status.textContent = "正在加载本地资料…";
  const ready = (async () => {
    try {
      const [catalogResponse, coverageResponse] = await Promise.all([
        fetchLocal("/knowledge/catalog.json"),
        fetchLocal("/knowledge/coverage.json").catch(() => null),
      ]);
      if (!catalogResponse.ok) throw new Error("目录不可用");
      const catalog = await catalogResponse.json();
      if (catalog.version !== 1 || !Array.isArray(catalog.entries)) throw new Error("目录格式不受支持");
      if (coverageResponse?.ok) {
        try {
          const data = await coverageResponse.json();
          if (data.version === 1) {
            coverage = new Map((data.entries ?? []).map((row: CoverageRow) => [row.id, row]));
            sourceCoverage = new Map((data.sources ?? []).map((row: SourceCoverage) => [row.url, row]));
          }
        } catch { /* The catalog is usable without optional coverage. */ }
      }
      if (removed) return;
      entries = (catalog.entries as KnowledgeEntry[]).map(entry => ({
        entry,
        header: normalize([entry.id, entry.category, entry.era, entry.title, ...entry.aliases, entry.summary, String(entry.local?.questLogId ?? "")].join(" ")),
        sections: entry.sections.map(part => normalize(`${part.title} ${part.text}`)),
      }));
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
      update();
    } catch {
      if (!removed) status.textContent = "本地百科加载失败，请稍后重试。";
    }
  })();
  return { ready, destroy() { removed = true; section.remove(); } };
}
