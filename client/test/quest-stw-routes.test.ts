import assert from "node:assert/strict";
import test from "node:test";
import { parseQuestProgram } from "../src/quest-script.ts";
import { jajaTamtamCandidates, samgirLoveTreeCandidates, samgirWhiteWolfCandidates, windManorCandidates, sigEdenCandidates } from "../src/quest-stw-routes.ts";

test("native route checkpoints resume on their declared floor and preserve the destination", () => {
  for (const [candidates, destination] of [
    [jajaTamtamCandidates, { floor: 3100, x: 77, y: 77 }],
    [samgirLoveTreeCandidates, { floor: 100, x: 411, y: 537 }],
    [samgirWhiteWolfCandidates, { floor: 8216, x: 27, y: 23 }],
    [windManorCandidates, { floor: 9030 }],
    [sigEdenCandidates, { floor: 7000, x: 21, y: 65 }],
  ] as const) {
    for (const candidate of candidates) {
      const steps = parseQuestProgram(candidate.script).steps;
      assert.equal(steps[0].kind, "waitmap");
      if (steps[0].kind === "waitmap") assert.equal(steps[0].floor, candidate.start.floor);
      assert.equal(steps.at(-1)?.kind, "end");
      let floor = 0;
      let lastWalk: { x: number; y: number } | undefined;
      for (const step of steps) {
        if (step.kind === "waitmap") { floor = step.floor; lastWalk = undefined; }
        if (step.kind === "walk") lastWalk = step;
      }
      assert.equal(floor, destination.floor);
      if ("x" in destination) assert.deepEqual(lastWalk && { x: lastWalk.x, y: lastWalk.y }, { x: destination.x, y: destination.y });
      else assert.equal(lastWalk, undefined); // Native route ends on the wind manor landing.
    }
  }
});
