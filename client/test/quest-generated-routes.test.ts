import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { runnableTasks } from "../src/quest-panel.ts";
import { parseQuestProgram } from "../src/quest-script.ts";
import { generatedTravelRoutes } from "../src/quest-generated-travel.ts";

test("new destinations are offered as travel routes", () => {
  for (const id of ["jaja-manor", "water-manor", "wind-copper", "earth-thunder"]) {
    assert.ok(runnableTasks.some(task => task.id === id), `missing ${id}`);
  }
});

test("generated routes retain source movement, delays, and exact checkpoints", () => {
  const sources = JSON.parse(readFileSync("client/tools/stw-travel-sources.json", "utf8"));
  execFileSync(process.execPath, ["client/tools/generate-stw-travel.cjs", "--check"]);
  for (const source of sources) {
    const route = generatedTravelRoutes[source.id as keyof typeof generatedTravelRoutes];
    assert.ok(route);
    const sourceSteps = source.candidate.steps.filter((step: {kind: string}) => ["waitmap", "walk", "delay", "end"].includes(step.kind));
    const full = parseQuestProgram(route.candidates[0].script).steps;
    assert.deepEqual(full, sourceSteps, source.id);
    const last = route.candidates.at(-1)!;
    assert.deepEqual(last.start, route.end);
    for (const candidate of route.candidates) {
      const steps = parseQuestProgram(candidate.script).steps;
      assert.equal(steps[0].kind, "waitmap");
      if (steps[0].kind === "waitmap") assert.equal(steps[0].floor, candidate.start.floor);
      const lastWalk = steps.findLast(step => step.kind === "walk");
      assert.ok(lastWalk && lastWalk.kind === "walk");
      assert.deepEqual({x:lastWalk.x,y:lastWalk.y},{x:route.end.x,y:route.end.y});
    }
  }
});
