import assert from "node:assert/strict";
import test from "node:test";
import { scanStwScript } from "../tools/stw-script.ts";

test("a duplicate transition uses one walk and retains both original source lines", () => {
  const source = "地图 7203\n坐标 16 37\n\n切换地图 16   37\n地图 7200\n结束";
  const { candidate, lines } = scanStwScript(source);

  assert.ok(candidate);
  assert.deepEqual(candidate.lines, [1, 2, 5, 6]);
  assert.deepEqual(candidate.steps.map(step => step.kind), ["waitmap", "walk", "waitmap", "end"]);
  assert.equal(lines[3].status, "supported");
});

test("different waypoints and transitions across labels keep both walks", () => {
  for (const middle of ["切换地图 16 38", "标记 尽头\n切换地图 16 37"]) {
    const { candidate } = scanStwScript(`地图 7203\n坐标 16 37\n${middle}\n地图 7200\n结束`);
    assert.ok(candidate);
    assert.equal(candidate.steps.filter(step => step.kind === "walk").length, 2);
  }
});
