import assert from 'node:assert/strict';
import test from 'node:test';
import { consumableMode, mayMatchConsumable } from '../src/quest-consumables.ts';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';
import type { InvItem, S2CInventory } from '../src/proto.gen.ts';

const herb = (id = 1721, name = '鱼鳃草', slot = 9, pile = 3): InvItem => ({
  slot, id, name, pile, image: 23028, memo: '', level: 0, type: 16,
  field: 0, target: 0, usable: true, equip: -1, params: '', damage: '',
  magic: '', magicMemo: '', magicMp: 0, magicField: 0, magicTarget: 0,
  magicDead: false, magicFunc: '', magicOption: '', flags: 0, alch: '', merged: false, jigsaw: '',
});
const bag = (items: InvItem[]): S2CInventory => ({ t: 'Inventory', gold: 0, items });
function fixture(items: InvItem[], after: InvItem[]) {
  let state: QuestView = { floor: 200, x: 101, y: 1018, floorRevision: 1, corrected: 0, moving: false, fighting: false, dialog: null, inventory: bag(items) };
  let sends = 0;
  const port: QuestPort = { view: () => state, walk: () => 'blocked', interact: () => null, reply: () => false, stop() {},
    useConsumableItem(_inventory, chosen) {
      assert.equal(chosen.id, 1721);
      sends++;
      state = { ...state, inventory: bag(after) };
      return true;
    },
  };
  return { port, sends: () => sends };
}
async function run(port: QuestPort) {
  const p = parseQuestProgram('useitem ?鱼腮草\nend');
  await runQuestSteps(p.steps, port, new AbortController().signal, undefined, p.lines);
}

test('archived fish-gill spelling maps only to the canonical item and its stack mode', () => {
  assert.equal(mayMatchConsumable('鱼腮草', 'stack', true), true);
  assert.equal(mayMatchConsumable('鱼腮草', 'stack'), false);
  assert.throws(() => parseQuestProgram('useitem 鱼腮草'));
  assert.equal(consumableMode(1721, '鱼鳃草', '鱼腮草'), 'stack');
  assert.equal(consumableMode(1722, '水肺草', '鱼腮草'), undefined);
  assert.equal(consumableMode(1721, '鱼腮草', '鱼腮草'), undefined);
  assert.equal(consumableMode(1721, '鱼鳃草', '鱼腮'), undefined);
});

test('archived fish-gill use consumes the entire pile and checks the full result', async () => {
  const good = fixture([herb()], []);
  await run(good.port);
  assert.equal(good.sends(), 1);
  const partial = fixture([herb()], [herb(1721, '鱼鳃草', 9, 2)]);
  await assert.rejects(run(partial.port), /消耗结果不符/);
  assert.equal(partial.sends(), 1);
});

test('archived spelling refuses incorrect IDs and ambiguous bag candidates', async () => {
  for (const entries of [[herb(1722)], [herb(), herb(1721, '鱼鳃草', 10)], [herb(), herb(9999, '鱼腮草', 10)]]) {
    const f = fixture(entries, []);
    await assert.rejects(run(f.port));
    assert.equal(f.sends(), 0);
  }
});
