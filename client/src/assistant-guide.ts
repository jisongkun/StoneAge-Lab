import { simplified } from "./localization.ts";
import type { RoutePoint } from "./proto.gen.ts";

interface GuideSource {
  floor: number; map: string; point: [number, number]; region: [number, number, number, number];
  enemy: string; level: [number, number]; require?: string; exclude?: string;
}
interface GuideHit { name: string; source?: GuideSource; material?: string }
interface GuidePage { hits: GuideHit[]; total: number }

function renderHit(hit: GuideHit, goTo: (point: RoutePoint) => void): HTMLLIElement {
  const row = document.createElement("li");
  const title = document.createElement("strong");
  title.textContent = simplified(hit.name);
  row.append(title);
  const lines: string[] = [];
  const s = hit.source;
  if (s) {
    const [x1, y1, x2, y2] = s.region;
    const [lo, hi] = s.level;
    const level = lo === hi ? String(lo) : `${lo}–${hi}`;
    lines.push(`${s.enemy} · Lv.${level} · ${s.map} #${s.floor}`, `参考点 (${s.point.join(", ")}) · 区域 (${x1}, ${y1}) 至 (${x2}, ${y2})`);
    if (s.require) lines.push("遇敌时须携带 " + s.require);
    if (s.exclude) lines.push("携带 " + s.exclude + " 时不会遇见");
  } else {
    lines.push("普通野怪掉落表暂无记录");
  }
  if (hit.material) lines.push("素材成分 · " + hit.material);
  for (const line of lines) {
    const detail = document.createElement("div");
    detail.textContent = simplified(line);
    row.append(detail);
  }
  if (s) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "assistant-tool-button";
    button.textContent = "前往参考点";
    button.addEventListener("click", () => goTo({ floor: s.floor, x: s.point[0], y: s.point[1] }));
    row.append(button);
  }
  return row;
}

export function mountAssistantGuide(parent: HTMLElement, goTo: (point: RoutePoint) => void) {
  const card = document.createElement("section");
  card.className = "assistant-tool";
  const heading = document.createElement("h3");
  heading.textContent = "宠物与道具来源";
  const note = document.createElement("p");
  note.className = "assistant-tool-message";
  note.textContent = "查询本服普通野外遇敌和可能掉落的道具。重叠区域以参考点为准。";
  const form = document.createElement("form");
  form.className = "assistant-guide-form";
  const kind = document.createElement("select");
  kind.setAttribute("aria-label", "来源类型");
  kind.append(new Option("宠物", "pet"), new Option("道具", "item"));
  const input = document.createElement("input");
  input.type = "search";
  input.placeholder = "输入名称";
  input.setAttribute("aria-label", "宠物或道具名称");
  input.required = true;
  input.maxLength = 40;
  const button = document.createElement("button");
  button.type = "submit";
  button.className = "assistant-tool-button";
  button.textContent = "查询";
  form.append(kind, input, button);
  const status = document.createElement("p");
  status.className = "assistant-tool-message";
  status.setAttribute("role", "status");
  const list = document.createElement("ul");
  list.className = "assistant-tool-rows";
  const next = document.createElement("button");
  next.type = "button";
  next.className = "assistant-tool-button";
  next.textContent = "下一页";
  const prev = next.cloneNode(false) as HTMLButtonElement;
  prev.textContent = "上一页";
  next.hidden = prev.hidden = true;
  const pager = document.createElement("div");
  pager.append(prev, next);
  card.append(heading, note, form, status, list, pager);
  parent.append(card);

  let controller: AbortController | undefined;
  let query = "", category = "", offset = 0, pageSize = 0;
  async function search(start: number) {
    controller?.abort();
    const request = new AbortController();
    controller = request;
    const timer = setTimeout(() => request.abort(), 10000);
    status.textContent = "查询中…";
    next.hidden = prev.hidden = true;
    list.replaceChildren();
    try {
      const params = new URLSearchParams({ kind: category, q: query, offset: String(start) });
      const response = await fetch("/guide/search?" + params, { signal: request.signal });
      if (!response.ok) throw new Error(String(response.status));
      const page: GuidePage = await response.json();
      if (controller !== request) return;
      offset = start;
      pageSize = page.hits.length;
      list.replaceChildren(...page.hits.map(hit => renderHit(hit, goTo)));
      status.textContent = pageSize ? `第 ${start + 1}–${start + pageSize} 条，共 ${page.total} 条` : "没有找到匹配的来源或素材记录。";
      prev.hidden = start === 0;
      next.hidden = start + pageSize >= page.total;
    } catch {
      if (controller === request) status.textContent = "查询未完成，请重新查询。";
    } finally {
      clearTimeout(timer);
    }
  }
  let previousOffsets: number[] = [];
  form.addEventListener("submit", event => {
    previousOffsets = [];
    event.preventDefault();
    query = simplified(input.value.trim());
    category = kind.value;
    if (query) void search(0);
  });
  next.addEventListener("click", () => { previousOffsets.push(offset); void search(offset + pageSize); });
  prev.addEventListener("click", () => { void search(previousOffsets.pop() ?? 0); });
}
