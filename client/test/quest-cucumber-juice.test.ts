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
    turn: () => true,
    say: () => { view.shop = shop; return true; },
    interact: () => null,
    reply: () => false,
    buy: () => { purchases++; return false; },
    stop() {},
  };
  await assert.rejects(runCucumberJuice(port, new AbortController().signal, () => {}), /商店的料理材料或价格已变化/);
  assert.equal(purchases, 0);
});
