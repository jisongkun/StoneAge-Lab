import assert from "node:assert/strict";
import { runQuestSteps, type QuestView, type QuestPort } from "../src/quest-runner.ts";

const dialog = { t: "NpcWindow", id: 30, seq: 510, kind: "message", text: "收到日美子送的花", buttons: 5 } as const;
function game() {
  let view: QuestView = { floor: 1000, x: 10, y: 11, moving: false, fighting: false, corrected: 0, dialog: null };
  const replies: unknown[] = [];
  const controller = new AbortController();
  const port: QuestPort = {
    view: () => view,
    walk: (x, y) => { view = { ...view, x, y }; return "started"; },
    interact: (x, y) => {
      assert.deepEqual([x, y], [13, 13]);
      view = { ...view, dialog };
      return dialog.id;
    },
    reply: (win, button, data) => {
      replies.push([win.id, win.seq, button, data]);
      view = { ...view, dialog: null };
      return true;
    },
    stop: () => { replies.push("stop"); },
  };
  return { controller, port, replies };
}
const steps = [
  { kind: "waitmap", floor: 1000, timeout: 200 },
  { kind: "walk", x: 12, y: 13, timeout: 200 },
  { kind: "dir", x: 13, y: 13 },
  { kind: "waitdlg", match: "日美子", timeout: 200 },
  { kind: "button", choice: "YES" },
] as const;
const ok = game();
await runQuestSteps(steps, ok.port, ok.controller.signal);
assert.deepEqual(ok.replies, [[30, 510, 4, ""], "stop"]);

const named = game();
const openDialog = named.port.interact;
named.port.interact = (x, y, npcName) => {
  assert.equal(npcName, "日美子");
  return openDialog(x, y);
};
await runQuestSteps(steps.map(step => step.kind === "dir" ? {...step, npcName:"日美子"} : step),
  named.port, named.controller.signal);
assert.deepEqual(named.replies, ok.replies);

const capture = game();
capture.port.setAutoCapture = enabled => { capture.replies.push(enabled); return true; };
capture.port.setCaptureTarget = target => { capture.replies.push(target); return true; };
await runQuestSteps([
  {kind: "assaCaptureTarget", level: 1},
  {kind: "assaCaptureTarget", name: "西斯达"},
  {kind: "assaAutoCapture", enabled: true},
  {kind: "assaAutoCapture", enabled: true},
  {kind: "assaAutoCapture", enabled: false},
], capture.port, capture.controller.signal);
assert.deepEqual(capture.replies, [{level:1},{name:"西斯达"},true,true,false,"stop"]);

const noCapture = game();
await assert.rejects(runQuestSteps([{kind: "assaAutoCapture", enabled: true}], noCapture.port,
  noCapture.controller.signal, undefined, [188]), /第 188 行.*自动抓宠/);

const withoutWait = game();
await assert.rejects(runQuestSteps(steps.filter(step => step.kind !== "waitdlg"), withoutWait.port, withoutWait.controller.signal), /waitdlg/);
assert.deepEqual(withoutWait.replies, ["stop"]);

const cancelled = game();
cancelled.controller.abort(new Error("玩家停止"));
await assert.rejects(runQuestSteps(steps, cancelled.port, cancelled.controller.signal), /玩家停止/);
assert.deepEqual(cancelled.replies, ["stop"]);

const wrongButton = game();
await assert.rejects(runQuestSteps([...steps.slice(0, -1), { kind: "button", choice: "NEXT" }], wrongButton.port, wrongButton.controller.signal), /没有/);
assert.deepEqual(wrongButton.replies, ["stop"]);

for (const changedAt of ["waitdlg", "button"]) {
  const moved = game();
  const readView = moved.port.view;
  await assert.rejects(runQuestSteps(steps, moved.port, moved.controller.signal, (_index, step) => {
    if (step.kind === changedAt) moved.port.view = () => ({...readView()!, corrected: 1});
  }), /位置已变化/);
  assert.deepEqual(moved.replies, ["stop"]);
}

const sourceFailure = game();
await assert.rejects(
  runQuestSteps([{ kind: "button", choice: "OK" }], sourceFailure.port, sourceFailure.controller.signal, undefined, [7]),
  /第 7 行.*waitdlg/,
);
assert.deepEqual(sourceFailure.replies, ["stop"]);

const delayed = game();
const delayedProgress: number[] = [];
const started = performance.now();
await runQuestSteps([{kind: "delay", milliseconds: 35}, {kind: "end"}, {kind: "button", choice: "OK"}], delayed.port, delayed.controller.signal, index => delayedProgress.push(index));
assert.ok(performance.now() - started >= 30);
assert.deepEqual(delayedProgress, [0, 1]);
assert.deepEqual(delayed.replies, ["stop"]);

const delayedWarp = [
  {kind: "walk", x: 16, y: 37, timeout: 500},
  {kind: "delay", milliseconds: 35},
  {kind: "waitmap", floor: 7200, timeout: 500, onTimeout: 0, relative: true},
] as const;
const atWarp = (floor: number) => {
  const g = game();
  const before = g.port.view()!;
  g.port.walk = () => {
    g.port.view = () => ({...before, floor, x: 18, y: 47});
    return "started";
  };
  return g;
};
const rightWarp = atWarp(7200), warpProgress: number[] = [];
await runQuestSteps(delayedWarp, rightWarp.port, rightWarp.controller.signal,
  index => warpProgress.push(index));
assert.deepEqual(warpProgress, [0, 1, 2]);
const wrongWarp = atWarp(7201);
await assert.rejects(runQuestSteps(delayedWarp, wrongWarp.port, wrongWarp.controller.signal, undefined, [18, 19, 20]),
  /第 18 行.*意外地图 7201/);

const interruptedDelay = game();
const interruptedProgress: number[] = [];
const timer = setTimeout(() => interruptedDelay.controller.abort(new Error("delay stopped")), 10);
await assert.rejects(runQuestSteps([{kind: "delay", milliseconds: 2000}, {kind: "end"}], interruptedDelay.port, interruptedDelay.controller.signal, index => interruptedProgress.push(index)), /delay stopped/);
clearTimeout(timer);
assert.deepEqual(interruptedProgress, [0]);
assert.deepEqual(interruptedDelay.replies, ["stop"]);

const controlFlow = game();
const controlProgress: number[] = [];
await runQuestSteps([
  {kind: "goto", target: 2}, {kind: "button", choice: "OK"}, {kind: "label", name: "next"},
  {kind: "waitmap", floor: 999, timeout: 15, onTimeout: 5}, {kind: "button", choice: "OK"},
  {kind: "label", name: "timeout"}, {kind: "end"},
], controlFlow.port, controlFlow.controller.signal, index => controlProgress.push(index));
assert.deepEqual(controlProgress, [0, 2, 3, 5, 6]);
assert.deepEqual(controlFlow.replies, ["stop"]);

const boundedLoop = game();
await assert.rejects(runQuestSteps([{kind: "label", name: "loop"}, {kind: "goto", target: 0}], boundedLoop.port, boundedLoop.controller.signal, undefined, [4, 5]), /第 [45] 行.*10000/);
assert.deepEqual(boundedLoop.replies, ["stop"]);

const cancelLoop = game();
const cancelTimer = setTimeout(() => cancelLoop.controller.abort(new Error("loop stopped")), 1);
await assert.rejects(runQuestSteps([{kind: "label", name: "loop"}, {kind: "goto", target: 0}], cancelLoop.port, cancelLoop.controller.signal), /loop stopped/);
clearTimeout(cancelTimer);
assert.deepEqual(cancelLoop.replies, ["stop"]);

const successfulWait = game();
const successProgress: number[] = [];
await runQuestSteps([{kind: "waitmap", floor: 1000, timeout: 20, onTimeout: 2}, {kind: "end"}, {kind: "label", name: "failed"}, {kind: "button", choice: "OK"}], successfulWait.port, successfulWait.controller.signal, index => successProgress.push(index));
assert.deepEqual(successProgress, [0, 1]);

const missingView = game();
missingView.port.view = () => null;
await assert.rejects(runQuestSteps([{kind: "waitmap", floor: 999, timeout: 20, onTimeout: 1}, {kind: "label", name: "failed"}, {kind: "end"}], missingView.port, missingView.controller.signal, undefined, [8, 9, 10]), /第 8 行.*离开游戏/);
assert.deepEqual(missingView.replies, ["stop"]);

const invalidJump = game();
await assert.rejects(runQuestSteps([{kind: "goto", target: 2}, {kind: "end"}], invalidJump.port, invalidJump.controller.signal, undefined, [12, 13]), /第 12 行.*目标无效/);
assert.deepEqual(invalidJump.replies, ["stop"]);


const cancelBeforeButton = game();
await assert.rejects(runQuestSteps(steps, cancelBeforeButton.port, cancelBeforeButton.controller.signal, index => {
  if (index === 4) cancelBeforeButton.controller.abort(new Error("stopped before reply"));
}), /stopped before reply/);
assert.deepEqual(cancelBeforeButton.replies, ["stop"]);

// Signed source offsets compile to bounded instruction indices and execute both branches.
const { parseQuestProgram } = await import("../src/quest-script.ts");
const relativeProgram = parseQuestProgram("goto +2\nend\nwaitmap 999,1,+2\nend\nwalkpos 12,13\nend");
const relativeWait = relativeProgram.steps[2];
if (relativeWait.kind !== "waitmap") throw new Error("expected waitmap");
relativeWait.timeout = 15;
const relativeGame = game();
const relativeProgress: number[] = [];
await runQuestSteps(relativeProgram.steps, relativeGame.port, relativeGame.controller.signal, index => relativeProgress.push(index), relativeProgram.lines);
assert.deepEqual(relativeProgress, [0, 2, 4, 5]);
assert.deepEqual(relativeGame.replies, ["stop"]);

const retryProgram = parseQuestProgram("walkpos 12,13\nwaitmap 999,1,-1\nend");
const retryWait = retryProgram.steps[1];
if (retryWait.kind !== "waitmap") throw new Error("expected waitmap");
retryWait.timeout = 15;
const retryGame = game();
const originalView = retryGame.port.view;
let attempts = 0;
retryGame.port.view = () => {
  const current = originalView();
  return current && attempts === 2 ? { ...current, floor: 999 } : current;
};
const retryProgress: number[] = [];
await runQuestSteps(retryProgram.steps, retryGame.port, retryGame.controller.signal, index => {
  retryProgress.push(index);
  if (index === 1) attempts++;
}, retryProgram.lines);
assert.deepEqual(retryProgress, [0, 1, 0, 1, 2]);

const relativeLoop = game();
const loopProgram = parseQuestProgram("goto +1\ngoto -1");
const loopTimer = setTimeout(() => relativeLoop.controller.abort(new Error("relative stopped")), 1);
await assert.rejects(runQuestSteps(loopProgram.steps, relativeLoop.port, relativeLoop.controller.signal), /relative stopped/);
clearTimeout(loopTimer);

// Both conditions evaluate the live native view and branch only on an exact match.
for (const [source, expected] of [
  ["ifmap 1000,+2\nend\nifpos 10,11,found\nend\nlabel found\nend", [0, 2, 4, 5]],
  ["ifmap 1001,+2\nend\nend", [0, 1]],
  ["ifpos 10,12,+2\nend\nend", [0, 1]],
  ["ifpos 11,11,+2\nend\nend", [0, 1]],
] as const) {
  const program = parseQuestProgram(source), instance = game(), progress: number[] = [];
  await runQuestSteps(program.steps, instance.port, instance.controller.signal, index => progress.push(index), program.lines);
  assert.deepEqual(progress, expected);
}
const noConditionView = game();
noConditionView.port.view = () => null;
await assert.rejects(runQuestSteps(parseQuestProgram("ifmap 1000,+1\nend").steps, noConditionView.port, noConditionView.controller.signal, undefined, [17, 18]), /第 17 行.*离开游戏/);
const badConditionJump = game();
await assert.rejects(runQuestSteps([{kind: "ifpos", x: 10, y: 11, target: 1}, {kind: "end"}], badConditionJump.port, badConditionJump.controller.signal, undefined, [20, 21]), /第 20 行.*目标无效/);
const conditionLoop = game();
const conditionProgram = parseQuestProgram("label retry\nifmap 1000,-1\nend");
const conditionTimer = setTimeout(() => conditionLoop.controller.abort(new Error("condition stopped")), 1);
await assert.rejects(runQuestSteps(conditionProgram.steps, conditionLoop.port, conditionLoop.controller.signal), /condition stopped/);
clearTimeout(conditionTimer);

{
  const instance = game(), shown: string[] = [];
  instance.port.printNotice = text => { shown.push(text); return true; };
  const resumed: string[] = [];
  await runQuestSteps([{kind:"assaPrint", text:"出发"}, {kind:"stwNotice", text:"确认\n继续"}, {kind:"end"}], instance.port, instance.controller.signal,
    undefined, [3, 4, 5], async (_signal, message) => { resumed.push(message!); });
  assert.deepEqual(shown, ["出发"]);
  assert.deepEqual(resumed, ["确认\n继续"]);
  assert.deepEqual(instance.replies, ["stop"]);
  const unavailable = game();
  await assert.rejects(runQuestSteps([{kind:"assaPrint", text:"出发"}], unavailable.port, unavailable.controller.signal, undefined, [12]), /第 12 行.*提示/);
}
