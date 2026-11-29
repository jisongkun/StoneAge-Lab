import assert from "node:assert/strict";
import test from "node:test";
import { battleCanContinue, gatherQuestItems, shouldSkipGatheringEncounter, type GatheringSpot, type QuestBattleOutcome } from "../src/quest-farm.ts";
import type { QuestPort, QuestView } from "../src/quest-runner.ts";

const spot: GatheringSpot = { tiles: [{floor: 9, x: 10, y: 20}, {floor: 9, x: 10, y: 21}], enemies: [{sprite: 42, name: "鱼"}], label: "钓鱼" };

test("only skips unrelated enemies on the two specified gathering tiles", () => {
  const enemy = {slot: 10, sprite: 42, name: "鱼"};
  assert.equal(shouldSkipGatheringEncounter(spot, 9, 10, 20, [enemy]), false);
  assert.equal(shouldSkipGatheringEncounter(spot, 9, 10, 21, [{...enemy, sprite: 99}]), true);
  assert.equal(shouldSkipGatheringEncounter(spot, 9, 10, 22, [enemy]), false);
  assert.equal(battleCanContinue({result: "escape", skipped: true}), true);
  assert.equal(battleCanContinue({result: "escape", skipped: false}), false);
  assert.equal(battleCanContinue({result: "lose", skipped: true}), false);
});

test("gathers through native steps and stops immediately after an unsuccessful battle", async () => {
  const view = {floor: 9, x: 10, y: 20, moving: false, fighting: false, corrected: 0, dialog: null} as QuestView;
  const moves: number[] = [];
  let outcome: QuestBattleOutcome | null = null;
  const port: QuestPort = {view: () => view, stop() {}, interact: () => null, reply: () => false,
    walk: (x, y, direct) => { assert.equal(x, 10); assert.equal(direct, true); moves.push(y); view.y = y;
      view.fighting = true; setTimeout(() => {outcome = {result: "lose", skipped: false}; view.fighting = false;}, 50); return "started"; }};
  await assert.rejects(gatherQuestItems(spot, port, () => outcome, () => false, new AbortController().signal), /战斗.*停止/);
  assert.deepEqual(moves, [21]);
});

test("does not move if inspection is already complete or the character leaves the spot", async () => {
  const view = {floor: 9, x: 10, y: 20, moving: false, fighting: false, corrected: 0, dialog: null} as QuestView;
  let moves = 0;
  const port: QuestPort = {view: () => view, stop() {}, interact: () => null, reply: () => false, walk: () => {moves++; return "started";}};
  await gatherQuestItems(spot, port, () => null, () => true, new AbortController().signal);
  view.y = 22;
  await assert.rejects(gatherQuestItems(spot, port, () => null, () => true, new AbortController().signal), /离开/);
  assert.equal(moves, 0);
});
