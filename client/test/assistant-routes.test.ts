import assert from "node:assert/strict";
import test from "node:test";
import { mountAssistantRoutes } from "../src/assistant-routes.ts";
import type { RoutePoint } from "../src/proto.gen.ts";

class Element {
  children: Element[] = []; attributes: Record<string, string> = {}; listeners: Record<string, (() => void)[]> = {};
  value = ""; type = ""; className = ""; disabled = false; hidden = false; min = ""; step = ""; maxLength = 0;
  private content = "";
  tagName: string; ownerDocument: Document;
  constructor(tagName: string, ownerDocument: Document) { this.tagName = tagName; this.ownerDocument = ownerDocument; }
  set textContent(value: string) { this.content = value; this.children = []; }
  get textContent(): string { return this.content + this.children.map(child => child.textContent).join(""); }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  append(...children: (Element | string)[]) { for (const child of children) { if (typeof child === "string") this.content += child; else this.children.push(child); } }
  replaceChildren(...children: Element[]) { this.content = ""; this.children = []; this.append(...children); }
  addEventListener(name: string, fn: () => void) { (this.listeners[name] ??= []).push(fn); }
  dispatch(name: string) { if (!this.disabled) for (const fn of this.listeners[name] ?? []) fn(); }
  all(): Element[] { return [this, ...this.children.flatMap(child => child.all())]; }
}
class Document { createElement(tag: string) { return new Element(tag, this); } }
function setup() {
  const store = new Map<string, string>();
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) } });
  const root = new Document().createElement("div");
  let current: {role: number; point: RoutePoint; map: string} | null = {role: 1, point: {floor: 12, x: 3, y: 4}, map: "测试村"};
  const calls: {point: RoutePoint; signal: AbortSignal; progress: (message: string) => void; resolve: () => void; reject: (error: Error) => void}[] = [];
  const copies: string[] = [];
  const mounted = mountAssistantRoutes(root as unknown as HTMLElement, {
    current: () => current,
    go: (point, signal, progress) => new Promise<void>((resolve, reject) => calls.push({point, signal, progress, resolve, reject})),
    copy: async text => { copies.push(text); return true; },
  });
  const find = (name: string) => {
    const found = root.all().find(e => e.attributes["aria-label"] === name || (e.tagName === "button" && e.textContent === name));
    assert.ok(found, `missing ${name}`); return found;
  };
  const cleanup = () => old ? Object.defineProperty(globalThis, "localStorage", old) : Reflect.deleteProperty(globalThis, "localStorage");
  return {root, find, mounted, calls, copies, store, setCurrent(value: typeof current) { current = value; }, cleanup};
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test("current location can be copied and used as a zero-valued destination", async t => {
  const f = setup(); t.after(f.cleanup);
  f.setCurrent({role: 1, point: {floor: 0, x: 0, y: 0}, map: "起点"}); f.mounted.refresh();
  assert.match(f.root.textContent, /起点.*0/);
  f.find("复制坐标").dispatch("click"); await tick();
  assert.ok(f.copies[0].includes("0"));
  f.find("使用当前位置").dispatch("click");
  f.find("开始寻路").dispatch("click");
  assert.deepEqual(f.calls[0].point, {floor: 0, x: 0, y: 0});
  assert.equal(f.mounted.running, true);
  f.calls[0].progress("正在走路"); assert.match(f.root.textContent, /正在走路/);
  f.calls[0].resolve(); await tick(); assert.equal(f.mounted.running, false);
});

test("invalid destinations never start navigation", t => {
  const f = setup(); t.after(f.cleanup);
  for (const bad of ["", "-1", "1.5", "9007199254740992", "1e3"]) {
    f.find("地图号").value = bad; f.find("目标 X").value = "0"; f.find("目标 Y").value = "0";
    f.find("开始寻路").dispatch("click");
    assert.equal(f.calls.length, 0, bad);
  }
});

test("an encounter reference point uses the same route and cancellation controls", async t => {
  const f = setup(); t.after(f.cleanup);
  const point = {floor:100, x:32, y:567};
  const run = f.mounted.goTo(point);
  assert.deepEqual(f.calls[0].point, point);
  assert.equal(f.find("地图号").value, "100");
  assert.equal(f.find("目标 X").value, "32");
  assert.equal(f.find("目标 Y").value, "567");
  await f.mounted.goTo({floor:200, x:1, y:2});
  assert.equal(f.calls.length, 1);
  assert.equal(f.find("目标 Y").value, "567");
  f.find("停止寻路").dispatch("click");
  assert.equal(f.calls[0].signal.aborted, true);
  f.calls[0].reject(new Error("旧路线已停止"));
  await run;
  assert.match(f.root.textContent, /已停止寻路/);
});

test("bookmarks are saved, selected and removed independently for each role", t => {
  const f = setup(); t.after(f.cleanup);
  f.find("使用当前位置").dispatch("click"); f.find("收藏名称").value = "村口"; f.find("保存收藏").dispatch("click");
  assert.match(f.find("路线收藏").textContent, /村口/);
  f.setCurrent({role: 2, point: {floor: 22, x: 5, y: 6}, map: "别处"}); f.mounted.refresh();
  assert.doesNotMatch(f.find("路线收藏").textContent, /村口/);
  f.find("使用当前位置").dispatch("click"); f.find("收藏名称").value = "另一处"; f.find("保存收藏").dispatch("click");
  f.setCurrent({role: 1, point: {floor: 12, x: 3, y: 4}, map: "测试村"}); f.mounted.refresh();
  assert.match(f.find("路线收藏").textContent, /村口/); assert.doesNotMatch(f.find("路线收藏").textContent, /另一处/);
  const select = f.find("路线收藏"); select.value = select.children.find(e => e.textContent.includes("村口"))!.value; select.dispatch("change");
  assert.equal(f.find("地图号").value, "12");
  f.find("删除收藏").dispatch("click"); assert.doesNotMatch(select.textContent, /村口/);
});

test("stop and role changes abort navigation and ignore late progress and completion", async t => {
  const f = setup(); t.after(f.cleanup);
  f.find("使用当前位置").dispatch("click"); f.find("开始寻路").dispatch("click");
  f.find("停止寻路").dispatch("click"); assert.equal(f.calls[0].signal.aborted, true);
  f.calls[0].reject(new Error("停止")); await tick();
  f.find("开始寻路").dispatch("click");
  const previous = f.calls[1];
  f.setCurrent({role: 2, point: {floor: 22, x: 5, y: 6}, map: "别处"}); f.mounted.refresh();
  assert.equal(previous.signal.aborted, true); assert.equal(f.mounted.running, false);
  previous.progress("旧角色进度"); previous.resolve(); await tick();
  assert.doesNotMatch(f.root.textContent, /旧角色进度|已到达/);
  assert.match(f.root.textContent, /别处/);
});

test("repeated refresh preserves user edits and bookmark selection", t => {
  const f = setup(); t.after(f.cleanup);
  f.find("地图号").value = "99";
  const select = f.find("路线收藏"); const children = select.children;
  f.mounted.refresh(); f.mounted.refresh();
  assert.equal(f.find("地图号").value, "99"); assert.equal(select.children, children);
});

test("disconnect prevents late completion and reset clears the session", async t => {
  const f = setup(); t.after(f.cleanup);
  f.find("使用当前位置").dispatch("click"); f.find("开始寻路").dispatch("click");
  f.setCurrent(null);
  f.calls[0].resolve(); await tick();
  assert.equal(f.calls[0].signal.aborted, true); assert.equal(f.mounted.running, false);
  assert.match(f.root.textContent, /请先登录/); assert.doesNotMatch(f.root.textContent, /已到达/);
  f.mounted.reset(); assert.equal(f.find("地图号").value, "");
});

test("malformed saved bookmarks do not prevent a role from using the card", t => {
  const f = setup(); t.after(f.cleanup);
  f.store.set("sa:assistant:v1:2:routes", JSON.stringify([{name: "invalid", point: {floor: -1, x: 0, y: 0}}, {name: "valid", point: {floor: 0, x: 0, y: 0}}]));
  f.setCurrent({role: 2, point: {floor: 0, x: 0, y: 0}, map: "起点"}); f.mounted.refresh();
  assert.match(f.find("路线收藏").textContent, /valid/);
  assert.doesNotMatch(f.find("路线收藏").textContent, /invalid/);
});
