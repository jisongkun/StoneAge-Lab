import assert from "node:assert/strict";
import test from "node:test";
import { runLumber } from "../src/quest-lumber.ts";
import type { InvItem } from "../src/proto.gen.ts";
import type { QuestPort, QuestView } from "../src/quest-runner.ts";

const item = (slot: number, id: number): InvItem => ({slot, id, name: String(id), image: 0, memo: "", level: 0, pile: 1, type: 0, field: 0, target: 0, usable: false, equip: -1, params: "", damage: "", magic: "", magicMemo: "", magicMp: 0, magicField: 0, magicTarget: 0, magicDead: false, magicFunc: "", magicOption: "", flags: 0, alch: "", merged: false, jigsaw: ""});

test("recognizes an already completed quest and reward without travelling", async () => {
  const reward = item(9, 2481);
  const view: QuestView = {floor: 3000, x: 114, y: 68, corrected: 0, moving: false, fighting: false, dialog: null, inventory: {t: "Inventory", gold: 20000, items: [reward]}};
  const host = {quests: () => [{id: 13, state: "已完成"}], view: () => view, level: () => 15,
    goto: async () => { throw new Error("unexpected travel"); }, verify: async (f: () => boolean) => f(),
    gather: async (_port: QuestPort, _signal: AbortSignal) => {}, notice: () => {}};
  await assert.rejects(runLumber(host, new AbortController().signal), /该角色已完成伐木任务/);
});

function game(start: "start" | "letter" | "empty" | "water" | "axe" | "intro" | "permit" = "start", logs = 0, fault = "") {
  const starts = {start: [], letter: [2466], empty: [2466,2463], water: [2466,2464], axe: [2465], intro: [2467,2484], permit: [2478,2484]};
  let state: string | undefined = start === "start" ? undefined : ["intro", "permit"].includes(start) ? "已完成" : "进行中";
  let view: QuestView = {floor: 3300, x: 60, y: 74, corrected: 0, moving: false, fighting: false, dialog: null,
    inventory: {t: "Inventory", gold: 123, items: [...starts[start], ...Array(logs).fill(2468)].map((id, n) => item(n + 9, id))}};
  const visited: string[] = [];
  const has = (id: number) => view.inventory!.items.some(i => i.id === id);
  const add = (id: number) => { const items = view.inventory!.items; let slot = 9; while (items.some(i => i.slot === slot)) slot++; view = {...view, inventory: {...view.inventory!, items: [...items, item(slot,id)]}}; };
  const drop = (...ids: number[]) => { view = {...view, inventory: {...view.inventory!, items: view.inventory!.items.filter(i => !ids.includes(i.id))}}; };
  const messages: Record<string, [string, string, number, number]> = {
    start: ["可以说是樵夫第二条命", "哦哦！你愿意帮我吗", 60,75], letter: ["这不是巴尔的委托书", "看来你准备好了", 12,11],
    empty: ["这的确是哈恩先生的水壶", "我知道了，请等一下", 32,29], water: ["提来了嘛", "做好了", 12,11],
    axe: ["这不是哈恩做的石斧", "真是太感谢了", 60,75], intro: ["这是介绍信嘛", "这是采伐许可证", 114,69],
    redeem: ["你带了这么多来", "特别的奖赏", 114,69],
  };
  let phase = "";
  const window = (text: string, seq: number) => ({t: "NpcWindow" as const, id: 11, seq, kind: "message" as const, text, buttons: seq === 1 ? 4 : 1});
  const port: QuestPort = {view: () => view, walk: () => "blocked", stop() {},
    interact(x,y) {
      const route = visited.at(-1);
      phase = route === "lumber-bal" ? has(2465) ? "axe" : "start" : route === "lumber-haen" ? has(2464) ? "water" : "letter" : route === "lumber-water" ? "empty" : has(2467) ? "intro" : "redeem";
      const m = messages[phase]; assert.deepEqual([x,y], [m[2],m[3]]);
      view = {...view, dialog: window(m[0],1)}; return 11;
    },
    reply(win, button) {
      if (win.seq === 1 && button === 4) {view = {...view, dialog: window(messages[phase][1],2)}; return true;}
      if (win.seq !== 2 || button !== 1) return false;
      if (phase === "start") {add(2466); state = "进行中";}
      if (phase === "letter") add(2463);
      if (phase === "empty") {drop(2463); add(2464);}
      if (phase === "water") {drop(2464,2466); add(2465);}
      if (phase === "axe") {drop(2465); add(2467); add(2484); state = "已完成";}
      if (phase === "intro") {drop(2467); add(2478); if (fault === "lost-broken") drop(2484);}
      if (phase === "redeem") {drop(2478,2468); if (fault !== "no-reward") add(2481); view = {...view, inventory: {...view.inventory!, gold: view.inventory!.gold + (fault === "wrong-gold" ? 0 : 20000)}};}
      view = {...view, dialog: null}; return true;
    }};
  const host = {quests: () => state ? [{id:13,state}] : [], view: () => view, level: () => 15,
    goto: async (route: import("../src/quest-lumber.ts").LumberRoute) => {visited.push(route); return port;},
    verify: async (f: () => boolean) => f(), notice: () => {},
    gather: async (_port: QuestPort, signal: AbortSignal) => { signal.throwIfAborted(); while (view.inventory!.items.filter(i => i.id === 2468).length < 14) add(2468); }};
  return {host, visited};
}

test("completes every exchange and earns a bracelet and exactly 20000 stone", async () => {
  const g = game();
  assert.equal((await runLumber(g.host, new AbortController().signal)).id, 2481);
  assert.deepEqual(g.visited, ["lumber-bal", "lumber-haen", "lumber-water", "lumber-haen", "lumber-bal", "lumber-saisan", "lumber-field", "lumber-saisan"]);
  assert.equal(g.host.view().inventory!.gold, 20123);
  assert.deepEqual(g.host.view().inventory!.items.map(i => i.id).sort(), [2481,2484]);
});

test("resumes all witnessed checkpoints, including partial and complete wood", async () => {
  for (const [stage, logs, routes] of [
    ["letter",0,["lumber-haen","lumber-water","lumber-haen","lumber-bal","lumber-saisan","lumber-field","lumber-saisan"]],
    ["empty",0,["lumber-water","lumber-haen","lumber-bal","lumber-saisan","lumber-field","lumber-saisan"]],
    ["water",0,["lumber-haen","lumber-bal","lumber-saisan","lumber-field","lumber-saisan"]],
    ["axe",0,["lumber-bal","lumber-saisan","lumber-field","lumber-saisan"]],
    ["intro",0,["lumber-saisan","lumber-field","lumber-saisan"]],
    ["permit",4,["lumber-field","lumber-saisan"]],
    ["permit",15,["lumber-saisan"]],
  ] as const) {
    const g = game(stage,logs);
    assert.equal((await runLumber(g.host,new AbortController().signal)).id,2481);
    assert.deepEqual(g.visited,routes);
    assert.equal(g.host.view().inventory!.items.filter(i => i.id === 2468).length,0);
  }
});

test("halts when a transaction changes an unrelated tracked item or lacks the exact reward or stone", async () => {
  for (const fault of ["lost-broken", "wrong-gold", "no-reward"]) {
    const g = game(fault === "lost-broken" ? "intro" : "permit", fault === "lost-broken" ? 0 : 14, fault);
    await assert.rejects(runLumber(g.host, new AbortController().signal), /尚未确认/);
  }
});

test("rejects invalid initial states and aborts before travelling", async () => {
  const low = game(); low.host.level = () => 14;
  await assert.rejects(runLumber(low.host,new AbortController().signal), /等级/);
  assert.deepEqual(low.visited,[]);
  const bad = game("permit", 1); bad.host.quests = () => [{id:13,state:"进行中"}];
  await assert.rejects(runLumber(bad.host,new AbortController().signal), /不明确/);
  assert.deepEqual(bad.visited,[]);
  const aborted = game(); const controller = new AbortController(); controller.abort();
  await assert.rejects(runLumber(aborted.host,controller.signal)); assert.deepEqual(aborted.visited,[]);
});

test("does not redeem if gathering changes the permit or another task item", async () => {
  const g = game("permit",0);
  const old = g.host.gather;
  g.host.gather = async (port, signal) => {
    await old(port, signal);
    const inv = g.host.view().inventory!;
    inv.items = inv.items.filter(i => i.id !== 2484);
  };
  await assert.rejects(runLumber(g.host,new AbortController().signal), /任务|道具/);
  assert.deepEqual(g.visited,["lumber-field"]);
});

test("requires space for unstackable wood and refuses contradictory or malformed inventory", async () => {
  const full = game();
  full.host.view().inventory!.items.push(...Array.from({length:30}, (_, i) => item(i + 9, 100)));
  await assert.rejects(runLumber(full.host,new AbortController().signal), /背包空位/);
  assert.deepEqual(full.visited,[]);
  const contradictory = game("permit"); contradictory.host.view().inventory!.items.push(item(20,2481));
  await assert.rejects(runLumber(contradictory.host,new AbortController().signal), /不明确/);
  assert.deepEqual(contradictory.visited,[]);
  const stacked = game("permit",1); stacked.host.view().inventory!.items.find(i => i.id === 2468)!.pile = 2;
  await assert.rejects(runLumber(stacked.host,new AbortController().signal), /木材堆叠/);
  assert.deepEqual(stacked.visited,[]);
});

test("accepts additional wood from battles during travel but refuses a decrease", async () => {
  for (const [change, succeeds] of [[1,true],[-1,false]] as const) {
    const g = game("permit",14);
    const original = g.host.goto;
    g.host.goto = async route => {
      const port = await original(route);
      const items = g.host.view().inventory!.items;
      if (route === "lumber-saisan") {
        if (change > 0) items.push(item(40,2468));
        else items.splice(items.findIndex(i => i.id === 2468),1);
      }
      return port;
    };
    if (succeeds) {
      assert.equal((await runLumber(g.host,new AbortController().signal)).id,2481);
      assert.equal(g.host.view().inventory!.items.filter(i => i.id === 2468).length,0);
    } else await assert.rejects(runLumber(g.host,new AbortController().signal), /变化/);
  }
});

test("accepts the fourteenth log on the final step into the field", async () => {
  const g = game("permit",13), original = g.host.goto;
  g.host.goto = async route => {
    const port = await original(route);
    if (route === "lumber-field") g.host.view().inventory!.items.push(item(40,2468));
    return port;
  };
  assert.equal((await runLumber(g.host,new AbortController().signal)).id,2481);
  assert.deepEqual(g.visited,["lumber-field","lumber-saisan"]);
});
