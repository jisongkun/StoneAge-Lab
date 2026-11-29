import test from "node:test";
import assert from "node:assert/strict";
import { scanStwScript } from "../tools/stw-script.ts";
import { runQuestSteps, type QuestPort, type QuestView } from "../src/quest-runner.ts";

const source=["地图 200","标记 总","坐标 359 672","人物方向 北","对话 我要进去","对话框","延迟 1000","左按 248 311","地图 21001","坐标 6 7","结束"];

test("Ruri entrance variant is valid after a control-flow merge", async () => {
  const result=scanStwScript(source.join("\n"));
  assert.ok(result.candidate,JSON.stringify(result.lines.filter(line=>line.status==="blocked")));
  const warp=result.candidate.steps.find(step=>step.kind==="stwWarp");
  assert.deepEqual(warp,{kind:"stwWarp",floor:200,x:359,y:672});
  let calls=0;
  const view:QuestView={floor:201,x:359,y:672,moving:false,fighting:false,corrected:0,floorRevision:1,dialog:null};
  const port:QuestPort={view:()=>view,walk:()=>"blocked",stop(){},interact(){calls++;return 1},reply:()=>true};
  await assert.rejects(runQuestSteps([warp!],port,new AbortController().signal),/尚未到达/);
  assert.equal(calls,0);
});

test("Ruri merge variant leaves changed destination, dialog, click and control flow blocked", () => {
  for(const [index,line] of [[2,"坐标 359 673"],[3,"人物方向 南"],[4,"对话 你好"],[5,"对话框 拒绝"],
    [7,"左按 249 311"],[8,"地图 21002"],[6,"标记 分支"],[9,"错误跳转 失败"]] as const){
    const changed=[...source];changed[index]=line;
    assert.equal(scanStwScript(changed.join("\n")).lines[7].status,"blocked",line);
  }
});
