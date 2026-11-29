import assert from "node:assert/strict";
import test from "node:test";
import { mountQuestPanel, type QuestPanelHost } from "../src/quest-panel.ts";

class Element {
  textContent = ""; className = ""; type = ""; disabled = false; children: Element[] = [];
  listeners: Record<string, () => void> = {};
  tag: string;
  constructor(tag: string) { this.tag = tag; }
  setAttribute() {}
  append(...children: Element[]) { this.children.push(...children); }
  prepend(child: Element) { this.children.unshift(child); }
  addEventListener(event: string, fn: () => void) { this.listeners[event] = fn; }
  click() { if (!this.disabled) this.listeners.click?.(); }
  all(): Element[] { return [this, ...this.children.flatMap(child => child.all())]; }
}

test("verified task cards start the shared runner, show progress, and stop without exposing file import", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { value: { createElement: (tag: string) => new Element(tag) }, configurable: true });
  const calls: string[] = [];
  const host = {
    open: () => ({ view: () => ({floor:1006,x:15,y:22,moving:false,fighting:false,corrected:0,dialog:null}), stop() {} }),
    adultState: () => ({floor:10202,level:30,items:[],quests:[]}), inParty: () => false,
    route: (quest: string, _port: unknown, signal: AbortSignal) => {
      calls.push(quest);
      return new Promise<never>((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), {once:true}));
    },
    verifyAdult: async () => false, verifyFriendship: async () => false, verifyYam: async () => false,
    verifyHerb: async () => false,
  };
  try {
    const root = new Element("root");
    const mounted = mountQuestPanel(root as unknown as HTMLElement, host as unknown as QuestPanelHost);
    const all = () => root.all();
    const cards = all().filter(element => element.className === "assistant-quest-card");
    assert.equal(cards.length, 4);
    assert.match(cards[0].all().map(element => element.textContent).join(" "), /友谊.*贝壳/);
    assert.match(cards[1].all().map(element => element.textContent).join(" "), /成人仪式.*30.*15.*仪之兜/);
    assert.match(cards[2].all().map(element => element.textContent).join(" "), /亚姆亚姆的斧头.*卡坦村/);
    assert.match(cards[3].all().map(element => element.textContent).join(" "), /塔姆塔姆.*老爷爷的护身符/);
    assert.ok(all().some(element => element.tag === "input" && element.type === "search"));
    assert.ok(!all().some(element => element.tag === "textarea" || element.type === "file"));
    const start = all().find(element => element.textContent === "运行友谊任务")!;
    const adult = all().find(element => element.textContent === "运行成人仪式")!;
    const stop = all().find(element => element.textContent === "停止任务")!;
    const status = all().find(element => element.className === "assistant-tool-message")!;
    start.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, ["friendship"]);
    assert.match(status.textContent, /规划/);
    assert.equal(adult.disabled, true);
    mounted.startPreset("adult");
    assert.deepEqual(calls, ["friendship"]);
    stop.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(status.textContent, /手动停止/);
    assert.equal(adult.disabled, false);
    adult.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, ["friendship", "adult"]);
    mounted.cancel("测试停止");
    await new Promise(resolve => setImmediate(resolve));
    const yam = all().find(element => element.textContent === "运行亚姆亚姆的斧头")!;
    yam.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, ["friendship", "adult", "yam"]);
    mounted.cancel("测试停止");
    await new Promise(resolve => setImmediate(resolve));
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous); else Reflect.deleteProperty(globalThis, "document");
  }
});

test("a battle during entrance travel pauses the launcher and replans after it ends", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {value:{createElement:(tag:string)=>new Element(tag)},configurable:true});
  let fighting = false, position = 0, calls = 0, moves = 0;
  let quests: {id:number,state:string}[] = [];
  const port = {
    view: () => ({floor:1006,x:position,y:22,moving:false,fighting,corrected:0,dialog:null}),
    walk: () => { moves++; fighting = true; position = 1; return "started" as const; },
    interact: () => null, reply: () => false, stop() {},
  };
  const host = {
    open: () => port, adultState: () => ({floor:1400,level:1,items:[],quests}), inParty: () => false,
    route: (_quest: string, _port: unknown, signal: AbortSignal) => {
      calls++;
      if (calls > 1) return new Promise<never>((_resolve,reject) => signal.addEventListener("abort",()=>reject(signal.reason),{once:true}));
      const from={floor:1006,x:0,y:22}, to={floor:1006,x:1,y:22};
      return Promise.resolve({ok:true,candidate:0,origin:from,segments:[{kind:"walk",from,enter:to,to}]});
    },
    verifyAdult: async()=>false, verifyFriendship:async()=>false, verifyYam:async()=>false,
  };
  try {
    const root=new Element("root");
    const mounted=mountQuestPanel(root as unknown as HTMLElement,host as unknown as QuestPanelHost);
    mounted.startPreset("friendship");
    await new Promise(resolve=>setTimeout(resolve,120));
    assert.equal(moves,1);
    assert.equal(calls,1);
    assert.match(root.all().find(e=>e.className === "assistant-tool-message")!.textContent,/战斗/);
    fighting=false;
    await new Promise(resolve=>setTimeout(resolve,120));
    assert.equal(calls,2);
    mounted.cancel("测试停止");
    await new Promise(resolve=>setImmediate(resolve));
    fighting=false; position=0; calls=0; moves=0;
    mounted.startPreset("friendship");
    await new Promise(resolve=>setTimeout(resolve,120));
    quests=[{id:2,state:"进行中"}];
    fighting=false;
    await new Promise(resolve=>setTimeout(resolve,120));
    assert.equal(calls,1,"changed quest phase must prevent another route request");
    assert.match(root.all().find(e=>e.className === "assistant-tool-message")!.textContent,/任务.*进度|已接取/);
  } finally { if (previous) Object.defineProperty(globalThis,"document",previous); else Reflect.deleteProperty(globalThis,"document"); }
});

test("joining a party during bandit route planning cancels before NPC interaction", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {value:{createElement:(tag:string)=>new Element(tag)},configurable:true});
  let inParty = false, interactions = 0, stops = 0;
  let routeSignal: AbortSignal | undefined;
  const port = {
    view: () => ({floor:1112,x:15,y:14,moving:false,fighting:false,corrected:0,dialog:null,
      inventory:{t:"Inventory",gold:0,items:[]}}),
    walk: () => "blocked" as const, interact: () => { interactions++; return null; }, reply: () => false,
    stop: () => { stops++; },
  };
  const host = {
    open: () => port, adultState: () => ({floor:1112,level:16,items:[],quests:[]}), inParty: () => inParty,
    beginQuestBattles: () => ({latest:()=>null, target:()=>{}, fight:async()=>{}, stop:()=>{}}),
    route: (quest: string, _port: unknown, signal: AbortSignal) => {
      assert.equal(quest, "bandit-sadon");
      routeSignal = signal;
      return new Promise<never>((_resolve,reject) => signal.addEventListener("abort",()=>reject(signal.reason),{once:true}));
    },
  };
  try {
    const root = new Element("root");
    const mounted = mountQuestPanel(root as unknown as HTMLElement, host as unknown as QuestPanelHost);
    mounted.startPreset("bandit");
    await new Promise(resolve=>setImmediate(resolve));
    assert.ok(routeSignal && !routeSignal.aborted);
    inParty = true;
    mounted.partyChanged();
    assert.equal(routeSignal.aborted, true);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(interactions, 0);
    assert.ok(stops > 0);
    assert.match(root.all().find(e=>e.className === "assistant-tool-message")!.textContent,/需要单人.*已停止/);
  } finally { if (previous) Object.defineProperty(globalThis,"document",previous); else Reflect.deleteProperty(globalThis,"document"); }
});

test("auto-escape presets require solo play before and during the route", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {value:{createElement:(tag:string)=>new Element(tag)},configurable:true});
  let grouped = true, stops = 0;
  let routeSignal: AbortSignal | undefined;
  const host = {
    open: () => ({
      view: () => ({floor:500,x:269,y:370,moving:false,fighting:false,corrected:0,dialog:null}),
      stop() { stops++; },
    }),
    adultState: () => ({floor:500,level:16,items:[],quests:[]}),
    inParty: () => grouped,
    route: (_quest: string, _port: unknown, signal: AbortSignal) => {
      routeSignal = signal;
      return new Promise<never>((_resolve,reject) => signal.addEventListener("abort",()=>reject(signal.reason),{once:true}));
    },
  };
  try {
    const root = new Element("root");
    const mounted = mountQuestPanel(root as unknown as HTMLElement, host as unknown as QuestPanelHost);
    const status = root.all().find(e=>e.className === "assistant-tool-message")!;
    mounted.startPreset("black-boar-material");
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(routeSignal, undefined);
    assert.match(status.textContent, /请先离开队伍/);

    grouped = false;
    mounted.startPreset("earth-manor");
    await new Promise(resolve=>setImmediate(resolve));
    assert.ok(routeSignal);
    grouped = true;
    mounted.partyChanged();
    assert.equal(routeSignal!.aborted, true);
    await new Promise(resolve=>setImmediate(resolve));
    assert.ok(stops > 0);
    assert.match(status.textContent, /加入队伍后任务已停止/);
  } finally { if (previous) Object.defineProperty(globalThis,"document",previous); else Reflect.deleteProperty(globalThis,"document"); }
});
