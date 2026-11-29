import assert from "node:assert/strict";
import test from "node:test";
import { parseQuestProgram } from "../src/quest-script.ts";

test("ASSA auto capture preserves both switches and their physical source order", () => {
  const result = parseQuestProgram("' notice\nset 自动捉宠,1\n\nset 自动捉宠,0 ' done\nend", {archiveAssa: true});
  assert.deepEqual(result.steps, [
    {kind: "assaAutoCapture", enabled: true},
    {kind: "assaAutoCapture", enabled: false},
    {kind: "end"},
  ]);
  assert.deepEqual(result.lines, [2, 4, 5]);
});

test("ASSA auto capture rejects other settings, values and extra arguments", () => {
  for (const line of ["set 自动捉宠", "set 自动捉宠,2", "set 自动捉宠,-1", "set 自动捉宠,01", "set 自动捉宠,1,0", "set 自动捉宠,$x", "set 自動捉寵,1"]) {
    assert.throws(() => parseQuestProgram(line, {archiveAssa: true}), /第 1 行/, line);
  }
  assert.throws(() => parseQuestProgram("set 自动捉宠,1"), /第 1 行/);
});

test("ASSA capture selectors preserve the literal pet and exact positive level", () => {
  const result = parseQuestProgram("' sea pet\nset 捉宠等级,1\n\nset 捉宠名称,西斯达\nset 捉宠等级,25\nend", {archiveAssa: true});
  assert.deepEqual(result.steps, [
    {kind: "assaCaptureTarget", level: 1},
    {kind: "assaCaptureTarget", name: "西斯达"},
    {kind: "assaCaptureTarget", level: 25},
    {kind: "end"},
  ]);
  assert.deepEqual(result.lines, [2, 4, 5, 6]);
});

test("ASSA capture selectors reject unsupported wildcards, zero and other input dialects", () => {
  for (const source of ["set 捉宠名称,*", "set 捉宠名称,西斯达,昆伊", "set 捉宠等级,0", "set 捉宠等级,1-3", "set 捉宠等级,9007199254740992"]) {
    assert.throws(() => parseQuestProgram(source,{archiveAssa:true}), /第 1 行/,source);
  }
  assert.throws(() => parseQuestProgram("set 捉宠名称,西斯达"), /第 1 行/);
});
