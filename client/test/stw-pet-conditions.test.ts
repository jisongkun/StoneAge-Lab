import assert from "node:assert/strict";
import test from "node:test";
import type { PetInfo, S2CPets } from "../src/proto.gen.ts";
import { runQuestSteps, type QuestPort } from "../src/quest-runner.ts";
import { scanStwScript } from "../tools/stw-script.ts";

function program(condition: string, branch = "正确跳转 继续") {
  return scanStwScript(`${condition}\n；保留原行号\n${branch}\n结束\n标记 继续\n结束`);
}

function pet(slot: number | undefined, name: string, freeName = ""): PetInfo {
  return {slot, name, freeName} as PetInfo;
}

async function visited(condition: string, pets: S2CPets | null, branch?: string) {
  const {candidate} = program(condition, branch);
  assert.ok(candidate, condition);
  const seen: number[] = [];
  const port: QuestPort = {
    view: () => ({floor: 1000, x: 10, y: 10, moving: false, fighting: false, corrected: 0, dialog: null, pets}),
    walk: () => "blocked", interact: () => null, reply: () => false, stop() {},
  };
  await runQuestSteps(candidate.steps, port, new AbortController().signal, index => seen.push(candidate.lines[index]), candidate.lines);
  return seen;
}

test("STW pet predicates count distinct native slots and match a base name or nickname", async () => {
  const pets = {t: "Pets", pets: [pet(undefined, "瑪蕾菲雅", "二轉MM"), pet(3, "烏力")]} as S2CPets;
  for (const condition of ["宠物数 *,==,2", "宠物数 瑪蕾菲雅,>=,1", "宠物有 1,二转MM", "宠物有 3-5,乌力", "宠物有 *,玛蕾菲雅", "宠物数 *,!=,5"]) {
    assert.deepEqual(await visited(condition, pets), [3, 5, 6], condition);
  }
  assert.deepEqual(await visited("宠物有 2-5,二转MM", pets), [3, 4]);
  assert.deepEqual(await visited("宠物有 2-5,二转MM", pets, "错误跳转 继续"), [3, 5, 6]);
  assert.deepEqual(await visited("宠物数 二转,>,0", pets), [3, 5, 6]);
  const eggs = {t: "Pets", pets: [pet(1, "寵物蛋", "攻寵物蛋")]} as S2CPets;
  assert.deepEqual(await visited("宠物数 蛋,==,1", eggs), [3, 5, 6]);
  assert.deepEqual(await visited("宠物有 2,攻", eggs), [3, 5, 6]);
  assert.deepEqual(await visited("宠物数 *,==,0", {t: "Pets"} as S2CPets), [3, 5, 6]);
});

test("unknown STW pet operands and indirect condition consumers stay unresolved", async () => {
  for (const condition of ["宠物有 6,乌力", "宠物有 5-2,乌力", "宠物数 $名字,>,0", "宠物数 *,=,0"]) {
    assert.equal(program(condition).candidate, undefined, condition);
  }
  assert.equal(program("宠物数 *,>,0", "延迟 1\n正确跳转 继续").candidate, undefined);
  await assert.rejects(visited("宠物数 *,>,0", null), /第 3 行：宠物数据/);
  const duplicate = {t: "Pets", pets: [pet(undefined, "乌力"), pet(0, "玛蕾菲雅")]} as S2CPets;
  await assert.rejects(visited("宠物数 *,==,2", duplicate), /第 3 行：宠物栏数据/);
});
