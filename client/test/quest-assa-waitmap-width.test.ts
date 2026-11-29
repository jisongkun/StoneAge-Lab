import assert from "node:assert/strict";
import test from "node:test";
import { parseQuestProgram, validateQuestLineSyntax } from "../src/quest-script.ts";
import { scanAssaScript } from "../src/quest-assa.ts";

test("archived waitmap fullwidth delimiters retain timeout branch and physical lines", () => {
  const source = "' entry\nwalkpos 0,23\ndelay 500\nwaitmap 60309，5，-2\nend";
  const program = parseQuestProgram(source, {archiveAssa: true});
  assert.deepEqual(program.lines, [2, 3, 4, 5]);
  assert.deepEqual(program.steps[2], {kind: "waitmap", floor: 60309, timeout: 5000, onTimeout: 0, relative: true});
  assert.doesNotThrow(() => validateQuestLineSyntax("waitmap 60309，5，-2", {archiveAssa: true}));
  assert.equal(scanAssaScript(source).instructions[2].source, "waitmap 60309，5，-2");
});

test("fullwidth repair stays archive-only and does not guess extra or unsigned jump fields", () => {
  for (const line of ["waitmap 60309，5，-2，1", "waitmap 5000，1，2", "waitmap 60309，5，0", "waitmap 60309，5，-0"]) {
    assert.throws(() => validateQuestLineSyntax(line, {archiveAssa: true}), /第 1 行/, line);
  }
  assert.throws(() => validateQuestLineSyntax("waitmap 60309，5，-2"));
  assert.throws(() => parseQuestProgram("walkpos 0,23\n\ndelay 500\nwaitmap 60309，5，-2\nend", {archiveAssa: true}), /相对跳转目标无效或行号含糊/);
});
