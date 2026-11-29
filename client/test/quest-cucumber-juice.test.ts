import assert from "node:assert/strict";
import test from "node:test";
import { planCucumberJuice, runCucumberJuice } from "../src/quest-cucumber-juice.ts";
import type { InvItem, PetInfo, S2CInventory, S2CShopWindow } from "../src/proto.gen.ts";
import type { QuestPort, QuestView } from "../src/quest-runner.ts";

const ingredient = (slot: number, id: number): InvItem => ({
  slot, id, name: String(id), image: id, memo: "", level: 0, pile: 1,
  type: 20, field: 0, target: 0, usable: false, equip: -1, params: "", damage: "",
  magic: "", magicMemo: "", magicMp: 0, magicField: 0, magicTarget: 0, magicDead: false,
  magicFunc: "", magicOption: "", flags: 6, alch: "", merged: false, jigsaw: "",
});
const pet: PetInfo = {
  slot: 0, name: "乌力", freeName: "", sprite: 100250, level: 1, exp: 0, nextExp: 0, hp: 20,
  maxHp: 20, atk: 10, def: 10, agi: 10, loyalty: 100, attrs: [], trans: 0, maxSkill: 6,
  skills: [{slot: 1, id: 201, name: "料理", memo: "", field: 0, target: 0, func: "", option: ""}],
  state: "rest", canRename: true, rideable: false, items: [], guard: false, ext: {} as PetInfo["ext"], rideInfo: "",
};

function role(items: InvItem[], gold = 0): QuestView {
  return {floor: 1400, x: 70, y: 92, corrected: 0, moving: false, fighting: false, dialog: null,
    inventory: {t: "Inventory", gold, items}, pets: {t: "Pets", pets: [pet], ride: -1, battle: -1}};
}

test("the recipe charges only for missing ingredients and requires first-page space", () => {
  const cucumber = ingredient(13, 12141);
  assert.deepEqual(planCucumberJuice(role([cucumber], 120)).missing.map(item => item.id), [12209]);
  assert.throws(() => planCucumberJuice(role([cucumber], 119)), /120 石币/);
  assert.throws(() => planCucumberJuice(role([ingredient(24, 12141)], 220)), /第一页/);
  assert.throws(() => planCucumberJuice({...role([cucumber], 220), pets: {t: "Pets", pets: [], battle: -1, ride: -1}}), /会料理的宠物/);
});

test("materials already in the bag can be cooked in another village without shopping", async () => {
  const view = role([ingredient(11, 12141), ingredient(17, 12209)]);
  const output = {...ingredient(9, 12871), name: "多多产的小黄瓜汁", merged: true};
  const inventory: S2CInventory = {t: "Inventory", gold: 0, items: [output]};
  let nativeRequests = 0;
  const port: QuestPort = {
    view: () => view,
    walk: () => { throw new Error("already owns both materials"); },
    say: () => { throw new Error("already owns both materials"); },
    interact: () => null,
    reply: () => false,
    stop() {},
    async mix(_before, _pets, petSlot, skillSlot, slots) {
      nativeRequests++;
      assert.deepEqual([petSlot, skillSlot, slots], [0, 1, [11, 17]]);
      view.inventory = inventory;
      return {result: {t: "PetSkillResult", ok: true, pet: 0, skill: 1}, inventory};
    },
  };
  assert.equal(await runCucumberJuice(port, new AbortController().signal, () => {}), output);
  assert.equal(nativeRequests, 1);
});

test("a changed native shop price stops the recipe before any purchase", async () => {
  const view = {...role([ingredient(13, 12141)], 220), floor: 2009, x: 25, y: 37, direction: 6};
  const stock = {name: "多多的好喝的水", price: 121, image: 24144, level: 0,
    info: "水4", sealed: false, slot: 0, pile: 0, fame: -1};
  const shop: S2CShopWindow = {t: "ShopWindow", id: 100, seq: 1, mode: "buy", title: "地方特产品贩卖员",
    msg: "", main: "", what: "", level: "", realy: "", full: "", stone: "", sellOnly: false,
    maxGold: 0, fame: 0, rest: 0, items: Array.from({length: 28}, () => stock)};
  let purchases = 0;
  const port: QuestPort = {
    view: () => view,
    walk: () => "blocked",
    turn(direction) { view.direction = direction; return true; },
    say: () => { view.shop = shop; return true; },
    interact: () => null,
    reply: () => false,
    buy: () => { purchases++; return false; },
    stop() {},
  };
  await assert.rejects(runCucumberJuice(port, new AbortController().signal, () => {}), /商店的料理材料或价格已变化/);
  assert.equal(purchases, 0);
});

test("seafood recipes plan one portion, charging only for missing ingredients", async () => {
  const {cookingRecipes, planCooking} = await import("../src/quest-cucumber-juice.ts");
  const sashimi = cookingRecipes["marinus-sashimi"];
  assert.deepEqual(planCooking(sashimi, role([], 690)).missing.map(i => i.id), [12065, 12069, 12073, 12077, 12081]);
  assert.throws(() => planCooking(sashimi, role([], 689)), /690 石币/);
  const fish = ingredient(9, 12065);
  assert.deepEqual(planCooking(cookingRecipes["marinus-roe"], role([fish], 25)).missing.map(i => i.id), [12053]);
  assert.throws(() => planCooking(cookingRecipes["marinus-roe"], role([ingredient(24, 12053)], 175)), /第一页/);
});

test("seafood cooking uses one set of actual materials and reports the actual result", async () => {
  const {cookingRecipes, runCooking, cookingResult} = await import("../src/quest-cucumber-juice.ts");
  const view = role([12065, 12069, 12073, 12077, 12081].map((id, i) => ingredient(9+i, id)));
  const returned = {...ingredient(9, 12073), name: "大王花枝", merged: true};
  const inventory: S2CInventory = {t: "Inventory", gold: 0, items: [returned]};
  let calls = 0;
  const port: QuestPort = {
    view: () => view, walk: () => { throw Error("不需要买材料"); }, interact: () => null, reply: () => false, stop() {},
    async mix(_before, _pets, _petSlot, _skillSlot, slots) {
      calls++; assert.deepEqual(slots, [9, 10, 11, 12, 13]); view.inventory = inventory;
      return {result: {t: "PetSkillResult", ok: true, pet: 0, skill: 1}, inventory};
    },
  };
  const output = await runCooking(cookingRecipes["marinus-sashimi"], port, new AbortController().signal, () => {});
  assert.equal(calls, 1);
  assert.equal(output, returned);
  assert.match(cookingResult(cookingRecipes["marinus-sashimi"], output), /返还材料.*大王花枝/);
});

test("roe buys fish and egg from the correct native shops before one mix", async () => {
  const {cookingRecipes, runCooking} = await import("../src/quest-cucumber-juice.ts");
  let view: QuestView = {...role([], 175), floor: 2009, x: 25, y: 17, direction: 2};
  const purchases: [number, number, number][] = [];
  const fish = {name: "高级鱼", price: 150, image: 24088, level: 0, info: "鱼4", sealed: false, slot: 4, pile: 0, fame: -1};
  const egg = {...fish, name: "高级的蛋", price: 25, image: 24081, info: "鸡蛋4", slot: 8};
  let mixes = 0;
  const port: QuestPort = {
    view: () => view,
    walk(x, y) { view = {...view, x, y}; return "started"; },
    turn(direction) { view = {...view, direction}; return true; },
    say() {
      assert.equal(view.direction, 5, "只面向柜台正对面的商人");
      const row = view.y === 17 ? fish : egg;
      view = {...view, shop: {t: "ShopWindow", id: view.y!, seq: 1, mode: "buy", title: view.y === 17 ? "超商的鱼店" : "超商的肉店",
        msg: "", main: "", what: "", level: "", realy: "", full: "", stone: "", sellOnly: false,
        maxGold: 0, fame: 0, rest: 0, items: Array.from({length: 20}, () => row)}};
      return true;
    },
    buy(win, index, quantity) {
      purchases.push([view.y!, index, quantity]);
      const row = win.items[index-1], slot = 9 + view.inventory!.items.length;
      view = {...view, shop: {...win}, inventory: {...view.inventory!, gold: view.inventory!.gold - row.price,
        items: [...view.inventory!.items, {...ingredient(slot, view.y === 17 ? 12065 : 12053), name: row.name, image: row.image}]}};
      return true;
    },
    closeShop() { view = {...view, shop: null}; return true; },
    interact: () => null, reply: () => false, stop() {},
    async mix(before, _pets, petSlot, skillSlot, slots) {
      mixes++;
      assert.deepEqual([petSlot, skillSlot, slots], [0, 1, [9, 10]]);
      const output = {...ingredient(9, 12914), name: "青鱼子", merged: true};
      const inventory = {...before, items: [output]}; view = {...view, inventory};
      return {result: {t: "PetSkillResult", ok: true, pet: 0, skill: 1}, inventory};
    },
  };
  const result = await runCooking(cookingRecipes["marinus-roe"], port, new AbortController().signal, () => {});
  assert.deepEqual(purchases, [[17, 4, 1], [15, 8, 1]]);
  assert.equal(mixes, 1);
  assert.equal(result.id, 12914);
});

test("sashimi verifies every required fish-shop item before buying any", async () => {
  const {cookingRecipes, runCooking} = await import("../src/quest-cucumber-juice.ts");
  let view: QuestView = {...role([], 690), floor: 2009, x: 25, y: 17, direction: 2};
  const row = {name: "高级鱼", price: 150, image: 24088, level: 0, info: "鱼4", sealed: false, slot: 0, pile: 0, fame: -1};
  let purchases = 0;
  const port: QuestPort = {
    view: () => view, walk: () => "blocked", turn(direction) { view = {...view, direction}; return true; },
    say() {
      view = {...view, shop: {t: "ShopWindow", id: 7, seq: 1, mode: "buy", title: "超商的鱼店",
        msg: "", main: "", what: "", level: "", realy: "", full: "", stone: "", sellOnly: false,
        maxGold: 0, fame: 0, rest: 0, items: Array.from({length: 20}, () => row)}};
      return true;
    },
    buy: () => { purchases++; return false; }, interact: () => null, reply: () => false, stop() {},
  };
  await assert.rejects(runCooking(cookingRecipes["marinus-sashimi"], port, new AbortController().signal, () => {}), /材料或价格已变化/);
  assert.equal(purchases, 0);
});

test("an omitted empty inventory item list still permits material planning", async () => {
  const {cookingRecipes, planCooking} = await import("../src/quest-cucumber-juice.ts");
  const view = role([], 175);
  view.inventory = {...view.inventory!, items: undefined as unknown as InvItem[]};
  assert.deepEqual(planCooking(cookingRecipes["marinus-roe"], view).missing.map(i => i.id), [12065, 12053]);
});
