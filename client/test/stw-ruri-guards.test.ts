import test from "node:test";
import assert from "node:assert/strict";
import { scanStwScript } from "../tools/stw-script.ts";

const approachNorth = ["地图 200", "坐标 359 672", "人物方向 北", "对话 让开", "延迟 1000", "左按 236 311", "延迟 1000", "地图 21001", "坐标 7 8", "结束"];
const approachWest = ["地图 200", "坐标 360 671", "人物方向 西", "对话 让开", "延迟 500", "左按 235 310", "地图 21001", "坐标 7 8", "结束"];
const inner = ["地图 21003", "坐标 34 11", "延迟 1000", "对话 让开", "延迟 1000", "左按 238 311", "延迟 1000", "切换地图 34 6", "地图 21004", "坐标 29 9", "结束"];
const latra = ["地图 20301", "坐标 200 38", "延迟 1000", "对话 让开", "延迟 1000", "左按 237 312", "延迟 1000", "坐标 205 41", "结束"];

test("Ruri cave guard variants bind the verified native NPC and keep original walking", () => {
  for (const [source, floor, x, y, destination] of [
    [approachNorth,200,359,672,21001], [approachWest,200,360,671,21001], [inner,21003,34,11,21004],
  ] as const) {
    const result = scanStwScript(source.join("\n"));
    assert.ok(result.candidate, JSON.stringify(result.lines.filter(line => line.status === "blocked")));
    const index = result.candidate.steps.findIndex(step => step.kind === "stwWarp");
    assert.deepEqual(result.candidate.steps[index], {kind:"stwWarp", floor, x, y});
    assert.equal(result.candidate.lines[index], source.indexOf("对话 让开") + 1);
    assert.ok(result.candidate.steps.some(step => step.kind === "waitmap" && step.floor === destination));
  }
});

test("Latra guard verifies the native same-floor destination before walking onward", () => {
  const result=scanStwScript(latra.join("\n"));
  assert.ok(result.candidate,JSON.stringify(result.lines.filter(line=>line.status==="blocked")));
  const index=result.candidate.steps.findIndex(step=>step.kind==="stwWarp");
  assert.deepEqual(result.candidate.steps[index],{kind:"stwWarp",floor:20301,x:200,y:38});
  assert.equal(result.candidate.lines[index],4);
  assert.ok(result.candidate.steps.some(step=>step.kind==="walk" && step.x===205 && step.y===41));
  for(const [index,line] of [[0,"地图 20302"],[1,"坐标 200 37"],[3,"对话 你好"],[5,"左按 237 313"],
    [7,"坐标 205 42"],[4,"标记 分支"],[8,"错误跳转 失败"]] as const) {
    const altered=[...latra]; altered[index]=line;
    assert.equal(scanStwScript(altered.join("\n")).lines[5].status,"blocked",line);
  }
});

test("long original approaches retain floor across clear and a verified same-floor battle guard", () => {
  const before=["地图 200","清屏","坐标 479 506","延迟 500","二步 479 506 南","延迟 300","坐标 482 514"];
  const result=scanStwScript([...before,...approachNorth.slice(1)].join("\n"));
  assert.ok(result.candidate,JSON.stringify(result.lines.filter(line=>line.status==="blocked")));
  assert.ok(result.candidate.steps.some(step=>step.kind==="stwGuard" && step.floor===200));
  assert.ok(result.candidate.steps.some(step=>step.kind==="stwWarp" && step.floor===200));
  const latraWithClear=scanStwScript([latra[0],"清屏",...latra.slice(1)].join("\n"));
  assert.ok(latraWithClear.candidate);
  for(const inserted of ["二步 479 506 北","切换地图 1 1","标记 别处"]) {
    const changed=[...before];changed[4]=inserted;
    const blocked=scanStwScript([...changed,...approachNorth.slice(1)].join("\n"));
    const click=blocked.lines.find(line=>line.source==="左按 236 311");
    assert.equal(click?.status,"blocked",inserted);
  }
});

test("Ruri interaction rejects a changed location, direction, click, destination or branch", () => {
  for (const [base, changes] of [
    [approachNorth, [[0,"地图 201"],[1,"坐标 359 673"],[2,"人物方向 南"],[3,"对话 你好"],[5,"左按 237 311"],[7,"地图 21002"],[4,"标记 分支"],[8,"错误跳转 失败"]]],
    [inner, [[0,"地图 21002"],[1,"坐标 34 12"],[3,"对话 你好"],[5,"左按 239 311"],[7,"切换地图 35 6"],[8,"地图 21005"],[4,"标记 分支"],[9,"错误跳转 失败"]]],
  ] as const) {
    for (const [index, text] of changes) {
      const altered = [...base];
      altered[index] = text;
      assert.equal(scanStwScript(altered.join("\n")).lines[5].status,"blocked",text);
    }
  }
});
