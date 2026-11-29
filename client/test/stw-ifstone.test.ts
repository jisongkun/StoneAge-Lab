import assert from 'node:assert/strict';
import test from 'node:test';
import { scanStwScript } from '../tools/stw-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';

async function visited(source: string, gold: number) {
  const result = scanStwScript(source);
  assert.ok(result.candidate, JSON.stringify(result));
  const view: QuestView = {floor:1, x:1, y:1, moving:false, fighting:false, corrected:0, dialog:null, inventory:{t:'Inventory',gold,items:[]}};
  const port: QuestPort = {view:()=>view, walk:()=> 'blocked', interact:()=>null, reply:()=>false, say:()=>false, stop:()=>{}};
  const trace: number[] = [];
  await runQuestSteps(result.candidate.steps, port, new AbortController().signal, i => trace.push(result.candidate!.lines[i]), result.candidate.lines);
  return trace;
}

test('adjacent STW true and false stone branches test literal carried gold', async () => {
  for (const [branch, low, high] of [['正确跳转', [3, 5, 6], [3, 4]], ['错误跳转', [3, 4], [3, 5, 6]]] as const) {
    const script = `人物状态 石币,<,100\n\n${branch} 存\n结束\n标记 存\n结束`;
    const result = scanStwScript(script);
    assert.deepEqual(result.lines.map(line => line.status), ['supported','ignored','supported','supported','supported','supported']);
    assert.equal(result.candidate?.lines[0], 3);
    assert.deepEqual(await visited(script, 99), low);
    assert.deepEqual(await visited(script, 100), high);
  }
});

test('STW condition without a unique immediately adjacent branch remains blocked', () => {
  for (const script of [
    '人物状态 石币,<,100\n结束',
    '人物状态 石币,<,100\n标记 存\n正确跳转 存\n结束',
    '人物状态 石币,<,100\n延迟 1\n正确跳转 存\n标记 存\n结束',
    '人物状态 石币,<,100\n正确调用 存\n标记 存\n结束',
    '人物状态 石币,<,100\n正确跳转 存\n标记 存\n标记 存\n结束',
    '人物状态 石币,<,100\n正确跳转 不存在\n结束',
    '人物状态 石币,<,100\n正确跳转 存\n错误跳转 另\n标记 存\n标记 另\n结束',
    '人物状态 石币,<,100\n正确跳转 存\n\n错误跳转 另\n标记 存\n标记 另\n结束',
    '人物状态 石币,=,100\n正确跳转 存\n标记 存\n结束',
    '人物状态 石币,<,$金额\n正确跳转 存\n标记 存\n结束',
    '人物状态 石币,<,-1\n正确跳转 存\n标记 存\n结束',
    '人物状态 石币,<,9007199254740992\n正确跳转 存\n标记 存\n结束',
  ]) {
    const result = scanStwScript(script);
    assert.equal(result.candidate, undefined, script);
    assert.equal(result.lines[0].status, 'blocked', script);
  }
});

test('STW stone comparator and inverse preserve all explicit operator boundaries', async () => {
  const cases: [string, string, string, boolean[]][] = [
    ['<','<','>=',[true,false,false]], ['<=','<=','>',[true,true,false]],
    ['>=','>=','<',[false,true,true]], ['>','>','<=',[false,false,true]],
    ['==','=','!=',[false,true,false]], ['!=','!=','=',[true,false,true]],
  ];
  for (const [operator, compiled, opposite, matches] of cases) {
    for (const [branch, expected] of [['正确跳转',compiled], ['错误跳转',opposite]]) {
      const result = scanStwScript(`人物状态 石币,${operator},100\n${branch} 存\n结束\n标记 存\n结束`);
      assert.ok(result.candidate, JSON.stringify(result));
      assert.equal((result.candidate.steps[0] as {operator:string}).operator, expected);
      for (const [index, gold] of [99,100,101].entries()) {
        const trueTrace = await visited(`人物状态 石币,${operator},100\n正确跳转 存\n结束\n标记 存\n结束`, gold);
        const falseTrace = await visited(`人物状态 石币,${operator},100\n错误跳转 存\n结束\n标记 存\n结束`, gold);
        assert.equal(trueTrace.includes(4), matches[index]);
        assert.equal(falseTrace.includes(4), !matches[index]);
      }
    }
  }
});
