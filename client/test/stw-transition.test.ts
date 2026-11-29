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

test("a concatenated numeric map and waypoint retains both operations and its source line", () => {
  const source = "地图 1300\n坐标 25 61\n切换地图 23 61\n地图 100坐标 616 194\n坐标 612 195\n结束";
  const {candidate, lines} = scanStwScript(source);
  assert.ok(candidate, JSON.stringify(lines));
  assert.deepEqual(candidate.steps.map(step => step.kind), ["waitmap", "walk", "walk", "waitmap", "walk", "walk", "end"]);
  assert.deepEqual(candidate.lines, [1, 2, 3, 4, 4, 5, 6]);
  assert.deepEqual(candidate.steps[3], scanStwScript("地图 100\n结束").candidate?.steps[0]);
  assert.deepEqual(candidate.steps[4], scanStwScript("坐标 616 194\n结束").candidate?.steps[0]);
});

test("malformed or ambiguous joined map lines remain blocked", () => {
  for (const line of ["地图 100坐标 616", "地图 100坐标 616 194 more", "地图 x坐标 616 194", "地图 100坐标 616 194坐标 1 2"]) {
    assert.equal(scanStwScript(`${line}\n结束`).candidate, undefined, line);
  }
});

test("joined map recovery requires the surrounding route and does not hide a branch", () => {
  for (const source of [
    "地图 100坐标 616 194\n坐标 612 195\n结束",
    "切换地图 23 61\n地图 100坐标 616 194\n结束",
    "切换地图 23 61\n地图 100坐标 616 194\n错误跳转 retry\n标记 retry\n结束",
  ]) assert.equal(scanStwScript(source).candidate, undefined, source);
  const withComments = scanStwScript("切换地图 23 61\n; map\n地图 100坐标 616 194\n；walk\n坐标 612 195\n结束");
  assert.ok(withComments.candidate);
  assert.deepEqual(withComments.candidate.lines, [1, 3, 3, 5, 6]);
});
