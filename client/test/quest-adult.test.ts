import assert from "node:assert/strict";
import test from "node:test";
import * as panel from "../src/quest-panel.ts";
import type { AdultQuestState } from "../src/quest-adult.ts";

const initial: AdultQuestState = {floor: 10202, level: 30, items: [], quests: []};
const bag = (n: number) => Array.from({length: n}, (_, i) => ({slot: 9 + i, id: 100}));

test("adult ceremony is available from the tunnel gate with fifteen free bag slots", async () => {
  const {adultQuestScript} = await import("../src/quest-adult.ts");
  assert.match(adultQuestScript({...initial, items: [...bag(30), {slot: 0, id: 999}]}, 30, 13), /waitmap\(10204\)/);
  assert.throws(() => adultQuestScript({...initial, items: bag(31)}, 30, 13), /15/);
  assert.throws(() => adultQuestScript({...initial, level: 29}, 30, 13), /30/);
  assert.throws(() => adultQuestScript({...initial, floor: 1000}, 30, 13), /海底/);
});

test("resumed ceremonies turn in carried jade without requesting the same task twice", async () => {
  const {adultQuestScript} = await import("../src/quest-adult.ts");
  const {parseQuestScript} = await import("../src/quest-script.ts");
  const state = {...initial, floor: 10204, quests: [{id: 4, state: "进行中"}]};
  const jade = Array.from({length: 15}, (_, i) => ({id: 2417, slot: 39 + i}));
  const npcs = (items: AdultQuestState["items"]) => parseQuestScript(adultQuestScript({...state, items}, 188, 14)).filter(step => step.kind === "dir").map(step => [step.x, step.y]);
  assert.deepEqual(npcs([...bag(30), ...jade]), [[14, 6]]);
  assert.deepEqual(npcs(bag(30)), [[188, 13], [14, 6]]);
  assert.throws(() => npcs(jade.slice(1)), /仪玉/);
});

test("ceremony completion needs event 4, the helmet, and all fifteen jade surrendered", async () => {
  const {adultQuestComplete} = await import("../src/quest-adult.ts");
  const done = {...initial, quests: [{id: 4, state: "已完成"}], items: [{slot: 9, id: 2418}]};
  assert.ok(adultQuestComplete(done));
  assert.equal(adultQuestComplete({...done, quests: [{id: 4, state: "进行中"}]}), false);
  assert.equal(adultQuestComplete({...done, items: []}), false);
  assert.equal(adultQuestComplete({...done, items: [...done.items, {slot: 10, id: 2417}]}), false);
});

test("records panel offers the adult ceremony alongside the existing friendship quest", () => {
  const labels: string[] = [];
  const doc = {createElement: (type: string) => ({ set textContent(text: string) { if (type === "button") labels.push(text); },
    setAttribute() {}, addEventListener() {}, append() {} })};
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {value: doc, configurable: true});
  try {
    panel.mountQuestPanel({prepend() {}} as unknown as HTMLElement, {} as panel.QuestPanelHost);
    assert.ok(labels.some(label => label.includes("成人仪式")));
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else Reflect.deleteProperty(globalThis, "document");
  }
});

test("adult task rejects parties and stops immediately if a party forms during route planning", async () => {
  class Element {
    textContent = ""; disabled = false; children: Element[] = []; listeners: Record<string, () => void> = {};
    className = ""; type = ""; rows = 0; spellcheck = false; value = "";
    setAttribute() {} append(...children: Element[]) { this.children.push(...children); }
    prepend(child: Element) { this.children.unshift(child); }
    addEventListener(event: string, fn: () => void) { this.listeners[event] = fn; }
    click() { this.listeners.click(); }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {value: {createElement: () => new Element()}, configurable: true});
  let grouped = true, routes = 0, stopped = 0, walking = false, resolveRoute = false;
  const pos = {floor:10202,x:29,y:13,moving:false,fighting:false,corrected:0,dialog:null};
  const port = {view:()=>({...pos,moving:walking}),walk:()=>{walking=true; return "started" as const;},interact:()=>null,reply:()=>false,stop:()=>{walking=false; stopped++;}};
  const parent = new Element();
  const host = {
    open:()=>port, adultState:()=>initial, inParty:()=>grouped,
    route: (_quest: unknown, _port: unknown, signal: AbortSignal) => { routes++; if (resolveRoute) return Promise.resolve({ok:true,origin:{floor:10202,x:29,y:13},candidate:0,segments:[{kind:"walk",from:{floor:10202,x:29,y:13},enter:{floor:10202,x:30,y:13},to:{floor:10202,x:30,y:13}}]}); return new Promise<never>((_resolve,reject)=>signal.addEventListener("abort",()=>reject(signal.reason),{once:true})); },
    verifyAdult:async()=>false,verifyFriendship:async()=>false,
  };
  try {
    const mounted = panel.mountQuestPanel(parent as unknown as HTMLElement, host as unknown as panel.QuestPanelHost);
    const root = parent.children[0];
    const descendants = (element: Element): Element[] => [element, ...element.children.flatMap(descendants)];
    const adult = descendants(root).find(e=>e.textContent === "运行成人仪式")!;
    const status = root.children.find(e=>e.className === "assistant-tool-message")!;
    adult.click();
    await new Promise(resolve=>setTimeout(resolve,0));
    assert.match(status.textContent,/单人|队伍/);
    assert.equal(routes,0);
    grouped=false; adult.click();
    await new Promise(resolve=>setTimeout(resolve,0));
    assert.equal(routes,1);
    grouped=true; mounted.partyChanged();
    await new Promise(resolve=>setTimeout(resolve,0));
    assert.match(status.textContent,/单人|队伍/);
    assert.equal(stopped,1);
    grouped=false; resolveRoute=true; adult.click();
    await new Promise(resolve=>setTimeout(resolve,0));
    assert.equal(walking,true, "route must have started walking");
    grouped=true; mounted.partyChanged();
    assert.equal(walking,false, "joining a party must stop an active walk immediately");
    await new Promise(resolve=>setTimeout(resolve,0));
    assert.match(status.textContent,/单人|队伍/);
    resolveRoute=false;
    const friendship = descendants(root).find(e=>e.textContent === "运行友谊任务")!;
    friendship.click();
    await new Promise(resolve=>setTimeout(resolve,0));
    mounted.partyChanged();
    const stop = root.children.find(e=>e.textContent === "停止任务")!;
    assert.equal(stop.disabled,false,"grouped friendship is not cancelled");
    stop.click();
    await new Promise(resolve=>setTimeout(resolve,0));
    assert.match(status.textContent,/手动停止/);
  } finally {
    if (previous) Object.defineProperty(globalThis,"document",previous); else Reflect.deleteProperty(globalThis,"document");
  }
});

test("preset entry point uses the existing runner and respects its busy and stop state", async () => {
  class Element {
    textContent = ""; disabled = false; children: Element[] = []; listeners: Record<string, () => void> = {};
    className = ""; type = ""; rows = 0; spellcheck = false; value = "";
    setAttribute() {} append(...children: Element[]) { this.children.push(...children); }
    prepend(child: Element) { this.children.unshift(child); }
    addEventListener(event: string, fn: () => void) { this.listeners[event] = fn; }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {value: {createElement: () => new Element()}, configurable: true});
  const calls: string[] = [];
  const host = {
    open: () => ({view: () => ({floor:1006,x:15,y:22,moving:false,fighting:false,corrected:0,dialog:null}), stop() {}}),
    adultState: () => initial, inParty: () => false,
    route: (quest: string, _port: unknown, signal: AbortSignal) => {
      calls.push(quest);
      return new Promise<never>((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), {once: true}));
    },
    verifyAdult: async () => false, verifyFriendship: async () => false,
  };
  try {
    const parent = new Element();
    const mounted = panel.mountQuestPanel(parent as unknown as HTMLElement, host as unknown as panel.QuestPanelHost);
    mounted.startPreset("friendship");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, ["friendship"]);
    assert.match(parent.children[0].children.find(e => e.className === "assistant-tool-message")!.textContent, /规划/);
    mounted.startPreset("adult");
    assert.deepEqual(calls, ["friendship"]);
    mounted.cancel("测试停止");
    await new Promise(resolve => setImmediate(resolve));
    assert.match(parent.children[0].children.find(e => e.className === "assistant-tool-message")!.textContent, /测试停止/);
    mounted.startPreset("adult");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, ["friendship", "adult"]);
    mounted.cancel("测试停止");
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous); else Reflect.deleteProperty(globalThis, "document");
  }
});
