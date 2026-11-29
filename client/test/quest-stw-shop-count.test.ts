import assert from "node:assert/strict";
import test from "node:test";
import type { InvItem, S2CInventory, S2CShopWindow } from "../src/proto.gen.ts";
import { runQuestSteps, type QuestPort, type QuestView } from "../src/quest-runner.ts";
import { parseQuestProgram } from "../src/quest-script.ts";
import { scanStwScript } from "../tools/stw-script.ts";

const feather = {id:13065,slot:9,pile:1,name:"精灵的羽毛",image:24076,memo:"可单人瞬间飞行至福尔德村"} as InvItem;
const shop = {t:"ShopWindow",id:80,mode:"buy",title:"巫女",items:[{name:feather.name, image:feather.image, price:2000, info:feather.memo, fame:-1}]} as S2CShopWindow;
const bag = (items: InvItem[] = [], gold = 3000): S2CInventory => ({t:"Inventory",items,gold});

function fixture(inventory: S2CInventory, window = shop) {
  let view: QuestView = {floor:5001,x:25,y:13,corrected:0,floorRevision:1,moving:false,fighting:false,dialog:null,inventory};
  const events: string[] = [];
  const port: QuestPort = {
    view: () => view, walk: () => "blocked", interact: () => null, reply: () => false, stop() {},
    openStwShop(x,y,title) {
      assert.deepEqual([x,y,title],[25,12,"巫女"]);
      events.push("open");
      view = {...view,shop:window};
      return window.id;
    },
    buy(expected,index,count) {
      assert.equal(expected,window);
      assert.deepEqual([index,count],[1,1]);
      events.push("buy");
      const gold = inventory.gold - 2000;
      const result = gold ? bag([feather],gold) : {t:"Inventory",items:[feather]} as S2CInventory;
      view = {...view,inventory:result,shop:{...window}};
      return true;
    },
    closeShop() { events.push("close"); view = {...view,shop:null}; return true; },
  };
  return {port,events};
}

async function run(source: string, port: QuestPort) {
  const {steps,lines} = parseQuestProgram(source);
  await runQuestSteps(steps,port,new AbortController().signal,undefined,lines);
}

test("STW purchases one verified Ford feather and receives the item and balance", async () => {
  const {port,events} = fixture(bag());
  await run("stwbuy(5001,25,13,1,1)",port);
  assert.deepEqual(events,["open","buy","close"]);
  const exact = fixture({t:"Inventory",gold:2000} as S2CInventory);
  await run("stwbuy(5001,25,13,1,1)",exact.port);
  assert.deepEqual(exact.events,["open","buy","close"]);
  assert.throws(() => parseQuestProgram("stwbuy(5001,25,13,2,1)"), /第 1 行/);
});

test("STW shop will not buy when the destination, price, or funds differ", async () => {
  for (const item of [{...shop.items[0],info:"可单人瞬间飞行至达那村"},{...shop.items[0],price:2001}]) {
    const {port,events} = fixture(bag(),{...shop,items:[item]});
    await assert.rejects(run("stwbuy(5001,25,13,1,1)",port), /第 1 行.*商品/);
    assert.deepEqual(events,["open"]);
  }
  const {port,events} = fixture(bag([],1999));
  await assert.rejects(run("stwbuy(5001,25,13,1,1)",port), /第 1 行.*金钱/);
  assert.deepEqual(events,["open"]);
});

async function count(condition: string, items: InvItem[]) {
  const {candidate} = scanStwScript(`${condition}\n正确跳转 足够\n结束\n标记 足够\n结束`);
  assert.ok(candidate);
  const {port} = fixture(bag(items));
  const lines: number[] = [];
  await runQuestSteps(candidate.steps,port,new AbortController().signal,index => { lines.push(candidate.lines[index]); },candidate.lines);
  return lines;
}

test("STW counts a single slot's pile and a range of unstacked items", async () => {
  assert.deepEqual(await count("道具数 9,>=,4",[{...feather,slot:17,pile:3}]),[2,3]);
  assert.deepEqual(await count("道具数 9,>=,4",[{...feather,slot:17,pile:4}]),[2,4,5]);
  const items=Array.from({length:15},(_,i)=>({...feather,slot:9+i}));
  assert.deepEqual(await count("道具数 1-15,==,15",items),[2,4,5]);
  assert.deepEqual(await count("道具数 1-15,==,15",items.slice(0,-1)),[2,3]);
  await assert.rejects(count("道具数 1-15,==,15",[{...feather,pile:2},...items.slice(1,-1)]),/第 2 行.*堆叠/);
  await assert.rejects(count("道具数 1-1,==,1",[{...feather,pile:2}]),/第 2 行.*堆叠/);
});
