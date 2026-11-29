import assert from "node:assert/strict";
import { test } from "node:test";
import { runQuestTrial, type QuestTrial } from "../src/quest-trial.ts";
import type { QuestPort, QuestView } from "../src/quest-runner.ts";

const start = {floor:2000,x:61,y:58};
const trial: QuestTrial = {
  id:"trial-test", title:"渔村路线", group:"stw", sourcePaths:["渔村路线.sec"], floor:start.floor, start,
  steps:[{kind:"waitmap",floor:2000,timeout:20},{kind:"walk",x:62,y:58,timeout:200},{kind:"end"}], lines:[2,4,7],
};

function field(at: Pick<QuestView, "floor" | "x" | "y">) {
  let view = {...at, moving:false, fighting:false, corrected:0, dialog:null};
  const walks: number[][] = [];
  const port: QuestPort = {
    view: () => view, walk(x,y) { walks.push([x,y]); view = {...view,x,y}; return "started"; },
    stop() {}, interact: () => null, reply: () => false,
  };
  return {port,walks};
}

test("trial uses the native entrance plan and reports original script lines", async () => {
  const from = {...start,y:59};
  const {port,walks} = field(from);
  const status: string[] = [];
  const where = await runQuestTrial(trial,port,new AbortController().signal,async () => ({
    t:"QuestRouteResult", request:1, ok:true, message:"", origin:from, candidate:0,
    segments:[{kind:"walk",from,to:start,enter:start}],
  }), text => status.push(text));
  assert.deepEqual(walks,[[61,58],[62,58]]);
  assert.deepEqual([where.floor,where.x,where.y],[2000,62,58]);
  assert.ok(status.some(text => text.includes("原脚本第 4 行")));
});

test("trial can start from the current floor when the entrance planner cannot help", async () => {
  const {port,walks} = field(start);
  const where = await runQuestTrial(trial,port,new AbortController().signal,async () => ({
    t:"QuestRouteResult", request:1, ok:false, message:"无路线", origin:start, candidate:0, segments:[],
  }));
  assert.equal(where.x,62);
  assert.deepEqual(walks,[[62,58]]);
});

test("trial without a registered start checks its declared floor before execution", async () => {
  const {port,walks} = field({...start,floor:999});
  await assert.rejects(runQuestTrial({...trial,start:null},port,new AbortController().signal,async () => {
    throw new Error("unexpected route request");
  }), /先到地图 2000/);
  assert.deepEqual(walks,[]);
});
