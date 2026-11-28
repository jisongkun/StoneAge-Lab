import assert from "node:assert/strict";
import test from "node:test";
import { ItemWindow } from "../src/items.ts";

test("a script mix stays reserved until the matching request is released", () => {
  const requests: [number, number, string][] = [];
  const host = {
    petSkill(pet: number, skill: number, data: string) { requests.push([pet, skill, data]); },
    notice() {},
  } as ConstructorParameters<typeof ItemWindow>[0];
  const items = new ItemWindow(host);

  assert.equal(items.requestScriptMix(0, 1, [9, 13, 17]), true);
  assert.equal(items.requestScriptMix(0, 1, [9, 13, 17]), false);
  items.finishScriptMix(0, 2);
  assert.equal(items.requestScriptMix(0, 1, [9, 13, 17]), false);
  items.finishScriptMix(0, 1);
  assert.equal(items.requestScriptMix(1, 2, [9, 10]), true);
  assert.deepEqual(requests, [[0, 1, "9|13|17"], [1, 2, "9|10"]]);
});
