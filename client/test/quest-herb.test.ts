import assert from "node:assert/strict";
import test from "node:test";
import { parseQuestScript } from "../src/quest-script.ts";
import { herbQuest, herbQuestComplete, herbQuestScript } from "../src/quest-herb.ts";

const fresh = () => ({ floor: 3110, level: 1, items: [], quests: [] });
test("fresh role can follow the complete round trip and all three NPC interactions", () => {
  const steps = parseQuestScript(herbQuestScript(fresh()));
  assert.ok(steps.length <= 128);
  assert.deepEqual(steps.filter(s => s.kind === "waitmap").map(s => s.floor), [3110,3100,200,20101,20102,20103,20104,20105,20104,20103,20102,20101,200,3100,3110]);
  assert.deepEqual(steps.filter(s => s.kind === "dir").map(s => [s.x,s.y]), [[16,15],[16,20],[16,15]]);
  assert.deepEqual([herbQuest.id,herbQuest.reward,herbQuest.startFloor,herbQuest.startX,herbQuest.startY], [1,2427,3110,15,15]);
});

test("refuses a stale or ambiguous role and a full bag before any commands", () => {
  for (const state of [
    {...fresh(), floor: 1000}, {...fresh(), level: 0},
    {...fresh(), items: [{id: 2401, slot: 9}]}, {...fresh(), items: [{id: 2427, slot: 9}]},
    {...fresh(), quests: [{id: 1, state: "进行中"}]}, {...fresh(), quests: [{id: 1, state: "已完成"}]},
    {...fresh(), items: Array.from({length: 45}, (_, i) => ({id: 100, slot: 9+i}))},
  ]) assert.throws(() => herbQuestScript(state));
});

test("completion needs the server flag and amulet, with the herb consumed", () => {
  const done = {...fresh(), quests: [{id:1,state:"已完成"}], items: [{id:2427,slot:9}]};
  assert.equal(herbQuestComplete(null), false);
  assert.equal(herbQuestComplete(fresh()), false);
  assert.equal(herbQuestComplete({...done, quests: []}), false);
  assert.equal(herbQuestComplete({...done, items: []}), false);
  assert.equal(herbQuestComplete({...done, items: [...done.items,{id:2401,slot:10}]}), false);
  assert.equal(herbQuestComplete(done), true);
});
