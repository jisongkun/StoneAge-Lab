import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';
import type { InvItem, S2CInventory } from '../src/proto.gen.ts';

const feather = (slot = 9, pile = 1): InvItem => ({slot, id: 13065, name: '精靈的羽毛', image: 24076, memo: '可飛行至福爾德村', level: 0, pile, type: 16, field: 2, target: 0, usable: true, equip: -1, params: '', damage: '', magic: '', magicMemo: '', magicMp: 0, magicField: 0, magicTarget: 0, magicDead: false, magicFunc: '', magicOption: '', flags: 0, alch: '', merged: false, jigsaw: ''});
const bag = (items: InvItem[]): S2CInventory => ({t: 'Inventory', gold: 0, items});
function fixture(items: InvItem[] = [feather()]) {
  let current: QuestView = {floor: 5001, x: 25, y: 13, floorRevision: 1, moving: false, fighting: false, corrected: 0, dialog: null, inventory: bag(items)};
  const calls: Array<[S2CInventory, InvItem]> = [];
  const port: QuestPort = {view: () => current, walk: () => 'blocked', interact: () => null, reply: () => false, stop: () => {}, useWarpItem: (inventory, item) => {calls.push([inventory, item]); return true;}};
  return {port, calls, get: () => current, set: (v: QuestView) => {current = v;}};
}
async function run(source: string, port: QuestPort, signal = new AbortController().signal, progress?: (i: number) => void) {
  const p = parseQuestProgram(source);
  return runQuestSteps(p.steps, port, signal, progress, p.lines);
}

test('rejects numeric, extra-argument and ambiguous useitem syntax', () => {
  assert.deepEqual(parseQuestProgram('useitem ?薩姆吉爾村\nwaitmap 5000,5').steps[0], {kind: 'assaUseItem', text: '薩姆吉爾村'});
  for (const s of ['useitem 13065', 'useitem ?', 'useitem ?123', 'useitem ?薩姆吉爾村,0', 'useitem ?薩姆吉爾村 0', 'useitem ?$name', 'useitem "?村"', 'useitem ?村\' comment']) assert.throws(() => parseQuestProgram(s), /第 1 行/, s);
});

test('waits for both fresh destination and the consumed inventory before continuing', async () => {
  const f = fixture([feather(9, 2)]), progress: number[] = [];
  f.port.useWarpItem = (inventory, item) => {
    f.calls.push([inventory, item]);
    setTimeout(() => f.set({...f.get(), floor: 5000, x: 45, y: 53, floorRevision: 2}), 5);
    setTimeout(() => {assert.deepEqual(progress, [0]); f.set({...f.get(), inventory: bag([feather(9, 1)])});}, 20);
    return true;
  };
  await run('useitem ?福尔德村\nwaitmap 5000,5', f.port, undefined, i => progress.push(i));
  assert.equal(f.calls.length, 1);
  assert.deepEqual(progress, [0, 1]);
});

test('accepts the omitted zero target field from the server protocol', async () => {
  const item = feather(); delete (item as Partial<InvItem>).target;
  const f = fixture([item]);
  f.port.useWarpItem = (inventory, chosen) => {f.calls.push([inventory, chosen]); f.set({...f.get(), floor: 5000, x: 45, y: 53, floorRevision: 2, inventory: bag([])}); return true;};
  await run('useitem ?福尔德村', f.port);
  assert.equal(f.calls.length, 1);
});

test('rejects absent, ambiguous, outside first bag page, and non-single-use candidates without sending', async () => {
  const variants = [[], [feather(24)], [feather(), feather(10)], [{...feather(), id: 13045}], [{...feather(), usable: false}], [{...feather(), field: 1}], [{...feather(), target: 1}], [{...feather(), type: 0}], [{...feather(), pile: 0}], [{...feather(), id: 42}], [feather(), {...feather(10), id: 42}]];
  for (const entries of variants) {
    const f = fixture(entries);
    await assert.rejects(run('useitem ?福尔德村', f.port));
    assert.equal(f.calls.length, 0);
  }
});

test('rejects busy states and missing server revision without sending', async () => {
  for (const update of [{moving: true}, {fighting: true}, {floorRevision: undefined}, {shop: {} as any}, {dialog: {} as any}]) {
    const f = fixture(); f.set({...f.get(), ...update});
    await assert.rejects(run('useitem ?福尔德村', f.port));
    assert.equal(f.calls.length, 0);
  }
});

test('rejects wrong destination or inventory decrement and never resends', async () => {
  for (const change of [
    {floor: 5000, x: 46, y: 53, floorRevision: 2, inventory: bag([])},
    {floor: 5000, x: 45, y: 53, floorRevision: 2, inventory: bag([feather(9, 2)])},
  ]) {
    const f = fixture(); f.port.useWarpItem = (inv, it) => {f.calls.push([inv, it]); f.set({...f.get(), ...change}); return true;};
    await assert.rejects(run('useitem ?福尔德村', f.port));
    assert.equal(f.calls.length, 1);
  }
});

test('does not accept a vanished floor revision as a fresh server arrival', async () => {
  const f = fixture();
  f.port.useWarpItem = (inv, it) => {f.calls.push([inv, it]); f.set({...f.get(), floor: 5000, x: 45, y: 53, floorRevision: undefined, inventory: bag([])}); return true;};
  await assert.rejects(run('useitem ?福尔德村', f.port));
  assert.equal(f.calls.length, 1);
});

test('waits if the consumed inventory arrives before the destination', async () => {
  const f = fixture(), progress: number[] = [];
  f.port.useWarpItem = (inv, it) => {
    f.calls.push([inv, it]); f.set({...f.get(), inventory: bag([])});
    setTimeout(() => {assert.deepEqual(progress, [0]); f.set({...f.get(), floor: 5000, x: 45, y: 53, floorRevision: 2});}, 20);
    return true;
  };
  await run('useitem ?福尔德村\nend', f.port, undefined, i => progress.push(i));
  assert.deepEqual(progress, [0, 1]);
  assert.equal(f.calls.length, 1);
});

test('cancellation after sending stops without repeating an unconfirmed use', async () => {
  const f = fixture(), controller = new AbortController();
  f.port.useWarpItem = (inv, it) => {f.calls.push([inv, it]); controller.abort(new Error('cancelled')); return true;};
  await assert.rejects(run('useitem ?福尔德村', f.port, controller.signal), /cancelled/);
  assert.equal(f.calls.length, 1);
});

test('bare useitem allows known complete literals and retains unique native confirmation', async () => {
  for (const name of ['智慧之果2','聪明的豆子3','鱼鳃草','福尔德村','精灵的羽毛','可单人瞬间飞行至福尔德村','飞行至福尔德村'])
    assert.deepEqual(parseQuestProgram('useitem '+name).steps[0], {kind:'assaUseItem',text:name,exact:true});
  for (const name of ['村','智慧之果','飞行至福','不存在','13065','福尔德村,1','福尔德村 1','$name','?'])
    assert.throws(()=>parseQuestProgram('useitem '+name),/第 1 行/,name);
  const f=fixture();
  f.port.useWarpItem=(inv,it)=>{f.calls.push([inv,it]); f.set({...f.get(),floor:5000,x:45,y:53,floorRevision:2,inventory:bag([])});return true;};
  await run('useitem 福尔德村',f.port);assert.equal(f.calls.length,1);
  const ambiguous=fixture([feather(),feather(10)]);
  await assert.rejects(run('useitem 福尔德村',ambiguous.port),/唯一/);assert.equal(ambiguous.calls.length,0);
  const wrongId=fixture([{...feather(),id:13061}]);
  await assert.rejects(run('useitem 福尔德村',wrongId.port),/唯一/);assert.equal(wrongId.calls.length,0);
  const renamed=fixture([{...feather(),name:'大精灵的羽毛'}]);
  await assert.rejects(run('useitem 精灵的羽毛',renamed.port),/唯一/);assert.equal(renamed.calls.length,0);
});
