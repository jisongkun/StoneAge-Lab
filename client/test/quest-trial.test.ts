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

test('nearpos runs its prefix once, then selects the server-confirmed same-floor checkpoint', async () => {
  const at={floor:200,x:12,y:12};
  const {port,walks}=field(at);
  const printed:string[]=[];
  port.printNotice=(text) => { printed.push(text); return true; };
  const candidate:QuestTrial={...trial,start:null,floor:null,group:'assa',
    nearpos:{index:1,checkpoints:[{floor:200,x:10,y:11,index:4},{floor:200,x:12,y:13,index:5}]},
    steps:[{kind:'assaPrint',text:'prepare'},{kind:'assaNearPos'},{kind:'walk',x:90,y:90,timeout:200},
      {kind:'waitmap',floor:200,timeout:200},{kind:'walk',x:10,y:11,timeout:200},
      {kind:'walk',x:12,y:13,timeout:200},{kind:'end'}],lines:[1,2,3,4,5,6,7]};
  const end=await runQuestTrial(candidate,port,new AbortController().signal,async()=>{
    assert.deepEqual(printed,['prepare']);
    return {t:'QuestRouteResult',request:1,ok:true,message:'',origin:at,candidate:1,
      segments:[{kind:'walk',from:at,enter:{floor:200,x:12,y:13},to:{floor:200,x:12,y:13}}]};
  });
  assert.deepEqual(printed,['prepare']);
  assert.deepEqual(walks,[[12,13]]);
  assert.deepEqual([end.floor,end.x,end.y],[200,12,13]);
});

test('nearpos refuses unconfirmed and wrong-floor checkpoints', async () => {
  const at={floor:200,x:12,y:12}; const {port,walks}=field(at);
  const candidate:QuestTrial={...trial,start:null,floor:null,group:'assa',
    nearpos:{index:0,checkpoints:[{floor:200,x:12,y:13,index:2}]},
    steps:[{kind:'assaNearPos'},{kind:'waitmap',floor:200,timeout:200},{kind:'walk',x:12,y:13,timeout:200},{kind:'end'}],lines:[1,2,3,4]};
  await assert.rejects(runQuestTrial(candidate,port,new AbortController().signal,async()=>({
    t:'QuestRouteResult',request:1,ok:true,message:'',origin:at,candidate:1,segments:[],
  })),/检查点/);
  assert.deepEqual(walks,[]);
});

test('nearpos keeps staged escape enabled during approach and later script movement', async () => {
  const at={floor:200,x:12,y:12}; const {port,walks}=field(at);
  let enabled=false, stops=0;
  port.setStwAutoEscape=(value) => { enabled=value; return true; };
  port.stop=() => { stops++; enabled=false; };
  const walk=port.walk;
  port.walk=(x,y,exact) => { assert.equal(enabled,true); return walk(x,y,exact); };
  const candidate:QuestTrial={...trial,start:null,floor:null,group:'assa',
    nearpos:{index:1,checkpoints:[{floor:200,x:12,y:13,index:3}]},
    steps:[{kind:'stwAutoEscape',enabled:true},{kind:'assaNearPos'},
      {kind:'waitmap',floor:200,timeout:200},{kind:'walk',x:12,y:13,timeout:200},
      {kind:'walk',x:12,y:14,timeout:200},{kind:'end'}],lines:[1,2,3,4,5,6]};
  await runQuestTrial(candidate,port,new AbortController().signal,async()=>{
    assert.equal(enabled,true);
    return {t:'QuestRouteResult',request:1,ok:true,message:'',origin:at,candidate:0,
      segments:[{kind:'walk',from:at,enter:{floor:200,x:12,y:13},to:{floor:200,x:12,y:13}}]};
  });
  assert.deepEqual(walks,[[12,13],[12,14]]);
  assert.equal(stops,1);
  assert.equal(enabled,false);
});
