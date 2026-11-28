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
