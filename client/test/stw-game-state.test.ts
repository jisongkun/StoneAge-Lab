import assert from 'node:assert/strict';
import test from 'node:test';
import {scanStwScript} from '../tools/stw-script.ts';
import {runQuestSteps, type QuestPort, type QuestView} from '../src/quest-runner.ts';

async function visited(source: string, fighting: unknown) {
  const result = scanStwScript(source);
  assert.ok(result.candidate, JSON.stringify(result.lines));
  const view: QuestView = {floor:1,x:1,y:1,moving:false,fighting:fighting as boolean,corrected:0,dialog:null};
  const port: QuestPort = {view:()=>view,walk:()=> 'blocked',interact:()=>null,reply:()=>false,stop(){}};
  const lines: number[] = [];
  await runQuestSteps(result.candidate.steps,port,new AbortController().signal,index=>lines.push(result.candidate!.lines[index]),result.candidate.lines);
  return lines;
}

test('game state selects true and false branches for idle and battle', async () => {
  for (const state of ['平时','战斗']) for (const branch of ['正确跳转','错误跳转']) for (const fighting of [false,true]) {
    const source = `游戏状态 ${state}\n; comment\n${branch} 目标\n结束\n标记 目标\n结束`;
    const lines = await visited(source,fighting);
    assert.equal(lines.includes(5), (state === '战斗' ? fighting : !fighting) === (branch === '正确跳转'), source);
  }
});

test('game state conditional calls return to the original continuation', async () => {
  for (const branch of ['正确调用','错误调用']) for (const fighting of [false,true]) {
    const source = `游戏状态 战斗\n${branch} 子\n结束\n标记 子\n延迟 1\n返回`;
    const lines = await visited(source,fighting);
    assert.equal(lines.includes(5),fighting === (branch === '正确调用'));
    assert.equal(lines.at(-1),3);
  }
});

test('invalid game state or ambiguous flag consumption fails closed', async () => {
  const source = '游戏状态 平时\n错误跳转 子\n结束\n标记 子\n结束';
  for (const fighting of [undefined,null,0,'false']) await assert.rejects(visited(source,fighting),/状态/);
  for (const bad of ['游戏状态 未知\n正确跳转 子\n标记 子\n结束','游戏状态 平时\n延迟 1\n正确跳转 子\n标记 子\n结束','游戏状态 平时\n正确跳转 子\n错误跳转 子\n标记 子\n结束']) {
    assert.equal(scanStwScript(bad).candidate,undefined,bad);
  }
});
