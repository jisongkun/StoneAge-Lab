import assert from 'node:assert/strict';
import test from 'node:test';
import {scanStwScript} from '../tools/stw-script.ts';
import {runQuestSteps, type QuestPort, type QuestView} from '../src/quest-runner.ts';
import type {S2CPets} from '../src/proto.gen.ts';

async function execute(source: string, pets?: unknown) {
  const {candidate,lines} = scanStwScript(source);
  assert.ok(candidate, JSON.stringify(lines));
  const current: QuestView = {floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null,pets:pets as S2CPets};
  const port: QuestPort = {view:()=>current,walk:()=>'blocked',interact:()=>null,reply:()=>false,stop(){}};
  const visited: number[] = [];
  await runQuestSteps(candidate.steps,port,new AbortController().signal,i=>visited.push(candidate.lines[i]),candidate.lines);
  return visited;
}

test('archived pet checks compare the selected slot and distinguish absence from a zero stat', async () => {
  const jump = (condition: string, branch: string) => `${condition}\n${branch} 达标\n结束\n标记 达标\n结束`;
  const first = {t:'Pets',pets:[{level:18},{slot:1,level:19}]};
  assert.deepEqual(await execute(jump('宠物状态 1,LV,<=,18','正确跳转'),first),[2,4,5]);
  assert.deepEqual(await execute(jump('宠物状态 2,LV,<=,18','正确跳转'),first),[2,3]);
  assert.deepEqual(await execute(jump('宠物状态 3,忠诚,==,0','正确跳转'),first),[2,3]);
  assert.deepEqual(await execute(jump('宠物状态 3,忠诚,==,0','错误跳转'),first),[2,4,5]);
  assert.deepEqual(await execute(jump('宠物状态 3,忠诚,==,0','正确跳转'),{t:'Pets',pets:[{slot:2,level:1}]}),[2,4,5]);
});

test('pet status conditional calls return and malformed roster data fails closed', async () => {
  const program = '宠物状态 3,忠诚,<,90\n正确调用 查看\n结束\n标记 查看\n延迟 1\n返回';
  assert.deepEqual(await execute(program,{t:'Pets',pets:[{slot:2,loyalty:89}]}),[2,2,4,5,6,2,3]);
  assert.deepEqual(await execute(program,{t:'Pets',pets:[{slot:2,loyalty:90}]}),[2,2,3]);
  await assert.rejects(execute(program),/宠物数据/);
  await assert.rejects(execute(program,{t:'Pets',pets:[{slot:2},{slot:2}]}),/宠物栏/);
  await assert.rejects(execute(program,{t:'Pets',pets:[{slot:2,loyalty:null}]}),/宠物状态/);
  for (const condition of ['宠物状态 0,LV,>=,1','宠物状态 1,HP,>=,1','宠物状态 3,忠诚,>=,9007199254740992']) {
    assert.equal(scanStwScript(program.replace(/^.+/u,condition)).candidate,undefined,condition);
  }
});
