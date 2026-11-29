import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';
import type { InvItem, S2CInventory } from '../src/proto.gen.ts';

const item = (slot: number, id: number, pile = 1): InvItem => ({slot, id, name: String(id), image: id, memo: '', level: 0, pile, type: 1, field: 0, target: 0, usable: false, equip: -1, params: '', damage: '', magic: '', magicMemo: '', magicMp: 0, magicField: 0, magicTarget: 0, magicDead: false, magicFunc: '', magicOption: '', flags: 0, alch: '', merged: false, jigsaw: ''});
const bag = (items: InvItem[], gold = 100): S2CInventory => ({t:'Inventory', gold, items});
function fixture(inventory: S2CInventory | null) {
 let current: QuestView = {floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null,inventory};
 const port: QuestPort = {view:() => current, walk:() => 'blocked', interact:() => null, reply:() => false, stop:() => {}};
 return {port, set: (change: Partial<QuestView>) => {current = {...current,...change};}};
}
async function run(source: string, port: QuestPort, signal = new AbortController().signal) {const p = parseQuestProgram(source); const progress:number[] = []; await runQuestSteps(p.steps, port, signal, i => progress.push(i), p.lines); return progress;}

test('moveitem maps literal first-page slots and rejects other forms', () => {
 assert.deepEqual(parseQuestProgram('moveitem 1,15\nMOVEITEM 9,10').steps, [{kind:'assaMoveItem',from:9,to:23},{kind:'assaMoveItem',from:17,to:18}]);
 for (const s of ['moveitem 0,1','moveitem 1,16','moveitem 1','moveitem 1,2,3','moveitem ?肉,2','moveitem 1-2,3','moveitem 1,2 trailing']) assert.throws(() => parseQuestProgram(s), /第 1 行/, s);
});

test('moveitem waits for a fresh authoritative inventory after moving or swapping', async () => {
 for (const before of [bag([item(9,1),item(11,3)]), bag([item(9,1),item(23,2),item(11,3)])]) {
  const f = fixture(before); let calls = 0;
  (f.port as any).moveItem = (snapshot: S2CInventory, from: number, to: number) => {assert.equal(snapshot,before); assert.deepEqual([from,to],[9,23]); calls++; setTimeout(() => f.set({inventory:bag([...(before.items.some(i => i.slot === 23) ? [item(9,2)] : []),item(23,1),item(11,3)])}),10); return true;};
  assert.deepEqual(await run('moveitem 1,15\nend',f.port),[0,1]); assert.equal(calls,1);
 }
});

test('moveitem accepts server-confirmed partial and complete stack merges', async () => {
 for (const after of [bag([item(9,1,2),item(23,1,8)]),bag([item(23,1,10)])]) {
  const f = fixture(bag([item(9,1,4),item(23,1,6)]));
  (f.port as any).moveItem = () => {f.set({inventory:after}); return true;};
  await run('moveitem 1,15',f.port);
 }
});

test('empty source and identical slots are no-ops', async () => {
 const f = fixture(bag([item(9,1)])); let calls=0; (f.port as any).moveItem = () => {calls++; return true;};
 await run('moveitem 2,1\nmoveitem 1,1',f.port); assert.equal(calls,0);
});

test('the native empty inventory frame may omit its item array', async () => {
 const f = fixture({t:'Inventory',gold:0} as S2CInventory);
 assert.deepEqual(await run('moveitem 1,15\nend',f.port), [0,1]);
});

test('moveitem refuses unsafe state and malformed snapshots before sending', async () => {
 for (const inventory of [null, bag([item(9,1),item(9,2)]), bag([item(9,1,0)])]) {
  const f=fixture(inventory); let calls=0; (f.port as any).moveItem=() => {calls++; return true;};
  await assert.rejects(run('moveitem 1,15',f.port)); assert.equal(calls,0);
 }
 for (const change of [{moving:true},{fighting:true},{dialog:{} as any},{shop:{} as any}]) {
  const f=fixture(bag([item(9,1)])); f.set(change); let calls=0; (f.port as any).moveItem=() => {calls++; return true;};
  await assert.rejects(run('moveitem 1,15',f.port)); assert.equal(calls,0);
 }
});

test('moveitem rejects unrelated changes or an incorrect result without retrying', async () => {
 for (const after of [bag([item(23,2)]), bag([item(23,1)],99), bag([item(23,1),item(10,2)]), bag([item(9,1)])]) {
  const f=fixture(bag([item(9,1)])); let calls=0;
  (f.port as any).moveItem=() => {calls++; f.set({inventory:after}); return true;};
  await assert.rejects(run('moveitem 1,15',f.port), /结果/); assert.equal(calls,1);
 }
});

test('moveitem stops when the character changes location during confirmation', async () => {
 const f=fixture(bag([item(9,1)])); let calls=0;
 (f.port as any).moveItem=() => {calls++; f.set({x:2,inventory:bag([item(23,1)])}); return true;};
 await assert.rejects(run('moveitem 1,15',f.port)); assert.equal(calls,1);
});

test('moveitem stops on cancellation or a refused native guard without retry', async () => {
 const f = fixture(bag([item(9,1)])); let calls=0;
 (f.port as any).moveItem=() => {calls++; return false;};
 await assert.rejects(run('moveitem 1,15',f.port), /不可用/); assert.equal(calls,1);
 const controller = new AbortController();
 (f.port as any).moveItem=() => {calls++; controller.abort(new Error('cancelled')); return true;};
 await assert.rejects(run('moveitem 1,15',f.port,controller.signal), /cancelled/); assert.equal(calls,2);
});

test('moveitem rejects fabricated out-of-range native slots even when bypassing the parser', async () => {
 const f=fixture(bag([item(9,1)])); let calls=0; (f.port as any).moveItem=() => {calls++; return true;};
 await assert.rejects(runQuestSteps([{kind:'assaMoveItem',from:9,to:8}],f.port,new AbortController().signal)); assert.equal(calls,0);
});
