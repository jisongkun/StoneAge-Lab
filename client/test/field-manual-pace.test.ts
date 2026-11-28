import assert from "node:assert/strict";
import test from "node:test";
import { Actor, Field, setStepMs } from "../src/field.ts";

function fieldAt(serverStep: number) {
  setStepMs(serverStep);
  const messages: unknown[] = [];
  const net = { on() {}, send(message: unknown) { messages.push(message); } };
  const field = new Field({} as ConstructorParameters<typeof Field>[0], net as unknown as ConstructorParameters<typeof Field>[1]);
  field.floor = 1;
  field.width = field.height = 20;
  (field as unknown as { walk: Uint8Array }).walk = new Uint8Array(400).fill(2);
  field.self = new Actor({ id: 1, kind: "player", name: "test", sprite: 1, x: 5, y: 5, dir: 5 });
  return { field, actor: field.self, messages };
}

test("manual direction responds immediately and waits 400 ms between moves on a fast server", t => {
  t.after(() => setStepMs(260));
  const { field, actor, messages } = fieldAt(87);
  field.wantDir = 5;
  field.update(1000);
  assert.deepEqual(messages, [{ t: "Move", x: 5, y: 5, dir: 5 }]);
  field.update(1399);
  assert.equal(messages.length, 1);
  field.update(1400);
  assert.deepEqual(messages[1], { t: "Move", x: 6, y: 5, dir: 5 });
  assert.equal(actor.stepMs, 400);
});

test("automatic path follows the fast server step duration", t => {
  t.after(() => setStepMs(260));
  const { field, actor, messages } = fieldAt(87);
  field.target = [8, 5];
  field.update(1000);
  assert.equal(actor.stepMs, 87);
  field.update(1086);
  assert.equal(messages.length, 1);
  field.update(1087);
  assert.deepEqual(messages[1], { t: "Move", x: 6, y: 5, dir: 5 });
});

test("manual direction respects a slower server step duration", t => {
  t.after(() => setStepMs(260));
  const { field, actor, messages } = fieldAt(500);
  field.wantDir = 5;
  field.update(1000);
  assert.equal(actor.stepMs, 500);
  field.update(1499);
  assert.equal(messages.length, 1);
  field.update(1500);
  assert.deepEqual(messages[1], { t: "Move", x: 6, y: 5, dir: 5 });
});
