import assert from "node:assert/strict";
import test from "node:test";
import { runDreamCave, type DreamCaveFight } from "../src/quest-dream-cave.ts";
import type { InvItem, QuestEntry, RoutePoint } from "../src/proto.gen.ts";
import type { QuestPort, QuestView } from "../src/quest-runner.ts";

const item = (slot:number,id:number) => ({slot,id,pile:1,name:String(id)}) as InvItem;
function game(fault = "", initialStage = 0) {
  let stage = initialStage, phase = "", active = false;
  let view: QuestView = {floor:6000,x:73,y:56,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:"Inventory",gold:0,items:[2606,2605,2604].slice(0,initialStage).map((id,i)=>item(i+9,id))}};
  const visited:RoutePoint[] = [], fights:DreamCaveFight[] = [];
  const quests = (): Pick<QuestEntry,"id"|"state">[] => [{id:4,state:"已完成"},...(stage || active ? [{id:19,state:stage === 3 ? "已完成" : "进行中"}] : [])];
  const available = (): Pick<QuestEntry,"id"|"state">[] => stage < 3 && !active && !(stage > 0 && fault === "missing-progress") ? [{id:32+stage,state:"可接"}] : [];
  const win = (text:string,buttons:number) => ({t:"NpcWindow" as const,id:11,seq:1,kind:"message" as const,text,buttons});
  const port: QuestPort = {view:()=>view,walk:()=>"blocked",stop(){},interact(x,y){
    if (view.floor === 6000) {assert.deepEqual([x,y],[73,54]); phase="request1";view={...view,dialog:win("我在等可以帮我把这个“先见之光”拿到梦幻的洞窟",32)};}
    else if (y===41) {assert.deepEqual([x,y],[33,41]);phase="fight";view={...view,dialog:win("不把这只恐龙打倒的话\n就无法往前进\n打倒它并向前进吗？",12)};}
    else {assert.deepEqual([x,y],[34,25]);phase="accept1";view={...view,dialog:win("拿“先见之光”来给我吗",32)};}
    return 11;
  }, reply(_window,button){
    switch(phase) {
      case "request1": assert.equal(button,32);phase="request2";view={...view,dialog:win("能帮我把这个“先见之光”交给",12)};break;
      case "request2": assert.equal(button,4);active=true;phase="thanks1";view={...view,inventory:{...view.inventory!,items:[...view.inventory!.items,item(9+stage,2603)]},dialog:win("喔！你答应了吗",32)};break;
      case "thanks1": assert.equal(button,32);phase="thanks2";view={...view,dialog:win("梦幻的洞窟只有早上或是晚上",1)};break;
      case "thanks2": assert.equal(button,1);view={...view,dialog:null};break;
      case "fight": assert.equal(button,4);view={...view,dialog:null};break;
      case "accept1": assert.equal(button,32);phase="accept2";view={...view,dialog:win("竟然能够来到这里",12)};break;
      case "accept2": assert.equal(button,4);phase="reward";view={...view,dialog:win("那么请收下吧",1)};break;
      case "reward": assert.equal(button,1);active=false;stage++;view={...view,dialog:null,inventory:{...view.inventory!,items:[...view.inventory!.items.filter(i=>i.id!==2603),...(fault === "missing-reward" ? [] : [item(8+stage,[2606,2605,2604][stage-1])])]}};break;
      default: throw new Error("unexpected phase");
    }
    return true;
  }};
  const host={view:()=>view,level:()=>50,quests,available,notice:(_message:string)=>{},verify:async(f:()=>boolean)=>f(),
    goto:async(point:RoutePoint)=>{visited.push(point);view={...view,...point};return port;},
    fight:async(_port:QuestPort,target:DreamCaveFight,start:()=>Promise<void>)=>{fights.push(target);await start();view={...view,...target.arrival,dialog:null};},
  };
  return {host,visited,fights};
}

test("all three native deliveries fight the guard and confirm each reward and final event",async()=>{
  const g=game(); const result=await runDreamCave(g.host,new AbortController().signal);
  assert.deepEqual(result.map(item=>item.id),[2606,2605,2604]);
  assert.deepEqual(g.visited,Array.from({length:3},(_,i)=>[
    ...(i ? [{floor:400,x:97,y:121},{floor:400,x:98,y:121}] : []),
    {floor:6000,x:73,y:55},{floor:41,x:33,y:42},{floor:41,x:34,y:27},
  ]).flat());
  assert.deepEqual(g.fights,Array.from({length:3},()=>({at:{floor:41,x:33,y:41},enemy:{name:"卡卡金宝",sprite:100346},arrival:{floor:41,x:33,y:39}})));
});

test("requires adult ceremony and a fresh unambiguous first stage before traveling",async()=>{
  for (const scenario of ["adult","existing","ambiguous","space"]){
    const g=game();
    if(scenario==="adult") g.host.quests=()=>[];
    if(scenario==="existing") g.host.quests=()=>[{id:4,state:"已完成"},{id:19,state:"进行中"}];
    if(scenario==="ambiguous") g.host.view().inventory!.items=[item(9,2603)];
    if(scenario==="space") g.host.view().inventory!.items=Array.from({length:43},(_,i)=>item(i+9,100));
    await assert.rejects(runDreamCave(g.host,new AbortController().signal));assert.deepEqual(g.visited,[]);
  }
});

test("does not claim completion without both reward and next-stage server confirmation",async()=>{
  for(const fault of ["missing-reward","missing-progress"]) {
    const g=game(fault);await assert.rejects(runDreamCave(g.host,new AbortController().signal),/确认/);
  }
});


test("resumes after a confirmed completed round while retaining earlier rewards",async()=>{
  for (const stage of [1,2]) {
    const g=game("",stage);
    const result=await runDreamCave(g.host,new AbortController().signal);
    assert.deepEqual(result.map(i=>i.id),[2606,2605,2604]);
    assert.equal(g.fights.length,3-stage);
  }
});

test("rejects incomplete or contradictory retained rewards before a resumed round",async()=>{
  const g=game("",1);
  g.host.view().inventory!.items=[];
  await assert.rejects(runDreamCave(g.host,new AbortController().signal));
  assert.deepEqual(g.visited,[]);
});


test("a resumed round on the island exit bypasses the visible gatekeeper",async()=>{
  const g=game("",1), v=g.host.view();
  v.floor=400;v.x=97;v.y=120;
  await runDreamCave(g.host,new AbortController().signal);
  assert.deepEqual(g.visited.slice(0,3),[{floor:400,x:97,y:121},{floor:400,x:98,y:121},{floor:6000,x:73,y:55}]);
});
