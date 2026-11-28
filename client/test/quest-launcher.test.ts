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
  };
  try {
    const root = new Element("root");
    const mounted = mountQuestPanel(root as unknown as HTMLElement, host as unknown as QuestPanelHost);
    const all = () => root.all();
    const cards = all().filter(element => element.className === "assistant-quest-card");
    assert.equal(cards.length, 3);
    assert.match(cards[0].all().map(element => element.textContent).join(" "), /友谊.*贝壳/);
    assert.match(cards[1].all().map(element => element.textContent).join(" "), /成人仪式.*30.*15.*仪之兜/);
    assert.match(cards[2].all().map(element => element.textContent).join(" "), /亚姆亚姆的斧头.*卡坦村/);
    assert.ok(!all().some(element => ["textarea", "input"].includes(element.tag)));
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
