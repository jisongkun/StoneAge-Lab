import assert from "node:assert/strict";
import { test } from "node:test";
import { runQuestSteps, type QuestPort, type QuestView } from "../src/quest-runner.ts";
import type { PetInfo } from "../src/proto.gen.ts";
import { scanStwScript } from "../tools/stw-script.ts";

function compile(text: string) {
  const scanned = scanStwScript(text);
  assert.ok(scanned.candidate, JSON.stringify(scanned.lines.filter(line => line.status === "blocked")));
  return scanned.candidate;
}

test("STW notices wait for acknowledgement and clear chat through the current port", async () => {
  const program = compile("信息 请先打开背包\n清屏\n结束");
  assert.deepEqual(program.lines, [1,2,3]);
  const actions: string[] = [];
  const port: QuestPort = {
    view: () => null, walk: () => "blocked", interact: () => null, reply: () => false,
    clearChat: () => { actions.push("clear"); return true; },
    stop() { actions.push("stop"); },
  };
  const signal = new AbortController().signal;
  await runQuestSteps(program.steps,port,signal,undefined,program.lines, async (sameSignal, message) => {
    assert.equal(sameSignal,signal);
    actions.push(message ?? "");
  });
  assert.deepEqual(actions,["请先打开背包","clear","stop"]);
  assert.equal(scanStwScript("清屏 其他文字\n结束").candidate,undefined);
});

test("STW map wait overrides only subsequent map waits", async () => {
  const program = compile("设定等待 地图,1\n地图 9000\n结束");
  const port: QuestPort = {
    view: () => ({floor:1000,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null}),
    walk: () => "blocked", interact: () => null, reply: () => false, stop() {},
  };
  await assert.rejects(runQuestSteps(program.steps,port,AbortSignal.timeout(750),undefined,program.lines), /第 2 行.*未到达地图 9000/);
  assert.equal(scanStwScript("设定等待 地图,1|听错,1000\n结束").candidate,undefined);
});

test("STW pet and mix commands keep their native slots and skill types", () => {
  const { steps } = compile("战宠 1\n战宠 0\n料理 2,4,1|5\n合成 1 3 4|11\n结束");
  assert.deepEqual(steps, [
    {kind:"assaBattlePet",slot:0},
    {kind:"stwRestBattlePet"},
    {kind:"assaMix",petSlot:1,skillSlot:3,slots:[9,13],expectedSkill:201},
    {kind:"assaMix",petSlot:0,skillSlot:2,slots:[12,19],expectedSkill:200},
    {kind:"end"},
  ]);
});

test("withdrawing a battle pet waits for the native rest confirmation", async () => {
  const pet = {slot:0,state:"battle",name:"乌力",sprite:1} as PetInfo;
  const before = {t:"Pets" as const, battle:0, ride:-1, pets:[pet]};
  let view: QuestView = {floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null,pets:before};
  const args: string[] = [];
  const port: QuestPort = {
    view: () => view, walk: () => "blocked", interact: () => null, reply: () => false, stop() {},
    setBattlePet(snapshot,slot,state) {
      assert.equal(snapshot,before);
      assert.equal(slot,0);
      args.push(state ?? "");
      view = {...view,pets:{...before,battle:-1,pets:[{...pet,state:"rest"}]}};
      return true;
    },
  };
  const program = compile("战宠 0\n战宠 0\n结束");
  await runQuestSteps(program.steps,port,new AbortController().signal);
  assert.deepEqual(args,["rest"]);
});

test("fully mapped STW programs can exceed 128 instructions through the archive converter", () => {
  const steps = compile(["信息 旧脚本", ...Array(128).fill("坐标 1 2"), "结束"].join("\n")).steps;
  assert.equal(steps.length,130);
});
