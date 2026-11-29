import assert from "node:assert/strict";
import test from "node:test";
import { runQuestSteps, type QuestPort } from "../src/quest-runner.ts";
import { parseQuestProgram } from "../src/quest-script.ts";

test("ASSA fight conditions use the native round, including zero on the map", async () => {
  const expressions = [["=,0", 0, true], ["!=,0", 1, true], [">,1", 1, false], [">,1", 2, true],
    ["<,8", 8, false], [">=,8", 8, true], ["<=,0", 1, false]] as const;
  for (const [condition, battleRound, jumps] of expressions) {
    const source = `iffight ${condition},+2\nend\nend`;
    const {steps, lines} = parseQuestProgram(source, {archiveAssa:true});
    const port: QuestPort = {
      view: () => ({floor: 100, x: 1, y: 1, moving: false, fighting: battleRound > 0, battleRound, dialog: null, corrected: 0}),
      walk: () => assert.fail("conditions do not move the character"),
      interact: () => assert.fail("conditions do not interact with NPCs"),
      reply: () => assert.fail("conditions do not reply to NPCs"),
      stop() {},
    };
    const visited: number[] = [];
    await runQuestSteps(steps, port, new AbortController().signal, index => visited.push(lines[index]), lines);
    assert.deepEqual(visited, jumps ? [1, 3] : [1, 2], source);
  }
});

test("ASSA fight preserves named jumps and rejects unresolved or unsafe arguments", () => {
  const {steps} = parseQuestProgram("iffight =,0,返回\nend\nlabel 返回\nend", {archiveAssa:true});
  assert.deepEqual(steps[0], {kind: "iffight", operator: "=", amount: 0, target: 2});
  for (const text of ["iffight =,-1,+1", "iffight ==,0,+1", "iffight =,0,+0", "iffight =,0,未定义"]) {
    assert.throws(() => parseQuestProgram(`${text}\nend`, {archiveAssa:true}), /第 1 行/, text);
  }
});
