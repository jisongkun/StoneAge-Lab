import assert from "node:assert/strict";
import test from "node:test";
import * as petModule from "../src/pets.ts";

// Data mirrors the state delivered by the existing Pets message.
function pet(slot: number, level: number, state: string, hp = 50) {
  return { slot, level, state, hp, name: `宠${slot}`, freeName: "", sprite: 1, trans: 0 };
}
function roster(battle: number, pets: ReturnType<typeof pet>[], ride = -1) {
  return { t: "Pets", battle, ride, pets };
}
function rotation() {
  const Constructor = (petModule as any).BattlePetRotation;
  assert.ok(Constructor, "missing max-level pet rotation");
  return new Constructor("角色");
}
const input = (pets: unknown, overrides: Record<string, unknown> = {}) => ({
  owner: "角色", pets, mailPet: -1, busy: false, moving: false, now: 0, ...overrides,
});

test("rotates only a level 140 battle pet to the next healthy standby pet and waits for the server", () => {
  const run = rotation();
  const list = roster(0, [pet(0, 140, "battle"), pet(1, 140, "standby"), pet(2, 12, "standby")]);
  assert.deepEqual(run.step(input(list, { moving: true })), { kind: "pause" });
  assert.deepEqual(run.step(input(list)), { kind: "switch", slot: 2 });
  assert.deepEqual(run.step(input(list, { now: 1000 })), { kind: "wait" });
  const ack = roster(2, [pet(0, 140, "rest"), pet(1, 140, "standby"), pet(2, 12, "battle")]);
  assert.deepEqual(run.step(input(ack, { now: 1001 })), { kind: "continue" });
  assert.deepEqual(run.step(input(ack, { now: 1002 })), { kind: "continue" });
});

test("never switches ridden, mail, fainted, resting or earlier slots and stops without a candidate", () => {
  const run = rotation();
  const list = roster(1, [pet(0, 1, "standby"), pet(1, 140, "battle"), pet(2, 2, "ride"),
    pet(3, 2, "mail"), pet(4, 2, "standby", 0)], 2);
  assert.equal(run.step(input(list)).kind, "stop");
  const run2 = rotation();
  const list2 = roster(0, [pet(0, 140, "battle"), pet(1, 2, "rest")]);
  assert.equal(run2.step(input(list2)).kind, "stop");
});

test("stops on changed role, rejected acknowledgement or timeout and never sends again", () => {
  const list = roster(0, [pet(0, 140, "battle"), pet(1, 1, "standby")]);
  const a = rotation();
  assert.equal(a.step(input(list, { owner: "其他角色" })).kind, "stop");
  const b = rotation();
  assert.deepEqual(b.step(input(list)), { kind: "switch", slot: 1 });
  assert.equal(b.step(input(roster(0, list.pets), { now: 1 })).kind, "stop");
  assert.equal(b.step(input(list, { now: 2 })).kind, "stop");
  const c = rotation();
  assert.equal(c.step(input(list)).kind, "switch");
  assert.equal(c.step(input(list, { now: 5001 })).kind, "stop");
});

test("does not issue a switch while busy and aborts a pending switch on interruption", () => {
  const list = roster(0, [pet(0, 140, "battle"), pet(1, 1, "standby")]);
  const a = rotation();
  assert.deepEqual(a.step(input(list, { busy: true })), { kind: "pause" });
  assert.equal(a.step(input(list)).kind, "switch");
  assert.equal(a.step(input(list, { busy: true, now: 1 })).kind, "stop");
});

test("native pet window leaves rotation off until the player selects it", () => {
  let click = false;
  const ui = {
    mouse: { rightClicked: false },
    hitBox: () => false, image: () => false, box: () => {}, text: () => false, hovered: () => false,
    textButton: (_x: number, _y: number, _label: string, _color: string, id: string) => id === "pet-auto-rotate" && click,
  };
  const host = { ui, canvas: {}, pets: () => roster(-1, []), mailPet: () => -1, setMailPet: () => {},
    setState: () => {}, rename: () => {}, drop: () => {}, ride: () => {}, todo: () => {}, snap: () => {}, fieldSkill: () => {} };
  const window = new petModule.PetWindow(host as any);
  assert.equal((window as any).autoRotate, false);
  window.toggle();
  click = true;
  window.frame([]);
  assert.equal((window as any).autoRotate, true);
  click = false;
  window.frame([]);
  assert.equal((window as any).autoRotate, true);
  click = true;
  window.frame([]);
  assert.equal((window as any).autoRotate, false);
});


test("does not infer individual pet caps from the next-experience field", () => {
  const run = rotation();
  const list = roster(0, [{ ...pet(0, 79, "battle"), nextExp: 0 }, pet(1, 10, "standby")]);
  assert.deepEqual(run.step(input(list)), { kind: "continue" });
});
