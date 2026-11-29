import test from "node:test";
import assert from "node:assert/strict";
import { scanStwScript } from "../tools/stw-script.ts";

test("full-line semicolon comments retain their physical lines and leave inline semicolons intact", () => {
  const result = scanStwScript("  ;坐标 9 9\r\n\t；停用动作\r\n信息 你好;世界\r\n结束");
  assert.deepEqual(result.lines.map(line => [line.line, line.status, line.source]), [
    [1, "ignored", "  ;坐标 9 9"], [2, "ignored", "\t；停用动作"],
    [3, "supported", "信息 你好;世界"], [4, "supported", "结束"],
  ]);
  assert.deepEqual(result.candidate?.steps, [{kind:"stwNotice", text:"你好;世界"}, {kind:"end"}]);
  assert.deepEqual(result.candidate?.lines, [3, 4]);
  const blocked = scanStwScript(";注释\n\n左按 1 2");
  assert.equal(blocked.lines[2].line, 3);
  assert.equal(blocked.lines[2].status, "blocked");
});

test("comments are blank-like when combining a map transition", () => {
  const result = scanStwScript("地图 7203\n坐标 16 37\n;中间说明\n切换地图 16 37\n ；下一地图\n地图 7200\n结束");
  assert.deepEqual(result.candidate?.steps.map(step => step.kind), ["waitmap", "walk", "waitmap", "end"]);
  assert.deepEqual(result.candidate?.lines, [1, 2, 6, 7]);
  assert.ok(scanStwScript("切换地图 16 37\n;下一地图\n地图 7200\n结束").candidate);
});

test("comments are blank-like around conditional branches without hiding a second branch", () => {
  const result = scanStwScript("人物状态 石币,<,100\n;条件说明\n正确跳转 存\n结束\n标记 存\n结束");
  assert.deepEqual(result.candidate?.lines, [3, 4, 5, 6]);
  assert.equal(result.candidate?.steps[0].kind, "ifstone");
  const ambiguous = scanStwScript("人物状态 石币,<,100\n正确跳转 存\n；说明\n错误跳转 存\n标记 存\n结束");
  assert.equal(ambiguous.candidate, undefined);
});
