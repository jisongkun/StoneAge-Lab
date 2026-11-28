import assert from "node:assert/strict";
import test from "node:test";
import { parseQuestScript } from "../src/quest-script.ts";
import { yamQuest, yamQuestComplete, yamQuestScript } from "../src/quest-yam.ts";

const fresh = () => ({ floor: 1400, level: 1, items: [], quests: [] });
test("a fresh character gets a bounded round trip with each delivery and final reward interaction", () => {
  const steps = parseQuestScript(yamQuestScript(fresh()));
  assert.ok(steps.length < 128);
  assert.deepEqual(steps.filter(s => s.kind === "waitmap").map(s => s.floor), [1400, 100, 1300, 100, 1400]);
  assert.deepEqual(steps.filter(s => s.kind === "dir").map(s => [s.x, s.y]), [[69, 89], [18, 42], [18, 42], [69, 89]]);
  assert.deepEqual([yamQuest.id, yamQuest.reward, yamQuest.startFloor, yamQuest.startX, yamQuest.startY], [5, 2448, 1400, 70, 90]);
});

test("existing intermediate, completed or ambiguous items are rejected before issuing actions", () => {
  for (const state of [
    { ...fresh(), floor: 1300 }, { ...fresh(), level: 0 },
    { ...fresh(), items: [{ id: 2416, slot: 9 }] }, { ...fresh(), items: [{ id: 2423, slot: 9 }] },
    { ...fresh(), items: [{ id: 2448, slot: 9 }] },
    { ...fresh(), quests: [{ id: 3, state: "进行中" }] }, { ...fresh(), quests: [{ id: 5, state: "已完成" }] },
    { ...fresh(), items: Array.from({length: 45}, (_, i) => ({ id: 100, slot: 9 + i })) },
  ]) assert.throws(() => yamQuestScript(state));
});

test("completion requires the server event and reward, not a finished script or preexisting item", () => {
  assert.equal(yamQuestComplete(fresh()), false);
  assert.equal(yamQuestComplete({ ...fresh(), quests: [{ id: 5, state: "已完成" }] }), false);
  assert.equal(yamQuestComplete({ ...fresh(), items: [{ id: 2448, slot: 9 }] }), false);
  const completed = { ...fresh(), items: [{ id: 2448, slot: 9 }], quests: [{ id: 3, state: "已完成" }, { id: 5, state: "已完成" }] };
  assert.equal(yamQuestComplete({ ...completed, quests: completed.quests.slice(1) }), false);
  assert.equal(yamQuestComplete({ ...completed, items: [...completed.items, { id: 2423, slot: 10 }] }), false);
  assert.equal(yamQuestComplete(completed), true);
});

test("resumes a carried quest axe or letter without claiming an earlier item again", () => {
  const axe = {...fresh(),items:[{id:2416,slot:9}],quests:[{id:3,state:"进行中"}]};
  const letter = {...fresh(),items:[{id:2423,slot:9}],quests:[{id:3,state:"已完成"},{id:5,state:"进行中"}]};
  const targets = (state: typeof axe) => parseQuestScript(yamQuestScript(state)).filter(s=>s.kind === "dir").map(s=>[s.x,s.y]);
  assert.deepEqual(targets(axe),[[18,42],[18,42],[69,89]]);
  assert.deepEqual(targets(letter),[[69,89]]);
  assert.throws(()=>yamQuestScript({...axe,quests:[]}));
  assert.throws(()=>yamQuestScript({...letter,quests:[{id:5,state:"进行中"}]}));
  assert.throws(()=>yamQuestScript({...axe,items:[...axe.items,{id:2423,slot:10}]}));
  assert.throws(()=>yamQuestScript({...axe,items:[...axe.items,{id:2416,slot:0}]}));
  assert.throws(()=>yamQuestScript({...letter,items:[...letter.items,{id:2416,slot:0}]}));
});
