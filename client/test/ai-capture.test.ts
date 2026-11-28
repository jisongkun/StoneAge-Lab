import assert from "node:assert/strict";
import test from "node:test";
import { defaultAi, loadAi, parseCaptureFilters, saveAi, type AiSettings } from "../src/ai.ts";
import { AiMemory, smartChoose, type SmartFighter } from "../src/aismart.ts";
import type { PetSkill } from "../src/proto.gen.ts";

function fighter(slot: number, name: string, level: number, maxHp: number, hp = maxHp): SmartFighter {
  return { slot, name, level, maxHp, hp, mp: 0, status: 0, gone: false };
}

function choose(settings: AiSettings, enemies: SmartFighter[], noEscape = false) {
  return smartChoose(settings, {
    me: 0, first: true, myAtk: 25, inv: [], pet: null, capturePlace: true, noEscape, mem: new AiMemory("test"),
    fighters: new Map([fighter(0, "角色", 20, 500), ...enemies].map(f => [f.slot, f])),
  });
}

function chooseWithPet(settings: AiSettings, enemies: SmartFighter[], skills: PetSkill[]) {
  return smartChoose(settings, {
    me: 0, first: true, myAtk: 25, inv: [], pet: { name: "伙伴", atk: 100, skills }, capturePlace: true, noEscape: false, mem: new AiMemory("test"),
    fighters: new Map([fighter(0, "角色", 20, 500), fighter(5, "伙伴", 20, 500), ...enemies].map(f => [f.slot, f])),
  });
}

const petSkill = (slot: number, id: number, name: string, target: number, func: string): PetSkill =>
  ({ slot, id, name, memo: "", field: 1, target, func, option: "" });
const petAttack = petSkill(0, 1, "攻击", 6, "PETSKILL_NormalAttack");
const petGuard = petSkill(1, 2, "防御", 5, "PETSKILL_NormalGuard");

test("fixed pet attack defends instead of hitting the only filtered capture target", () => {
  const settings: AiSettings = { ...defaultAi(), capture: true, captureName: "红虎", petFirst: { kind: "attack", name: "", target: "auto" } };
  const enemies = [fighter(10, "红虎", 1, 64)];
  const result = chooseWithPet(settings, enemies, [petAttack, petGuard]);
  assert.equal(result.kind, "capture");
  assert.deepEqual(result.pet, [1, 5]);
  assert.deepEqual(chooseWithPet(settings, enemies, [petAttack]).pet, [-1, -1]);
  assert.deepEqual(chooseWithPet({ ...settings, captureName: "", captureMinHp: 60 }, enemies, [petAttack, petGuard]).pet, [1, 5]);
  const mercy = petSkill(2, 626, "手下留情", 1, "PETSKILL_ShowMercy");
  assert.deepEqual(chooseWithPet(settings, enemies, [petAttack, petGuard, mercy]).pet, [2, 10]);
  assert.deepEqual(chooseWithPet({ ...settings, captureName: "" }, enemies, [petAttack, petGuard]).pet, [0, 10]);
});

test("fixed and automatic area pet skills avoid a filtered capture target", () => {
  const enemies = [fighter(10, "红虎", 1, 64), fighter(11, "绿虎", 2, 200)];
  for (const target of [3, 4]) {
    const area = petSkill(2, 50, "群攻", target, "PETSKILL_AttackMagic");
    for (const petFirst of [{ kind: "skill", name: "群攻", target: "auto" }, { kind: "auto", name: "", target: "auto" }] as AiSettings["petFirst"][]) {
      const settings = { ...defaultAi(), capture: true, captureName: "红虎", petFirst };
      const result = chooseWithPet(settings, enemies, [petAttack, petGuard, area]);
      assert.equal(result.kind, "capture");
      assert.deepEqual(result.pet, [0, 11]);
    }
  }
});

test("capture combines an exact name with inclusive maximum-HP bounds", () => {
  const settings = { ...defaultAi(), capture: true, captureName: "红虎", captureMinHp: 60, captureMaxHp: 65 };
  const wrong = [fighter(10, "红虎王", 1, 63), fighter(11, "红虎", 1, 59), fighter(12, "红虎", 1, 66, 64), fighter(13, "红虎", 2, 63)];
  for (const bound of [60, 65]) {
    const result = choose(settings, [...wrong, fighter(14, "紅虎", 1, bound, 12)]);
    assert.equal(result.kind, "capture");
    assert.equal(result.target, 14);
  }
});

test("capture without a matching pet follows the existing escape behavior", () => {
  const settings = { ...defaultAi(), capture: true, escape: false, captureName: "红虎", captureMinHp: null, captureMaxHp: null };
  assert.equal(choose(settings, [fighter(10, "绿虎", 1, 64)]).kind, "escape");
  assert.equal(choose(settings, [fighter(10, "绿虎", 1, 64)], true).kind, "attack");
  assert.equal(choose({ ...settings, capture: false }, [fighter(10, "红虎", 1, 64)]).kind, "attack");
});

test("capture with no filters still chooses the first level-one pet", () => {
  const settings = { ...defaultAi(), capture: true };
  const result = choose(settings, [fighter(10, "绿虎", 2, 64), fighter(11, "红虎", 1, 52), fighter(12, "乌力", 1, 42)]);
  assert.equal(result.kind, "capture");
  assert.equal(result.target, 11);
});

test("the capture preset loads old saves and keeps filters separate by character", t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map([["sa.ai.旧角色", '{"v":2,"capture":true}']]);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  const old = loadAi("旧角色");
  assert.equal(old.capture, true);
  assert.equal(old.captureName, "");
  assert.equal(old.captureMinHp, null);
  assert.equal(old.captureMaxHp, null);
  saveAi("新角色", { ...old, captureName: "紅虎", captureMinHp: 55, captureMaxHp: 70 });
  saveAi("旧角色", { ...old, captureName: "绿虎", captureMinHp: null, captureMaxHp: 64 });
  const restored = loadAi("新角色");
  assert.equal(choose(restored, [fighter(10, "绿虎", 1, 64), fighter(11, "红虎", 1, 70)]).target, 11);
  assert.equal(choose(loadAi("旧角色"), [fighter(10, "绿虎", 1, 64)]).target, 10);
  assert.equal(choose(loadAi("旧角色"), [fighter(10, "红虎", 1, 64)]).kind, "escape");
});

test("capture filter editing accepts open bounds and rejects invalid edits as a unit", () => {
  assert.deepEqual(parseCaptureFilters(" 紅虎 ", "", "65"), { captureName: "紅虎", captureMinHp: null, captureMaxHp: 65 });
  assert.deepEqual(parseCaptureFilters("红虎", "60", ""), { captureName: "红虎", captureMinHp: 60, captureMaxHp: null });
  assert.deepEqual(parseCaptureFilters("", "60", "60"), { captureName: "", captureMinHp: 60, captureMaxHp: 60 });
  assert.deepEqual(parseCaptureFilters(" ", "", ""), { captureName: "", captureMinHp: null, captureMaxHp: null });
  for (const [lo, hi] of [["61", "60"], ["0", ""], ["", "-1"], ["4.5", "70"], ["xx", ""], ["", "9007199254740992"]]) {
    assert.equal(typeof parseCaptureFilters("红虎", lo, hi), "string", `invalid range ${lo}–${hi} needs an error`);
  }
});
