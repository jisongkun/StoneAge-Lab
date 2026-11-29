import assert from "node:assert/strict";
import test from "node:test";
import { scanStwScript } from "../tools/stw-script.ts";
import { indexStwWarps } from "../tools/stw-warp-index.ts";
import { runQuestSteps, type QuestPort, type QuestView } from "../src/quest-runner.ts";

const warp = {Floor:817,X:144,Y:25,ToFloor:817,ToX:143,ToY:34,Free:""};
const original = ["地图 817", "坐标 145 22", "坐标 144 24", "延迟 300", "左按 485 369", "延迟 300", "坐标 144 39", "结束"].join("\n");

test("matches an archived underwater click to one fixed native tile warp", () => {
  const result = scanStwScript(original, indexStwWarps([warp]));
  assert.equal(result.lines[4].status, "supported");
  assert.deepEqual(result.candidate?.steps[4], {kind:"stwTileWarp",floor:817,x:144,y:24,enterX:144,enterY:25,landingX:143,landingY:34});
  assert.deepEqual(result.candidate?.lines, [1,2,3,4,5,6,7,8]);
});

test("keeps unrelated, conditional and moved underwater clicks blocked", () => {
  for (const source of [original.replace("地图 817", "地图 818"), original.replace("485 369", "484 369"),
    original.replace("144 39", "144 40"), original.replace("延迟 300", "对话 守卫"), original.replace("延迟 300", "跳转 未知")]) {
    assert.equal(scanStwScript(source, indexStwWarps([warp])).lines[4].status, "blocked");
  }
  for (const data of [[],[{...warp,Free:"LV>60"}],[warp,{...warp,ToX:144}]]) {
    assert.equal(scanStwScript(original, indexStwWarps(data)).lines[4].status, "blocked");
  }
  assert.equal(scanStwScript(original).lines[4].status, "blocked");
});

test("a new game window interrupts a pending underwater crossing", async () => {
  const result = scanStwScript(original, indexStwWarps([warp]));
  const step = result.candidate!.steps[4];
  let state: QuestView = {floor:817,x:144,y:24,corrected:0,floorRevision:1,moving:false,fighting:false,dialog:null};
  let requests = 0;
  const port: QuestPort = {
    view: () => state,
    walk() {
      requests++;
      state = {...state,dialog:{t:"NpcWindow",id:5,seq:1,kind:"message",buttons:1,text:"原生窗口"}};
      return "loading";
    },
    interact: () => assert.fail(), reply: () => assert.fail(), stop() {},
  };
  await assert.rejects(runQuestSteps([step],port,new AbortController().signal,undefined,[5]), /第 5 行.*关闭当前对话/);
  assert.equal(requests,1);
});
