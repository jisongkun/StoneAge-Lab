import assert from "node:assert/strict";
import test from "node:test";
import { defaultAi, loadAi, saveAi } from "../src/ai.ts";

test("old character settings keep capture filters and existing pacing defaults", t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map([["sa.ai.old", JSON.stringify({ v: 2, capture: true, captureName: "红虎", captureMinHp: 40, captureMaxHp: 80 })]]);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } });
  t.after(() => descriptor ? Object.defineProperty(globalThis, "localStorage", descriptor) : Reflect.deleteProperty(globalThis, "localStorage"));
  const old = loadAi("old");
  assert.deepEqual([old.capture, old.captureName, old.captureMinHp, old.captureMaxHp], [true, "红虎", 40, 80]);
  assert.deepEqual([old.presentation, old.autoDelayMs, old.resultHoldMs], ["server", null, 3000]);
  saveAi("new", { ...defaultAi(), presentation: "normal", autoDelayMs: 1000, resultHoldMs: 5000 });
  assert.deepEqual([loadAi("new").presentation, loadAi("new").autoDelayMs, loadAi("new").resultHoldMs], ["normal", 1000, 5000]);
  assert.equal(loadAi("old").presentation, "server");
});

import { BattleScreen, type BattleHost } from "../src/battle.ts";
import { AiMemory } from "../src/aismart.ts";
import type { BattleEvent, BattleFighter, S2CBattleEnd } from "../src/proto.gen.ts";

const fighters: BattleFighter[] = [0, 10].map(slot => ({ slot, name: String(slot), sprite: 1, level: 1, hp: 100, maxHp: 100, mp: 0, maxMp: 0, rideName: "", rideLevel: 0, rideHp: 0, rideMaxHp: 0, fallSprite: 0 }));
const end: S2CBattleEnd = { t: "BattleEnd", result: "win", exp: 25, levelUp: 1, level: 2, items: ["肉"], pets: [] };
function battleFor(presentation: "normal" | "server", quick: boolean, delay: number | null, auto = true, turnTime = 30000) {
  const commands: string[] = [], results: S2CBattleEnd[] = [];
  const memory = new AiMemory("pacing-test");
  const settings = { ...defaultAi(), presentation, autoDelayMs: delay, escape: false };
  const host = { quick: () => quick, auto: () => auto, aiSettings: () => settings, aiMemory: () => memory,
    ui: { texts: [], mouse: { rightClicked: false, x: 0, y: 0 }, image() {}, text() {}, box() {}, clicked: () => false, hovered: () => false, hitBox() {}, window() {} },
    assets: { anim: () => null, image: () => null, tile: () => null }, root: "data:application/octet-stream,", names: () => false,
    pets: () => null, inventory: () => ({ items: [] }), myAtk: () => 30, place: () => [1, 0, 0],
    send: (kind: string) => commands.push(kind), sendPet() {}, chat() {}, finish: (e: S2CBattleEnd) => results.push(e),
  } as unknown as BattleHost;
  const battle = new BattleScreen(host, { t: "BattleStart", field: 1, mySlot: 0, turnTime, surprise: 0, fighters, pvp: false, event: false, watch: false, speed: 1200 });
  return { battle, commands, results };
}

test("configured automatic action waits in real time without changing manual deadline", () => {
  const { battle, commands } = battleFor("normal", false, 1000);
  const internals = battle as unknown as { openMenu(now: number, realNow: number): void; menu(now: number, realNow: number): void };
  internals.openMenu(100, 100);
  internals.menu(500, 1099);
  assert.deepEqual(commands, []);
  internals.menu(500, 1100);
  assert.deepEqual(commands, ["attack"]);
  const manual = battleFor("normal", false, 1000, false);
  const m = manual.battle as unknown as typeof internals;
  m.openMenu(100, 100);
  m.menu(500, 30099);
  assert.deepEqual(manual.commands, []);
  m.menu(500, 30100);
  assert.deepEqual(manual.commands, ["none"]);
});

test("normal, server and quick modes preserve the server result", () => {
  for (const [presentation, quick] of [["normal", false], ["server", false], ["server", true]] as const) {
    const { battle, results } = battleFor(presentation, quick, 1000);
    const hit: BattleEvent = { actor: 0, kind: "attack", target: 10, result: "hit", damage: 25, hp: 75, dead: false, ok: true,
      skill: "", status: 0, guardian: -1, combo: false, actorHp: 100, mpDamage: 0, guarded: false, petDamage: 0,
      rideHp: 0, fall: false, effect: 0, actorMp: 0, shoot: 0, fly: 0, name: "", sprite: 0, level: 0, maxHp: 0, att: "" };
    battle.onTurn({ t: "BattleTurn", turn: 1, events: [hit] });
    battle.onEnd(end);
    const start = performance.now();
    for (let i = 0; i < 1000 && !results.length; i++) quick ? battle.quickFrame(start + i * 50) : battle.frame(start + i * 50);
    assert.deepEqual(results, [end]);
    assert.equal((battle as unknown as { fighters: Map<number, { hp: number }> }).fighters.get(10)?.hp, 75);
  }
});

test("normal presentation takes longer than server speed for the same entrance", () => {
  const remaining = (mode: "normal" | "server") => {
    const { battle } = battleFor(mode, false, null);
    const start = performance.now();
    for (let i = 0; i <= 6; i++) battle.frame(start + i * 50);
    return (battle as unknown as { queue: unknown[] }).queue.length;
  };
  assert.equal(remaining("normal"), 1);
  assert.equal(remaining("server"), 0);
});

import { AiWindow } from "../src/aisetting.ts";
import { STEP_MS, setStepMs } from "../src/field.ts";

test("pacing settings show the authoritative walking interval without changing it", () => {
  const texts: string[] = [];
  let click = "ai-tab-节奏";
  const ui = { bottomLine: "", window() {}, box() {}, hitBox: () => false,
    text(_x: number, _y: number, value: string, _color: string, id?: string) { texts.push(value); if (id === click) { click = ""; return true; } return false; },
  };
  const wnd = new AiWindow({ ui, canvas: {} as HTMLCanvasElement, inv: () => [], petSkills: () => null,
    autoBattle: () => false, toggleAuto() {}, quickBattle: () => false, toggleQuick() {}, autoEncount: () => false, setAutoEncount() {},
  } as unknown as ConstructorParameters<typeof AiWindow>[0]);
  const doc = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: () => ({ getContext: () => ({ measureText: (text: string) => ({ width: text.length * 14 }) }) }) } });
  setStepMs(130);
  try {
    wnd.show("walk-test");
    wnd.frame([], false);
    assert.ok(texts.some(text => text.includes("130") && text.includes("2")), "shows 130 ms and 2×");
    click = "ai-presentation-next";
    wnd.frame([], false);
    assert.equal(STEP_MS, 130);
  } finally { setStepMs(260); if (doc) Object.defineProperty(globalThis, "document", doc); else Reflect.deleteProperty(globalThis, "document"); }
});

import { Menus } from "../src/menus.ts";
test("victory window respects each character's hold and manual close", t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const saved = new Map([["sa.ai.hero", JSON.stringify({ ...defaultAi(), resultHoldMs: 0 })]]);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => saved.get(key) ?? null } });
  t.after(() => descriptor ? Object.defineProperty(globalThis, "localStorage", descriptor) : Reflect.deleteProperty(globalThis, "localStorage"));
  let close = false;
  const ui = { window() {}, image: () => true, text() {}, clicked: () => close };
  const menu = { ui, rects: [], result: { name: "hero", exp: 25, lvUp: false, items: ["肉"], pets: [], at: performance.now() - 4000 } };
  const render = () => (Menus.prototype as unknown as { resultWindow(this: typeof menu): void }).resultWindow.call(menu);
  render();
  assert.ok(menu.result, "manual hold remains after default timeout");
  close = true;
  render();
  assert.equal(menu.result, null);
});

test("quick battle waits only when an explicit automatic delay is selected", () => {
  const delayed = battleFor("server", true, 1000);
  delayed.battle.quickFrame(100);
  delayed.battle.quickFrame(1099);
  assert.deepEqual(delayed.commands, []);
  delayed.battle.quickFrame(1100);
  assert.deepEqual(delayed.commands, ["attack"]);
  const defaultQuick = battleFor("server", true, null);
  defaultQuick.battle.quickFrame(100);
  assert.deepEqual(defaultQuick.commands, ["attack"]);
});


test("normal playback retains the server-speed default auto delay before a short deadline", () => {
  const { battle, commands } = battleFor("normal", false, null, true, 1000);
  const b = battle as unknown as { openMenu(now: number, realNow: number): void; menu(now: number, realNow: number): void };
  b.openMenu(100, 100);
  b.menu(200, 599);
  assert.deepEqual(commands, []);
  b.menu(200, 600);
  assert.deepEqual(commands, ["attack"]);
});

test("overlong normal playback opens the next menu before the server grace ends and applies all hits", () => {
  const { battle, commands } = battleFor("normal", false, null, true, 1000);
  const b = battle as unknown as { tiles: Uint16Array; fighters: Map<number, { hp: number }>; menuAt: number; queue: unknown[] };
  b.tiles = new Uint16Array(0);
  const hit = (hp: number): BattleEvent => ({ actor: 0, kind: "attack", target: 10, result: "hit", damage: 10, hp, dead: false, ok: true,
    skill: "", status: 0, guardian: -1, combo: false, actorHp: 100, mpDamage: 0, guarded: false, petDamage: 0,
    rideHp: 0, fall: false, effect: 0, actorMp: 0, shoot: 0, fly: 0, name: "", sprite: 0, level: 0, maxHp: 0, att: "" });
  const start = performance.now();
  battle.onTurn({ t: "BattleTurn", turn: 1, events: [hit(90), hit(80), hit(70), hit(60)] });
  for (let elapsed = 0; elapsed <= 3000; elapsed += 100) battle.frame(start + elapsed);
  assert.ok(b.queue.length > 0, "ordinary animation continues before the budget");
  assert.notEqual(b.fighters.get(10)?.hp, 60);
  for (let elapsed = 3100; elapsed <= 9100; elapsed += 100) battle.frame(start + elapsed);
  assert.equal(b.fighters.get(10)?.hp, 60);
  assert.ok(b.menuAt > 0, "menu opens within playback budget");
  for (let elapsed = 9200; elapsed <= 9600; elapsed += 100) battle.frame(start + elapsed);
  assert.deepEqual(commands, ["attack"]);
});
