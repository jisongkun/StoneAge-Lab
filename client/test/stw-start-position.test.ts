import assert from 'node:assert/strict';
import test from 'node:test';
import { scanStwScript } from '../tools/stw-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';

const header = '开始位置 30619:19,21|起点必须在"封印之间"中,地图:30619:东:19,南:21的地点';
const source = `; 说明\n${header}\n对话 已准备\n结束`;

test('STW start checks exact floor and tile before any later action', async () => {
  const result = scanStwScript(source);
  assert.ok(result.candidate, JSON.stringify(result));
  assert.equal(result.candidate.lines[0], 2);
  for (const [floor,x,y,moving,allowed] of [[30619,19,21,false,true], [30618,19,21,false,false],
    [30619,18,21,false,false], [30619,19,20,false,false], [30619,19,21,true,false]] as const) {
    const view: QuestView = {floor,x,y,moving,fighting:false,corrected:0,dialog:null};
    const messages: string[] = [];
    const port: QuestPort = {view:()=>view, walk:()=> 'blocked', interact:()=>null, reply:()=>false,
      say:(text)=>{messages.push(text);return true;},stop:()=>{}};
    const run = runQuestSteps(result.candidate.steps,port,new AbortController().signal,undefined,result.candidate.lines);
    if (allowed) await run;
    else await assert.rejects(run, /第 2 行/);
    assert.deepEqual(messages,allowed ? ['已准备'] : []);
  }
});

test('STW start rejects conflicting, malformed, misplaced or duplicate headers', () => {
  for (const script of [
    source.replace('东:19','东:20'), source.replace('地图:30619','地图:30618'),
    source.replace('南:21','南:20'), source.replace('的地点','的地'),
    source.replace('30619:19,21','0:19,21'), source.replace('30619:19,21','30619:1500,21'),
    `延迟 1\n${header}\n结束`, `${header}\n${header}\n结束`,
  ]) assert.equal(scanStwScript(script).candidate, undefined, script);
});
