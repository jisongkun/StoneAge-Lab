import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { mountAssistantKnowledge } from "../src/assistant-knowledge.ts";

// Minimal DOM: exercises the component's real event handlers and text rendering.
class Element {
  children: Element[] = [];
  attributes: Record<string, string> = {};
  listeners: Record<string, (() => void)[]> = {};
  parent: Element | null = null;
  value = "";
  type = "";
  className = "";
  disabled = false;
  private content = "";
  tagName: string;
  ownerDocument: Document;
  constructor(tagName: string, ownerDocument: Document) { this.tagName = tagName; this.ownerDocument = ownerDocument; }
  set textContent(value: string) { this.content = value; this.children = []; }
  get textContent(): string { return this.content + this.children.map(child => child.textContent).join(""); }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  append(...children: Element[]) { for (const child of children) { child.parent = this; this.children.push(child); } }
  replaceChildren(...children: Element[]) { this.content = ""; this.children = []; this.append(...children); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
  addEventListener(name: string, fn: () => void) { (this.listeners[name] ??= []).push(fn); }
  dispatch(name: string) { for (const fn of this.listeners[name] ?? []) fn(); }
  all(): Element[] { return [this, ...this.children.flatMap(child => child.all())]; }
}
class Document { createElement(tag: string) { return new Element(tag, this); } }
const catalog = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
const coverage = JSON.parse(readFileSync(new URL("../knowledge/coverage.json", import.meta.url), "utf8"));

function setup(options: Record<string, unknown> = {}) {
  const document = new Document();
  const root = document.createElement("div");
  const requests: string[] = [];
  const fetchLocal = async (url: string) => {
    requests.push(url);
    assert.ok(url === "/knowledge/catalog.json" || url === "/knowledge/coverage.json", `external request: ${url}`);
    return { ok: true, json: async () => url.endsWith("catalog.json") ? catalog : coverage };
  };
  const mounted = mountAssistantKnowledge(root as unknown as HTMLElement, { fetch: fetchLocal, ...options });
  const find = (label: string) => {
    const element = root.all().find(e => e.attributes["aria-label"] === label || (e.tagName === "button" && e.textContent === label));
    assert.ok(element, `missing ${label}: ${root.textContent.slice(0, 500)}`);
    return element;
  };
  return { root, requests, mounted, find };
}

test("searches the local catalog and opens a sourced quest without external requests", async () => {
  const { root, requests, mounted, find } = setup();
  await mounted.ready;
  const search = find("搜索百科");
  search.value = "彌生";
  search.dispatch("input");
  find("弥生与日美子").dispatch("click");
  assert.match(root.textContent, /仙尼亚的花/);
  assert.match(root.textContent, /来源/);
  assert.match(root.textContent, /彌生與日美子的友誼/);
  assert.equal(root.all().filter(e => e.tagName === "a").length, 0);
  assert.deepEqual(requests.sort(), ["/knowledge/catalog.json", "/knowledge/coverage.json"]);
});

test("finds named local records and renders the matching section first", async () => {
  const { root, mounted, find } = setup();
  await mounted.ready;
  const search = find("搜索百科");
  const category = find("百科分类");
  for (const [kind, query, result, detail] of [
    ["物品装备", "小斧头", "小斧头（0）", "攻 +9"],
    ["精灵魔法", "治癒的精靈", "治愈的精灵 Lv1（0）", "耐久力回复 80"],
    ["宠物", "烏力", "乌力（1）", "成长参数"],
    ["地图", "群魔之境", "群魔之境（1）", "地图宽 25 格"],
    ["任务", "洛林", "流程", "洛林"],
  ]) {
    category.value = kind;
    category.dispatch("change");
    search.value = query;
    search.dispatch("input");
    find(result).dispatch("click");
    assert.ok(root.textContent.includes(detail), `${kind}: ${query}`);
    assert.ok(root.textContent.indexOf(result) < root.textContent.indexOf("来源"));
  }
});

test("filters categories and identifiers and paginates large result sets", async () => {
  const { root, mounted, find } = setup();
  await mounted.ready;
  const search = find("搜索百科");
  const category = find("百科分类");
  category.value = "宠物";
  category.dispatch("change");
  assert.match(root.textContent, /宠物目录/);
  assert.doesNotMatch(root.textContent, /物品装备目录/);
  assert.ok(find("下一页"));
  find("下一页").dispatch("click");
  assert.ok(find("上一页"));
  search.value = "ＧＡＭＥ-ＰＥＴＳ-０";
  search.dispatch("input");
  assert.ok(find("宠物目录 · 编号 0–49"));
  assert.ok(!root.all().some(e => e.textContent === "上一页"));
});

test("only exposes a verified preset and can open the native quest log", async () => {
  const executed: string[] = [];
  const logs: number[] = [];
  const { root, mounted, find } = setup({
    hasVerifiedPreset: (entry: { id: string }) => entry.id === "quest-mission-v182-003",
    runVerifiedPreset: (entry: { id: string }) => executed.push(entry.id),
    openQuestLog: (id: number) => logs.push(id),
  });
  await mounted.ready;
  const search = find("搜索百科");
  search.value = "弥生";
  search.dispatch("input");
  find("弥生与日美子").dispatch("click");
  find("运行已验证任务").dispatch("click");
  find("打开任务日志").dispatch("click");
  assert.deepEqual(executed, ["quest-mission-v182-003"]);
  assert.deepEqual(logs, [2]);
  find("返回结果").dispatch("click");
  search.value = "恐龙博士";
  search.dispatch("input");
  find("恐龙博士").dispatch("click");
  assert.ok(!root.all().some(e => e.tagName === "button" && e.textContent === "运行已验证任务"));
});

test("remains readable without coverage or quest integrations", async () => {
  const { root, mounted, find } = setup({ fetch: async (url: string) => {
    if (url === "/knowledge/coverage.json") throw new Error("unavailable");
    assert.equal(url, "/knowledge/catalog.json");
    return { ok: true, json: async () => catalog };
  } });
  await mounted.ready;
  const search = find("搜索百科");
  search.value = "弥生";
  search.dispatch("input");
  find("弥生与日美子").dispatch("click");
  assert.match(root.textContent, /仙尼亚的花/);
  assert.match(root.textContent, /核对状态未知/);
  assert.ok(!root.all().some(e => e.tagName === "button" && /运行已验证任务|打开任务日志/.test(e.textContent)));
});

test("numeric IDs surface the exact record before incidental numbers in other facts", async () => {
  const { mounted, find } = setup();
  await mounted.ready;
  const category = find("百科分类");
  category.value = "宠物";
  category.dispatch("change");
  const search = find("搜索百科");
  search.value = "100";
  search.dispatch("input");
  find("奥卡洛斯（100）").dispatch("click");
  assert.ok(find("返回结果"));
});
