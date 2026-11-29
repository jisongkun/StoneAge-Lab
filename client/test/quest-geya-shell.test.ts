import assert from "node:assert/strict";
import test from "node:test";
import { runGeyaShell, runGeyaCollectShells } from "../src/quest-geya-shell.ts";
import type { InvItem, PetInfo, QuestEntry, S2CNpcWindow } from "../src/proto.gen.ts";
import type { QuestPort, QuestView } from "../src/quest-runner.ts";

const item = (slot: number, id: number): InvItem => ({slot, id, name: String(id), image: 0, memo: "", level: 0, pile: 1, type: 0, field: 0, target: 0, usable: false, equip: -1, params: "", damage: "", magic: "", magicMemo: "", magicMp: 0, magicField: 0, magicTarget: 0, magicDead: false, magicFunc: "", magicOption: "", flags: 0, alch: "", merged: false, jigsaw: ""});
const reward: PetInfo = {slot: 0, name: "特洛昆", freeName: "", sprite: 100277, level: 1, exp: 0, nextExp: 0, hp: 20, maxHp: 20, atk: 1, def: 1, agi: 1, loyalty: 100, attrs: [], trans: 0, maxSkill: 0, skills: [], state: "rest", canRename: true, rideable: false, items: [], guard: false, ext: {} as PetInfo["ext"], rideInfo: ""};
function game(start: "fresh" | "active" | "done" = "fresh", items: InvItem[] = [], pets: PetInfo[] = [], received: PetInfo = reward) {
  let state: string | undefined = start === "fresh" ? undefined : start === "active" ? "进行中" : "已完成";
  let view: QuestView = {floor: 20401, x: 12, y: 14, corrected: 0, moving: false, fighting: false, dialog: null, inventory: {t: "Inventory", gold: 0, items}, pets: {t: "Pets", pets, ride: -1, battle: -1}};
  const visited: string[] = [];
  let stage = 0;
  const texts = [["想请教你一个问题", "谢谢，那就麻烦你了"], ["我从玛丽娜丝来到这加鲁卡", "你的癖好还真是与众不同"], ["上回托你找的贝壳", "太感激你了"]];
  const window = (text: string, seq: number): S2CNpcWindow => ({t: "NpcWindow", id: 11, seq, kind: "message", text, buttons: seq === 1 ? 4 : 1});
  const port: QuestPort = {
    view: () => view,
    walk: () => "blocked",
    interact(x, y) {
      const step = visited.at(-1) === "geya-merchant" ? 1 : state === "进行中" ? 2 : 0;
      assert.deepEqual([x, y], step === 1 ? [71, 97] : [12, 13]);
      stage = step;
      view = {...view, dialog: window(texts[step][0], 1)};
      return 11;
    },
    reply(win, button) {
      if (win.seq === 1 && button === 4) { view = {...view, dialog: window(texts[stage][1], 2)}; return true; }
      if (win.seq !== 2 || button !== 1) return false;
      if (stage === 0) state = "进行中";
      if (stage === 1) {
        const current = view.inventory!.items;
        const missing = (state === "已完成" ? 1 : 2) - current.filter(i => i.id === 2414).length;
        const added: InvItem[] = [];
        for (let slot = 9; added.length < missing; slot++) if (!current.some(i => i.slot === slot)) added.push(item(slot, 2414));
        view = {...view, inventory: {...view.inventory!, items: [...current, ...added]}};
      }
      if (stage === 2) {
        state = "已完成";
        const index = view.inventory!.items.findIndex(i => i.id === 2414);
        view = {...view, inventory: {...view.inventory!, items: view.inventory!.items.filter((_, i) => i !== index)}, pets: {...view.pets!, pets: [...view.pets!.pets, received]}};
      }
      view = {...view, dialog: null}; return true;
    },
    stop() {},
  };
  return { visited, host: {quests: () => state ? [{id: 6, state} as QuestEntry] : [], view: () => view, goto: async (destination: "geya-shell" | "geya-merchant") => {visited.push(destination); return port;}, verify: async (predicate: () => boolean) => predicate(), notice: () => {}}};
}

test("receives two shells, gives one to the youth, and verifies the new pet", async () => {
  const g = game();
  assert.deepEqual(await runGeyaShell(g.host, new AbortController().signal), reward);
  assert.deepEqual(g.visited, ["geya-shell", "geya-merchant", "geya-shell"]);
  assert.equal(g.host.view().inventory!.items.filter(i => i.id === 2414).length, 1);
});

test("an active quest with two shells skips the merchant", async () => {
  const g = game("active", [item(9,2414), item(10,2414)]);
  await runGeyaShell(g.host, new AbortController().signal);
  assert.deepEqual(g.visited, ["geya-shell"]);
});

test("an active quest with one shell obtains the missing shell before returning", async () => {
  const g = game("active", [item(9,2414)]);
  await runGeyaShell(g.host, new AbortController().signal);
  assert.deepEqual(g.visited, ["geya-merchant", "geya-shell"]);
});

test("does not report success when a different pet arrives despite a completed flag", async () => {
  const g = game("active", [item(9,2414), item(10,2414)], [], {...reward, sprite: 100250});
  await assert.rejects(runGeyaShell(g.host, new AbortController().signal), /宠物奖励/);
});

test("completed quests and insufficient bag or pet space do not start travel", async () => {
  for (const g of [game("done"), game("fresh", Array.from({length: 44}, (_, i) => item(i+9,100))), game("fresh", [], Array.from({length: 5}, (_, slot) => ({...reward, slot})))]) {
    await assert.rejects(runGeyaShell(g.host, new AbortController().signal));
    assert.deepEqual(g.visited, []);
  }
});

test("a fresh character reserves space for the letter leg before taking either task", async () => {
  const g = game("fresh", Array.from({length: 43}, (_, i) => item(i+9,100)));
  await assert.rejects(runGeyaShell(g.host, new AbortController().signal, true), /背包空位/);
  assert.deepEqual(g.visited, []);
});


test("collects only the missing shells for active and completed quests without changing quest state", async () => {
  for (const [status, initial, expected] of [["active", 0, 2], ["active", 1, 2], ["done", 0, 1]] as const) {
    const g = game(status, Array.from({length: initial}, (_, i) => item(9+i, 2414)), Array.from({length: 5}, (_, slot) => ({...reward, slot})));
    const before = g.host.quests()[0].state;
    assert.equal(await runGeyaCollectShells(g.host, new AbortController().signal), expected);
    assert.equal(g.host.view().inventory!.items.filter(i => i.id === 2414).length, expected);
    assert.equal(g.host.quests()[0].state, before);
    assert.deepEqual(g.visited, ["geya-merchant"]);
  }
});

test("already sufficient shells require no travel or interaction", async () => {
  for (const [status, initial] of [["active", 2], ["done", 1], ["done", 2]] as const) {
    const g = game(status, Array.from({length: initial}, (_, i) => item(9+i, 2414)));
    assert.equal(await runGeyaCollectShells(g.host, new AbortController().signal), initial);
    assert.deepEqual(g.visited, []);
  }
});

test("collection rejects unstarted quests and insufficient bag space before travelling", async () => {
  for (const g of [game("fresh"), game("active", Array.from({length: 44}, (_, i) => item(i+9, 100))), game("done", Array.from({length: 45}, (_, i) => item(i+9, 100)))]) {
    await assert.rejects(runGeyaCollectShells(g.host, new AbortController().signal));
    assert.deepEqual(g.visited, []);
  }
});


test("collection refuses a quest or inventory change while travelling", async () => {
  for (const kind of ["quest", "inventory"] as const) {
    const g = game("active");
    const host = {...g.host, goto: async (destination: "geya-shell" | "geya-merchant") => {
      const port = await g.host.goto(destination);
      if (kind === "quest") host.quests = () => [{id: 6, state: "已完成"} as QuestEntry];
      else host.view = () => ({...g.host.view(), inventory: {...g.host.view().inventory!, items: [item(9, 2414), item(10, 2414)]}});
      return port;
    }};
    await assert.rejects(runGeyaCollectShells(host, new AbortController().signal), /已变化/);
    assert.equal(g.host.view().inventory!.items.length, 0);
  }
});

test("collection requires a confirmed server result", async () => {
  const g = game("active");
  await assert.rejects(runGeyaCollectShells({...g.host, verify: async () => false}, new AbortController().signal), /尚未确认/);
});


test("shell collection does not require a pet snapshot or pet space", async () => {
  const g = game("active", [item(9, 2414), item(10, 2414)]);
  const host = {...g.host, view: () => ({...g.host.view(), pets: null})};
  assert.equal(await runGeyaCollectShells(host, new AbortController().signal), 2);
  assert.deepEqual(g.visited, []);
});
