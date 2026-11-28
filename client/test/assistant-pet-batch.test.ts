import assert from "node:assert/strict";
import test from "node:test";
import { batchPetNicknames } from "../src/assistant-data.ts";
import type { PetInfo } from "../src/proto.gen.ts";

test("batch nickname preview includes only renameable pets with a valid changed four-stat name", () => {
  const pets = [
    { slot: 0, name: "乌力", freeName: "", canRename: true, ext: { init: [10, 9, 7, 34] } },
    { slot: 1, name: "凯比", freeName: "现名", canRename: true, ext: { init: [4, 3, 2, 20] } },
    { slot: 2, name: "不可改", freeName: "", canRename: false, ext: { init: [1, 2, 3, 4] } },
    { slot: 3, name: "已改名", freeName: "4.1.2.3", canRename: true, ext: { init: [1, 2, 3, 4] } },
    { slot: 4, name: "无四围", freeName: "", canRename: true, ext: { init: [] } },
    { slot: 5, name: "超长", freeName: "", canRename: true, ext: { init: [10000, 2000, 3000, 4000] } },
    { slot: 6, name: "邮件中", freeName: "", canRename: true, state: "mail", ext: { init: [1, 2, 3, 4] } },
  ] as PetInfo[];
  assert.deepEqual(batchPetNicknames(pets), [
    { slot: 0, name: "34.10.9.7" },
    { slot: 1, name: "20.4.3.2" },
  ]);
});
