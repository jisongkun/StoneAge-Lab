import assert from 'node:assert/strict';
import test from 'node:test';
import { scanStwScript } from '../tools/stw-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';
import type { InvItem, S2CInventory } from '../src/proto.gen.ts';

const item = (slot: number, name: string, memo = ''): InvItem => ({slot, id: 1, name, image: 1, memo, level: 1, pile: 1, type: 0, field: 0, target: 0, usable: false, equip: -1, params: '', damage: '', magic: '', magicMemo: '', magicMp: 0, magicField: 0, magicTarget: 0, magicDead: false, magicFunc: '', magicOption: '', flags: 0, alch: '', merged: false, jigsaw: ''});
async function jumps(condition: string, branch: string, items: InvItem[] | undefined) {
  const result = scanStwScript(`${condition}\n\n${branch} 找到\n结束\n标记 找到\n结束`);
  assert.ok(result.candidate, JSON.stringify(result));
  assert.equal(result.candidate.lines[0], 3);
  const inventory = {t:'Inventory', gold:0, ...(items === undefined ? {} : {items})} as S2CInventory;
  const view: QuestView = {floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null,inventory};
  const port: QuestPort = {view:()=>view,walk:()=> 'blocked',interact:()=>null,reply:()=>false,say:()=>false,stop:()=>{}};
  const lines: number[] = [];
  await runQuestSteps(result.candidate.steps, port, new AbortController().signal, i => lines.push(result.candidate!.lines[i]), result.candidate.lines);
  return lines.includes(5);
}

test('STW inventory presence branches use first page, literal name or memo and true/false flag', async () => {
  for (const scope of ['*','?','1-15']) {
    assert.equal(await jumps(`道具有 ${scope},1/7`, '正确跳转', [item(9,'石', '道具1/7')]), true);
    assert.equal(await jumps(`道具有 ${scope},1/7`, '错误跳转', [item(23,'道具1/7')]), false);
    assert.equal(await jumps(`道具有 ${scope},1/7`, '错误跳转', [item(24,'道具1/7')]), true);
    assert.equal(await jumps(`道具有 ${scope},1/7`, '错误跳转', undefined), true);
  }
});

test('STW slot and equipment ranges select the named legacy slots', async () => {
  assert.equal(await jumps('道具有 3,贝壳', '正确跳转', [item(11,'貝殼')]), true);
  assert.equal(await jumps('道具有 3,贝壳', '正确跳转', [item(10,'贝壳')]), false);
  assert.equal(await jumps('道具有 104-105,太阳神', '正确跳转', [item(4,'太阳神')]), true);
  assert.equal(await jumps('道具有 104-105,太阳神', '正确跳转', [item(2,'太阳神')]), false);
  const head = item(0, '太阳神');
  delete (head as Partial<InvItem>).slot;
  assert.equal(await jumps('道具有 101,太阳神', '正确跳转', [head]), true);
});

test('STW empty slot condition checks emptiness of selected slots', async () => {
  assert.equal(await jumps('道具空 *', '正确跳转', Array.from({length:15},(_,i)=>item(i+9,'石'))), false);
  assert.equal(await jumps('道具空 ?', '错误跳转', Array.from({length:14},(_,i)=>item(i+9,'石'))), false);
  assert.equal(await jumps('道具空 3', '正确跳转', [item(10,'石')]), true);
  assert.equal(await jumps('道具空 3', '错误跳转', [item(11,'石')]), true);
});

test('STW ambiguous flag consumers and invalid ranges remain blocked', () => {
  for (const script of [
    '道具有 *,贝壳\n正确跳转 存\n错误跳转 另\n标记 存\n标记 另\n结束',
    '道具有 *,贝壳\n延迟 1\n正确跳转 存\n标记 存\n结束',
    '道具有 15-1,贝壳\n正确跳转 存\n标记 存\n结束',
    '道具有 15-101,贝壳\n正确跳转 存\n标记 存\n结束',
    '道具空 1-15,>,2\n正确跳转 存\n标记 存\n结束',
  ]) assert.equal(scanStwScript(script).candidate, undefined, script);
});
