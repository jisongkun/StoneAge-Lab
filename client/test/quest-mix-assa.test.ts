import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';
import type { InvItem, PetInfo, S2CInventory, S2CPets } from '../src/proto.gen.ts';

const item = (slot: number, id: number, pile = 1, flags = 6, merged = false): InvItem => ({slot, id, name: String(id), image: id, memo: '', level: 0, pile, type: flags & 4 ? 20 : 1, field: 0, target: 0, usable: false, equip: -1, params: '', damage: '', magic: '', magicMemo: '', magicMp: 0, magicField: 0, magicTarget: 0, magicDead: false, magicFunc: '', magicOption: '', flags, alch: '', merged, jigsaw: ''});
const bag = (items: InvItem[]): S2CInventory => ({t: 'Inventory', gold: 100, items});
const pets = (id = 201): S2CPets => ({t: 'Pets', battle: -1, ride: -1, pets: [{slot: 0, name: 'pet', freeName: '', sprite: 1, level: 1, exp: 0, nextExp: 0, hp: 10, maxHp: 10, atk: 1, def: 1, agi: 1, loyalty: 100, attrs: [], trans: 0, maxSkill: 7, skills: [{slot: 1, id, name: '', memo: '', field: 0, target: 0, func: '', option: ''}], state: 'rest', canRename: true, rideable: false, items: [], guard: false, ext: {} as PetInfo['ext'], rideInfo: ''}]});
function fixture(inv = bag([item(9, 1, 2), item(13, 2), item(17, 3)]), ps = pets()) {
 let current: QuestView = {floor: 1, x: 1, y: 1, moving: false, fighting: false, corrected: 0, dialog: null, inventory: inv, pets: ps};
 let calls = 0;
 const port: QuestPort = {view: () => current, walk: () => 'blocked', interact: () => null, reply: () => false, stop: () => {}};
 const change = (update: Partial<QuestView>) => {current = {...current, ...update};};
 const succeed = (after: S2CInventory) => { (port as any).mix = async (before: S2CInventory, petData: S2CPets, p: number, s: number, slots: number[]) => {calls++; assert.equal(before, inv); assert.equal(petData, ps); assert.deepEqual([p, s, slots], [0, 1, [9, 13, 17]]); change({inventory: after}); return {result: {t:'PetSkillResult', ok: true, pet: p, skill: s}, inventory: after};}; };
 return {port, change, succeed, calls: () => calls};
}
async function run(source: string, port: QuestPort) {const p = parseQuestProgram(source); await runQuestSteps(p.steps, port, new AbortController().signal, undefined, p.lines);}

test('LL compiles only literal unique first-page slots and maps one-based indices', () => {
 assert.deepEqual(parseQuestProgram('LL 1,2,1|5|9\nll 2,3,1|2').steps, [
  {kind:'assaMix', petSlot:0, skillSlot:1, slots:[9,13,17]}, {kind:'assaMix', petSlot:1, skillSlot:2, slots:[9,10]}]);
 for (const s of ['LL 0,2,1|2', 'LL 6,2,1|2', 'LL 1,0,1|2', 'LL 1,8,1|2', 'LL 1,2,0|2', 'LL 1,2,1|16', 'LL 1,2,1', 'LL 1,2,1|1', 'LL 1,2,1|2-3', 'LL 1,2,肉|2', 'LL 1,料理,1|2', 'LL 1,2,1|2,3', 'LL 1,2,1|2 trailing']) assert.throws(() => parseQuestProgram(s), /第 1 行/, s);
});

test('LL accepts an evidenced new merged item with consumed stacks and sorts slots', async () => {
 const f = fixture(); f.succeed(bag([item(9, 1), item(10, 99, 1, 6, true)]));
 await run('LL 1,2,9|1|5\nend', f.port); assert.equal(f.calls(), 1);
});

test('LL allows a returned ingredient only when a new merged object proves it', async () => {
 const f = fixture(); f.succeed(bag([item(9, 1), item(10, 2, 1, 6, true)]));
 await run('LL 1,2,1|5|9', f.port); assert.equal(f.calls(), 1);
});

test('LL refuses absent or unsafe state before calling native mix', async () => {
 const variants: Array<(f: ReturnType<typeof fixture>) => void> = [
  f => f.change({inventory: null}), f => f.change({pets: null}), f => f.change({moving:true}), f => f.change({fighting:true}), f => f.change({shop:{} as any}), f => f.change({dialog:{} as any}),
  f => f.change({pets:pets(200)}), f => f.change({pets:{...pets(), pets:[]}}), f => f.change({pets:{...pets(), pets:[{...pets().pets[0], hp:0}]}}),
  f => f.change({inventory:bag([item(9,1), item(13,2)])}), f => f.change({inventory:bag([item(9,1), item(13,2), item(17,3,1,2)])}),
  f => f.change({inventory:bag([item(9,1), item(13,2), item(17,3,1,4)])}), f => f.change({inventory:bag(Array.from({length:45}, (_,i) => item(9+i,i+1)))}),
 ];
 for (const modify of variants) {const f = fixture(); let sends=0; (f.port as any).mix = async () => {sends++; throw Error('unexpected');}; modify(f); await assert.rejects(run('LL 1,2,1|5|9', f.port)); assert.equal(sends,0);}
});

test('LL fails without retry for mismatched replies, stale snapshots, missing consumption or unmarked products', async () => {
 for (const variant of ['wrongPet','wrongSkill','failed','stale','staleView','missing','unmerged','extra','changedPets','changedFloor','changedPosition','corrected','reenteredFloor']) {
  const f = fixture(); let calls=0; (f.port as any).mix = async (_i: S2CInventory, _p: S2CPets) => {
   calls++; const after = variant === 'missing' ? bag([item(9,1,2),item(10,99,1,6,true)]) : variant === 'unmerged' ? bag([item(9,1),item(10,99)]) : variant === 'extra' ? bag([item(9,1),item(10,99,1,6,true),item(11,42)]) : bag([item(9,1),item(10,99,1,6,true)]);
   if (variant !== 'stale' && variant !== 'staleView') f.change({inventory:after});
   if (variant === 'changedPets') f.change({pets:pets()});
   if (variant === 'changedFloor') f.change({floor:2});
   if (variant === 'changedPosition') f.change({x:2});
   if (variant === 'corrected') f.change({corrected:1});
   if (variant === 'reenteredFloor') f.change({floorRevision:1});
   return {result:{t:'PetSkillResult',ok:variant !== 'failed',pet:variant === 'wrongPet'?1:0,skill:variant === 'wrongSkill'?2:1},inventory:variant === 'stale' ? _i : after};
  };
  await assert.rejects(run('LL 1,2,1|5|9',f.port), undefined, variant); assert.equal(calls,1,variant);
 }
});

test('LL handles zero-valued protocol fields omitted by the server and preserves equipment', async () => {
 const equipped = {...item(0,77)} as Partial<InvItem>; delete equipped.slot;
 const before = bag([equipped as InvItem, item(9,1), item(13,2), item(17,3)]); delete (before as Partial<S2CInventory>).gold;
 const after = bag([equipped as InvItem, item(9,99,1,6,true)]); delete (after as Partial<S2CInventory>).gold;
 const f = fixture(before); f.succeed(after);
 await run('LL 1,2,1|5|9',f.port); assert.equal(f.calls(),1);
});

test('LL supports an explicitly selected processing skill with non-cooking ingredients', async () => {
 const f = fixture(bag([item(9,1,1,2),item(13,2,1,2),item(17,3,1,2)]), pets(200));
 f.succeed(bag([item(9,99,1,2,true)])); await run('LL 1,2,1|5|9',f.port); assert.equal(f.calls(),1);
});

test('LL cannot count an unchanged preexisting merged ingredient as proof of a returned product', async () => {
 const f = fixture(bag([item(9,1,1,6,true),item(13,2),item(17,3)]));
 f.succeed(bag([item(9,1,1,6,true)]));
 await assert.rejects(run('LL 1,2,1|5|9',f.port)); assert.equal(f.calls(),1);
});
