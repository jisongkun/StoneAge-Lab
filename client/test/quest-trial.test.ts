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

test('nearpos executes the original leading delay before planning a later checkpoint', async () => {
  const at={floor:3000,x:93,y:97}; const {port,walks}=field(at);
  const point={floor:3000,x:92,y:96};
  const candidate:QuestTrial={...trial,start:null,floor:null,group:'assa',
    nearpos:{index:0,afterDelay:true,checkpoints:[{...point,index:3}]},
    steps:[{kind:'assaNearPos'},{kind:'delay',milliseconds:20},{kind:'walk',x:94,y:97,timeout:200},
      {kind:'walk',x:92,y:96,timeout:200},{kind:'end'}],lines:[6,7,8,9,10]};
  const seen:string[]=[];
  const arrived=await runQuestTrial(candidate,port,new AbortController().signal,async()=>{
    assert.ok(seen.some(text=>text.includes('原脚本第 7 行')));
    assert.ok(!seen.some(text=>text.includes('原脚本第 8 行')));
    return {t:'QuestRouteResult',request:1,ok:true,message:'',origin:at,candidate:0,
      segments:[{kind:'walk',from:at,enter:point,to:point}]};
  },text=>seen.push(text));
  assert.deepEqual(walks,[[92,96]]);
  assert.equal(arrived.x,92);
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

const twoPhase: QuestTrial = {...trial,start:null,floor:null,group:'assa',
  nearpos:{index:1,afterFeather:{index:4,firstWalk:7,floor:5106},checkpoints:[
    {floor:5106,x:21,y:36,index:7},{floor:5106,x:22,y:36,index:8},{floor:200,x:3,y:4,index:10}]},
  steps:[{kind:'label',name:'prepare'},{kind:'assaNearPos'},
    {kind:'delay',milliseconds:1},{kind:'assaUseItem',text:'达那村',exact:true},
    {kind:'assaNearPos'},{kind:'waitmap',floor:5106,timeout:30,onTimeout:4,relative:true},
    {kind:'delay',milliseconds:20},{kind:'walk',x:21,y:36,timeout:200},
    {kind:'walk',x:22,y:36,timeout:200},{kind:'waitmap',floor:200,timeout:30},
    {kind:'walk',x:3,y:4,timeout:200},{kind:'end'}],lines:[1,2,3,4,5,6,7,8,9,10,11,12]};

test('two-phase nearpos chooses a reachable route checkpoint without consuming a feather', async () => {
  const at={floor:200,x:3,y:4}, {port,walks}=field(at); let uses=0, plans=0;
  port.useWarpItem=()=>{uses++;return true;};
  await runQuestTrial(twoPhase,port,new AbortController().signal,async()=>{plans++;return {
    t:'QuestRouteResult',request:1,ok:true,message:'',origin:at,candidate:2,segments:[]};});
  assert.equal(plans,1); assert.equal(uses,0); assert.deepEqual(walks,[]);
});

test('two-phase nearpos fails on an unavailable route instead of spending a feather', async () => {
  const at={floor:200,x:3,y:4}, {port}=field(at); let uses=0;
  port.useWarpItem=()=>{uses++;return true;};
  await assert.rejects(runQuestTrial(twoPhase,port,new AbortController().signal,async()=>({
    t:'QuestRouteResult',request:1,ok:false,message:'no route',origin:at,candidate:0,segments:[]})),/no route/);
  assert.equal(uses,0);
});

test('two-phase nearpos rejects a malformed second phase before any irreversible prelude', async () => {
  const {port}=field({floor:999,x:1,y:1}); let uses=0;
  port.useWarpItem=()=>{uses++;return true;};
  const malformed={...twoPhase,nearpos:{...twoPhase.nearpos!,afterFeather:{index:4,firstWalk:8,floor:5106}}};
  await assert.rejects(runQuestTrial(malformed,port,new AbortController().signal,async()=>{throw Error('unexpected');}),/nearpos/);
  const missingFloor={...twoPhase,nearpos:{...twoPhase.nearpos!,checkpoints:twoPhase.nearpos!.checkpoints.filter(c=>c.floor!==5106)}};
  await assert.rejects(runQuestTrial(missingFloor,port,new AbortController().signal,async()=>{throw Error('unexpected');}),/nearpos/);
  assert.equal(uses,0);
});

test('two-phase nearpos uses the feather once then waits for map and delay before planning', async () => {
  const item={slot:9,id:13067,name:'精靈的羽毛',image:24076,memo:'可飛行至達那村',level:0,pile:1,type:16,field:2,target:0,usable:true,equip:-1,params:'',damage:'',magic:'',magicMemo:'',magicMp:0,magicField:0,magicTarget:0,magicDead:false,magicFunc:'',magicOption:'',flags:0,alch:'',merged:false,jigsaw:''};
  let view:QuestView={floor:999,x:1,y:1,floorRevision:1,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:'Inventory',gold:0,items:[item]}};
  const walks:number[][]=[], events:string[]=[];
  const port:QuestPort={view:()=>view,walk(x,y){walks.push([x,y]);view={...view,x,y};return 'started';},stop(){},interact:()=>null,reply:()=>false,
    useWarpItem(){events.push('feather');view={...view,floor:5106,x:20,y:36,floorRevision:2,inventory:{t:'Inventory',gold:0,items:[]}};return true;}};
  const candidate={...twoPhase,steps:twoPhase.steps.slice(0,9).concat([{kind:'end'}]),
    nearpos:{...twoPhase.nearpos!,checkpoints:twoPhase.nearpos!.checkpoints.slice(0,2)}} as QuestTrial;
  const started=Date.now();
  await runQuestTrial(candidate,port,new AbortController().signal,async()=>{
    events.push('plan'); assert.ok(Date.now()-started>=20); const origin={floor:view.floor,x:view.x,y:view.y};
    const to={floor:5106,x:22,y:36}; return {t:'QuestRouteResult',request:1,ok:true,message:'',origin,candidate:1,segments:[{kind:'walk',from:origin,to,enter:to}]};
  });
  assert.deepEqual(events,['feather','plan']); assert.deepEqual(walks,[[22,36]]);
});

test('two-phase nearpos preserves the waitmap timeout retry target', async () => {
  const {runQuestSteps}=await import('../src/quest-runner.ts');
  let current:QuestView={floor:999,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null};
  const progress:number[]=[]; let plans=0;
  const port:QuestPort={view:()=>current,walk(x,y){current={...current,x,y};return 'started';},stop(){},interact:()=>null,reply:()=>false};
  setTimeout(()=>{current={...current,floor:5106};},65);
  await runQuestSteps([{kind:'assaNearPos'},{kind:'waitmap',floor:5106,timeout:20,onTimeout:0,relative:true},
    {kind:'delay',milliseconds:1},{kind:'walk',x:1,y:1,timeout:50},{kind:'end'}],port,new AbortController().signal,
    i=>progress.push(i),undefined,undefined,async()=>{plans++;return 3;},{index:0,firstWalk:3});
  assert.ok(progress.filter(i=>i===0).length>=2); assert.equal(plans,1);
});

test('cancelling the second phase delay prevents route planning', async () => {
  const {runQuestSteps}=await import('../src/quest-runner.ts');
  const {port}=field({floor:5106,x:1,y:1}); const controller=new AbortController(); let plans=0;
  await assert.rejects(runQuestSteps([{kind:'assaNearPos'},{kind:'waitmap',floor:5106,timeout:20},
    {kind:'delay',milliseconds:100},{kind:'walk',x:1,y:1,timeout:50}],port,controller.signal,
    i=>{if(i===2) controller.abort(new Error('cancelled'));},undefined,undefined,async()=>{plans++;return 3;},{index:0,firstWalk:3}),/cancelled/);
  assert.equal(plans,0);
});

test('two-phase nearpos refuses a different eligible floor after the feather delay', async () => {
  const item={slot:9,id:13067,name:'精靈的羽毛',image:24076,memo:'可飛行至達那村',level:0,pile:1,type:16,field:2,target:0,usable:true,equip:-1,params:'',damage:'',magic:'',magicMemo:'',magicMp:0,magicField:0,magicTarget:0,magicDead:false,magicFunc:'',magicOption:'',flags:0,alch:'',merged:false,jigsaw:''};
  let view:QuestView={floor:999,x:1,y:1,floorRevision:1,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:'Inventory',gold:0,items:[item]}};
  let plans=0;
  const port:QuestPort={view:()=>view,walk:()=> 'started',stop(){},interact:()=>null,reply:()=>false,
    useWarpItem(){view={...view,floor:5106,x:20,y:36,floorRevision:2,inventory:{t:'Inventory',gold:0,items:[]}};return true;}};
  await assert.rejects(runQuestTrial(twoPhase,port,new AbortController().signal,async()=>{
    plans++; const origin={floor:200,x:3,y:4};return {t:'QuestRouteResult',request:1,ok:true,message:'',origin,candidate:2,segments:[]};
  }, text=>{if(text.includes('原脚本第 7 行')) view={...view,floor:200,x:3,y:4,floorRevision:3};}),/第 8 行.*nearpos.*地图/);
  assert.equal(plans,0);
});
