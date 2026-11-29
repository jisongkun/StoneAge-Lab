import assert from 'node:assert/strict';
import test from 'node:test';
import { scanStwScript } from '../tools/stw-script.ts';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';

test('STW color is passed per message without changing uncolored ASSA and STW', async () => {
  const scan = scanStwScript('对话 欢迎使用 6\n对话 普通发言\n结束');
  assert.ok(scan.candidate, JSON.stringify(scan.lines));
  assert.deepEqual(scan.candidate.steps, [{kind:'say', text:'欢迎使用', color:6}, {kind:'say', text:'普通发言'}, {kind:'end'}]);
  const view: QuestView = {floor:1, x:1, y:1, moving:false, fighting:false, corrected:0, dialog:null};
  const sent: Array<[string, number | undefined]> = [];
  const port: QuestPort = {view:()=>view, walk:()=> 'blocked', interact:()=>null, reply:()=>false, stop:()=>{}, say:(text, color)=>{sent.push([text,color]); return true;}};
  await runQuestSteps(scan.candidate.steps, port, new AbortController().signal);
  assert.deepEqual(sent, [['欢迎使用',6],['普通发言',undefined]]);
  assert.deepEqual(parseQuestProgram('say buy').steps, [{kind:'say', text:'buy'}]);
});

test('STW rejects unsupported color values, malformed concatenation and unsafe text', () => {
  for (const line of ['对话 hello 10', '对话 hello -1', '对话 hello 01', '对话 hello 2坐标 40 24', '对话 /gm 2', '对话 hello,world 5']) {
    assert.equal(scanStwScript(line + '\n结束').candidate, undefined, line);
  }
  for (const color of [0, 9]) {
    const scan = scanStwScript(`对话 hello ${color}\n结束`);
    assert.deepEqual(scan.candidate?.steps[0], {kind:'say',text:'hello',color});
  }
});
