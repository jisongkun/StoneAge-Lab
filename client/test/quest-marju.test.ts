import assert from "node:assert/strict";
import test from "node:test";
import type { InvItem, RoutePoint } from "../src/proto.gen.ts";
import type { QuestPort, QuestView } from "../src/quest-runner.ts";

async function load() {
  try {
    return await import("../src/quest-marju.ts");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ERR_MODULE_NOT_FOUND")
      return null;
    throw e;
  }
}
const item = (slot: number, id: number) =>
  ({ slot, id, pile: 1, name: String(id) }) as InvItem;
function game(fault = "") {
  let stage = 0,
    page = 0;
  let view: QuestView = {
    floor: 1300,
    x: 69,
    y: 51,
    direction: 0,
    moving: false,
    fighting: false,
    corrected: 0,
    floorRevision: 0,
    dialog: null,
    inventory: { t: "Inventory", gold: 0, items: [] },
  };
  const visited: RoutePoint[] = [];
  const fought: number[] = [];
  let guardVisible = fault !== "guard-open";
  const win = (text: string, buttons: number) => ({
    t: "NpcWindow" as const,
    id: 11,
    seq: 1,
    kind: "message" as const,
    text,
    buttons,
  });
  let current = "";
  const messages: Record<string, [string, string]> = {
    start: ["我在帮萨伊那斯的邮件递送", "啊？你愿意帮我吗"],
    gate: ["你就算进入地下的迷宫洞窟", ""],
    deliver: ["递送邮件", "特意送到这里来"],
    finish: ["哎呀、你就是帮我送邮件", "给你那个时候跟你约好的"],
  };
  const port: QuestPort = {
    view: () => view,
    walk: () => "blocked",
    stop() {},
    turn() {
      return true;
    },
    interact(x, y, npcName) {
      if (view.floor === 100) {
        assert.deepEqual([x, y], [472, 297]);
        current = "guard";
        view = {
          ...view,
          dialog: {
            ...win("如果能赢过我的话就让你通过。要决胜负吗？", 12),
            seq: 281,
          },
        };
        return 11;
      }
      current =
        view.floor === 1300
          ? stage === 0
            ? "start"
            : "finish"
          : view.floor === 120
            ? "gate"
            : "deliver";
      assert.deepEqual(
        [x, y],
        current === "gate"
          ? [19, 15]
          : current === "deliver"
            ? [97, 88]
            : [70, 51],
      );
      assert.equal(
        npcName,
        current === "start" || current === "finish" ? "马祖" : undefined,
      );
      page = 0;
      view = { ...view, dialog: win(messages[current][0], 4) };
      return 11;
    },
    reply(_window, button) {
      if (current === "guard") {
        assert.equal(button, 4);
        view = { ...view, dialog: null };
        return true;
      }
      if (page++ === 0) {
        assert.equal(button, 4);
        if (current === "gate") {
          view = {
            ...view,
            floor: 122,
            x: 6,
            y: 5,
            dialog: null,
            floorRevision: view.floorRevision! + 1,
          };
          return true;
        }
        view = { ...view, dialog: win(messages[current][1], 1) };
        return true;
      }
      assert.equal(button, 1);
      stage++;
      if (stage === 2 && fault !== "guard-open") guardVisible = true;
      const items =
        stage === 1
          ? [item(9, 2687)]
          : stage === 2
            ? [item(9, 2697)]
            : fault === "missing-reward"
              ? [item(9, 2697)]
              : [item(9, 2697), item(10, 2689)];
      view = {
        ...view,
        dialog: null,
        inventory: { ...view.inventory!, items },
      };
      return true;
    },
    stwGuardActor: () => (guardVisible ? 11 : null),
  };
  const host = {
    view: () => view,
    level: () => 50,
    quests: () =>
      stage === 0 ? [] : [{ id: 21, state: stage === 3 ? "已完成" : "进行中" }],
    available: () =>
      stage === 0
        ? [{ id: 37, state: "可接" }]
        : stage === 1
          ? [{ id: 38, state: "可接" }]
          : stage === 2
            ? [{ id: 38, state: "未满足" }]
            : [],
    notice: (_s: string) => {},
    verify: async (p: () => boolean) => p(),
    goto: async (p: RoutePoint) => {
      visited.push(p);
      view = { ...view, ...p };
      return port;
    },
    fight: async (
      _port: QuestPort,
      target: { at: RoutePoint; enemy: { name: string; sprite: number } },
      start: () => Promise<void>,
    ) => {
      assert.deepEqual(target, {
        at: { floor: 100, x: 472, y: 297 },
        enemy: { name: "坏心眼的愿藏", sprite: 100401 },
      });
      fought.push(view.y);
      await start();
      if (fault === "battle") throw Error("未打赢守卫");
      guardVisible = false;
    },
  };
  return { host, visited, fought };
}

test("delivers the native letter through the maze and claims the random reward", async () => {
  const mod = await load();
  assert.ok(mod, "complete quest implementation exists");
  const g = game();
  assert.equal(
    (await mod.runMarju(g.host, new AbortController().signal)).id,
    2689,
  );
  assert.deepEqual(
    g.host.view().inventory!.items.map((i) => i.id),
    [2697, 2689],
  );
  assert.deepEqual(g.visited[0], { floor: 1300, x: 69, y: 51 });
  assert.ok(g.visited.some((p) => p.floor === 120 && p.x === 19 && p.y === 14));
  assert.ok(g.visited.some((p) => p.floor === 119 && p.x === 97 && p.y === 87));
  assert.deepEqual(g.visited.at(-1), { floor: 1300, x: 69, y: 51 });
  assert.deepEqual(g.fought, [296, 298]);
});
test("rejects prior progress and incomplete reward without reporting success", async () => {
  const mod = await load();
  assert.ok(mod);
  const prior = game();
  prior.host.quests = () => [{ id: 21, state: "进行中" }];
  await assert.rejects(mod.runMarju(prior.host, new AbortController().signal));
  assert.deepEqual(prior.visited, []);
  const noReward = game("missing-reward");
  await assert.rejects(
    mod.runMarju(noReward.host, new AbortController().signal),
  );
  const lost = game("battle");
  await assert.rejects(
    mod.runMarju(lost.host, new AbortController().signal),
    /未打赢守卫/,
  );
  assert.equal(lost.host.view().inventory!.items[0]?.id, 2687);
});

test("crosses safely when another player has already defeated the guard", async () => {
  const mod = await load();
  assert.ok(mod);
  const g = game("guard-open");
  assert.equal((await mod.runMarju(g.host, new AbortController().signal)).id, 2689);
  assert.deepEqual(g.fought, []);
});
