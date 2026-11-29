import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';
import type { InvItem, S2CInventory, S2CShopWindow } from '../src/proto.gen.ts';

const goods = {name: '布衣', level: 1, price: 20, image: 10, info: '', sealed: false, slot: 0, pile: 0, fame: -1};
const shop: S2CShopWindow = {t: 'ShopWindow', id: 7, seq: 2, mode: 'buy', title: '巫女', msg: '', main: '', what: '', level: '', realy: '', full: '', stone: '', sellOnly: false, maxGold: 0, fame: 0, rest: 0, items: [goods]};
const item = (pile: number): InvItem => ({slot: 9, id: 10, name: '布衣', image: 10, memo: '', level: 1, pile, type: 0, field: 0, target: 0, usable: false, equip: 0, params: '', damage: '', magic: '', magicMemo: '', magicMp: 0, magicField: 0, magicTarget: 0, magicDead: false, magicFunc: '', magicOption: '', flags: 0, alch: '', merged: false, jigsaw: ''});
const inventory = (gold: number, items: InvItem[] = []): S2CInventory => ({t: 'Inventory', gold, items});
const source = 'say buy\nwaitdlg 巫女,1,5\nbuy 1,1';
function game() {
  let current: QuestView = {floor: 1, x: 1, y: 1, moving: false, fighting: false, corrected: 0, dialog: null, inventory: inventory(100)};
  const buys: unknown[] = [], closed: unknown[] = [];
  const port: QuestPort = {
    view: () => current, walk: (x, y) => { current = {...current, x, y}; return 'started'; },
    interact: () => null, reply: () => false, say: () => { current = {...current, shop}; return true; }, stop: () => {},
    buy: (window, index, quantity) => { buys.push([window, index, quantity]); current = {...current, inventory: inventory(current.inventory!.gold - 20, [item((current.inventory!.items[0]?.pile ?? 0) + 1)]), shop: {...window}}; return true; },
    closeShop: window => { closed.push(window); current = {...current, shop: null}; return true; },
  };
  return {port, buys, closed, get: () => current, set: (v: QuestView) => {current = v;}};
}
async function run(text: string, port: QuestPort, progress?: (index: number) => void) {
  const p = parseQuestProgram(text);
  await runQuestSteps(p.steps, port, new AbortController().signal, progress, p.lines);
}

test('compiles only two literal bounded buy operands', () => {
  assert.deepEqual(parseQuestProgram(source).steps[2], {kind: 'assaBuy', index: 1, quantity: 1});
  for (const bad of ['buy 0,1', 'buy 1,0', 'buy 1,46', 'buy 1,1,2', 'buy 1,$n', 'buy -1,1', 'buy(1,1)', 'buy 999999999999999999,1']) {
    assert.throws(() => parseQuestProgram(bad), /第 1 行/, bad);
  }
});

test('buy verifies inventory and refreshed shop before next buy or walking', async () => {
  const g = game();
  await run(`${source}\nbuy 1,1\nwalkpos 2,1`, g.port);
  assert.equal(g.buys.length, 2);
  assert.deepEqual(g.buys.map(([,i,q]: any) => [i,q]), [[1,1], [1,1]]);
  assert.equal(g.closed.length, 1);
  assert.equal(g.get().x, 2);
  assert.equal(g.get().inventory?.items[0].pile, 2);
});

test('buy refuses wildcard, replacement, unavailable item and unsupported fame without sending', async () => {
  for (const variant of ['wildcard', 'replacement', 'missing', 'fame', 'moving'] as const) {
    const g = game();
    const text = variant === 'wildcard' ? 'say buy\nwaitdlg ?,0,5\nbuy 1,1' : source;
    await assert.rejects(run(text, g.port, index => {
      if (index !== 2) return;
      const current = g.get();
      if (variant === 'replacement') g.set({...current, shop: {...shop}});
      if (variant === 'missing') g.set({...current, shop: {...shop, items: []}});
      if (variant === 'fame') g.set({...current, shop: {...shop, items: [{...goods, fame: 1}]}});
      if (variant === 'moving') g.set({...current, moving: true});
    }));
    assert.equal(g.buys.length, 0, variant);
  }
});

test('buy rejects wrong inventory delta and does not close or retry', async () => {
  for (const after of [inventory(81, [item(1)]), inventory(80, []), inventory(80, [item(2)])]) {
    const g = game();
    g.port.buy = (window) => {g.buys.push(window); g.set({...g.get(), inventory: after, shop: {...window}}); return true;};
    await assert.rejects(run(`${source}\nwalkpos 2,1`, g.port));
    assert.equal(g.buys.length, 1);
    assert.equal(g.closed.length, 0);
  }
});

test('buy checks matched goods, funds, bag capacity and authoritative inventory before sending', async () => {
  for (const variant of ['missing', 'fame', 'sealed', 'negative', 'funds', 'full', 'inventory'] as const) {
    const g = game();
    g.port.say = () => {
      const inv = variant === 'inventory' ? null : variant === 'funds' ? inventory(19) : variant === 'full' ? inventory(100, Array.from({length: 45}, (_, i) => ({...item(1), slot: 9 + i}))) : inventory(100);
      const selected = variant === 'fame' ? {...goods, fame: 0} : variant === 'sealed' ? {...goods, sealed: true} : variant === 'negative' ? {...goods, price: -1} : goods;
      g.set({...g.get(), inventory: inv, shop: {...shop, items: variant === 'missing' ? [] : [selected]}});
      return true;
    };
    await assert.rejects(run(source, g.port), undefined, variant);
    assert.equal(g.buys.length, 0, variant);
  }
});

test('buy refuses a different NPC or mode in the purchase response', async () => {
  for (const replacement of [{...shop, id: 8}, {...shop, mode: 'sell'}]) {
    const g = game();
    g.port.buy = () => {g.buys.push(1); g.set({...g.get(), inventory: inventory(80, [item(1)]), shop: replacement}); return true;};
    await assert.rejects(run(`${source}\nwalkpos 2,1`, g.port), /商店已变化/);
    assert.equal(g.buys.length, 1);
    assert.equal(g.closed.length, 0);
  }
});

test('only the verified post-purchase shop can be closed for walking', async () => {
  const g = game();
  await assert.rejects(run('say buy\nwaitdlg 巫女,1,5\nwalkpos 2,1', g.port), /商店/);
  assert.equal(g.closed.length, 0);
  const changed = game();
  await assert.rejects(run(`${source}\nwalkpos 2,1`, changed.port, index => {
    if (index === 3) changed.set({...changed.get(), shop: {...changed.get().shop!}});
  }), /商店/);
  assert.equal(changed.closed.length, 0);
});

test('buy cancellation stops waiting without retrying or closing the shop', async () => {
  const g = game(), controller = new AbortController();
  g.port.buy = () => {g.buys.push(1); controller.abort(new Error('cancelled')); return true;};
  const p = parseQuestProgram(source);
  await assert.rejects(runQuestSteps(p.steps, g.port, controller.signal), /cancelled/);
  assert.equal(g.buys.length, 1);
  assert.equal(g.closed.length, 0);
});

test('does not accept a stale inventory when the shop refresh arrives', async () => {
  const g = game(), controller = new AbortController();
  g.port.buy = window => {
    const before = g.get().inventory!;
    g.set({...g.get(), inventory: inventory(80, [item(1)])});
    setTimeout(() => g.set({...g.get(), inventory: before, shop: {...window}}), 60);
    setTimeout(() => controller.abort(new Error('cancelled')), 140);
    return true;
  };
  const p = parseQuestProgram(source);
  await assert.rejects(runQuestSteps(p.steps, g.port, controller.signal), /cancelled/);
});

test('runner refuses forged out-of-range buy steps before sending', async () => {
  for (const quantity of [0, 46, 1.5]) {
    const g = game(), p = parseQuestProgram(source);
    const buy = p.steps[2];
    if (buy.kind !== 'assaBuy') throw new Error('unexpected step');
    buy.quantity = quantity;
    await assert.rejects(runQuestSteps(p.steps, g.port, new AbortController().signal));
    assert.equal(g.buys.length, 0);
  }
});

test('print preserves the verified shop through buying and walking but not a replaced window', async () => {
  const g = game(), messages: string[] = [];
  g.port.printNotice = text => {messages.push(text); return true;};
  await run('say buy\nwaitdlg 巫女,1,5\nprint 准备购买\nbuy 1,1\nprint 已买到\nbuy 1,1\nprint 准备离开\nwalkpos 2,1', g.port);
  assert.deepEqual(messages, ['准备购买','已买到','准备离开']);
  assert.equal(g.buys.length, 2); assert.equal(g.closed.length, 1); assert.equal(g.get().x, 2);
  const replaced = game(); replaced.port.printNotice = () => true;
  await assert.rejects(run('say buy\nwaitdlg 巫女,1,5\nprint 准备购买\nbuy 1,1', replaced.port,
    index => {if (index === 3) replaced.set({...replaced.get(), shop:{...shop}});}), /商店/);
  assert.equal(replaced.buys.length, 0);
});

test('clear screen preserves verified shop state and still rejects replacement', async () => {
  const g=game();g.port.clearChat=()=>true;
  await run('say buy\nwaitdlg 巫女,1,5\ncls\nbuy 1,1\ncls\nwalkpos 2,1',g.port);
  assert.equal(g.buys.length,1);assert.equal(g.closed.length,1);assert.equal(g.get().x,2);
  const replaced=game();replaced.port.clearChat=()=>true;
  await assert.rejects(run('say buy\nwaitdlg 巫女,1,5\ncls\nbuy 1,1',replaced.port,index=>{
    if(index===3)replaced.set({...replaced.get(),shop:{...shop}});
  }),/商店/);
  assert.equal(replaced.buys.length,0);
});
