import test from "node:test";
import assert from "node:assert/strict";
import { scanStwScript } from "../tools/stw-script.ts";

const source = ["地图 100", "坐标 411 339", "人物方向 东", "对话 我要进去", "对话框", "左按 239 310", "地图 10601", "坐标 29 46", "结束"];

test("mine entrance alternate source binds the NPC and its successful permission window", () => {
  const result=scanStwScript(source.join("\n"));
  assert.ok(result.candidate,JSON.stringify(result.lines));
  const dir=result.candidate.steps.findIndex(step=>step.kind==="dir");
  assert.deepEqual(result.candidate.steps[dir],{kind:"dir",x:412,y:339});
  const dialog=result.candidate.steps.findIndex(step=>step.kind==="waitdlg");
  assert.deepEqual(result.candidate.steps[dialog],{kind:"waitdlg",match:"你是不是也想来这大捞一笔啊？",timeout:5000});
  assert.deepEqual(result.candidate.steps[dialog+1],{kind:"button",choice:"YES"});
  assert.equal(result.candidate.lines[dialog],6);
});

test("mine alternate refuses unexpected prompts, clicks, maps and branch consumers", () => {
  for(const [index,line] of [[0,"地图 101"],[1,"坐标 411 340"],[2,"人物方向 北"],[3,"对话 让开"],
    [4,"对话框 拒绝"],[5,"左按 239 311"],[6,"地图 10602"],[7,"错误跳转 失败"]] as const) {
    const altered=[...source];altered[index]=line;
    assert.equal(scanStwScript(altered.join("\n")).lines[5].status,"blocked",line);
  }
});
