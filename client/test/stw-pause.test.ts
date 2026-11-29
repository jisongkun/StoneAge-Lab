import assert from 'node:assert/strict';
import test from 'node:test';
import { scanStwScript } from '../tools/stw-script.ts';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort } from '../src/quest-runner.ts';

function game() {
  const events: string[] = [];
  const port: QuestPort = {
    view: () => ({floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null}),
    walk: () => 'blocked', interact: () => null, reply: () => false,
    say: text => { events.push(text); return true; }, stop: () => {events.push('stop');},
  };
  return {events, port};
}

test('STW pause compiles only the bare command to a resumable step', () => {
  const scan = scanStwScript('对话 before\n暂停\n对话 after\n结束');
  assert.deepEqual(scan.candidate?.steps, [{kind:'say',text:'before'}, {kind:'pause'}, {kind:'say',text:'after'}, {kind:'end'}]);
  assert.equal(scanStwScript('暂停 3\n结束').candidate, undefined);
  assert.equal(scanStwScript('设定 自动逃跑\n结束').candidate, undefined);
  assert.deepEqual(parseQuestProgram('pause\nend').steps, [{kind:'pause'}, {kind:'end'}]);
  assert.throws(() => parseQuestProgram('pause 1'));
});

test('pause waits for an explicit resume before continuing, including repeated pauses', async () => {
  const {candidate} = scanStwScript('对话 before\n暂停\n对话 middle\n暂停\n对话 after\n结束');
  assert.ok(candidate);
  const {events, port} = game();
  const resume: Array<() => void> = [];
  const run = runQuestSteps(candidate.steps, port, new AbortController().signal, undefined, candidate.lines, () => new Promise<void>(resolve => resume.push(resolve)));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['before']);
  resume.shift()!();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['before', 'middle']);
  resume.shift()!();
  await run;
  assert.deepEqual(events, ['before', 'middle', 'after', 'stop']);
});

test('pause without a resume interface fails closed and cancellation interrupts the wait', async () => {
  const {candidate} = scanStwScript('暂停\n对话 after\n结束');
  assert.ok(candidate);
  const a = game();
  await assert.rejects(runQuestSteps(candidate.steps, a.port, new AbortController().signal), /暂停.*不可用/);
  assert.deepEqual(a.events, ['stop']);
  const b = game(), controller = new AbortController();
  let requested = false;
  const run = runQuestSteps(candidate.steps, b.port, controller.signal, undefined, candidate.lines, () => { requested = true; return new Promise<void>(()=>{}); });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requested, true);
  controller.abort(new Error('玩家停止'));
  await assert.rejects(run, /玩家停止/);
  assert.deepEqual(b.events, ['stop']);
});
