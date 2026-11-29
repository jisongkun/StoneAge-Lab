import assert from "node:assert/strict";
import { trialScripts } from "../src/quest-trial-catalog.ts";
import test from "node:test";
import * as quests from "../src/quest-panel.ts";

class Element {
  private text = "";
  className = ""; type = ""; value = ""; disabled = false; hidden = false;
  parent: Element | null = null; children: Element[] = []; attributes: Record<string, string> = {};
  style: Record<string, string> = {};
  listeners: Record<string, () => void> = {};
  readonly tag: string;
  constructor(tag: string) { this.tag = tag; }
  get textContent(): string { return this.text + this.children.map(child => child.textContent).join(""); }
  set textContent(value: string) {
    this.text = value;
    for (const child of this.children) child.parent = null;
    this.children = [];
  }
  setAttribute(key: string, value: string) { this.attributes[key] = value; }
  append(...children: Element[]) { for (const child of children) {
    if (child.parent) child.parent.children = child.parent.children.filter(item => item !== child);
    child.parent = this; this.children.push(child);
  } }
  prepend(child: Element) { child.parent = this; this.children.unshift(child); }
  replaceChildren(...children: (Element | string)[]) {
    this.textContent = "";
    this.append(...children.map(child => {
      if (typeof child !== "string") return child;
      const textNode = new Element("#text");
      textNode.textContent = child;
      return textNode;
    }));
  }
  addEventListener(event: string, fn: () => void) { this.listeners[event] = fn; }
  dispatch(event: string) { if (!this.disabled) this.listeners[event]?.(); }
  focus() { this.attributes.focused = "true"; }
  visible(): boolean { return !this.hidden && (!this.parent || this.parent.visible()); }
  all(): Element[] { return [this, ...this.children.flatMap(child => child.all())]; }
}
function setup(clearChat: () => boolean = () => true, openGuide?: (id: string) => void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { value: {createElement: (tag: string) => new Element(tag)}, configurable: true });
  const calls: string[] = [];
  const host = {
    open: () => ({view: () => ({floor:1006,x:15,y:22,moving:false,fighting:false,corrected:0,dialog:null}), clearChat, stop() {}}),
    adultState: () => ({floor:10202,level:30,items:[],quests:[]}), inParty: () => false, openGuide,
    route: (quest: string, _port: unknown, signal: AbortSignal) => {
      calls.push(quest);
      return new Promise<never>((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), {once:true}));
    },
    verifyAdult: async () => false, verifyFriendship: async () => false, verifyYam: async () => false, verifyHerb: async () => false,
  };
  const root = new Element("root");
  const mounted = quests.mountQuestPanel(root as any, host as any);
  const find = (label: string) => {
    const found = root.all().find(e => e.visible() && (e.textContent === label || e.attributes["aria-label"] === label));
    assert.ok(found, `missing visible ${label}`); return found;
  };
  const titles = () => root.all().filter(e => e.visible() && e.tag === "h4").map(e => e.textContent);
  const restore = () => { mounted.cancel("测试停止"); if (previous) Object.defineProperty(globalThis,"document",previous); else Reflect.deleteProperty(globalThis,"document"); };
  return {root, mounted, calls, find, titles, restore};
}

test("links a preset and archived routes to their local guides without starting them", () => {
  const opened: string[] = [];
  const app = setup(undefined, id => opened.push(id));
  try {
    const search = app.find("搜索任务");
    search.value = "亚姆亚姆的斧头"; search.dispatch("input");
    app.find("查看攻略").dispatch("click");
    app.find("试运行").dispatch("click");
    search.value = "捉奇格拉"; search.dispatch("input");
    app.find("查看攻略").dispatch("click");
    search.value = "福村到霍特尔"; search.dispatch("input");
    assert.ok(app.titles().includes("福村到霍特尔"));
    app.find("查看攻略").dispatch("click");
    search.value = "蓝龟-水城"; search.dispatch("input");
    app.find("查看攻略").dispatch("click");
    search.value = "抓蓝飞"; search.dispatch("input");
    app.find("查看攻略").dispatch("click");
    search.value = "叠加3个-10格"; search.dispatch("input");
    assert.ok(!app.root.all().some(element => element.visible() && element.textContent === "查看攻略"));
    assert.deepEqual(opened, ["quest-mission-v182-001", "guide-tear-sea-underwater", "guide-chinuyi-sea-passage", "guide-blue-turtle-water-dragon-cave", "guide-blue-fly-dana-cave"]);
    assert.deepEqual(app.calls, []);
  } finally { app.restore(); }
});

test("finds full Five Brothers and Dream Cave tasks and requires an explicit dragon choice", () => {
  const opened: string[] = [];
  const app = setup(undefined, id => opened.push(id));
  try {
    const search = app.find("搜索任务");
    app.find("试运行").dispatch("click");
    search.value = "捉奇格拉"; search.dispatch("input");
    app.mounted.startPreset("five-brothers");
    assert.ok(app.titles().includes("五兄弟任务"));
    assert.ok(app.find("五兄弟奖励").children.some(option => option.textContent.includes("浦鲁德")));
    assert.equal(app.find("五兄弟奖励").attributes.focused, "true");
    app.find("运行五兄弟任务").dispatch("click");
    assert.ok(app.root.all().some(element => element.visible() && element.textContent === "请先选择要领取的人龙"));
    app.find("查看攻略").dispatch("click");
    search.value = "沙姆梦幻洞窟"; search.dispatch("input");
    assert.ok(app.titles().includes("沙姆梦幻洞窟"));
    app.find("查看攻略").dispatch("click");
    assert.deepEqual(opened, ["guide-five-brothers-answers-rewards", "quest-mission-v182-031"]);
    assert.deepEqual(app.calls, []);
  } finally { app.restore(); }
});

test("only runnable tasks appear, with an accessible category index", () => {
  const app = setup();
  try {
    assert.deepEqual(app.titles(), ["弥生与日美子的友谊", "成人仪式", "亚姆亚姆的斧头", "塔姆塔姆的药草"]);
    app.find("北岛").dispatch("click");
    assert.deepEqual(app.titles(), ["成人仪式", "亚姆亚姆的斧头", "霍特尔村到卡坦村", "强盗洞窟"]);
    app.find("南岛").dispatch("click");
    assert.deepEqual(app.titles(), ["塔姆塔姆的药草", "萨姆吉尔村看风景", "萨村到萨村庄园", "卡村到卡庄"]);
    app.find("全部").dispatch("click");
    assert.equal(app.titles().length, 4);
    app.find("下一页").dispatch("click");
    assert.deepEqual(app.titles(), ["萨姆吉尔村看风景", "霍特尔村到卡坦村", "萨村到萨村庄园", "卡村到卡庄"]);
    assert.ok(!app.root.all().some(e => e.visible() && /待核|不可用|ASSA|STW/.test(e.textContent)));
    assert.ok(!app.root.all().some(e => e.visible() && (e.tag === "textarea" || e.type === "file")));
  } finally { app.restore(); }
});

test("native quest rewards are searchable and open their offline guides", () => {
  const opened: string[] = [];
  const app = setup(undefined, id => opened.push(id));
  try {
    for (const [category, reward, title] of [
      ["伊甸大陆", "熔岩斧", "火神祭"],
      ["南岛", "卡娜的木笛", "强恩一族"],
    ]) {
      app.find(category).dispatch("click");
      const search = app.find("搜索任务");
      search.value = reward; search.dispatch("input");
      assert.ok(app.titles().includes(title));
      app.find(`运行${title}`);
      app.find("查看攻略").dispatch("click");
    }
    assert.deepEqual(opened, ["quest-mission-v40-001", "quest-mission-v182-023"]);
    assert.deepEqual(app.calls, []);
  } finally { app.restore(); }
});

test("finds Dragon Cave by its rewards and asks for an explicit choice", () => {
  const opened: string[] = [];
  const app = setup(undefined, id => opened.push(id));
  try {
    const search = app.find("搜索任务");
    search.value = "龙之衣"; search.dispatch("input");
    assert.ok(app.titles().includes("龙洞任务"));
    const rewards = app.find("龙洞奖励");
    assert.deepEqual(rewards.children.map(option => option.textContent), ["选择装备", "龙之衣", "龙之枪", "龙之铠"]);
    app.find("运行龙洞任务").dispatch("click");
    assert.equal(rewards.attributes.focused, "true");
    app.find("查看攻略").dispatch("click");
    assert.deepEqual(opened, ["quest-mission-v182-021"]);
  } finally { app.restore(); }
});

test("searches aliases, traditional characters, places, rewards and a bounded typo", () => {
  const app = setup();
  try {
    const search = app.find("搜索任务");
    for (const [query, title] of [
      ["成人禮", "成人仪式"], ["卡坦村", "亚姆亚姆的斧头"], ["護身符", "塔姆塔姆的药草"],
      ["亚姆亚姆斧的头", "亚姆亚姆的斧头"], ["儀之兜", "成人仪式"], ["10级MM看风景", "萨姆吉尔村看风景"],
    ]) {
      search.value = query; search.dispatch("input");
      assert.equal(app.titles()[0], title, query);
    }
    search.value = "宇宙飞船"; search.dispatch("input");
    assert.deepEqual(app.titles(), []);
    app.find("没有找到可运行的任务");
    search.value = ""; search.dispatch("input");
    assert.equal(app.titles().length, 4);
  } finally { app.restore(); }
});

test("indexes the seafood cooking presets with their one-click actions", () => {
  const app = setup();
  try {
    app.find("料理").dispatch("click");
    const search = app.find("搜索任务");
    for (const [query, title] of [
      ["生魚片", "豪华船生鱼片采购与料理"],
      ["豪华生鱼片(全体HP500).sec", "豪华船生鱼片采购与料理"],
      ["青魚子", "青鱼子采购与料理"],
      ["青鱼子(单体异常状态恢复).sec", "青鱼子采购与料理"],
    ]) {
      search.value = query;
      search.dispatch("input");
      assert.deepEqual(app.titles(), [title]);
      app.find("运行" + title);
    }
  } finally { app.restore(); }
});

test("indexes the archived market recipes under cooking with repeatable single portions", () => {
  const app = setup();
  try {
    app.find("料理").dispatch("click");
    const search = app.find("搜索任务");
    for (const [query, title] of [
      ["水果拼盤", "水果拼盘"], ["海產年菜", "海产年菜"], ["鏡年糕", "镜年糕"],
      ["俄式宠物食物2(忠加5).sec", "俄式宠物食物2"],
    ]) {
      search.value = query;
      search.dispatch("input");
      app.find(`${title}采购与料理`);
      const start = app.find(`运行${title}采购与料理`);
      assert.ok(start.parent?.all().some(element => element.textContent.includes("每份完成后可继续")));
    }
  } finally { app.restore(); }
});

test("filtering during a task leaves its stop and progress available and uses the same runner", async () => {
  const app = setup();
  try {
    app.find("运行友谊任务").dispatch("click");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(app.calls, ["friendship"]);
    const search = app.find("搜索任务");
    search.value = "塔姆"; search.dispatch("input");
    assert.deepEqual(app.titles(), ["塔姆塔姆的药草", "加加村到塔姆塔姆村", "前往森林洞窟顶楼"]);
    assert.equal(app.find("运行塔姆塔姆的药草").disabled, true);
    app.find("停止任务").dispatch("click");
    await new Promise(resolve => setImmediate(resolve));
    assert.match(app.root.all().find(e=>e.className === "assistant-tool-message")!.textContent, /手动停止/);
    app.find("运行塔姆塔姆的药草").dispatch("click");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(app.calls, ["friendship", "herb"]);
  } finally { app.restore(); }
});

test("converted archive scripts have a searchable, one-click trial index", () => {
  const app = setup();
  try {
    app.find("试运行").dispatch("click");
    app.find(`共 ${trialScripts.length} 个可试运行脚本`);
    const search = app.find("搜索任务");
    search.value = "Ⅳ渔村→渔村庄园";
    search.dispatch("input");
    assert.equal(app.titles()[0], "Ⅳ渔村→渔村庄园");
    assert.equal(app.find("试运行Ⅳ渔村→渔村庄园").disabled, false);
  } finally { app.restore(); }
});

test("trial topics let players browse before searching and keep one-click actions", () => {
  const app = setup();
  try {
    assert.ok(!app.root.all().some(node => node.visible() && node.attributes["aria-label"] === "试运行分类"));
    app.find("试运行").dispatch("click");
    const capture = app.find("抓宠");
    capture.dispatch("click");
    assert.equal(capture.attributes["aria-pressed"], "true");
    assert.equal(app.titles().length, 4);
    const search = app.find("搜索任务");
    search.value = "蓝龟-水城"; search.dispatch("input");
    assert.equal(app.titles()[0], "蓝龟-水城");
    assert.equal(app.find("试运行蓝龟-水城").disabled, false);
    app.find("交通与观光").dispatch("click");
    assert.ok(!app.titles().includes("蓝龟-水城"));
    app.find("全部脚本").dispatch("click");
    assert.equal(app.titles()[0], "蓝龟-水城");
    app.find("全部").dispatch("click");
    assert.ok(!app.root.all().some(node => node.visible() && node.attributes["aria-label"] === "试运行分类"));
  } finally { app.restore(); }
});

test("ranking is exact before substring and fuzzy; pagination bounds a growing result set", () => {
  const search = (quests as any).rankRunnableTasks;
  const paginate = (quests as any).pageRunnableTasks;
  assert.ok(search && paginate, "missing runnable task index");
  const registry = [
    {id:"a",title:"成人仪式",aliases:["成人礼"],category:"北岛",summary:"",locations:[],rewards:[]},
    {id:"b",title:"成人礼后续",aliases:[],category:"北岛",summary:"",locations:[],rewards:[]},
    {id:"c",title:"成人狸",aliases:[],category:"北岛",summary:"",locations:[],rewards:[]},
  ];
  assert.deepEqual(search(registry, "成人礼", "").map((e: any) => e.id), ["a", "b", "c"]);
  const many = Array.from({length: 19}, (_, id) => ({id}));
  assert.equal(paginate(many, 0, 4).length, 4);
  assert.deepEqual(paginate(many, 4, 4).map((e: any) => e.id), [16,17,18]);
  assert.deepEqual(paginate(many, 5, 4), []);
});

test("progress labels reflect wait, finish and control-flow steps", () => {
  const label = (quests as any).questStepLabel;
  assert.ok(label, "missing task step labels");
  assert.equal(label({kind:"delay", milliseconds:500}), "等待");
  assert.equal(label({kind:"end"}), "结束脚本");
  assert.equal(label({kind:"label", name:"a"}), "到达标签");
  assert.equal(label({kind:"goto", target:1}), "跳转步骤");
});

test("the cucumber juice recipe is searchable and has a one-click run action", () => {
  const app = setup();
  try {
    const search = app.find("搜索任务");
    search.value = "多多的小黄瓜汁";
    search.dispatch("input");
    assert.deepEqual(app.titles(), ["小黄瓜汁采购与料理"]);
    assert.ok(app.find("运行小黄瓜汁采购与料理"));
  } finally { app.restore(); }
});

test("the shell collection preset is discoverable independently of finishing the quest", () => {
  const app = setup();
  try {
    const search = app.find("搜索任务");
    search.value = "卡鲁它那领贝壳";
    search.dispatch("input");
    assert.equal(app.titles()[0], "卡鲁它那领贝壳");
    assert.ok(app.find("运行卡鲁它那领贝壳"));
  } finally { app.restore(); }
});

test("the Geya shell errand is searchable by its original quest title", () => {
  const app = setup();
  try {
    const search = app.find("搜索任务");
    search.value = "哥亚山小猪传情";
    search.dispatch("input");
    assert.deepEqual(app.titles(), ["哥亚山小猪传情"]);
    assert.ok(app.find("运行哥亚山小猪传情"));
  } finally { app.restore(); }
});

 test("the Hotel to Katan traffic route is discoverable and launches its preset", async () => {
  const app = setup();
  try {
    const search = app.find("搜索任务");
    search.value = "霍村到卡坦"; search.dispatch("input");
    assert.equal(app.titles()[0], "霍特尔村到卡坦村");
    app.find("运行霍特尔村到卡坦村").dispatch("click");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(app.calls, ["hotel-katan"]);
    assert.ok(app.root.all().some(e => e.visible() && /交通路线/.test(e.textContent)));
  } finally { app.restore(); }
});

test("manor traffic routes are searchable by their original names and start independently", async () => {
  const app = setup();
  try {
    const search = app.find("搜索任务");
    for (const [alias, title, action, id] of [
      ["萨村→萨村庄园", "萨村到萨村庄园", "运行萨村到萨村庄园", "samgir-manor"],
      ["卡村→卡庄", "卡村到卡庄", "运行卡村到卡庄", "kakara-manor"],
    ]) {
      search.value = alias; search.dispatch("input");
      assert.equal(app.titles()[0], title);
      app.find(action).dispatch("click");
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(app.calls.at(-1), id);
      app.find("停止任务").dispatch("click");
      await new Promise(resolve => setImmediate(resolve));
    }
  } finally { app.restore(); }
});

test("trial keeps printed text visible while msg waits for continuation", async () => {
  const original = trialScripts[0];
  const saved = {steps: original.steps, lines: original.lines, start: original.start, floor: original.floor};
  Object.assign(original, {steps:[{kind:"assaPrint",text:"先带羽毛",color:10},{kind:"stwNotice",text:"确认起点\n然后继续"},{kind:"end"}], lines:[1,2,3], start:null, floor:null});
  const app = setup();
  try {
    app.find("试运行").dispatch("click");
    app.find(`试运行${original.title}`).dispatch("click");
    await new Promise(resolve => setImmediate(resolve));
    const notice = app.root.all().find(e => e.tag === "span" && e.textContent === "先带羽毛")!;
    assert.equal(notice.style.color,"#000000");
    assert.equal(notice.style.backgroundColor,"#ffffff");
    assert.match(app.root.all().find(e => e.className === "assistant-tool-message")!.textContent, /确认起点\n然后继续/);
    app.find("继续任务").dispatch("click");
    await new Promise(resolve => setImmediate(resolve));
    assert.match(app.root.all().find(e => e.className === "assistant-tool-message")!.textContent, /脚本执行结束/);
    assert.ok(app.root.all().some(e => e.textContent.includes("先带羽毛")));
  } finally { app.restore(); Object.assign(original, saved); }
});

test('clear removes earlier script notices and pause waits before later steps', async () => {
  const original=trialScripts[0], saved={steps:original.steps,lines:original.lines,start:original.start,floor:original.floor};
  Object.assign(original,{steps:[{kind:'assaPrint',text:'旧提示'},{kind:'stwClearChat'},{kind:'assaPrint',text:'新提示'},{kind:'pause'},{kind:'end'}],lines:[1,2,3,4,5],start:null,floor:null});
  let clears=0; const app=setup(()=>{clears++;return true;});
  try {
    app.find('试运行').dispatch('click'); app.find(`试运行${original.title}`).dispatch('click');
    await new Promise(resolve=>setImmediate(resolve));
    const notices=app.root.all().find(e=>e.attributes['aria-label']==='脚本提示')!;
    assert.equal(clears,1); assert.equal(notices.textContent,'新提示');
    assert.match(app.root.all().find(e=>e.className==='assistant-tool-message')!.textContent,/暂停/);
    app.find('继续任务').dispatch('click'); await new Promise(resolve=>setImmediate(resolve));
    assert.match(app.root.all().find(e=>e.className==='assistant-tool-message')!.textContent,/脚本执行结束/);
    assert.equal(notices.textContent,'新提示');
  } finally {app.restore();Object.assign(original,saved);}
});
