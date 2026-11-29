import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';
import type { InvItem, S2CInventory } from '../src/proto.gen.ts';

const memo = '在特定的地点可以隐藏行踪，  不遇到敌人';
function solar(slot = 9, id = 18546): InvItem {
  return {
    slot, id, name: `太阳神的首饰 Lv ${id - 18545}`, memo, level: (id - 18545) * 40,
    pile: 1, image: 22030, type: 10, field: 2, target: 0, usable: false, equip: 3,
    params: '', damage: '', magic: '', magicMemo: '', magicMp: 0, magicField: 0,
    magicTarget: 0, magicDead: false, magicFunc: '', magicOption: '', flags: 0,
    alch: '杂', merged: false, jigsaw: '',
  };
}
const bag = (items: InvItem[]): S2CInventory => ({ t: 'Inventory', gold: 0, items });
function fixture(items: InvItem[]) {
  let current: QuestView = {
    floor: 100, x: 1, y: 2, floorRevision: 1, corrected: 0,
    moving: false, fighting: false, dialog: null, inventory: bag(items),
  };
  let sends = 0;
  const port: QuestPort = {
    view: () => current, walk: () => 'blocked', interact: () => null, reply: () => false,
    stop() {}, useConsumableItem: () => { sends++; return true; },
  };
  return {
    port, get: () => current, set: (patch: Partial<QuestView>) => { current = { ...current, ...patch }; },
    sends: () => sends, mark: () => { sends++; },
  };
}
async function run(source: string, port: QuestPort, signal = new AbortController().signal) {
  const program = parseQuestProgram(source);
  await runQuestSteps(program.steps, port, signal, undefined, program.lines);
}

test('supported bare and question-mark no-encounter literals keep distinct existing ASTs', () => {
  assert.deepEqual(parseQuestProgram('useitem ?不遇到敌人\nuseitem 不遇到敌人').steps, [
    { kind: 'assaUseItem', text: '不遇到敌人' }, { kind: 'assaUseItem', text: '不遇到敌人', exact: true },
  ]);
  for (const source of ['useitem 不遇到', 'useitem ?不遇到敌人,1', 'useitem 不遇到敌人,1', 'useitem 太阳神首饰']) {
    assert.throws(() => parseQuestProgram(source), /第 1 行/);
  }
});

test('equips one uniquely identified solar accessory and confirms full inventory', async () => {
  for (const source of ['useitem ?不遇到敌人', 'useitem 不遇到敌人']) {
    for (const id of [18546, 18547, 18548]) {
      const f = fixture([solar(9, id)]);
      f.port.useConsumableItem = (snapshot, item) => {
        assert.equal(snapshot, f.get().inventory);
        f.mark(); f.set({ inventory: bag([{ ...item, slot: 3 }]) }); return true;
      };
      await run(source, f.port);
      assert.equal(f.sends(), 1);
    }
  }
  const other = { ...solar(3), id: 99, name: '其他饰品', memo: '其他', type: 9 };
  const f = fixture([solar(9), other]);
  f.port.useConsumableItem = (_snapshot, item) => {
    f.mark(); f.set({ inventory: bag([other, { ...item, slot: 4 }]) }); return true;
  };
  await run('useitem ?不遇到敌人', f.port);
  assert.equal(f.sends(), 1);
});

test('already equipped target is idempotent and ambiguous or unsupported matches do not send', async () => {
  const already = fixture([solar(3)]);
  await run('useitem ?不遇到敌人', already.port);
  assert.equal(already.sends(), 0);
  for (const items of [
    [], [solar(9), solar(10)], [solar(3), solar(9)], [{ ...solar(9), id: 20126 }],
    [{ ...solar(9), memo: '别的，不遇到敌人' }], [{ ...solar(9), name: '假的' }],
    [solar(9), { ...solar(3), id: 1, name: '物品甲', memo: '', type: 9 },
      { ...solar(4), id: 2, name: '物品乙', memo: '', type: 8 }],
  ]) {
    const f = fixture(items);
    await assert.rejects(run('useitem 不遇到敌人', f.port));
    assert.equal(f.sends(), 0);
  }
});

test('unrelated or wrong-slot equipment receipts and cancellation never succeed or retry', async () => {
  for (const updated of [bag([]), bag([solar(10)]), bag([solar(3), solar(10)])]) {
    const f = fixture([solar()]);
    f.port.useConsumableItem = () => { f.mark(); f.set({ inventory: updated }); return true; };
    await assert.rejects(run('useitem ?不遇到敌人', f.port));
    assert.equal(f.sends(), 1);
  }
  const f = fixture([solar()]), controller = new AbortController();
  f.port.useConsumableItem = () => { f.mark(); controller.abort(new Error('停止')); return true; };
  await assert.rejects(run('useitem ?不遇到敌人', f.port, controller.signal), /停止/);
  assert.equal(f.sends(), 1);
});

test('server refusal without inventory receipt never counts as success or resends', async () => {
  const f = fixture([solar()]);
  await assert.rejects(run('useitem ?不遇到敌人', f.port, AbortSignal.timeout(60)), /timeout|timed out/i);
  assert.equal(f.sends(), 1);
  assert.deepEqual(f.get().inventory?.items.map(item => [item.slot, item.id]), [[9, 18546]]);
});

test('rejects off-page, busy, invalid snapshot, and character movement before confirming', async () => {
  for (const change of [{ moving: true }, { fighting: true }, { dialog: {} as any }, { shop: {} as any }, { floorRevision: undefined }]) {
    const f = fixture([solar()]); f.set(change);
    await assert.rejects(run('useitem 不遇到敌人', f.port));
    assert.equal(f.sends(), 0);
  }
  for (const items of [[solar(24)], [{ ...solar(), pile: 2 }], [{ ...solar(), level: 1 }],
    [{ ...solar(), field: 0 }], [{ ...solar(), target: 1 }]]) {
    const f = fixture(items);
    await assert.rejects(run('useitem 不遇到敌人', f.port));
    assert.equal(f.sends(), 0);
  }
  const f = fixture([solar()]);
  f.port.useConsumableItem = (_bag, item) => {
    f.mark(); f.set({ x: 2, inventory: bag([{ ...item, slot: 3 }]) }); return true;
  };
  await assert.rejects(run('useitem 不遇到敌人', f.port), /角色/);
  assert.equal(f.sends(), 1);
});
