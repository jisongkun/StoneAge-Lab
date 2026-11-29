import test from "node:test";
import assert from "node:assert/strict";
import { scanStwScript } from "../tools/stw-script.ts";

const prefix = ["地图 5001", "坐标 24 15", "坐标 25 13", "人物方向 北", "对话 小姐我想买精灵的羽毛 9"];
const clicks = ["对话框", "左按 312 137", "对话框", "左按 165 266", "对话框", "左按 259 250"];
const end = ["坐标 25 15", "结束"];

test("Ford feather dialog and original clicks compile to one verified native purchase", () => {
  for (const sequence of [clicks, ["对话框 ,1", "购买 1,1"]]) {
    const lines = [...prefix, ...sequence, ...end];
    const result = scanStwScript(lines.join("\n"));
    assert.ok(result.candidate, JSON.stringify(result));
    const purchases = result.candidate.steps.filter(step => step.kind === "stwBuy");
    assert.deepEqual(purchases, [{ kind: "stwBuy", floor: 5001, x: 25, y: 13, index: 1, quantity: 1 }]);
    assert.equal(result.candidate.lines[result.candidate.steps.indexOf(purchases[0])], 5);
    assert.ok(!result.candidate.steps.some(step => step.kind === "say"));
  }
});

test("changed anchors, controls and consumed flags remain blocked", () => {
  const base = [...prefix, ...clicks, ...end];
  for (const [index, text] of [[0,"地图 5002"], [2,"坐标 25 14"], [3,"人物方向 南"],
    [4,"对话 买"], [5,"对话框 拒绝"], [6,"左按 312 138"], [8,"左按 166 266"],
    [10,"左按 259 251"], [11,"错误跳转 其他"]] as const) {
    const variant = [...base];
    variant[index] = text;
    assert.ok(!scanStwScript(variant.join("\n")).candidate, text);
  }
  for (const tail of [
    ["坐标 25 15", "错误跳转 其他", "标记 其他", "结束"],
    ["坐标 25 15", "标记 其他", "错误跳转 其他", "结束"],
  ]) {
    const result = scanStwScript([...prefix, ...clicks, ...tail].join("\n"));
    assert.equal(result.lines[5].status, "blocked", tail.join(", "));
  }
});

test("old blank lines and delays keep their physical attribution", () => {
  const lines = [...prefix, "; shop list", "对话框", "延迟 200", "左按 312 137", "对话框",
    "左按 165 266", "对话框", "左按 259 250", "延迟 300", ...end];
  const result = scanStwScript(lines.join("\n"));
  assert.ok(result.candidate);
  const delays = result.candidate.steps.flatMap((step, index) => step.kind === "delay" ? [result.candidate!.lines[index]] : []);
  assert.deepEqual(delays, [8, 14]);
});

test("Ford capture routes preserve the one-feather purchase from the original shop dialogs", () => {
  const variants = [
    ["对话 buy", "对话框 巫", "左按 195 139", "对话框 要", "左按 170 266", "对话框 确定", "左按 265 255"],
    ["对话 买", "对话框 巫", "左按 189 140", "对话框 要", "左按 178 265", "对话框 确定", "左按 245 248"],
  ];
  for (const interaction of variants) {
    const source = ["地图 5001", "坐标 25 15", "坐标 25 13", "人物方向 北", ...interaction, "坐标 25 15", "结束"];
    const candidate = scanStwScript(source.join("\n")).candidate;
    assert.ok(candidate);
    assert.deepEqual(candidate.steps.filter(step => step.kind === "stwBuy"),
      [{kind:"stwBuy", floor:5001, x:25, y:13, index:1, quantity:1}]);
    assert.ok(!candidate.steps.some(step => step.kind === "say"));
  }
});

test("capture shop dialogs require the observed location, full interaction and unconsumed result", () => {
  const base = ["地图 5001", "坐标 25 15", "坐标 25 13", "人物方向 北", "对话 buy", "对话框 巫", "左按 195 139", "对话框 要", "左按 170 266", "对话框 确定", "左按 265 255", "坐标 25 15", "结束"];
  for (const [index, text] of [[0,"地图 5002"],[2,"坐标 25 14"],[3,"人物方向 南"],[4,"对话 买"],[5,"对话框 少"],[6,"左按 195 140"],[8,"左按 170 265"],[10,"左按 265 254"],[11,"坐标 24 15"]] as const) {
    const changed = [...base]; changed[index] = text;
    assert.equal(scanStwScript(changed.join("\n")).candidate, undefined, text);
  }
  const branched = [...base.slice(0,11), "错误跳转 失败", "标记 失败", "结束"];
  assert.equal(scanStwScript(branched.join("\n")).candidate, undefined);
});
