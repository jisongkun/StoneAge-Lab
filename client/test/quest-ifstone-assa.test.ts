import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram, type QuestStep } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';
import { scanAssaScript } from '../src/quest-assa.ts';
import type { S2CInventory } from '../src/proto.gen.ts';

async function run(source: string, inventory: S2CInventory | null) {
  const program = parseQuestProgram(source), progress: number[] = [], actions: string[] = [];
  const view: QuestView = {floor: 1, x: 1, y: 1, moving: false, fighting: false, corrected: 0, dialog: null, inventory};
  const port: QuestPort = {view: () => view, walk: () => {actions.push('walk'); return 'blocked';}, interact: () => {actions.push('interact'); return null;}, reply: () => {actions.push('reply'); return false;}, say: () => {actions.push('say'); return false;}, stop: () => {}};
  await runQuestSteps(program.steps, port, new AbortController().signal, i => progress.push(i), program.lines);
  assert.deepEqual(actions, []);
  return progress;
}
const bag = (gold: number): S2CInventory => ({t: 'Inventory', gold, items: []});

test('ifstone compares current carried gold at each boundary without actions', async () => {
  const cases: [string, number[]][] = [['=', [0, 1, 0]], ['!=', [1, 0, 1]], ['<', [1, 0, 0]], ['<=', [1, 1, 0]], ['>=', [0, 1, 1]], ['>', [0, 0, 1]]];
  for (const [operator, matches] of cases) for (const [i, gold] of [99, 100, 101].entries()) {
    assert.deepEqual(await run(`ifstone ${operator},100,+2\nend\nend`, bag(gold)), matches[i] ? [0, 2] : [0, 1], `${operator} ${gold}`);
  }
  assert.deepEqual(await run('ifstone =,0,+2\nend\nend', {t:'Inventory', items: []} as S2CInventory), [0, 2]);
});

test('ifstone resolves exact labels and signed physical line targets with existing safety guards', async () => {
  assert.deepEqual(await run('ifstone <,150000,loadstone\nend\nlabel loadstone\nend', bag(1)), [0, 2, 3]);
  const p = parseQuestProgram('label again\nend\nifstone >=,980000,-2');
  assert.deepEqual(p.steps[2], {kind:'ifstone', operator:'>=', amount:980000, target:0, relative:true});
  for (const text of ['ifstone <,1,missing\nend', 'ifstone <,1,+2\n\' comment\nend', 'ifstone <,1,+0\nend', 'ifstone <,1,+9\nend', 'ifstone <,1,Load\nlabel load\nend']) assert.throws(() => parseQuestProgram(text), /第 1 行/, text);
});

test('ifstone rejects invalid operands and unavailable or malformed gold', async () => {
  for (const line of ['ifstone ==,1,+1', 'ifstone <,-1,+1', 'ifstone <,1.5,+1', 'ifstone <,9007199254740992,+1', 'ifstone <,$gold,+1', 'ifstone <,1,+1,extra']) assert.throws(() => parseQuestProgram(`${line}\nend`), /第 1 行/, line);
  await assert.rejects(run('ifstone <,100,+2\nend\nend', null), /背包/);
  for (const gold of [-1, NaN, 0.5, Number.MAX_SAFE_INTEGER + 1, null]) await assert.rejects(run('ifstone <,100,+2\nend\nend', bag(gold as number)), /石币/);
});

test('ifstone is recognized by ASSA scanner as a conditional branch', () => {
  const scan = scanAssaScript('ifstone >=,400000,savestone');
  assert.equal(scan.instructions[0].recognized, true);
  assert.ok(scan.diagnostics.some(d => d.code === 'ambiguous-semantics'));
});

test('ifstone runtime rejects forged invalid condition or jump', async () => {
  const view: QuestView = {floor: 1, x: 1, y: 1, moving: false, fighting: false, corrected: 0, dialog: null, inventory: bag(100)};
  const port: QuestPort = {view: () => view, walk: () => 'blocked', interact: () => null, reply: () => false, say: () => false, stop: () => {}};
  for (const step of [{kind:'ifstone', operator:'?', amount:100, target:1}, {kind:'ifstone', operator:'=', amount:-1, target:1}, {kind:'ifstone', operator:'=', amount:100, target:1}]) {
    await assert.rejects(runQuestSteps([step as QuestStep, {kind:'end'}], port, new AbortController().signal));
  }
});
