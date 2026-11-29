import assert from "node:assert/strict";
import test from "node:test";
import { parseQuestProgram, validateQuestLineSyntax } from "../src/quest-script.ts";
import { scanAssaScript } from "../src/quest-assa.ts";

test("archived reversible setting words reuse native settings with physical source lines", () => {
  const source = "'标记\nset 笆発禲,1\n\nset е硉驹ゆ,1\nset 笆発禲,0\nend";
  assert.deepEqual(parseQuestProgram(source, {archiveAssa: true}), {
    steps: [{kind:"stwAutoEscape",enabled:true}, {kind:"assaQuickBattle",enabled:true}, {kind:"stwAutoEscape",enabled:false}, {kind:"end"}],
    lines: [2, 4, 5, 6],
  });
  assert.doesNotThrow(() => validateQuestLineSyntax("set е硉驹ゆ,0", {archiveAssa: true}));
  const scanned = scanAssaScript(source);
  assert.equal(scanned.instructions[0].source, "set 笆発禲,1");
});

test("garbled text is not normalized in manual scripts, dialogue, or unknown settings", () => {
  assert.throws(() => parseQuestProgram("set 笆発禲,1"));
  assert.throws(() => parseQuestProgram("set 笆KNPC,1", {archiveAssa: true}));
  assert.throws(() => parseQuestProgram("set 笆発禲,1,0", {archiveAssa: true}));
  const source = "print 笆発禲\nend";
  assert.equal((parseQuestProgram(source, {archiveAssa: true}).steps[0] as {text: string}).text, "笆発禲");
});
