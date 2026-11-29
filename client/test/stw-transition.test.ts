import assert from "node:assert/strict";
import test from "node:test";
import { scanStwScript } from "../tools/stw-script.ts";
import { indexStwWarps } from "../tools/stw-warp-index.ts";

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

const implicitWarp = {Floor:100,X:191,Y:365,ToFloor:10001,ToX:40,ToY:3,Free:""};
const implicitRoute = "地图 100\n对话 入洞后继续\n暂停\n坐标 189 366\n切换地图 191 365\n延迟 500\n坐标 39 6\n结束";

test("an omitted map is recovered from one native warp and the adjacent waypoints", () => {
  const {candidate} = scanStwScript(implicitRoute, indexStwWarps([implicitWarp, implicitWarp]));
  assert.ok(candidate);
  assert.deepEqual(candidate.lines, [1,2,3,4,5,5,5,6,7,8]);
  assert.deepEqual(candidate.steps.slice(4,7), [
    {kind:"waitmap",floor:100,timeout:180000},
    {kind:"walk",x:191,y:365,timeout:180000},
    {kind:"waitmap",floor:10001,timeout:180000},
  ]);
});

test("implicit transitions require a nearby landing, straight route and unconditional native warp", () => {
  for (const input of [[], [{...implicitWarp, Free:"LV>0"}], [implicitWarp,{...implicitWarp,ToX:41}], [{...implicitWarp,ToX:400}]]) {
    assert.equal(scanStwScript(implicitRoute,indexStwWarps(input)).candidate, undefined);
  }
  const warps = indexStwWarps([implicitWarp]);
  for (const source of [implicitRoute.replace("地图 100\n", ""), implicitRoute.replace("暂停", "标记 出发"),
    implicitRoute.replace("坐标 189 366", "坐标 191 365"), implicitRoute.replace("延迟 500", "错误跳转 出发")]) {
    assert.equal(scanStwScript(source,warps).candidate, undefined, source);
  }
});
