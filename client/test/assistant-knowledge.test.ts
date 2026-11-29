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

test("opens an exact guide from another pane, including while the local catalog loads", async () => {
  const { root, requests, mounted, find } = setup();
  assert.equal(await mounted.openEntry("guide-tear-sea-underwater"), true);
  assert.match(root.textContent, /泪之海海底：水道与练级路线/);
  assert.equal(await mounted.openEntry("guide-tear-sea-underwater-extra"), false);
  assert.match(root.textContent, /泪之海海底：水道与练级路线/);
  find("返回百科").dispatch("click");
  assert.ok(root.all().some(element => element.attributes["aria-label"] === "百科目录"));
  assert.deepEqual(requests.sort(), ["/knowledge/catalog.json", "/knowledge/coverage.json"]);
});

test("shows current role progress from log IDs and availability from event IDs", async () => {
  const event = (id: number, state: string, hint = "") => ({id,state,hint,name:"测试任务"});
  let progress = null as {quests: ReturnType<typeof event>[]; available: ReturnType<typeof event>[]} | null;
  const { root, mounted } = setup({ questLog: () => progress });
  await mounted.openEntry("quest-mission-v182-014");
  assert.doesNotMatch(root.textContent, /当前角色 ·/);
  progress = {quests:[event(13,"进行中")],available:[event(9,"未满足","错配编号"),event(13,"可接","到柯奥村找萨顿")]};
  mounted.refreshQuestProgress();
  assert.match(root.textContent, /当前角色 · 可接.*到柯奥村找萨顿/);
  assert.doesNotMatch(root.textContent, /错配编号/);
  progress = {quests:[event(9,"进行中","寻回传家宝")],available:[]};
  mounted.refreshQuestProgress();
  assert.match(root.textContent, /当前角色 · 进行中.*寻回传家宝/);
  progress = {quests:[event(9,"已完成")],available:[]};
  mounted.refreshQuestProgress();
  assert.match(root.textContent, /当前角色 · 已完成/);
  progress = null;
  mounted.refreshQuestProgress();
  assert.doesNotMatch(root.textContent, /当前角色 ·/);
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
    ["任务", "洛林", "哭泣的石头少女", "洛林"],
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

test("default search ranks names ahead of incidental body matches and keeps distinct directory records", async () => {
  const { root, mounted, find } = setup();
  await mounted.ready;
  const search = find("搜索百科");
  search.value = "治癒的精靈";
  search.dispatch("input");
  const results = () => root.all().filter(e => e.tagName === "button" && !["上一页", "下一页"].includes(e.textContent));
  assert.equal(results()[0].textContent, "治愈的精灵 Lv1（0）");
  assert.ok(results().some(e => e.textContent === "治愈的精灵 Lv2（1）"));
  search.value = "烏力";
  search.dispatch("input");
  assert.equal(results()[0].textContent, "乌力（1）");
  assert.ok(results().some(e => e.textContent === "乌力乌力（2）"));
  find("乌力（1）").dispatch("click");
  assert.match(root.textContent, /成长参数/);
});

test("a quest is one result even when its heading and multiple sections match", async () => {
  const { root, mounted, find } = setup();
  await mounted.ready;
  const search = find("搜索百科");
  search.value = "彌生";
  search.dispatch("input");
  const matchingRows = root.all().filter(e => e.tagName === "div" && e.children.some(child => child.tagName === "p" && child.textContent.includes("quest-mission-v182-003")));
  assert.equal(matchingRows.length, 1);
  find("弥生与日美子").dispatch("click");
  const headings = root.all().filter(e => e.tagName === "h5").map(e => e.textContent);
  assert.equal(headings[0], "流程");
});

test("load failure remains visible during edits and retries the local catalog", async () => {
  const requests: string[] = [];
  let attempts = 0;
  const { root, mounted, find } = setup({ fetch: async (url: string) => {
    requests.push(url);
    assert.ok(url === "/knowledge/catalog.json" || url === "/knowledge/coverage.json");
    if (url.endsWith("catalog.json") && ++attempts === 1) throw new Error("temporary failure");
    return { ok: true, json: async () => url.endsWith("catalog.json") ? catalog : coverage };
  } });
  await mounted.ready;
  assert.match(root.textContent, /加载失败/);
  const search = find("搜索百科");
  search.value = "烏力";
  search.dispatch("input");
  find("百科分类").dispatch("change");
  assert.match(root.textContent, /加载失败/);
  find("重试").dispatch("click");
  for (let i = 0; i < 20 && !root.all().some(e => e.tagName === "button" && e.textContent === "乌力（1）"); i++) {
    await new Promise(resolve => setImmediate(resolve));
  }
  find("乌力（1）").dispatch("click");
  assert.match(root.textContent, /成长参数/);
  assert.deepEqual(requests.sort(), ["/knowledge/catalog.json", "/knowledge/catalog.json", "/knowledge/coverage.json", "/knowledge/coverage.json"]);
});

test("a superseded retry is aborted and cannot overwrite the newer result", async () => {
  let attempts = 0;
  let resolveStale!: (value: { ok: boolean; json(): Promise<unknown> }) => void;
  let staleSignal: AbortSignal | undefined;
  const { root, mounted, find } = setup({ fetch: async (url: string, options: { signal: AbortSignal }) => {
    if (url === "/knowledge/coverage.json") return { ok: true, json: async () => coverage };
    assert.equal(url, "/knowledge/catalog.json");
    attempts++;
    if (attempts === 1) throw new Error("temporary failure");
    if (attempts === 2) {
      staleSignal = options.signal;
      return new Promise(resolve => { resolveStale = resolve; });
    }
    return { ok: true, json: async () => catalog };
  } });
  await mounted.ready;
  const search = find("搜索百科");
  search.value = "乌力";
  search.dispatch("input");
  const retry = find("重试");
  retry.dispatch("click");
  await new Promise(resolve => setImmediate(resolve));
  retry.dispatch("click");
  for (let i = 0; i < 20 && !root.all().some(e => e.textContent === "乌力（1）"); i++) await new Promise(resolve => setImmediate(resolve));
  assert.ok(staleSignal?.aborted);
  find("乌力（1）");
  resolveStale({ ok: true, json: async () => ({ version: 1, entries: [] }) });
  await new Promise(resolve => setImmediate(resolve));
  find("乌力（1）");
});

test("a merged quest opens its strongest matching section", async () => {
  const entry = { id: "quest-example", category: "任务", era: "本服", title: "示例任务", aliases: [], summary: "",
    sections: [{ title: "准备", text: "稍后查看收益" }, { title: "收益", text: "获得贝壳" }], sources: [] };
  const { root, mounted, find } = setup({ fetch: async (url: string) => ({
    ok: true, json: async () => url.endsWith("catalog.json") ? { version: 1, entries: [entry] } : { version: 1, entries: [], sources: [] },
  }) });
  await mounted.ready;
  const search = find("搜索百科");
  search.value = "收益";
  search.dispatch("input");
  find("示例任务").dispatch("click");
  assert.equal(root.all().find(e => e.tagName === "h5")?.textContent, "收益");
});

test("pending optional coverage never blocks catalog success or catalog failure retry", async () => {
  for (const catalogOk of [true, false]) {
    const { root, mounted, find } = setup({ fetch: async (url: string) => {
      if (url === "/knowledge/coverage.json") return new Promise(() => {});
      assert.equal(url, "/knowledge/catalog.json");
      return { ok: catalogOk, json: async () => catalog };
    } });
    let settled = false;
    void mounted.ready.then(() => { settled = true; });
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(settled, `catalog ${catalogOk ? "success" : "failure"} was blocked by coverage`);
    if (catalogOk) {
      const search = find("搜索百科");
      search.value = "烏力";
      search.dispatch("input");
      find("乌力（1）").dispatch("click");
      assert.match(root.textContent, /成长参数/);
    } else {
      assert.match(root.textContent, /加载失败/);
      find("重试");
    }
    mounted.destroy();
  }
});

test("late coverage updates an open detail and ignores coverage from an older attempt", async () => {
  let firstCoverage!: (response: { ok: boolean; json(): Promise<unknown> }) => void;
  let currentCoverage!: (response: { ok: boolean; json(): Promise<unknown> }) => void;
  let catalogAttempts = 0;
  let coverageAttempts = 0;
  const { root, mounted, find } = setup({ fetch: async (url: string) => {
    if (url === "/knowledge/coverage.json") {
      coverageAttempts++;
      return new Promise(resolve => { if (coverageAttempts === 1) firstCoverage = resolve; else currentCoverage = resolve; });
    }
    assert.equal(url, "/knowledge/catalog.json");
    if (++catalogAttempts === 1) return { ok: false, json: async () => ({}) };
    return { ok: true, json: async () => catalog };
  } });
  let settled = false;
  void mounted.ready.then(() => { settled = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(settled, "catalog failure was blocked by coverage");
  find("重试").dispatch("click");
  await new Promise(resolve => setImmediate(resolve));
  const search = find("搜索百科");
  search.value = "弥生";
  search.dispatch("input");
  find("弥生与日美子").dispatch("click");
  assert.match(root.textContent, /条目状态：核对状态未知/);
  currentCoverage({ ok: true, json: async () => coverage });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(root.textContent, /条目状态：已整理/);
  firstCoverage({ ok: true, json: async () => ({ version: 1, entries: [{ id: "quest-mission-v182-003", status: "unavailable" }], sources: [] }) });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(root.textContent, /条目状态：已整理/);
  mounted.destroy();
});

test("destroy aborts optional coverage and ignores its late result", async () => {
  let resolveCoverage!: (response: { ok: boolean; json(): Promise<unknown> }) => void;
  let signal: AbortSignal | undefined;
  const { root, mounted, find } = setup({ fetch: async (url: string, options: { signal: AbortSignal }) => {
    if (url === "/knowledge/coverage.json") {
      signal = options.signal;
      return new Promise(resolve => { resolveCoverage = resolve; });
    }
    assert.equal(url, "/knowledge/catalog.json");
    return { ok: true, json: async () => catalog };
  } });
  await mounted.ready;
  const search = find("搜索百科");
  search.value = "弥生";
  search.dispatch("input");
  find("弥生与日美子").dispatch("click");
  const status = root.all().find(e => e.textContent === "条目状态：核对状态未知");
  assert.ok(status);
  mounted.destroy();
  assert.ok(signal?.aborted);
  resolveCoverage({ ok: true, json: async () => coverage });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(status.textContent, "条目状态：核对状态未知");
  assert.equal(root.children.length, 0);
});

test("browses task eras and opens an article without entering a query", async () => {
  const { root, mounted, find } = setup();
  await mounted.ready;
  for (const name of ["任务", "物品装备", "宠物", "精灵魔法", "骑乘", "技能", "地图", "商店", "料理", "合成", "融合", "职业", "转生", "家族"]) find(name);
  find("任务").dispatch("click");
  const versions = root.all().filter(e => e.tagName === "button").map(e => e.textContent);
  assert.ok(versions.indexOf("1.82") < versions.indexOf("8.0"));
  assert.ok(versions.indexOf("8.0") < versions.indexOf("8.5（后续版本）"));
  find("1.82").dispatch("click");
  find("弥生与日美子").dispatch("click");
  assert.match(root.textContent, /仙尼亚的花/);
  find("返回任务列表").dispatch("click");
  find("弥生与日美子");
  find("返回版本目录").dispatch("click");
  find("8.0").dispatch("click");
  find("思念故乡的贝克").dispatch("click");
  assert.match(root.textContent, /不可思议的贝壳/);
  find("返回任务列表").dispatch("click");
  find("返回版本目录").dispatch("click");
  find("8.5（后续版本）").dispatch("click");
  find("战斗的号角");
});

test("groups historical and local guides by release while preserving provenance in articles", async () => {
  const { root, mounted, find } = setup();
  await mounted.ready;
  find("任务").dispatch("click");
  const versions = root.all().filter(element => element.tagName === "button").map(element => element.textContent);
  assert.ok(!versions.includes("历史 7.5") && !versions.includes("本服 8.0"));
  find("7.5").dispatch("click");
  find("月之幻神：准备月饼材料").dispatch("click");
  assert.match(root.textContent, /任务 · 历史 7\.5/);
  find("返回任务列表").dispatch("click");
  find("返回版本目录").dispatch("click");
  find("8.0").dispatch("click");
  find("月之幻神：圆煮与神奇月饼").dispatch("click");
  assert.match(root.textContent, /任务 · 本服 8\.0/);
});

test("browses named records through volumes and restores context after search", async () => {
  const { root, mounted, find } = setup();
  await mounted.ready;
  find("宠物").dispatch("click");
  find("宠物目录 · 编号 0–49").dispatch("click");
  find("乌力（1）").dispatch("click");
  assert.match(root.textContent, /成长参数/);
  find("返回记录列表").dispatch("click");
  find("乌力乌力（2）");
  const search = find("搜索百科");
  search.value = "100";
  search.dispatch("input");
  find("奥卡洛斯（100）");
  search.value = "";
  search.dispatch("input");
  find("乌力（1）");
  find("返回分卷目录").dispatch("click");
  find("下一页").dispatch("click");
  const first = root.all().find(e => e.tagName === "button" && e.textContent.startsWith("宠物目录 · 编号"));
  assert.ok(first);
  const volume = first.textContent;
  first.dispatch("click");
  find("返回分卷目录").dispatch("click");
  find(volume);
  find("上一页");
});

test("browse keeps quest list page and exposes verified task and native log", async () => {
  const executed: string[] = [];
  const logs: number[] = [];
  const { mounted, find } = setup({
    hasVerifiedPreset: (entry: { id: string }) => entry.id === "quest-mission-v182-003",
    runVerifiedPreset: (entry: { id: string }) => executed.push(entry.id),
    openQuestLog: (id: number) => logs.push(id),
  });
  await mounted.ready;
  find("任务").dispatch("click");
  find("1.82").dispatch("click");
  find("弥生与日美子").dispatch("click");
  find("运行已验证任务").dispatch("click");
  find("打开任务日志").dispatch("click");
  assert.deepEqual(executed, ["quest-mission-v182-003"]);
  assert.deepEqual(logs, [2]);
  find("返回任务列表").dispatch("click");
  find("下一页").dispatch("click");
  find("猜谜三兄弟").dispatch("click");
  find("返回任务列表").dispatch("click");
  find("猜谜三兄弟");
  find("上一页");
});

test("historical map locations can be browsed and searched offline by name and coordinates", async () => {
  const { root, requests, mounted, find } = setup();
  await mounted.ready;
  find("地图").dispatch("click");
  const volume = "历史地点目录 · 编号 100 · 萨伊那斯";
  while (!root.all().some(e => e.tagName === "button" && e.textContent === volume)) find("下一页").dispatch("click");
  find(volume).dispatch("click");
  find("盗贼洞窟（A2）").dispatch("click");
  assert.match(root.textContent, /历史坐标 \(132,422\).*本服换图格 \(132,421\)/);
  assert.match(root.textContent, /STW1\.13\/SACH\.txt/);
  assert.match(root.textContent, /未逐一核实/);
  const search = find("搜索百科");
  search.value = "132,422";
  search.dispatch("input");
  find("盗贼洞窟（A2）").dispatch("click");
  assert.match(root.textContent, /本服换图格 \(132,421\)/);
  search.value = "盗贼洞窟";
  search.dispatch("input");
  find("盗贼洞窟（A2）").dispatch("click");
  assert.match(root.textContent, /历史坐标 \(132,422\)/);
  assert.deepEqual(requests.sort(), ["/knowledge/catalog.json", "/knowledge/coverage.json"]);
});
