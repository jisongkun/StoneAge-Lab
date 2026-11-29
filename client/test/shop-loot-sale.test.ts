import assert from 'node:assert/strict';
import test from 'node:test';
import { Shop } from '../src/shop.ts';
import { planLootSale, runLootSale, type LootSalePort } from '../src/shop-loot-sale.ts';
import type { InvItem, S2CInventory, S2CShopWindow, ShopItem } from '../src/proto.gen.ts';

const item = (slot: number, id: number, name: string, pile = 1) => ({slot, id, name, pile}) as InvItem;
const stock = (it: InvItem, price = 10) => ({slot: it.slot, name: it.name, pile: it.pile, price, sealed: false}) as ShopItem;
const bag = (items: InvItem[], gold = 0): S2CInventory => ({t:'Inventory', items, gold});
const window = (items: ShopItem[], maxGold = 1000): S2CShopWindow => ({t:'ShopWindow', id:7, seq:2, mode:'sell', items, maxGold} as S2CShopWindow);
const meat = item(9, 1234, '小块肉', 2), other = item(10, 1235, '普通的肉');

test('selects only verified drop IDs and matching sell rows, keeping dishes and quest shells', () => {
 const shell = item(11, 11878, '年代久远的壳');
 const protectedItems = [item(12,12825,'烤大贝壳'), item(13,11879,'千年龟的壳'), item(14,19722,'肉食性饲料一号'), item(15, 20201,'火山瑞德宝的肉'), item(16,2085,'人龙的肉'), item(17,2252,'巴朵兰恩的肉')];
 const items = [meat,shell,...protectedItems]; const win = window(items.map(i => stock(i)));
 assert.deepEqual(planLootSale(win,bag(items),'meat'), [{slot:9,id:1234,name:'小块肉',quantity:2,price:10}]);
 assert.deepEqual(planLootSale(win,bag(items),'shell'), [{slot:11,id:11878,name:'年代久远的壳',quantity:1,price:10}]);
 assert.deepEqual(planLootSale({...win, items:[{...stock(meat),name:'不同道具'}]},bag(items),'meat'), []);
 assert.equal(planLootSale(window([stock(meat)],20),bag([meat]),'meat')[0].quantity,2);
});

test('assistant sell sends exact full count through the active native sell list, with strict gold ceiling', () => {
 const win = window([stock(meat)]), replies: string[] = [];
 const shop = new Shop({gold:()=>0,level:()=>1,freeSlots:()=>1,reply:(_w,data)=>replies.push(data)});
 shop.show(win); assert.equal(shop.sellWindow,win);
 assert.equal(shop.sellFromAssistant({...win},9,2),false);
 assert.equal(shop.sellFromAssistant(win,9,3),false);
 assert.equal(shop.sellFromAssistant(win,9,2),true);
 assert.deepEqual(replies,['9|2']); assert.equal(shop.sellWindow,null);
 const capped = window([stock(meat)],20); shop.show(capped);
 assert.equal(shop.sellFromAssistant(capped,9,2),false);
 shop['pick'](0,capped.items[0]); assert.equal(shop.sellWindow,null);
});

test('each sale waits for both fresh matching window and exact inventory and gold', async () => {
 const before = bag([meat,other]); const first = window([stock(meat),stock(other)]);
 let current: ReturnType<LootSalePort['view']> = {window:first, inventory:before};
 const sent:number[] = [], confirmed:number[] = [];
 const port:LootSalePort = {view:()=>current,sell:(w,slot)=>{
   sent.push(slot); current = {...current!,window:null};
   if(slot===9) {setTimeout(()=>{current={window:null,inventory:bag([other],20)};},5);setTimeout(()=>{assert.deepEqual(sent,[9]);current={window:window([stock(other)]),inventory:bag([other],20)};},20);}
   else setTimeout(()=>{current={window:window([]),inventory:bag([],30)};},5);
   return true;
 }};
 await runLootSale(planLootSale(first,before,'meat'),port,new AbortController().signal,row=>confirmed.push(row.slot));
 assert.deepEqual(sent,[9,10]); assert.deepEqual(confirmed,[9,10]);
});

test('stops after a mismatched sale or cancellation without sending another', async () => {
 for (const cancel of [false,true]) {
  const before=bag([meat,other]); const first=window([stock(meat),stock(other)]); let current:ReturnType<LootSalePort['view']>={window:first,inventory:before};
  const controller=new AbortController(); let calls=0;
  const port:LootSalePort={view:()=>current,sell:()=>{calls++; current={window:window([stock(other)]),inventory:bag([other],19)}; if(cancel) controller.abort(); return true;}};
  await assert.rejects(runLootSale(planLootSale(first,before,'meat'),port,controller.signal)); assert.equal(calls,1);
 }
});

test('never silently reduces a stack near the gold limit', async () => {
 const before=bag([meat]); const win=window([stock(meat)],20); let calls=0;
 const port:LootSalePort={view:()=>({window:win,inventory:before}),sell:()=>{calls++;return true;}};
 await assert.rejects(runLootSale(planLootSale(win,before,'meat'),port,new AbortController().signal),/上限/);
 assert.equal(calls,0);
});

test('a changed shop or a timeout ends the batch without retrying', async () => {
 for (const changed of [true,false]) {
  const before=bag([meat]); const win=window([stock(meat)]); let current:ReturnType<LootSalePort['view']>={window:win,inventory:before}; let calls=0;
  const port:LootSalePort={view:()=>current,sell:()=>{calls++;current={window:changed?{...win,id:8}:null,inventory:before};return true;}};
  const original=Date.now; let now=0; Date.now=()=>now+=9000;
  try {await assert.rejects(runLootSale(planLootSale(win,before,'meat'),port,new AbortController().signal),changed?/窗口已改变/:/超时/);}
  finally {Date.now=original;}
  assert.equal(calls,1);
 }
});

test('equipped slot zero does not block sales, and equipment slots are never sale candidates', () => {
 const equipped=item(0,1234,'小块肉'); const first=bag([equipped,meat]);
 const win=window([stock(equipped),stock(meat)]);
 assert.deepEqual(planLootSale(win,first,'meat'),[{slot:9,id:1234,name:'小块肉',quantity:2,price:10}]);
});

test('a fresh shop list must also reflect the sold slot', async () => {
 const before=bag([meat,other]), win=window([stock(meat),stock(other)]); let current:ReturnType<LootSalePort['view']>={window:win,inventory:before};
 let calls=0; const port:LootSalePort={view:()=>current,sell:()=>{calls++;current={window:{...win},inventory:bag([other],20)};return true;}};
 const original=Date.now; let now=0; Date.now=()=>now+=9000;
 try {await assert.rejects(runLootSale(planLootSale(win,before,'meat'),port,new AbortController().signal));}
 finally {Date.now=original;}
 assert.equal(calls,1);
});
