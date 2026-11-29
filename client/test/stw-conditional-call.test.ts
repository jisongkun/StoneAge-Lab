import assert from 'node:assert/strict';
import test from 'node:test';
import {scanStwScript} from '../tools/stw-script.ts';
import {runQuestSteps, type QuestPort, type QuestView} from '../src/quest-runner.ts';
import type {InvItem, PetInfo} from '../src/proto.gen.ts';

async function visited(source: string, gold: number, item = false, pet = false) {
  const result = scanStwScript(source);
  assert.ok(result.candidate, JSON.stringify(result.lines.filter(line => line.status === 'blocked')));
  const view: QuestView = {floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null,
    inventory:{t:'Inventory',gold,items:item ? [{id:1,slot:9,pile:1,name:'精灵羽毛',memo:'飞行'} as InvItem] : []},
    pets:{t:'Pets',pets:pet ? [{slot:0,name:'乌力'} as PetInfo] : []}};
  const port: QuestPort = {view:()=>view,walk:()=> 'blocked',interact:()=>null,reply:()=>false,stop(){}};
  const lines: number[] = [];
  await runQuestSteps(result.candidate.steps,port,new AbortController().signal,index=>lines.push(result.candidate!.lines[index]),result.candidate.lines);
  return lines;
}

test('conditional calls execute a subroutine only when its condition matches and then resume', async () => {
  const source = ['人物状态 石币,>=,100','正确调用 子','人物状态 石币,>=,100','错误调用 子','结束','标记 子','延迟 1','返回'].join('\n');
  for (const [gold, callLine] of [[100,2],[99,4]] as const) {
    const lines = await visited(source,gold);
    assert.equal(lines.filter(n => n === 7).length,1);
    assert.ok(lines.indexOf(callLine) < lines.indexOf(7));
    assert.ok(lines.indexOf(7) < lines.lastIndexOf(5));
  }
});

test('item, empty-slot, count and pet conditions preserve true and false call branches', async () => {
  const cases = [
    ['道具有 *,羽毛', true, false, true], ['道具有 *,羽毛', false, false, false],
    ['道具空 1', false, false, true], ['道具空 1', true, false, false],
    ['道具数 1-15,==,1', true, false, true], ['道具数 1-15,==,1', false, false, false],
    ['宠物有 *,乌力', false, true, true], ['宠物有 *,乌力', false, false, false],
    ['宠物数 *,==,1', false, true, true], ['宠物数 *,==,1', false, false, false],
  ] as const;
  for (const [condition,item,pet,truth] of cases) for (const branch of ['正确调用','错误调用']) {
    const source = `${condition}\n${branch} 子\n结束\n标记 子\n延迟 1\n返回`;
    const lines = await visited(source,100,item,pet);
    assert.equal(lines.includes(5),truth === (branch === '正确调用'),source);
  }
});

test('conditional calls require a unique target and do not consume a second flag branch', () => {
  for (const source of [
    '道具有 *,羽毛\n正确调用 不存在\n结束',
    '道具有 *,羽毛\n正确调用 子\n错误跳转 子\n标记 子\n返回',
    '道具有 *,羽毛\n正确调用 子\n标记 子\n返回\n标记 子\n返回',
  ]) assert.equal(scanStwScript(source).candidate,undefined,source);
});
