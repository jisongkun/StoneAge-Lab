import assert from "node:assert/strict";
import test from "node:test";
import { farmLumber, lumberBattleCanContinue, shouldSkipLumberEncounter, type LumberBattleOutcome } from "../src/quest-lumber-farm.ts";
import type { QuestPort, QuestView } from "../src/quest-runner.ts";

test("lumber farming takes one native step at a time and counts only wood in the bag", async () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ id: 2468, slot: i + 9, pile: 1 }));
  const view = { floor: 200, x: 543, y: 398, moving: false, fighting: false, corrected: 0, dialog: null,
    inventory: { t: "Inventory", items } } as QuestView;
  const moves: number[][] = [];
  let battle: LumberBattleOutcome | null = null;
  const port = {
    view: () => view,
    walk(x: number, y: number, direct?: boolean) {
      assert.equal(direct, true);
      moves.push([x, y]);
      view.x = x;
      if (moves.length === 1 || moves.length === 3) {
        view.fighting = true;
        setTimeout(() => {
          items.push({ id: 2468, slot: items.length + 9, pile: 1 });
          battle = { result: "win", skipped: false };
          view.fighting = false;
        }, 60);
      }
      return "started" as const;
    },
    stop() {}, interact() { return null; }, reply() { return false; },
  } satisfies QuestPort;
  await farmLumber(port, () => battle, () => {}, new AbortController().signal);
  assert.deepEqual(moves, [[544, 398], [543, 398], [544, 398]]);
});

test("lumber skips unrelated enemies only at the two harvesting tiles", () => {
  const tree = { slot: 15, name: "木", sprite: 100468 };
  const unrelated = { slot: 15, name: "其他敌人", sprite: 101000 };
  assert.equal(shouldSkipLumberEncounter(200, 543, 398, [unrelated]), true);
  assert.equal(shouldSkipLumberEncounter(200, 544, 398, [tree, unrelated]), false);
  assert.equal(shouldSkipLumberEncounter(200, 545, 398, [unrelated]), false);
  assert.equal(lumberBattleCanContinue({ result: "escape", skipped: true }), true);
  assert.equal(lumberBattleCanContinue({ result: "escape", skipped: false }), false);
  assert.equal(lumberBattleCanContinue({ result: "lose", skipped: true }), false);
});
