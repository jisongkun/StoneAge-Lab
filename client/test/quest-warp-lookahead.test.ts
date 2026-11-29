import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram, type QuestStep } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';
import { scanStwScript } from '../tools/stw-script.ts';

async function warp(steps: readonly QuestStep[], floor = 60043, lines?: number[]) {
  let state: QuestView = {floor:1000,x:2,y:6,moving:false,fighting:false,corrected:0,dialog:null};
  const trace: number[] = [];
  const port: QuestPort = {view:()=>state, walk:()=>{ state = {...state, floor}; return 'started'; }, interact:()=>null, reply:()=>false, say:()=>false, stop:()=>{}};
  await runQuestSteps(steps, port, new AbortController().signal, index => trace.push(lines?.[index] ?? index), lines);
  return trace;
}

test('walk accepts the expected warp through the original STW goto and label structure', async () => {
  const result = scanStwScript('坐标 0 6\n跳转 1\n结束\n标记 1\n地图 60043\n结束');
  assert.ok(result.candidate);
  assert.deepEqual(await warp(result.candidate.steps, 60043, result.candidate.lines), [1,2,4,5,6]);
  await assert.rejects(warp(result.candidate.steps, 60044, result.candidate.lines), /走到了意外地图 60044/);
});

test('walk follows only deterministic goto and label chains to an expected map', async () => {
  const source = 'walkpos 0,6\ngoto first\nwaitmap 5,1\nlabel first\ngoto +2\nend\nlabel second\nwaitmap 60043,1\nend';
  const program = parseQuestProgram(source);
  assert.deepEqual(await warp(program.steps), [0,1,3,4,6,7,8]);
  await assert.rejects(warp(program.steps, 5), /走到了意外地图 5/);
});

test('walk does not predict through conditional branches, delays, invalid jumps or goto loops', async () => {
  for (const source of [
    'walkpos 0,6\nifmap 1000,+2\nend\nwaitmap 60043,1\nend',
    'walkpos 0,6\ndelay 1\nwaitmap 60043,1\nend',
    'walkpos 0,6\nlabel loop\ngoto loop\nwaitmap 60043,1\nend',
  ]) await assert.rejects(warp(parseQuestProgram(source).steps), /走到了意外地图 60043/, source);
  await assert.rejects(warp([{kind:'walk', x:0, y:6, timeout:1000}, {kind:'goto',target:2}, {kind:'waitmap',floor:60043,timeout:1000}]), /走到了意外地图 60043/);
});

test('direct waitmap timeout targets are not treated as the expected map', async () => {
  const program = parseQuestProgram('walkpos 0,6\nwaitmap 60043,1,failed\nend\nlabel failed\nwaitmap 5,1\nend');
  assert.deepEqual(await warp(program.steps), [0,1,2]);
  await assert.rejects(warp(program.steps, 5), /走到了意外地图 5/);
});
