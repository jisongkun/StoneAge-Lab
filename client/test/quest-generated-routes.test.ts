import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { runnableTasks } from "../src/quest-panel.ts";
import { parseQuestProgram } from "../src/quest-script.ts";
import { generatedTravelRoutes } from "../src/quest-generated-travel.ts";

test("new destinations are offered as travel routes", () => {
  for (const id of ["jaja-manor", "water-manor", "wind-copper", "earth-thunder", "earth-manor", "black-boar-material"]) {
    assert.ok(runnableTasks.some(task => task.id === id), `missing ${id}`);
  }
});

test("generated routes retain source movement, delays, and exact checkpoints", () => {
  const sources = JSON.parse(readFileSync("client/tools/stw-travel-sources.json", "utf8"));
  execFileSync(process.execPath, ["client/tools/generate-stw-travel.cjs", "--check"]);
  for (const source of sources) {
    const route = generatedTravelRoutes[source.id as keyof typeof generatedTravelRoutes];
    assert.ok(route);
    const retained = source.candidate.steps.filter((step: {kind: string}) => ["waitmap", "walk", "delay", "pause", "stwAutoEscape", "end"].includes(step.kind));
    const sourceSteps = retained.filter((step: any, index: number) => step.kind !== "waitmap" || retained[index - 1]?.kind !== "waitmap" || retained[index - 1].floor !== step.floor);
    const firstWalk = source.candidate.steps.find((step: any) => step.kind === "walk");
    const start = {floor:source.candidate.steps[0].floor,x:firstWalk.x,y:firstWalk.y};
    const variant = route.candidates.find(candidate => JSON.stringify(candidate.start) === JSON.stringify(start));
    assert.ok(variant, `${source.id} ${source.reportId} source start missing`);
    const full = parseQuestProgram(variant.script, {archiveTravel:true}).steps;
    assert.deepEqual(full, sourceSteps, source.id);
    const last = route.candidates.at(-1)!;
    assert.deepEqual(last.start, route.end);
    for (const candidate of route.candidates) {
      const steps = parseQuestProgram(candidate.script, {archiveTravel:true}).steps;
      assert.equal(steps[0].kind, "waitmap");
      if (steps[0].kind === "waitmap") assert.equal(steps[0].floor, candidate.start.floor);
      const lastWalk = steps.findLast(step => step.kind === "walk");
      assert.ok(lastWalk && lastWalk.kind === "walk");
      assert.deepEqual({x:lastWalk.x,y:lastWalk.y},{x:route.end.x,y:route.end.y});
    }
  }
});

test("verified source variants share one destination without duplicate checkpoints", () => {
  for (const [id, reports, destination] of [
    ["forest-summit", ["stw-002", "stw-003"], {floor:20105,x:25,y:35}],
    ["fire-manor", ["stw-004", "stw-005"], {floor:8030,x:50,y:25}],
  ] as const) {
    const route = (generatedTravelRoutes as any)[id];
    assert.ok(route, `missing ${id}`);
    assert.deepEqual(route.sources.map((source: any) => source.reportId), reports);
    assert.deepEqual(route.end, destination);
    assert.equal(new Set(route.candidates.map((candidate: any) => JSON.stringify(candidate.start))).size, route.candidates.length);
    assert.ok(route.candidates.some((candidate: any) => candidate.sourceReportIds?.length === 2));
  }
});


test("conflicting source tails or destinations are rejected before merging", () => {
  const {mergeRoutes} = createRequire(import.meta.url)("../tools/generate-stw-travel.cjs");
  const start = {floor:1,x:2,y:3};
  const one = {id:"a",reportId:"first",path:"first",sha256:"a",end:{floor:2,x:3,y:4},candidates:[{start,script:"A"}]};
  const two = {...one,reportId:"second",candidates:[{start,script:"B"}]};
  assert.throws(() => mergeRoutes([one,two]), /Conflicting route tails/);
  assert.throws(() => mergeRoutes([one,{...two,end:{floor:2,x:3,y:5}}]), /Different destinations/);
});

test("Eden manor route retains its optional exchange pause", () => {
  const route = (generatedTravelRoutes as any)["eden-manor"];
  assert.ok(route);
  const steps = parseQuestProgram(route.candidates[0].script, {archiveTravel:true}).steps;
  const pause = steps.findIndex(step => step.kind === "pause");
  assert.ok(pause > 0);
  assert.deepEqual(steps[pause-1], {kind:"walk",x:56,y:43,timeout:180000});
  assert.deepEqual(steps[pause+1], {kind:"walk",x:56,y:36,timeout:180000});
  assert.deepEqual(route.end, {floor:5030,x:57,y:30});
});

test("automatic escape is restored for a later checkpoint and absent at the destination", () => {
  const route = generatedTravelRoutes["earth-manor"];
  const continued = parseQuestProgram(route.candidates[1].script).steps;
  assert.deepEqual(continued[1], {kind:"stwAutoEscape",enabled:true});
  assert.ok(!parseQuestProgram(route.candidates.at(-1)!.script).steps.some(step => step.kind === "stwAutoEscape"));
  assert.deepEqual(parseQuestProgram(generatedTravelRoutes["black-boar-material"].candidates[0].script).steps[1], {kind:"stwAutoEscape",enabled:true});
});
