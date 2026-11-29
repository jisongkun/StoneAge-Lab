import assert from 'node:assert/strict';
import test from 'node:test';
import { hasFishingStock, runFishing } from '../src/quest-fishing.ts';
import type { InvItem } from '../src/proto.gen.ts';
import type { QuestPort, QuestView } from '../src/quest-runner.ts';

const item = (slot: number, id: number): InvItem => ({slot, id, name: String(id), image: 0, memo: '', level: 0, pile: 1, type: 0, field: 0, target: 0, usable: false, equip: -1, params: '', damage: '', magic: '', magicMemo: '', magicMp: 0, magicField: 0, magicTarget: 0, magicDead: false, magicFunc: '', magicOption: '', flags: 0, alch: '', merged: false, jigsaw: ''});

test('delivers the best existing fishing rod once and reports actual rewards', async () => {
  let view: QuestView = {floor: 2000, x: 40, y: 64, corrected: 0, moving: false, fighting: false, dialog: null,
    inventory: {t: 'Inventory', gold: 42, items: [item(9,2433),item(10,2434)]}};
  const route: string[] = [];
  const port: QuestPort = {view: () => view, walk: () => 'blocked', stop() {},
    interact(x,y) {assert.deepEqual([x,y],[40,63]); view = {...view, dialog: {t:'NpcWindow', id:9, seq:1, kind:'message', buttons:4, text:'啊！这正是我梦想已久的钓竿啊！'}}; return 9;},
    reply(win,button) {
      if (win.seq === 1 && button === 4) {view = {...view,dialog:{...win,seq:2,buttons:1,text:'嗯、这个是不错的钓竿\n钓竿职人依据材料、可以做出\n非常好的钓竿。\n为了报答你\n刚刚在鱼网上抓到的鱼就当成礼物送你吧。'}}; return true;}
      if (win.seq !== 2 || button !== 1) return false;
      view = {...view,dialog:null,inventory:{...view.inventory!,items:[item(9,2433),item(10,2437),item(11,11872),item(12,11872),item(13,11863)]}}; return true;
    }};
  const host = {view: () => view, goto: async (destination: string) => {route.push(destination); return port;},
    gather: async () => {throw new Error('unexpected gathering');}, waitForDay: async () => {throw new Error('unexpected day wait');},
    verify: async (check: () => boolean) => check(), notice: () => {}};
  const result = await runFishing(host,new AbortController().signal);
  assert.equal(result.rod.id,2434);
  assert.deepEqual(result.rewards.map(r => [r.item.id,r.count]),[[2437,1],[11872,2],[11863,1]]);
  assert.deepEqual(route,['fishing-elder-marinas']);
});

function game(initial: number[], floor = 2000, fault = '') {
  let view: QuestView = {floor, x: 10, y: 10, corrected: 0, moving: false, fighting: false, dialog: null,
    inventory: {t:'Inventory',gold:123,items:initial.map((id,n) => item(n+9,id))}};
  let phase = '', crafted = 0, days = 0;
  const visited: string[] = [], gathered: string[] = [];
  const count = (id: number) => view.inventory!.items.filter(i => i.id === id).length;
  const add = (id: number) => {const xs=view.inventory!.items; let slot=9; while(xs.some(i=>i.slot===slot)) slot++; view={...view,inventory:{...view.inventory!,items:[...xs,item(slot,id)]}};};
  const drop = (id: number) => {const xs=view.inventory!.items, target=xs.find(i=>i.id===id)!; view={...view,inventory:{...view.inventory!,items:xs.filter(i=>i!==target)}};};
  const plans = [[2569,2572,2432],[2569,2573,2432],[2569,2574,2433],[2570,2572,2433],[2570,2573,2433],[2571,2572,2433],[2570,2574,2434],[2571,2573,2434],[2571,2574,2434]];
  const goods: Record<number,number[]> = {2432:[2435,11874,11863],2433:[2436,11873,11863],2434:[2437,11872,11872,11863]};
  const port: QuestPort = {view:()=>view,walk:()=> 'blocked',stop(){},
    interact(x,y) {
      phase=visited.at(-1)==='fishing-craft'?'craft':'elder';
      assert.deepEqual([x,y],phase==='craft'?(view.floor===2000?[77,109]:[77,93]):(view.floor===2000?[40,63]:[34,62]));
      view={...view,dialog:{t:'NpcWindow',id:9,seq:1,kind:'message',buttons:4,text:phase==='craft'?'咦？\n你拿那个材料来希望我\n把它做成钓竿吗？':'啊！这正是我梦想已久的钓竿啊！'}}; return 9;
    },
    reply(win,button) {
      if(win.seq===1 && button===4) {view={...view,dialog:{...win,seq:2,buttons:1,text:phase==='craft'?'好了！完成了！':'刚刚在鱼网上抓到的鱼就当成礼物送你吧。'}}; return true;}
      if(win.seq!==2 || button!==1) return false;
      if(phase==='craft') {const [r,l,p]=plans.find(([r,l])=>count(r)&&count(l))!; drop(r); drop(l); add(p); crafted=p;}
      else {const rod=[2434,2433,2432].find(count)!; drop(rod); for(const id of goods[rod]) if(fault!=='missing-reward' || id!==11863) add(id); if(fault==='wrong-money') view={...view,inventory:{...view.inventory!,gold:124}};}
      view={...view,dialog:null}; return true;
    }};
  const host={view:()=>view, goto:async(destination: import('../src/quest-fishing.ts').FishingRoute)=>{visited.push(destination); if(destination==='fishing-elder-marinas') view={...view,floor:2000}; if(destination==='fishing-elder-karu') view={...view,floor:4000}; return port;},
    gather:async(kind:'rod'|'line',_p:QuestPort,signal:AbortSignal)=>{signal.throwIfAborted(); gathered.push(kind); add(kind==='rod'?2569:2574);},
    waitForDay:async(signal:AbortSignal)=>{signal.throwIfAborted();days++;}, verify:async(check:()=>boolean)=>check(),notice:()=>{}};
  return {host,visited,gathered, crafted:()=>crafted,days:()=>days};
}

test('crafts according to the first matching native recipe and redeems one rod', async () => {
  for (const [stock,expectedRod,expectedFish] of [
    [[2569,2572],2432,2435], [[2569,2573],2432,2435], [[2569,2574],2433,2436],
    [[2570,2572],2433,2436], [[2570,2573],2433,2436], [[2571,2572],2433,2436],
    [[2570,2574],2434,2437], [[2571,2573],2434,2437], [[2571,2574],2434,2437],
    [[2569,2570,2572,2574],2432,2435],
  ] as const) {
    const g=game([...stock]); const result=await runFishing(g.host,new AbortController().signal);
    assert.equal(g.crafted(),expectedRod); assert.equal(result.rod.id,expectedRod); assert.equal(result.rewards[0].item.id,expectedFish);
    assert.deepEqual(g.visited,['fishing-craft','fishing-elder-marinas']); assert.deepEqual(g.gathered,[]); assert.equal(g.days(),1);
  }
});

test('collects only missing stock in rod then line order with the ring equipped', async () => {
  const g=game([]); g.host.view().inventory!.items.push(item(3,2481));
  const result=await runFishing(g.host,new AbortController().signal);
  assert.equal(result.rod.id,2433); assert.deepEqual(g.gathered,['rod','line']);
  assert.deepEqual(g.visited,['fishing-rod','fishing-line','fishing-craft','fishing-elder-marinas']);
  const partial=game([2569]); await runFishing(partial.host,new AbortController().signal); assert.deepEqual(partial.gathered,['line']);
});

test('resumes an existing rod in Karu without day wait or materials', async () => {
  const g=game([2432],4000); const result=await runFishing(g.host,new AbortController().signal);
  assert.equal(result.rod.id,2432); assert.deepEqual(g.visited,['fishing-elder-karu']); assert.equal(g.days(),0);
});

test('requires ring only when gathering a new blank and enough space before travelling', async () => {
  const absent=game([]); await assert.rejects(runFishing(absent.host,new AbortController().signal),/手环/); assert.deepEqual(absent.visited,[]);
  const full=game([2481,...Array(42).fill(100)]); await assert.rejects(runFishing(full.host,new AbortController().signal),/背包空位/); assert.deepEqual(full.visited,[]);
  const delivery=game([2434,...Array(42).fill(100)]); await assert.rejects(runFishing(delivery.host,new AbortController().signal),/背包空位/); assert.deepEqual(delivery.visited,[]);
});

test('does not report delivery without all rewards and exact unchanged money', async () => {
  for(const fault of ['missing-reward','wrong-money']) {
    const g=game([2434],2000,fault); await assert.rejects(runFishing(g.host,new AbortController().signal),/尚未确认/);
  }
});

test('aborts before movement and rejects malformed or ambiguous inventory', async () => {
  const g=game([2433]); const controller=new AbortController();controller.abort(); await assert.rejects(runFishing(g.host,controller.signal));assert.deepEqual(g.visited,[]);
  const malformed=game([2433]);malformed.host.view().inventory!.items[0].pile=2;
  await assert.rejects(runFishing(malformed.host,new AbortController().signal),/状态无效/); assert.deepEqual(malformed.visited,[]);
});

test('does not craft when collected materials change while waiting for daylight', async () => {
  const g=game([2569,2574]);
  g.host.waitForDay=async () => {const inv=g.host.view().inventory!; inv.items=inv.items.filter(i=>i.id!==2569); inv.items.push(item(9,2570));};
  await assert.rejects(runFishing(g.host,new AbortController().signal),/道具.*变化/);
  assert.deepEqual(g.visited,['fishing-craft']);
});

test('retains a snapshot of the crafted rod even if the later view mutates', async () => {
  const g=game([2569,2574]), original=g.host.goto;
  g.host.goto=async route=>{if(route==='fishing-elder-marinas') g.host.view().inventory!.items.find(i=>i.id===2433)!.name='changed';return original(route);};
  const result=await runFishing(g.host,new AbortController().signal);
  assert.equal(result.rod.name,'2433');
});


test('stock checks the entire server bag, including the final page', () => {
  const g=game([]), v=g.host.view();
  v.inventory!.items.push(item(53,2574));
  assert.equal(hasFishingStock(v,'line'),true);
  assert.equal(hasFishingStock(v,'rod'),false);
});

test('waits for daylight only after reaching the craftsperson', async () => {
  const g=game([2569,2574]);
  g.host.waitForDay=async () => {assert.deepEqual(g.visited,['fishing-craft']);};
  const result=await runFishing(g.host,new AbortController().signal);
  assert.equal(result.rod.id,2433);
});

test('an existing rod outside both villages travels to a nearest village before the elder', async () => {
  const g=game([2432],100), original=g.host.goto;
  g.host.goto=async route=>{const port=await original(route); if(route==='fishing-craft') g.host.view().floor=4000;return port;};
  const result=await runFishing(g.host,new AbortController().signal);
  assert.equal(result.rod.id,2432);
  assert.deepEqual(g.visited,['fishing-craft','fishing-elder-karu']);
  assert.equal(g.days(),0);
});
