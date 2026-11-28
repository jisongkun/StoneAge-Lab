import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';
import type { PetInfo, S2CPets } from '../src/proto.gen.ts';

const pet = (slot: number, name = '瑪蕾菲雅'): PetInfo => ({slot, name, freeName: '', sprite: 1, level: 1, exp: 0, nextExp: 0, hp: 10, maxHp: 10, atk: 1, def: 1, agi: 1, loyalty: 100, attrs: [], trans: 0, maxSkill: 0, skills: [], state: 'rest', canRename: true, rideable: false, items: [], guard: false, ext: {} as PetInfo['ext'], rideInfo: ''});
const bag = (pets: PetInfo[], battle = -1, ride = -1): S2CPets => ({t: 'Pets', pets, battle, ride});
function fixture(pets: S2CPets | null) {
 let current: QuestView = {floor: 1, x: 1, y: 1, moving: false, fighting: false, corrected: 0, dialog: null, pets};
 const port: QuestPort = {view: () => current, walk: () => 'blocked', interact: () => null, reply: () => false, stop: () => {}};
 return {port, get: () => current, set: (change: Partial<QuestView>) => {current = {...current, ...change};}};
}
async function run(source: string, port: QuestPort, signal = new AbortController().signal) {
 const p = parseQuestProgram(source), progress: number[] = [];
 await runQuestSteps(p.steps, port, signal, i => progress.push(i), p.lines);
 return progress;
}

test('compiles legacy pet branches, rename and battle selection with strict operands', () => {
 const p = parseQuestProgram('ifpet 1,=,玛蕾菲雅,+2\nend\nchname 宠物1,二转MM\nifpet 2,!=,空位,done\nchpet 5\nlabel done\nend');
 assert.deepEqual(p.steps[0], {kind: 'ifpet', slot: 0, operator: '=', text: '玛蕾菲雅', target: 2, relative: true});
 assert.deepEqual(p.steps[2], {kind: 'assaRenamePet', slot: 0, name: '二转MM'});
 assert.deepEqual(p.steps[3], {kind: 'ifpet', slot: 1, operator: '!=', text: '空位', target: 5});
 assert.deepEqual(p.steps[4], {kind: 'assaBattlePet', slot: 4});
 for (const s of ['ifpet 0,=,空位,+1', 'ifpet 6,=,空位,+1', 'ifpet 1,>,空位,+1', 'ifpet 1,=,空位,+0', 'ifpet 1,=,空位,+1 extra', 'chname 宠物1, 名 字', 'chname 宠物1,名字,extra', 'chname 宠物1,abcdefghijklmnopq', 'chname 宠物1,名|字', 'chpet 1,2', 'chpet 0', 'chpet 6']) assert.throws(() => parseQuestProgram(`${s}\nend`), /第 1 行/, s);
});

test('ifpet uses exact displayed name and native slot, with empty and inverse conditions', async () => {
 const f = fixture(bag([{...pet(0), freeName: '二轉MM'}, pet(3)]));
 for (const [condition, expected] of [['1,=,二转MM', [0,2]], ['1,=,玛蕾菲雅', [0,1]], ['4,=,玛蕾菲雅', [0,2]], ['2,=,空位', [0,2]], ['2,!=,空位', [0,1]], ['4,!=,空位', [0,2]], ['1,=,二转', [0,1]]] as const) assert.deepEqual(await run(`ifpet ${condition},+2\nend\nend`, f.port), expected, condition);
 await assert.rejects(run('ifpet 1,=,空位,+2\nend\nend', fixture(null).port), /宠物/);
});

test('rename waits for a fresh Pets reply confirming freeName and never resends', async () => {
 const before = bag([pet(0)]), f = fixture(before), progress: string[] = [];
 f.port.renamePet = (snapshot, slot, name) => {assert.equal(snapshot, before); assert.equal(slot, 0); assert.equal(name, '二转MM'); progress.push('sent'); setTimeout(() => {assert.deepEqual(progress, ['sent']); f.set({pets: bag([{...pet(0), freeName: name}])});}, 15); return true;};
 assert.deepEqual(await run('chname 宠物1,二转MM\nend', f.port), [0,1]);
 assert.deepEqual(progress, ['sent']);
});

test('rename fails closed for missing, unauthorized, unsafe or changed results', async () => {
 for (const p of [null, bag([]), bag([{...pet(0), canRename: false}]), bag([{...pet(0), guard: true}]), bag([pet(0), pet(0)])]) {
  const f = fixture(p); let sends = 0; f.port.renamePet = () => {sends++; return true;};
  await assert.rejects(run('chname 宠物1,名字', f.port)); assert.equal(sends, 0);
 }
 const f = fixture(bag([pet(0)])); let sends = 0;
 f.port.renamePet = () => {sends++; f.set({pets: bag([{...pet(0), freeName: '别名'}])}); return true;};
 await assert.rejects(run('chname 宠物1,名字', f.port), /结果/); assert.equal(sends, 1);
});

test('battle selection waits for a fresh server reply and is idempotent', async () => {
 const before = bag([pet(0), pet(2)], 0), f = fixture(before); let sends = 0;
 f.port.setBattlePet = (snapshot, slot) => {assert.equal(snapshot, before); assert.equal(slot, 2); sends++; setTimeout(() => f.set({pets: bag([pet(0), {...pet(2), state: 'battle'}], 2)}), 10); return true;};
 assert.deepEqual(await run('chpet 3\nend', f.port), [0,1]); assert.equal(sends, 1);
 assert.deepEqual(await run('chpet 3\nend', f.port), [0,1]); assert.equal(sends, 1);
});

test('battle selection rejects unavailable, riding, dead, busy, malformed and wrong replies', async () => {
 for (const p of [null, bag([]), bag([pet(0)], -1, 0), bag([{...pet(0), hp: 0}]), bag([{...pet(0), state: 'mail'}]), bag([pet(0), pet(0)])]) {
  const f = fixture(p); let sends = 0; f.port.setBattlePet = () => {sends++; return true;};
  await assert.rejects(run('chpet 1', f.port)); assert.equal(sends, 0);
 }
 for (const change of [{moving: true}, {fighting: true}, {dialog: {} as any}, {shop: {} as any}]) {
  const f = fixture(bag([pet(0)])); f.set(change); let sends = 0; f.port.setBattlePet = () => {sends++; return true;};
  await assert.rejects(run('chpet 1', f.port)); assert.equal(sends, 0);
 }
 const f = fixture(bag([pet(0)])); let sends = 0;
 f.port.setBattlePet = () => {sends++; f.set({pets: bag([pet(0)], -1)}); return true;};
 await assert.rejects(run('chpet 1', f.port), /结果/); assert.equal(sends, 1);
});

test('rename accepts the traditional spelling of the pet selector', () => {
 assert.deepEqual(parseQuestProgram('chname 寵物1,二轉MM').steps, [{kind: 'assaRenamePet', slot: 0, name: '二轉MM'}]);
});

test('pet snapshots honor omitted zero slots, empty pet lists and cancellation', async () => {
 const omitted = {...pet(0)} as Partial<PetInfo>; delete omitted.slot; delete omitted.freeName;
 const f = fixture({t: 'Pets', battle: -1, ride: -1, pets: [omitted as PetInfo]});
 assert.deepEqual(await run('ifpet 1,=,玛蕾菲雅,+2\nend\nend', f.port), [0,2]);
 assert.deepEqual(await run('ifpet 1,=,空位,+2\nend\nend', fixture({t: 'Pets', battle: -1, ride: -1} as S2CPets).port), [0,2]);
 const controller = new AbortController(); let sends = 0;
 f.port.renamePet = () => {sends++; controller.abort(new Error('cancelled')); return true;};
 await assert.rejects(run('chname 宠物1,名字', f.port, controller.signal), /cancelled/); assert.equal(sends, 1);
});

test('ifpet accepts an exact native display name longer than the rename byte limit', async () => {
 const name = '玛蕾菲雅玛蕾菲雅玛蕾菲雅';
 assert.deepEqual(await run(`ifpet 1,=,${name},+2\nend\nend`, fixture(bag([pet(0, name)])).port), [0,2]);
});

test('battle selection does not mistake an inconsistent snapshot for an idempotent success', async () => {
 const f = fixture(bag([pet(0)], 0)); let sends = 0;
 f.port.setBattlePet = () => {sends++; return false;};
 await assert.rejects(run('chpet 1', f.port), /宠物|战宠/); assert.equal(sends, 0);
});

test('ifpet can compare a numeric pet nickname', async () => {
 const f = fixture(bag([{...pet(0), freeName: '123'}]));
 assert.deepEqual(await run('ifpet 1,=,123,+2\nend\nend', f.port), [0,2]);
});

test('ifpet treats the archived zero operand as an empty slot', async () => {
 const f = fixture(bag([{...pet(0), freeName: '0'}]));
 assert.deepEqual(await run('ifpet 1,!=,0,+2\nend\nend', f.port), [0,2]);
 assert.deepEqual(await run('ifpet 2,=,0,+2\nend\nend', f.port), [0,2]);
});

test('rename accepts only a bounded four-stat dotted numeric nickname', () => {
 assert.deepEqual(parseQuestProgram('chname 宠物1,34.10.9.7').steps, [{kind:'assaRenamePet', slot:0, name:'34.10.9.7'}]);
 for (const s of ['1.2.3', '1.2.3.4.5', 'a.2.3.4', '1234567890123.1.1.1']) assert.throws(() => parseQuestProgram(`chname 宠物1,${s}`));
});
