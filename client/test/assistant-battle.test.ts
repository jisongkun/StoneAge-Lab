import assert from "node:assert/strict";
import { test } from "node:test";
import { AssistantBattleState } from "../src/assistant-battle.ts";
import { fillDefaults, type BattleEvent, type S2CBattleEnd, type S2CBattleStart, type S2CBattleTurn } from "../src/proto.gen.ts";

const start = (options: Partial<S2CBattleStart> = {}) => fillDefaults({
  t: "BattleStart", mySlot: 10, pvp: true, turnTime: 30000,
  fighters: [
    { slot: 10, name: "玩家", level: 10, hp: 80, maxHp: 80, mp: 30, maxMp: 30, rideName: "騎寵", rideHp: 40, rideMaxHp: 40 },
    { slot: 0, name: "对手", level: 10, hp: 60, maxHp: 60, mp: 20, maxMp: 20 },
    { slot: 5, name: "守护宠", level: 8, hp: 70, maxHp: 70 },
  ],
  ...options,
} as S2CBattleStart);
const event = (options: Partial<BattleEvent>) => ({ guardian: -1, target: -1, ...options });
const turn = (n: number, ...events: ReturnType<typeof event>[]) =>
  fillDefaults({ t: "BattleTurn", turn: n, events } as S2CBattleTurn);
const result = (name: string) => fillDefaults({ t: "BattleEnd", result: name } as S2CBattleEnd);

test("battle assistant follows the server's round, guardian target, reflection and MP", () => {
  const state = new AssistantBattleState();
  assert.equal(state.turn(turn(1)), false);
  state.start(start());
  assert.deepEqual(state.sides().map(side => [side.title, side.fighters.map(f => f.slot)]), [
    ["我方", [10]], ["敌方", [0, 5]],
  ]);
  assert.equal(state.turn(turn(3,
    event({ actor: 10, kind: "attack", target: 0, guardian: 5, result: "normal", damage: 30, hp: 40, actorHp: 80 }),
    event({ actor: 0, kind: "counter", target: 10, result: "reflect", damage: 60, hp: 80, actorHp: 0 }),
    event({ actor: 10, kind: "magic", result: "fail" }),
  )), true);
  const fighters = state.fighters;
  assert.equal(fighters.get(5)?.hp, 40);
  assert.equal(fighters.get(0)?.hp, 0);
  assert.equal(fighters.get(10)?.rideHp, 40);
  assert.equal(fighters.get(10)?.mp, 30);
  assert.ok(state.events.some(line => line.includes("守护宠") && line.includes("30")));
  assert.ok(state.events.some(line => line.includes("反射") && line.includes("60")));
  assert.equal(state.turn(turn(3, event({ actor: 10, kind: "poison", damage: 80, hp: 0, dead: true }))), false);
  assert.equal(fighters.get(10)?.hp, 80);

  state.turn(turn(4,
    event({ actor: 10, kind: "attack", target: 5, result: "normal", hp: 40, actorHp: 80 }),
    event({ actor: 5, kind: "attack", target: 10, result: "normal", hp: 70, actorHp: 40, rideHp: 25, petDamage: 15, mpDamage: 5 }),
    event({ actor: 10, kind: "item", target: 10, result: "heal", hp: 70, rideHp: 25, actorMp: 28, mpDamage: 3 }),
    event({ actor: 10, kind: "magic", target: 0, result: "revive", hp: 25, actorHp: 70, actorMp: 0 }),
  ));
  assert.equal(fighters.get(10)?.hp, 70);
  assert.equal(fighters.get(10)?.mp, 0);
  assert.equal(fighters.get(10)?.rideHp, 25);
  assert.equal(fighters.get(0)?.hp, 25);
});

test("battle assistant handles joins, recalled pets, capture and session transitions", () => {
  const state = new AssistantBattleState();
  state.start(start({ mySlot: -1, watch: true }));
  assert.deepEqual(state.sides().map(side => side.title), ["右下方", "左上方"]);
  state.join({ t: "BattleJoin", fighters: start().fighters.slice(0, 1).map(f => ({...f, slot: 1 })) });
  assert.deepEqual(state.sides()[0].fighters.map(f => f.slot), [0, 1, 5]);
  state.turn(turn(7,
    event({ actor: 0, target: 5, kind: "petin" }),
    event({ actor: 0, target: 5, kind: "petout", name: "新寵", level: 11, maxHp: 60, hp: 57 }),
    event({ actor: 1, target: 5, kind: "capture", ok: true, hp: 57 }),
  ));
  assert.equal(state.fighters.get(5)?.name, "新寵");
  assert.equal(state.fighters.get(5)?.departed, "已捕获");
  assert.equal(state.round, 7);
  assert.equal(state.end(result("watch")), true);
  assert.equal(state.end(result("win")), false);
  assert.equal(state.turn(turn(8)), false);
  assert.equal(state.join({ t: "BattleJoin", fighters: [] }), false);
  assert.equal(state.interrupt(), false);
  state.start(start());
  assert.equal(state.round, 0);
  assert.equal(state.result, null);
  assert.equal(state.fighters.has(1), false);
  assert.equal(state.interrupt(), true);
  assert.equal(state.turn(turn(1)), false);
  state.reset();
  assert.equal(state.info, null);
  assert.equal(state.fighters.size, 0);
  assert.equal(state.events.length, 0);
});
