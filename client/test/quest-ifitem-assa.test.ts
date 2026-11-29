import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';
import type { InvItem, S2CInventory } from '../src/proto.gen.ts';

const item = (slot: number, name: string, memo = ''): InvItem => ({slot, id: 1, name, image: 1, memo, level: 1, pile: 1, type: 0, field: 0, target: 0, usable: false, equip: -1, params: '', damage: '', magic: '', magicMemo: '', magicMp: 0, magicField: 0, magicTarget: 0, magicDead: false, magicFunc: '', magicOption: '', flags: 0, alch: '', merged: false, jigsaw: ''});
const inventory = (items: InvItem[]): S2CInventory => ({t: 'Inventory', gold: 0, items});
async function run(source: string, bag: S2CInventory | null) {
  const program = parseQuestProgram(source), progress: number[] = [], actions: string[] = [];
  const view: QuestView = {floor: 1, x: 1, y: 1, moving: false, fighting: false, corrected: 0, dialog: null, inventory: bag};
  const port: QuestPort = {view: () => view, walk: () => {actions.push('walk'); return 'blocked';}, interact: () => {actions.push('interact'); return null;}, reply: () => {actions.push('reply'); return false;}, say: () => {actions.push('say'); return false;}, stop: () => {}};
  await runQuestSteps(program.steps, port, new AbortController().signal, i => progress.push(i), program.lines);
  assert.deepEqual(actions, []);
  return progress;
}

test('ifitem compiles literal text and resolves named and signed targets', () => {
  const p = parseQuestProgram('ifitem ?,=,贝壳,找到\nifitem ?,=,飛行至達那村,+2\nend\nlabel 找到\nend');
  assert.deepEqual(p.steps.slice(0, 2), [
    {kind: 'ifitem', text: '贝壳', target: 3},
    {kind: 'ifitem', text: '飛行至達那村', target: 3, relative: true},
  ]);
});

test('ifitem matches names or descriptions in the first 15 bag slots with simplified characters', async () => {
  const source = 'ifitem ?,=,飞行至达那村,+2\nend\nend';
  for (const it of [item(9, '飛行至達那村卷'), item(23, '传送卷', '使用后飛行至達那村')]) {
    assert.deepEqual(await run(source, inventory([it])), [0, 2]);
  }
  for (const it of [item(8, '飞行至达那村'), item(24, '飞行至达那村'), item(9, '别的')]) {
    assert.deepEqual(await run(source, inventory([it])), [0, 1]);
  }
});

test('ifitem retains literal substrings when display localization would rewrite whole words', async () => {
  const bag = inventory([item(9, '著名的道具', '傳送資訊')]);
  for (const text of ['著', '讯', '資訊']) {
    assert.deepEqual(await run(`ifitem ?,=,${text},+2\nend\nend`, bag), [0, 2], text);
  }
  assert.deepEqual(await run('ifitem ?,=,信息,+2\nend\nend', bag), [0, 1]);
});

test('ifitem requires inventory and obeys label and relative branch safety', async () => {
  await assert.rejects(run('ifitem ?,=,贝壳,+2\nend\nend', null), /背包/);
  assert.deepEqual(await run('ifitem ?,=,贝壳,找到\nend\nlabel 找到\nend', inventory([item(9, '贝壳')])), [0, 2, 3]);
  for (const source of ['ifitem ?,=,贝壳,missing\nend', 'ifitem ?,=,贝壳,+2\n\' comment\nend', 'ifitem ?,=,贝壳,+0\nend', 'ifitem ?,=,贝壳,+9\nend']) assert.throws(() => parseQuestProgram(source), /第 1 行/);
});

test('ifitem rejects unevidenced or ambiguous operand forms', () => {
  for (const text of ['ifitem ?,!=,贝壳,+1', 'ifitem *,=,贝壳,+1', 'ifitem ?,=,123,+1', 'ifitem ?,=,贝 壳,+1', 'ifitem ?,=,贝壳,1,+1', 'ifitem ?,=,"贝壳",+1', 'ifitem ?,=,$item,+1', 'ifitem ?,=,贝壳,+1 \' note', 'ifitem ?,=,,+1']) assert.throws(() => parseQuestProgram(`${text}\nend`), /第 1 行/, text);
});

test('numbered bag comparisons branch only on the chosen slot and match name or description', async () => {
  const bag = inventory([item(9, '胡椒2'), item(10, '调料', '使用胡椒3'), item(23, '其他')]);
  for (const source of ['ifitem 1,=,胡椒2,+2', 'ifitem 2,=,胡椒3,+2', 'ifitem 15,!=,胡椒2,+2', 'ifitem 3,!=,胡椒2,+2'])
    assert.deepEqual(await run(`${source}\nend\nend`, bag), [0, 2], source);
  for (const source of ['ifitem 1,!=,胡椒2,+2', 'ifitem 2,=,胡椒2,+2', 'ifitem 3,=,胡椒2,+2', 'ifitem 15,=,胡椒2,+2'])
    assert.deepEqual(await run(`${source}\nend\nend`, bag), [0, 1], source);
  assert.deepEqual(await run('ifitem 1,!=,胡椒2,合成完毕\nend\nlabel 合成完毕\nend', inventory([])), [0, 2, 3]);
  assert.deepEqual(await run('ifitem 1,=,飞行至达那村,+2\nend\nend', inventory([item(9, '飛行至達那村')])), [0, 2]);
  await assert.rejects(run('ifitem 1,=,胡椒2,+2\nend\nend', null), /背包/);
  for (const source of ['ifitem 0,=,胡椒2,+1', 'ifitem 16,=,胡椒2,+1', 'ifitem 1,=,123,+1', 'ifitem 1,=,$item,+1'])
    assert.throws(() => parseQuestProgram(`${source}\nend`), /第 1 行/, source);
});

test('ifitem handles omitted empty protocol fields when checking a bag entry', async () => {
  const noMemo = {...item(9, '别的')};
  delete (noMemo as Partial<InvItem>).memo;
  assert.deepEqual(await run('ifitem ?,=,贝壳,+2\nend\nend', inventory([noMemo])), [0, 1]);
});

test('ASSA item range equality requires a match in every specified bag slot', async () => {
  const source = 'ifitem 1-3,=,高级玛丽娜丝虾,+2\nend\nend';
  assert.deepEqual(await run(source, inventory([item(9, '高级玛丽娜丝虾'), item(10, '高级玛丽娜丝虾'), item(11, '高级瑪麗娜絲蝦')])), [0, 2]);
  assert.deepEqual(await run(source, inventory([item(9, '高级玛丽娜丝虾'), item(10, '高级玛丽娜丝虾')])), [0, 1]);
  assert.deepEqual(await run(source, inventory([item(9, '高级玛丽娜丝虾'), item(10, '别的'), item(11, '高级玛丽娜丝虾')])), [0, 1]);
  assert.deepEqual(await run(source, inventory([item(9, '高级玛丽娜丝虾'), item(10, '高级玛丽娜丝虾'), item(12, '高级玛丽娜丝虾')])), [0, 1]);
  await assert.rejects(run(source, null), /背包/);
  for (const bad of ['ifitem 0-3,=,虾,+1', 'ifitem 1-16,=,虾,+1', 'ifitem 3-1,=,虾,+1', 'ifitem 1-3,!=,虾,+1']) assert.throws(() => parseQuestProgram(`${bad}\nend`), /第 1 行/);
});

test('ASSA wildcard item search accepts evidenced fraction and enhancement literals', async () => {
  const bag = inventory([item(9, '宠物转生证明', '已经完成 1/7 次'), item(10, '首饰', '魅+9')]);
  for (const text of ['1/7', '魅+9']) assert.deepEqual(await run(`ifitem ?,=,${text},+2\nend\nend`, bag), [0, 2]);
  for (const text of ['2/7', '魅+8']) assert.deepEqual(await run(`ifitem ?,=,${text},+2\nend\nend`, bag), [0, 1]);
  for (const text of ['1//7', '/7', '魅+9+1', '$1/7', '123']) assert.throws(() => parseQuestProgram(`ifitem ?,=,${text},+1\nend`), /第 1 行/);
});
