import assert from "node:assert/strict";
import test from "node:test";
import { decodeAssaText, scanAssaScript } from "../src/quest-assa.ts";

test("scans physical lines, case and comma columns without interpreting jumps", () => {
  const result = scanAssaScript("\uFEFF' heading\r\n\r\n  IFITEM ?, =,道具,+3\r\nWAITMAP 10701,5,,-2\r\nlabel 起点\r\ngoto -3\r\nwaitdlg \"甲,乙\",1,5,-5 ' comment\r\n");
  assert.deepEqual(result.instructions.map(({ line, source, command, args }) => ({ line, source, command, args })), [
    { line: 3, source: "  IFITEM ?, =,道具,+3", command: "ifitem", args: ["?", "=", "道具", "+3"] },
    { line: 4, source: "WAITMAP 10701,5,,-2", command: "waitmap", args: ["10701", "5", "", "-2"] },
    { line: 5, source: "label 起点", command: "label", args: ["起点"] },
    { line: 6, source: "goto -3", command: "goto", args: ["-3"] },
    { line: 7, source: "waitdlg \"甲,乙\",1,5,-5 ' comment", command: "waitdlg", args: ["甲,乙", "1", "5", "-5"] },
  ]);
  assert.ok(result.diagnostics.some(d => d.line === 3 && d.code === "ambiguous-semantics"));
  assert.ok(result.diagnostics.some(d => d.line === 6 && d.code === "ambiguous-semantics"));
  assert.equal(result.executableCount, 0);
});

test("reports unknown and malformed lines instead of executing them", () => {
  const result = scanAssaScript("walkpos 1,2\nunknown a\nwaitdlg \"unterminated\nwalkpos(1,2)\nend; goto x");
  assert.deepEqual(result.diagnostics.filter(d => d.code === "unknown-command" || d.code === "malformed-syntax").map(d => [d.line, d.code]), [
    [2, "unknown-command"], [3, "malformed-syntax"], [4, "malformed-syntax"], [5, "malformed-syntax"],
  ]);
  assert.ok(result.diagnostics.some(d => d.line === 1 && d.code === "unsupported-semantics"));
});

test("decodes UTF-8 by default and allows explicit legacy encodings", () => {
  assert.equal(decodeAssaText(new Uint8Array([0xe4, 0xb8, 0xad])), "中");
  assert.equal(decodeAssaText(new Uint8Array([0xd6, 0xd0]), "gb18030"), "中");
  assert.equal(decodeAssaText(new Uint8Array([0xa4, 0xa4]), "big5"), "中");
});

test("scans a long script with original physical line numbers", () => {
  const result = scanAssaScript(("walkpos 1,2\r\n").repeat(10000) + "goto +2");
  assert.equal(result.instructions.length, 10001);
  assert.equal(result.instructions[10000].line, 10001);
  assert.deepEqual(result.instructions[10000].args, ["+2"]);
});

test("keeps single-quoted comma columns and reports missing required operands", () => {
  const result = scanAssaScript("waitdlg '甲,乙',1,5,-5\nwalkpos\nlabel\nend ' done");
  assert.deepEqual(result.instructions[0].args, ["甲,乙", "1", "5", "-5"]);
  assert.deepEqual(result.diagnostics.filter(d => d.code === "malformed-syntax").map(d => d.line), [2, 3]);
  assert.equal(result.instructions.at(-1)?.command, "end");
});

test("reports unrecognized non-ASCII command names as unknown", () => {
  const result = scanAssaScript("清屏\n提示 继续");
  assert.deepEqual(result.instructions.map(i => [i.command, i.args, i.recognized]), [["清屏", [], false], ["提示", ["继续"], false]]);
  assert.deepEqual(result.diagnostics.map(d => d.code), ["unknown-command", "unknown-command"]);
});

test("strict decoding rejects malformed input instead of replacing bytes", () => {
  assert.throws(() => decodeAssaText(new Uint8Array([0xff]), "utf-8", { fatal: true }), TypeError);
  assert.equal(decodeAssaText(new Uint8Array([0xff]), "utf-8"), "�");
});
