import assert from "node:assert/strict";
import test from "node:test";
import { runGeyaLetter } from "../src/quest-geya-letter.ts";
import type { InvItem, QuestEntry, S2CNpcWindow } from "../src/proto.gen.ts";
import type { QuestPort, QuestView } from "../src/quest-runner.ts";

const item = (slot: number, id: number): InvItem => ({slot, id, name: String(id), image: 0, memo: "", level: 0, pile: 1, type: 0, field: 0, target: 0, usable: false, equip: -1, params: "", damage: "", magic: "", magicMemo: "", magicMp: 0, magicField: 0, magicTarget: 0, magicDead: false, magicFunc: "", magicOption: "", flags: 0, alch: "", merged: false, jigsaw: ""});
function game(start: "fresh" | "active" | "done" = "fresh", items = [item(9, 2414)], giveReward = true) {
  let state: string | undefined = start === "fresh" ? undefined : start === "active" ? "进行中" : "已完成";
  let view: QuestView = {floor: 20401, x: 14, y: 11, corrected: 0, moving: false, fighting: false, dialog: null, inventory: {t: "Inventory", gold: 0, items}};
  const visited: string[] = [];
  let phase = "";
  const has = (id: number) => view.inventory!.items.some(i => i.id === id);
  const add = (id: number) => { const items = view.inventory!.items; let slot = 9; while (items.some(i => i.slot === slot)) slot++; view = {...view, inventory: {...view.inventory!, items: [...items, item(slot, id)]}}; };
  const drop = (...ids: number[]) => { view = {...view, inventory: {...view.inventory!, items: view.inventory!.items.filter(i => !ids.includes(i.id))}}; };
  const window = (text: string, seq: number): S2CNpcWindow => ({t: "NpcWindow", id: 11, seq, kind: "message", text, buttons: seq === 1 ? 4 : 1});
  const messages: Record<string, [string, string]> = {
    start: ["乌力乌力乌力乌力乌力乌力力", "谢谢！"], flower: ["我所卖的花在这洞窟中", "好吧。看在你的面子上"],
    deliver: ["哇！月光花", "还附着一封信"], reply: ["啊，你来了吗？", "那就拜托你了"],
    finish: ["上回真是谢谢你", "哇～太高兴了"],
  };
  const port: QuestPort = {
    view: () => view, walk: () => "blocked",
    interact(x,y) {
      const destination = visited.at(-1);
      assert.deepEqual([x,y], destination === "geya-letter" ? [14,10] : destination === "geya-flower" ? [44,13] : [36,34]);
      phase = destination === "geya-letter" ? (has(2426) ? "finish" : "start") : destination === "geya-flower" ? "flower" : has(2425) ? "deliver" : "reply";
      view = {...view, dialog: window(messages[phase][0],1)}; return 11;
    },
    reply(win, button) {
      if (win.seq === 1 && button === 4) { view = {...view, dialog: window(messages[phase][1],2)}; return true; }
      if (win.seq !== 2 || button !== 1) return false;
      if (phase === "start") { add(2425); state = "进行中"; }
      if (phase === "flower") add(2424);
      if (phase === "deliver") drop(2424,2425);
      if (phase === "reply") add(2426);
      if (phase === "finish") { drop(2426); if (giveReward) add(1206); state = "已完成"; }
      view = {...view, dialog: null}; return true;
    }, stop() {},
  };
  return {visited, host: {quests: () => state ? [{id: 7, state} as QuestEntry] : [], view: () => view,
    goto: async (destination: "geya-letter" | "geya-flower" | "geya-urimi") => {visited.push(destination); return port;},
    verify: async (predicate: () => boolean) => predicate(), notice: () => {}}};
}

test("finishes the flower and letter exchange while preserving the shell", async () => {
  const g = game();
  const reward = await runGeyaLetter(g.host, new AbortController().signal);
  assert.equal(reward.id, 1206);
  assert.deepEqual(g.visited, ["geya-letter", "geya-flower", "geya-urimi", "geya-letter"]);
  assert.deepEqual(g.host.view().inventory!.items.map(i => i.id).sort((a,b) => a-b), [1206,2414]);
});

test("resumes after delivery or with the reply already received", async () => {
  for (const [items, expected] of [
    [[item(9,2414)], ["geya-urimi", "geya-letter"]],
    [[item(9,2414),item(10,2426)], ["geya-letter"]],
  ] as const) {
    const g = game("active", [...items]);
    assert.equal((await runGeyaLetter(g.host, new AbortController().signal)).id, 1206);
    assert.deepEqual(g.visited, expected);
  }
});

test("requires the shell, space, an unfinished quest, and an unambiguous item state before travel", async () => {
  for (const g of [game("fresh", []), game("done"), game("fresh", [item(9,2414), ...Array.from({length:43}, (_, i) => item(i+10, 100))]), game("active", [item(9,2414),item(10,2424)])]) {
    await assert.rejects(runGeyaLetter(g.host, new AbortController().signal));
    assert.deepEqual(g.visited, []);
  }
});

test("does not report success on a completed flag without a new bracelet", async () => {
  const g = game("active", [item(9,2414),item(10,2426)], false);
  await assert.rejects(runGeyaLetter(g.host, new AbortController().signal), /手环/);
});
