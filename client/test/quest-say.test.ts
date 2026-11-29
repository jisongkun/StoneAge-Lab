import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { scanAssaScript } from "../src/quest-assa.ts";
import { parseQuestProgram } from "../src/quest-script.ts";
import { runQuestSteps, type QuestPort, type QuestView } from "../src/quest-runner.ts";

test("single-column literal say preserves text and rejects ambiguous or truncating operands before execution", () => {
  const source = "SAY buy\nsay 请 给我  鱼腮草\nend";
  assert.deepEqual(scanAssaScript(source).instructions.map(i => i.args), [["buy"], ["请 给我  鱼腮草"], []]);
  assert.deepEqual(parseQuestProgram(source).steps, [{kind: "say", text: "buy"}, {kind: "say", text: "请 给我  鱼腮草"}, {kind: "end"}]);
  for (const bad of ["say", "say   ", "say hi,4", "say @name", "say $name", "say %name%", "say /gm", "say 'hello'", 'say "hello"', "say hello; end", "say hi\tthere", "say hi\u007f", "say " + "a".repeat(121), "say " + "😀".repeat(61), "say hi\\name"]) {
    assert.throws(() => parseQuestProgram("end\n" + bad), /第 2 行/, bad);
  }
  assert.equal(parseQuestProgram("say " + "😀".repeat(60)).steps[0].kind, "say");
});

function makePort(current: QuestView | null) {
  const sent: string[] = [];
  const port: QuestPort = { view: () => current, walk: () => "blocked", interact: () => null, reply: () => false, stop: () => {}, say: (text: string) => { sent.push(text); return true; } };
  return {port, sent};
}
const idle: QuestView = { floor: 1000, x: 1, y: 1, moving: false, fighting: false, corrected: 0, dialog: null };

test("say sends exactly once only while an active character is idle and no dialog is open", async () => {
  const active = makePort(idle);
  await runQuestSteps(parseQuestProgram("say buy\nend").steps, active.port, new AbortController().signal);
  assert.deepEqual(active.sent, ["buy"]);
  for (const view of [null, {...idle, moving: true}, {...idle, fighting: true}, {...idle, dialog: {t: "NpcWindow", id: 1, seq: 1, kind: "message", text: "hi", buttons: 1} as const}]) {
    const blocked = makePort(view);
    await assert.rejects(runQuestSteps(parseQuestProgram("say buy").steps, blocked.port, new AbortController().signal));
    assert.deepEqual(blocked.sent, []);
  }
});

test("say stops on unsupported or rejected port and does not run subsequent instructions", async () => {
  for (const accept of [undefined, () => false]) {
    const state = makePort(idle); state.port.say = accept;
    const progress: number[] = [];
    await assert.rejects(runQuestSteps(parseQuestProgram("say buy\nsay later").steps, state.port, new AbortController().signal, i => progress.push(i), [4, 5]), /第 4 行/);
    assert.deepEqual(progress, [0]);
    assert.deepEqual(state.sent, []);
  }
});

test("batch promotes only fully valid say programs", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-say-"));
  try {
    const assa = join(root, "assa"), out = join(root, "out"); mkdirSync(assa);
    writeFileSync(join(assa, "a.txt"), "say buy\nend\n");
    writeFileSync(join(assa, "b.txt"), "say buy,4\nend\n");
    writeFileSync(join(assa, "c.txt"), "say buy\nend\ngoto missing\n");
    execFileSync(process.execPath, [resolve("client/tools/quest-batch.ts"), "--assa", assa, "--out", out]);
    const [valid, multi, missing] = JSON.parse(readFileSync(join(out, "report.json"), "utf8")).files;
    assert.equal(valid.status, "candidate");
    assert.deepEqual(valid.candidate.steps[0], {kind: "say", text: "buy"});
    assert.equal(multi.status, "candidate"); assert.deepEqual(multi.candidate.steps[0], {kind: "say", text: "buy", color: 4});
    assert.equal(missing.status, "blocked"); assert.equal(missing.candidate, undefined);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("scanner keeps invalid say instructions attributable in the batch inventory", () => {
  const result = scanAssaScript("say buy,4\nsay @name");
  assert.deepEqual(result.instructions.map(i => i.command), ["say", "say"]);
  assert.deepEqual(result.diagnostics.filter(d => d.code === "malformed-syntax").map(d => d.line), [2]);
});

test("archived literal speech preserves its native color while rejecting ambiguous columns", async () => {
  const source = "say 老爷爷，我要下海，请给我鱼腮草,4\nend";
  const program = parseQuestProgram(source, {archiveAssa: true});
  assert.deepEqual(program.steps[0], {kind: "say", text: "老爷爷，我要下海，请给我鱼腮草", color: 4});
  const observed: [string, number | undefined][] = [];
  const {port} = makePort(idle);
  port.say = (text, color) => {observed.push([text, color]); return true;};
  await runQuestSteps(program.steps, port, new AbortController().signal);
  assert.deepEqual(observed, [["老爷爷，我要下海，请给我鱼腮草", 4]]);
  for (const bad of ["say hi,10", "say hi,4,12,13", "say hi,there,4", "say @x,4", "say hi,4;end"]) {
    assert.throws(() => parseQuestProgram(bad, {archiveAssa: true}), /第 1 行/, bad);
  }
  assert.throws(() => parseQuestProgram("say hi,4"));
});
