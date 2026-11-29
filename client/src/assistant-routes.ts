import { copyText } from "./assistant-tools.ts";
import type { RoutePoint } from "./proto.gen.ts";

interface RouteHost {
  current(): { role: number; point: RoutePoint; map: string } | null;
  go(point: RoutePoint, signal: AbortSignal, progress: (message: string) => void): Promise<void>;
  copy?(text: string): Promise<boolean>;
}
interface Bookmark { name: string; point: RoutePoint }

const validNumber = (value: number) => Number.isSafeInteger(value) && value >= 0;
const validPoint = (point: RoutePoint) => !!point && validNumber(point.floor) && validNumber(point.x) && validNumber(point.y);
const key = (role: number) => `sa:assistant:v1:${role}:routes`;
function readBookmarks(role: number): Bookmark[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key(role)) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter((item): item is Bookmark => item && typeof item.name === "string" && item.name.trim().length > 0 && item.name.length <= 40 && validPoint(item.point)).slice(0, 100);
  } catch { return []; }
}
function saveBookmarks(role: number, bookmarks: Bookmark[]) {
  try { localStorage.setItem(key(role), JSON.stringify(bookmarks)); } catch { /* Keep bookmarks for this session. */ }
}

export function mountAssistantRoutes(parent: HTMLElement, host: RouteHost) {
  const doc = parent.ownerDocument;
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = ""): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag); node.textContent = text; node.className = className; return node;
  };
  const section = element("section", "", "assistant-tool");
  const location = element("p");
  const message = element("p", "", "assistant-tool-message"); message.setAttribute("role", "status");
  const input = (label: string, type: string) => {
    const field = element("input"); field.type = type; field.setAttribute("aria-label", label);
    if (type === "number") { field.min = "0"; field.step = "1"; field.inputMode = "numeric"; }
    else field.maxLength = 40;
    const wrapper = element("label", label + " "); wrapper.append(field); return { field, wrapper };
  };
  const floor = input("地图号", "number"), x = input("目标 X", "number"), y = input("目标 Y", "number");
  const name = input("收藏名称", "text");
  const select = element("select"); select.setAttribute("aria-label", "路线收藏");
  const selectLabel = element("label", "路线收藏 "); selectLabel.append(select);
  const button = (text: string, click: () => void) => {
    const result = element("button", text, "assistant-tool-button"); result.type = "button"; result.addEventListener("click", click); return result;
  };
  let role: number | null = null;
  let bookmarks: Bookmark[] = [];
  let active: AbortController | null = null;
  let locationText = "";
  function updateControls() {
    const unavailable = role === null;
    copy.disabled = useCurrent.disabled = unavailable;
    start.disabled = unavailable || !!active;
    stop.disabled = !active;
    save.disabled = remove.disabled = unavailable;
    select.disabled = unavailable;
  }
  function populate(point: RoutePoint) { floor.field.value = String(point.floor); x.field.value = String(point.x); y.field.value = String(point.y); }
  function pointFromFields(): RoutePoint | null {
    const values = [floor.field.value, x.field.value, y.field.value];
    if (values.some(value => !/^\d+$/.test(value))) return null;
    const point = {floor: Number(values[0]), x: Number(values[1]), y: Number(values[2])};
    return validPoint(point) ? point : null;
  }
  function renderBookmarks() {
    const placeholder = element("option", "选择收藏"); placeholder.value = "";
    select.replaceChildren(placeholder, ...bookmarks.map((item, index) => {
      const option = element("option", `${item.name} · ${item.point.floor} (${item.point.x}, ${item.point.y})`);
      option.value = String(index); return option;
    }));
    select.value = "";
  }
  function cancel(reason = "已停止寻路。") {
    if (!active) return;
    const previous = active; active = null; previous.abort(new Error(reason)); message.textContent = reason; updateControls();
  }
  function refresh() {
    const current = host.current();
    const nextRole = current?.role ?? null;
    if (nextRole !== role) {
      cancel("角色已变化，寻路已停止。");
      role = nextRole; bookmarks = role === null ? [] : readBookmarks(role);
      floor.field.value = x.field.value = y.field.value = name.field.value = "";
      message.textContent = ""; renderBookmarks(); updateControls();
    }
    const nextLocation = current && validPoint(current.point)
      ? `当前位置：${current.map} · 地图 ${current.point.floor} (${current.point.x}, ${current.point.y})`
      : "请先登录角色并进入地图。";
    if (nextLocation !== locationText) { location.textContent = nextLocation; locationText = nextLocation; }
  }
  function currentRole() { refresh(); return role !== null ? host.current() : null; }
  const copy = button("复制坐标", async () => {
    const current = currentRole(); if (!current || !validPoint(current.point)) return;
    const copyRole = current.role;
    const text = `${current.map} · 地图 ${current.point.floor} (${current.point.x}, ${current.point.y})`;
    let success = false;
    try { success = await (host.copy ?? copyText)(text); } catch { /* Offer the text when copying fails. */ }
    if (host.current()?.role !== copyRole) { refresh(); return; }
    message.textContent = success ? "已复制当前位置。" : `请手动复制：${text}`;
  });
  const useCurrent = button("使用当前位置", () => {
    const current = currentRole(); if (current && validPoint(current.point)) { populate(current.point); message.textContent = "已填入当前位置。"; }
  });
  async function startRoute(point?: RoutePoint) {
    const current = currentRole(); if (!current || active) return;
    const target = point ?? pointFromFields();
    if (!target || !validPoint(target)) { message.textContent = "请输入非负整数地图号和坐标。"; return; }
    if (point) populate(target);
    const controller = new AbortController(); active = controller; updateControls(); message.textContent = "正在寻路…";
    const stillActive = () => {
      if (host.current()?.role !== current.role) { refresh(); return false; }
      return active === controller;
    };
    try {
      await host.go(target, controller.signal, progress => { if (stillActive()) message.textContent = progress; });
      if (stillActive()) message.textContent = "已到达目标。";
    } catch (error) {
      if (stillActive()) message.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      if (stillActive()) { active = null; updateControls(); }
    }
  }
  const start = button("开始寻路", () => void startRoute());
  const stop = button("停止寻路", () => cancel());
  const save = button("保存收藏", () => {
    const current = currentRole(); if (!current) return;
    const target = pointFromFields(); const title = name.field.value.trim();
    if (!target) { message.textContent = "请输入非负整数地图号和坐标。"; return; }
    if (!title || title.length > 40) { message.textContent = "请输入收藏名称（最多 40 字）。"; return; }
    bookmarks = [...bookmarks.filter(item => item.name !== title), {name: title, point: target}].slice(-100);
    saveBookmarks(current.role, bookmarks); renderBookmarks(); select.value = String(bookmarks.length - 1); message.textContent = "已保存收藏。";
  });
  const remove = button("删除收藏", () => {
    const current = currentRole(); if (!current || select.value === "") return;
    const index = Number(select.value); if (!Number.isInteger(index) || !bookmarks[index]) return;
    bookmarks.splice(index, 1); saveBookmarks(current.role, bookmarks); renderBookmarks(); message.textContent = "已删除收藏。";
  });
  select.addEventListener("change", () => {
    const current = currentRole(); if (!current || select.value === "") return;
    const item = bookmarks[Number(select.value)]; if (item) { populate(item.point); name.field.value = item.name; }
  });
  const actions = (...buttons: HTMLButtonElement[]) => {
    const row = element("div", "", "assistant-actions"); row.append(...buttons); return row;
  };
  section.append(element("h3", "地图寻路"), location, actions(copy, useCurrent), floor.wrapper, x.wrapper, y.wrapper,
    actions(start, stop), name.wrapper, selectLabel, actions(save, remove), message);
  parent.append(section); refresh(); updateControls();
  return { refresh, cancel, get running() { return active !== null; }, goTo(point: RoutePoint) {
    section.scrollIntoView?.({ block: "nearest" });
    return startRoute(point);
  }, reset() {
    cancel(); role = null; bookmarks = []; locationText = ""; location.textContent = "请先登录角色并进入地图。";
    floor.field.value = x.field.value = y.field.value = name.field.value = ""; message.textContent = ""; renderBookmarks(); updateControls();
  } };
}
