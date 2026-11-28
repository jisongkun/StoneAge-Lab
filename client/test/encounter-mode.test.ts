import assert from "node:assert/strict";
import test from "node:test";
import { defaultAi, loadAi, saveAi } from "../src/ai.ts";
import { EncounterMode } from "../src/encounter-mode.ts";

const snapshot = (overrides = {}) => ({ name: "hero", floor: 1, x: 10, y: 10, hp: 100, maxHp: 100, manual: false, busy: false, moving: false, target: null as [number, number] | null, now: 0, walkable: (_x: number, _y: number) => true, ...overrides });

test("old characters retain one-tile automatic direction and no extra delay; settings stay per character", t => {
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const store = new Map([["sa.ai.old", JSON.stringify({ v: 2 })]]);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) } });
  t.after(() => old ? Object.defineProperty(globalThis, "localStorage", old) : Reflect.deleteProperty(globalThis, "localStorage"));
  assert.deepEqual([loadAi("old").encounterDir, loadAi("old").encounterDistance, loadAi("old").encounterIntervalMs], [-1, 1, 0]);
  saveAi("other", { ...defaultAi(), encounterDir: 5, encounterDistance: 3, encounterIntervalMs: 1000 });
  assert.deepEqual([loadAi("other").encounterDir, loadAi("other").encounterDistance, loadAi("other").encounterIntervalMs], [5, 3, 1000]);
  assert.equal(loadAi("old").encounterDistance, 1);
});

test("walks a selected direction one safe tile at a time and returns to anchor", () => {
  const mode = new EncounterMode("hero", 1, 10, 10, 5, 3, 500);
  assert.deepEqual(mode.step(snapshot()), { target: [11, 10] });
  assert.deepEqual(mode.step(snapshot({ x: 11, now: 499 })), {});
  assert.deepEqual(mode.step(snapshot({ x: 11, now: 500 })), { target: [12, 10] });
  assert.deepEqual(mode.step(snapshot({ x: 12, now: 1000 })), { target: [13, 10] });
  assert.deepEqual(mode.step(snapshot({ x: 13, now: 1500 })), { target: [12, 10] });
  assert.deepEqual(mode.step(snapshot({ x: 12, now: 2000 })), { target: [11, 10] });
  assert.deepEqual(mode.step(snapshot({ x: 11, now: 2500 })), { target: [10, 10] });
});

test("blocked route and blocked anchor stop rather than detour or step onto a warp", () => {
  const mode = new EncounterMode("hero", 1, 10, 10, 5, 2, 0);
  assert.deepEqual(mode.step(snapshot({ walkable: (x: number) => x !== 11 })), { stop: "路被挡住" });
  const returning = new EncounterMode("hero", 1, 10, 10, 5, 1, 0);
  returning.step(snapshot());
  assert.deepEqual(returning.step(snapshot({ x: 11, walkable: (x: number) => x !== 10 })), { stop: "路被挡住" });
});

test("manual movement, low health, wrong character, map and unexpected position stop", () => {
  for (const overrides of [{ manual: true }, { hp: 19 }, { name: "other" }, { floor: 2 }, { x: 15 }]) {
    const mode = new EncounterMode("hero", 1, 10, 10, 5, 2, 0);
    assert.ok(mode.step(snapshot(overrides)).stop);
  }
});

test("busy interruptions pause and resume from a validated position", () => {
  const mode = new EncounterMode("hero", 1, 10, 10, 5, 2, 0);
  assert.deepEqual(mode.step(snapshot({ busy: true })), {});
  assert.deepEqual(mode.step(snapshot()), { target: [11, 10] });
  assert.deepEqual(mode.step(snapshot({ x: 11, busy: true })), {});
  assert.deepEqual(mode.step(snapshot({ x: 11 })), { target: [12, 10] });
});

test("reconnect validates the latest position before resuming an interrupted step", () => {
  const mode = new EncounterMode("hero", 1, 10, 10, 5, 2, 0);
  mode.step(snapshot());
  mode.pause();
  assert.deepEqual(mode.step(snapshot({ x: 11 })), { target: [12, 10] });
  const moved = new EncounterMode("hero", 1, 10, 10, 5, 2, 0);
  moved.step(snapshot());
  moved.pause();
  assert.ok(moved.step(snapshot({ x: 12 })).stop);
});

test("legacy automatic direction searches the next safe tile", () => {
  const mode = new EncounterMode("hero", 1, 10, 10, 5, 1, 0, true);
  assert.deepEqual(mode.step(snapshot({ walkable: (x: number, y: number) => x !== 11 || y !== 10 })), { target: [11, 11] });
});

import { driveEncounter } from "../src/encounter-mode.ts";
test("native field target is set, preserved while walking, and cleared when stopped", () => {
  const field = { target: null as [number, number] | null, plainWalkable: (_x: number, _y: number) => true };
  const mode = new EncounterMode("hero", 1, 10, 10, 5, 1, 0);
  assert.deepEqual(driveEncounter(mode, field, snapshot()), {});
  assert.deepEqual(field.target, [11, 10]);
  assert.deepEqual(driveEncounter(mode, field, snapshot({ moving: true })), {});
  assert.deepEqual(field.target, [11, 10]);
  assert.ok(driveEncounter(mode, field, snapshot({ manual: true })).stop);
  assert.equal(field.target, null);
});

test("encounter refuses to leave an unsafe starting tile", () => {
  const mode = new EncounterMode("hero", 1, 10, 10, 5, 1, 0);
  assert.ok(mode.step(snapshot({ walkable: (x: number, y: number) => x !== 10 || y !== 10 })).stop);
});

test("a pause removes an outstanding native target until control returns", () => {
  const field = { target: null as [number, number] | null, plainWalkable: () => true };
  const mode = new EncounterMode("hero", 1, 10, 10, 5, 1, 0);
  driveEncounter(mode, field, snapshot());
  driveEncounter(mode, field, snapshot({ busy: true }));
  assert.equal(field.target, null);
  driveEncounter(mode, field, snapshot());
  assert.deepEqual(field.target, [11, 10]);
});

import { AiWindow } from "../src/aisetting.ts";
test("battle settings save the selected screen direction and interval for this character", t => {
  const storage = new Map<string, string>();
  const oldStore = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const oldDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) } });
  Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: () => ({ getContext: () => ({ measureText: (value: string) => ({ width: value.length * 14 }) }) }) } });
  t.after(() => { oldStore ? Object.defineProperty(globalThis, "localStorage", oldStore) : Reflect.deleteProperty(globalThis, "localStorage"); oldDoc ? Object.defineProperty(globalThis, "document", oldDoc) : Reflect.deleteProperty(globalThis, "document"); });
  let click = "ai-tab-遇敌"; const texts: string[] = [];
  const ui = { window() {}, box() {}, hitBox: () => false, text(_x: number, _y: number, value: string, _color: string, id?: string) { texts.push(value); if (id === click) { click = ""; return true; } return false; } };
  const wnd = new AiWindow({ ui, canvas: {}, inv: () => [], petSkills: () => null, autoBattle: () => false, quickBattle: () => false, autoEncount: () => false } as never);
  wnd.show("hero"); wnd.frame([], false);
  click = "ai-enc-dir-next"; wnd.frame([], false);
  texts.length = 0; wnd.frame([], false);
  assert.ok(texts.includes("南")); // direction 0 moves downward on the screen
  click = "ai-enc-distance-next"; wnd.frame([], false);
  click = "ai-enc-interval-next"; wnd.frame([], false);
  const settings = loadAi("hero");
  assert.deepEqual([settings.encounterDir, settings.encounterDistance, settings.encounterIntervalMs], [0, 2, 500]);
});

import { Field } from "../src/field.ts";
test("real map movement emits native Move messages and refuses a warp tile", () => {
  const handlers = new Map<string, (message: any) => void>(), sent: any[] = [];
  const net = { on: (kind: string, handler: (message: any) => void) => handlers.set(kind, handler), send: (message: any) => sent.push(message) };
  const field = new Field({} as never, net as never);
  handlers.get("Self")!({ t: "Self", id: 1, name: "hero", sprite: 1 });
  handlers.get("EnterFloor")!({ t: "EnterFloor", floor: 1, name: "test", palette: 0, width: 4, height: 3, x: 1, y: 1, dir: 5, step: 260, mapVer: "test" });
  handlers.get("MapData")!({ t: "MapData", floor: 1, x1: 0, y1: 0, x2: 4, y2: 3, tiles: Array(12).fill(1), objs: Array(12).fill(0), walk: "111111121111", ver: "test" });
  const mode = new EncounterMode("hero", 1, 1, 1, 5, 2, 0);
  const run = (now: number) => driveEncounter(mode, field, snapshot({ x: field.self!.x, y: field.self!.y, now, moving: field.self!.moving(now) }));
  run(1000); field.update(1000);
  field.update(1300); // native field finishes and clears the adjacent target
  assert.deepEqual(sent.filter(message => message.t === "Move"), [{ t: "Move", x: 1, y: 1, dir: 5 }]);
  assert.ok(run(1301).stop, "the next tile is a warp, so no second movement is issued");
  field.update(1600);
  assert.equal(sent.filter(message => message.t === "Move").length, 1);
});
