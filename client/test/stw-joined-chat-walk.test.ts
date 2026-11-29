import assert from "node:assert/strict";
import test from "node:test";
import { scanStwScript } from "../tools/stw-script.ts";

test("recover nearby route waypoint joined to a colored STW chat line", () => {
  const source = ["地图 4030", "坐标 40 19", "对话 此脚本是由〖脚指头〗为你制作",
    "对话 石器就是我的家，大家都要爱护她 2坐标 40 24", "坐标 41 28", "结束"];
  const result = scanStwScript(source.join("\n"));
  assert.ok(result.candidate, JSON.stringify(result.lines));
  assert.deepEqual(result.candidate.steps.slice(3, 5), [
    {kind: "say", text: "石器就是我的家，大家都要爱护她", color: 2},
    {kind: "walk", x: 40, y: 24, timeout: 180000},
  ]);
  assert.deepEqual(result.candidate.lines.slice(3, 5), [4, 4]);

  const second = scanStwScript(["地图 5000", "坐标 48 30", "坐标 46 27",
    "对话 去打鼻涕鬼罗 6坐标 45 22", "坐标 46 19", "结束"].join("\n"));
  assert.ok(second.candidate, JSON.stringify(second.lines));
  assert.deepEqual(second.candidate.steps.slice(3, 5), [
    {kind: "say", text: "去打鼻涕鬼罗", color: 6},
    {kind: "walk", x: 45, y: 22, timeout: 180000},
  ]);
  assert.deepEqual(second.candidate.lines.slice(3, 5), [4, 4]);
});

test("reject ambiguous joined chat waypoints and unrelated contexts", () => {
  for (const lines of [
    ["坐标 72 76", "对话 原来的练级地 4坐标 165 629", "坐标 81 81"],
    ["坐标 40 19", "对话 hello 2坐标 40 24", "坐标 90 90"],
    ["坐标 40 19", "标记 起点", "对话 hello 2坐标 40 24", "坐标 41 28"],
    ["坐标 40 19", "对话 hello 12坐标 40 24", "坐标 41 28"],
    ["坐标 40 19", "对话 /gm 2坐标 40 24", "坐标 41 28"],
    ["坐标 40 19", "对话 hello 2坐标 40 24\u200b", "坐标 41 28"],
    ["坐标 40 19", "对话 hello 2坐标 40 24", "错误跳转 x", "坐标 41 28"],
  ]) {
    const result = scanStwScript([...lines, "结束"].join("\n"));
    assert.equal(result.candidate, undefined, lines.join(" | "));
    assert.equal(result.lines.find(line => line.source.includes("坐标 40 24") || line.source.includes("坐标 165 629"))?.status, "blocked");
  }
});
