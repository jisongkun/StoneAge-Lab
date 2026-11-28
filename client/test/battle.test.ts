import assert from "node:assert/strict";
import { test } from "node:test";
import { AiMemory } from "../src/aismart.ts";
import { ANIM, type AnimAction, type Assets } from "../src/assets.ts";
import { BattleScreen, type BattleHost } from "../src/battle.ts";
import type { BattleEvent, BattleFighter } from "../src/proto.gen.ts";
import type { Ui } from "../src/ui.ts";

const STARS = 100501;
const actions: AnimAction[] = [];
for (let dir = 0; dir < 8; dir++) {
  for (const type of [ANIM.STAND, ANIM.WALK, ANIM.ATTACK, ANIM.DAMAGE, ANIM.DEAD]) {
    const frames: AnimAction["frames"] = Array.from({ length: type === ANIM.DEAD ? 12 : 5 }, (_, i) =>
      [type * 10 + i, 0, 0, type === ANIM.ATTACK && i === 1 ? 10000 : 0]);
    actions.push({ dir, type, ticks: 3, frames });
  }
}
const assets = {
  anim: (id: number) => ({
    id, pages: [],
    actions: id === STARS ? [{ dir: 0, type: ANIM.STAND, ticks: 3, frames: [[STARS, 0, 0, 0]] }] : actions,
  }),
  image: () => ({ w: 24, h: 32, ox: 0, oy: 0 }),
} as unknown as Assets;

const fighters: BattleFighter[] = [0, 10, 15].map(slot => ({
  slot, name: String(slot), sprite: 100100, level: 1, hp: 10, maxHp: 10, mp: 0, maxMp: 0,
  rideName: "", rideLevel: 0, rideHp: 0, rideMaxHp: 0, fallSprite: 0,
}));
const attack: BattleEvent = {
  actor: 0, kind: "attack", target: 10, result: "hit", damage: 10, hp: 0, dead: true, ok: true,
  skill: "", status: 0, guardian: -1, combo: false, actorHp: 10, mpDamage: 0, guarded: false,
  petDamage: 0, rideHp: 0, fall: false, effect: 0, actorMp: 0, shoot: 0, fly: 0, name: "",
  sprite: 0, level: 0, maxHp: 0, att: "",
};

for (const [name, event] of [
  ["镜之精灵反射使攻击者倒下", { ...attack, result: "reflect", hp: 10, dead: false, actorHp: 0 }],
  ["守护者代挡后倒下", { ...attack, guardian: 15 }],
] as const) {
  test(`${name}后显示星星并退出战斗`, () => {
    let stars = false, finished = false;
    const ui = {
      texts: [], box() {}, text() {},
      image(id: number) { if (id === STARS) stars = true; },
    } as unknown as Ui;
    const memory = new AiMemory("test");
    const host = {
      ui, assets, root: "data:application/octet-stream,", quick: () => false, names: () => false,
      aiMemory: () => memory,
      finish() { assert.ok(stars, "退出前应绘制倒地星星"); finished = true; },
    } as BattleHost;
    const battle = new BattleScreen(host, {
      t: "BattleStart", field: 1, mySlot: 0, turnTime: 30000, surprise: 0,
      fighters, pvp: false, event: false, watch: false, speed: 1200,
    });
    battle.onTurn({ t: "BattleTurn", turn: 1, events: [event] });
    battle.onEnd({ t: "BattleEnd", result: "lose", exp: 0, levelUp: 0, level: 1, items: [], pets: [] });
    const start = performance.now();
    for (let frame = 0; frame < 600 && !finished; frame++) {
      battle.frame(start + frame * 1000 / 60);
    }
    assert.ok(finished, "演出结束后应返回地图");
  });
}
