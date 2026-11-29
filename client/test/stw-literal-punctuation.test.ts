import assert from "node:assert/strict";
import { test } from "node:test";
import { scanStwScript } from "../tools/stw-script.ts";

test("STW plain punctuation remains literal with default and explicit colors", () => {
  const scanned=scanStwScript("对话 到站了,兔子在不在?\n对话 在【451,507】可以抓到蓝羊 4\n结束");
  assert.ok(scanned.candidate,JSON.stringify(scanned.lines));
  assert.deepEqual(scanned.candidate.steps,[
    {kind:"say",text:"到站了,兔子在不在?",dialect:"stw"},
    {kind:"say",text:"在【451,507】可以抓到蓝羊",color:4,dialect:"stw"},
    {kind:"end"},
  ]);
  assert.deepEqual(scanned.candidate.lines,[1,2,3]);
});

test("existing STW dialogue emits the unchanged canonical step", () => {
  const scanned=scanStwScript("对话 欢迎来到鱼村\n对话 大家都要爱护她 2\n结束");
  assert.deepEqual(scanned.candidate?.steps,[{kind:"say",text:"欢迎来到鱼村"},
    {kind:"say",text:"大家都要爱护她",color:2},{kind:"end"}]);
});

test("expanded punctuation does not admit dynamic or malformed dialogue", () => {
  for(const line of ["对话 /gm,abc?", "对话 变量${money},?", "对话 变量{继续},?", "对话 坐标 2坐标 40 24", "对话 去喽,? 11"]){
    assert.equal(scanStwScript(`${line}\n结束`).candidate,undefined,line);
  }
});

test("STW punctuation reaches the native speaking port without alteration", async () => {
  const {runQuestSteps}=await import("../src/quest-runner.ts");
  const scan=scanStwScript("对话 到站了,兔子在不在?\n对话 在【451,507】可以抓到蓝羊 4\n结束");
  assert.ok(scan.candidate);
  const sent:Array<[string,number|undefined]>=[];
  await runQuestSteps(scan.candidate.steps,{
    view:()=>({floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null}),
    walk:()=>"blocked",interact:()=>null,reply:()=>false,stop(){},
    say:(text,color)=>{sent.push([text,color]);return true;},
  },new AbortController().signal);
  assert.deepEqual(sent,[["到站了,兔子在不在?",undefined],["在【451,507】可以抓到蓝羊",4]]);
});
