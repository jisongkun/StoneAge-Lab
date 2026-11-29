import assert from "node:assert/strict";
import { test } from "node:test";
import { runQuestSteps, type QuestPort, type QuestView } from "../src/quest-runner.ts";

function route() {
  let current: QuestView = { floor: 1400, x: 70, y: 92, moving: false, fighting: false, corrected: 0, dialog: null };
  const controller = new AbortController();
  const events: string[] = [];
  let escaping = false;
  const port: QuestPort = {
    view: () => current,
    walk(x, y) {
      events.push(`walk ${x},${y}`);
      if (escaping && events.filter(event => event === "walk 69,91").length === 1) {
        current = { ...current, fighting: true };
        setTimeout(() => { current = { ...current, fighting: false }; }, 75);
      } else {
        current = { ...current, x, y };
      }
      return "started";
    },
    interact: () => null,
    reply: () => false,
    setStwAutoEscape(enabled, signal) {
      assert.equal(signal, controller.signal);
      assert.equal(current.fighting, false);
      escaping = enabled;
      events.push(enabled ? "enable" : "disable");
      return true;
    },
    stop() {
      escaping = false;
      events.push("stop");
    },
  };
  return { port, signal: controller.signal, controller, events };
}

test("STW flight mode uses the native battle interruption before retrying the same walk", async () => {
  const { port, signal, events } = route();
  await runQuestSteps([
    { kind: "stwAutoEscape", enabled: true },
    { kind: "walk", x: 69, y: 91, timeout: 750 },
    { kind: "stwAutoEscape", enabled: false },
    { kind: "walk", x: 68, y: 90, timeout: 750 },
    { kind: "end" },
  ], port, signal);
  assert.deepEqual(events, ["enable", "walk 69,91", "walk 69,91", "disable", "walk 68,90", "stop"]);
});

test("STW flight mode is released when a route is stopped", async () => {
  const { port, signal, controller, events } = route();
  await assert.rejects(runQuestSteps([
    { kind: "stwAutoEscape", enabled: true },
    { kind: "walk", x: 69, y: 91, timeout: 750 },
  ], port, signal, index => {
    if (index === 1) controller.abort(new Error("玩家停止"));
  }), /玩家停止/);
  assert.deepEqual(events, ["enable", "stop"]);
});

test("STW flight mode failure stops the route at the original source line", async () => {
  const { port, signal, events } = route();
  port.setStwAutoEscape = () => false;
  await assert.rejects(runQuestSteps([
    { kind: "stwAutoEscape", enabled: true },
    { kind: "walk", x: 69, y: 91, timeout: 750 },
  ], port, signal, undefined, [12, 13]), /第 12 行.*自动逃跑/);
  assert.deepEqual(events, ["stop"]);
});
