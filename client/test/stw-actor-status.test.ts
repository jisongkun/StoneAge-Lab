import assert from 'node:assert/strict';
import test from 'node:test';
import {scanStwScript} from '../tools/stw-script.ts';
import {runQuestSteps, type QuestPort, type QuestView} from '../src/quest-runner.ts';
import type {S2CStatus} from '../src/proto.gen.ts';

async function visited(source: string, status: unknown) {
  const result = scanStwScript(source);
  assert.ok(result.candidate, JSON.stringify(result.lines));
  const view: QuestView = {floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null,status: status as S2CStatus};
  const port: QuestPort = {view:()=>view,walk:()=> 'blocked',interact:()=>null,reply:()=>false,say:()=>true,stop(){}};
  const lines: number[] = [];
  await runQuestSteps(result.candidate.steps,port,new AbortController().signal,index=>lines.push(result.candidate!.lines[index]),result.candidate.lines);
  return lines;
}

test('original level branch chooses its actual continuation at the boundary', async () => {
  // Exact source instructions from the archive, with an end replacing the later walk.
  const source = '人物状态 等级,>=,100\n正确跳转 继续\n对话 你的人物等级不够哦，请换一个人吧\n结束\n标记 继续\n结束';
  assert.ok((await visited(source,{t:'Status',level:100})).includes(5));
  assert.ok(!(await visited(source,{t:'Status',level:99})).includes(5));
});

test('HP MP and LV compare current native status with each operator and true or false branch', async () => {
  const cases = [['<',[true,false,false]],['<=',[true,true,false]],['==',[false,true,false]],['!=',[true,false,true]],['>=',[false,true,true]],['>',[false,false,true]]] as const;
  for (const [field,key] of [['HP','hp'],['MP','mp'],['LV','level'],['等级','level']] as const) {
    for (const [op,truths] of cases) for (const branch of ['正确跳转','错误跳转']) for (const [i,value] of [99,100,101].entries()) {
      const source = `人物状态 ${field},${op},100\n${branch} 达标\n结束\n标记 达标\n结束`;
      const lines = await visited(source,{t:'Status',[key]:value});
      assert.equal(lines.includes(4),truths[i] === (branch === '正确跳转'),source);
    }
  }
});

test('status calls return to the caller and absent protocol zeros compare as zero', async () => {
  for (const [field,key] of [['HP','hp'],['MP','mp'],['LV','level']] as const) {
    const source = `人物状态 ${field},==,0\n正确调用 子\n结束\n标记 子\n延迟 1\n返回`;
    const lines = await visited(source,{t:'Status'});
    assert.ok(lines.indexOf(5) >= 0 && lines.indexOf(5) < lines.lastIndexOf(3), `${key}: ${lines}`);
    assert.ok(!(await visited(source,{t:'Status',[key]:1})).includes(5));
    const inverse = source.replace('正确调用','错误调用');
    assert.ok(!(await visited(inverse,{t:'Status'})).includes(5));
    assert.ok((await visited(inverse,{t:'Status',[key]:1})).includes(5));
  }
});

test('missing or malformed status fails closed; unsafe and ambiguous source stays blocked', async () => {
  const source = '人物状态 MP,<,30\n正确跳转 子\n结束\n标记 子\n结束';
  for (const status of [null, {}, {t:'Inventory'}, {t:'Status',mp:null}, {t:'Status',mp:-1}, {t:'Status',mp:1.5}, {t:'Status',mp:Number.MAX_SAFE_INTEGER+1}]) {
    await assert.rejects(visited(source,status), /状态/);
  }
  for (const bad of ['人物状态 MP,<,$值\n正确跳转 子\n标记 子\n结束','人物状态 MP,<,9007199254740992\n正确跳转 子\n标记 子\n结束','人物状态 MP,<,30\n正确跳转 子\n错误跳转 子\n标记 子\n结束','人物状态 攻击,>,1\n正确跳转 子\n标记 子\n结束']) {
    assert.equal(scanStwScript(bad).candidate,undefined,bad);
  }
});
