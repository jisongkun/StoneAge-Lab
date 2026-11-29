import assert from 'node:assert/strict';
import test from 'node:test';
import { scanStwScript } from '../tools/stw-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';
import type { InvItem, S2CInventory } from '../src/proto.gen.ts';

const item = (slot: number, name: string, memo = '', pile = 1): InvItem => ({
  slot, id: 20217, name, memo, pile, image: 1, level: 1, type: 16, field: 0, target: 0,
  usable: false, equip: -1, params: '', damage: '', magic: '', magicMemo: '', magicMp: 0,
  magicField: 0, magicTarget: 0, magicDead: false, magicFunc: '', magicOption: '', flags: 0,
  alch: '', merged: false, jigsaw: '',
});

async function reached(condition: string, branch: string, items: InvItem[]) {
  const source = `${condition}\n${branch} 找到\n结束\n标记 找到\n${branch.endsWith('调用') ? '返回' : '结束'}`;
  const result = scanStwScript(source);
  assert.ok(result.candidate, JSON.stringify(result.lines));
  const inventory: S2CInventory = {t:'Inventory', gold:0, items};
  const view: QuestView = {floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null,inventory};
  const port: QuestPort = {view:()=>view,walk:()=> 'blocked',interact:()=>null,reply:()=>false,stop:()=>{}};
  const lines: number[] = [];
  await runQuestSteps(result.candidate.steps, port, new AbortController().signal, i => lines.push(result.candidate!.lines[i]), result.candidate.lines);
  return lines.includes(5);
}

test('named zero and nonzero comparisons preserve true and false jump branches', async () => {
  for (const [op, amount, present] of [['==',0,false],['!=',0,true],['>',0,true],['<=',0,false],['<',1,false],['>=',1,true]] as const) {
    for (const [branch, invert] of [['正确跳转',false],['错误跳转',true],['正确调用',false],['错误调用',true]] as const) {
      for (const hasItem of [false,true]) {
        const expected = (hasItem === present) !== invert;
        assert.equal(await reached(`道具数 乌鲁力村旅游指南,${op},${amount}`,branch,hasItem ? [item(9,'乌鲁力村旅游指南')] : []), expected, `${op} ${amount} ${branch} ${hasItem}`);
      }
    }
  }
});

test('named count only searches first-page names or descriptions, regardless of pile', async () => {
  const condition = '道具数 飞行至乌鲁力村,>=,1';
  const branch = '正确跳转';
  assert.equal(await reached(condition,branch,[item(9,'精灵的羽毛','可单人瞬间飞行至乌鲁力村',10)]),true);
  assert.equal(await reached(condition,branch,[item(23,'飞行至乌鲁力村')]),true);
  assert.equal(await reached(condition,branch,[item(24,'飞行至乌鲁力村')]),false);
  assert.equal(await reached(condition,branch,[item(4,'飞行至乌鲁力村')]),false);
  assert.equal(await reached(condition,branch,[]),false);
});

test('unsafe names, non-presence thresholds, or ambiguous consumers stay blocked', () => {
  for (const condition of ['道具数 宝石,==,2','道具数 宝石,>=,2','道具数 $变量,==,0','道具数 ?,==,0','道具数 宝石,==,-1','道具数 宝石,==,01']) {
    assert.equal(scanStwScript(`${condition}\n正确跳转 找到\n标记 找到\n结束`).candidate,undefined,condition);
  }
  for (const source of [
    '道具数 宝石,==,0\n正确跳转 找到\n错误跳转 找到\n标记 找到\n结束',
    '道具数 宝石,==,0\n正确跳转 找到\n标记 找到\n标记 找到\n结束',
    '道具数 宝石,==,0\n延迟 1\n正确跳转 找到\n标记 找到\n结束',
  ]) assert.equal(scanStwScript(source).candidate,undefined,source);
});
