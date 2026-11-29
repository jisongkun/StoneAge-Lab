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
  for (const line of ["set 自动捉宠", "set 自动捉宠,2", "set 自动捉宠,-1", "set 自动捉宠,01", "set 自动捉宠,1,0", "set 自动捉宠,$x", "set 捉宠名称,蓝龟", "set 自動捉寵,1"]) {
    assert.throws(() => parseQuestProgram(line, {archiveAssa: true}), /第 1 行/, line);
  }
  assert.throws(() => parseQuestProgram("set 自动捉宠,1"), /第 1 行/);
});
