import assert from "node:assert/strict";
import test from "node:test";

test("the five brothers task rejects a character below level 31 before traveling", async () => {
  const module = await import("../src/quest-five-brothers.ts").catch(() => null);
  assert.ok(module, "five brothers preset is missing");
  const view = {floor:31701,x:29,y:49,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:"Inventory",gold:0,items:[]},pets:{t:"Pets",pets:[]}} as any;
  let traveled = false;
  const host = {view:()=>view,level:()=>30,quests:()=>[],available:()=>[{id:28,state:"未满足"}],goto:async()=>{traveled=true;throw Error("unexpected travel");},notice:()=>{},verify:async(f:()=>boolean)=>f(),fight:async()=>{throw Error("unexpected fight");}};
  await assert.rejects(module.runFiveBrothers(host,"利诺恩",new AbortController().signal),/等级/);
  assert.equal(traveled,false);
});

import type { InvItem, PetInfo, RoutePoint } from "../src/proto.gen.ts";
import type { QuestPort, QuestView } from "../src/quest-runner.ts";

const item=(slot:number,id:number)=>({slot,id,pile:1}) as InvItem;
const pet=(slot:number,id:number)=>({slot,ext:{enemyId:id}}) as PetInfo;
function fixture(fault="", resume?:{state:number;items:number[];position:RoutePoint}) {
  let state=resume?.state ?? 0, phase="", at:RoutePoint=resume?.position ?? {floor:31701,x:29,y:49};
  let view:QuestView={...at,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:"Inventory",gold:0,items:[]},pets:{t:"Pets",pets:[]}};
  if(resume)view.inventory!.items=resume.items.map((id,i)=>item(i+9,id));
  const visited:RoutePoint[]=[], interactions:string[]=[], fights:unknown[]=[];
  const quiz:Record<string,[number,string]>={"31701,8,5":[2507,"青"],"31702,43,43":[2509,"４２４ＫＧ"],"31703,27,43":[2511,"火风"],"31704,40,22":[2513,"地"],"31705,17,40":[2515,"火"]};
  const rewards:Record<number,[number,number,string]>={23:[2518,54,"利诺恩"],29:[2519,57,"吉诺"],20:[2520,55,"基洛斯"],26:[2526,56,"浦洛斯"],32:[2525,481,"浦鲁德"]};
  let prize:[number,number,string]|undefined;
  const win=(text:string,seq:number,buttons:number)=>({t:"NpcWindow" as const,id:11,seq,kind:"message" as const,text,buttons});
  const add=(id:number)=>{const items=view.inventory!.items; let slot=9;while(items.some(i=>i.slot===slot))slot++;view={...view,inventory:{...view.inventory!,items:[...items,item(slot,id)]}};};
  const remove=(...ids:number[])=>{view={...view,inventory:{...view.inventory!,items:view.inventory!.items.filter(i=>!ids.includes(i.id))}};};
  const setDialog=(text:string,seq=1,buttons=4)=>{view={...view,dialog:win(text,seq,buttons)};};
  const port:QuestPort={view:()=>view,walk:()=>"blocked",stop(){},interact(x,y){
    const key=`${view.floor},${x},${y}`; interactions.push(key);
    if(key==="31701,29,44") {phase="start";setDialog("依据此洞窟中散布的提示");}
    else if(quiz[key]) {phase="quiz:"+quiz[key][0];setDialog("你认为是"+quiz[key][1]+"？");}
    else if(key==="31705,25,21" && state===1){phase="exchange";setDialog("看来你已揭开全部的谜底了");}
    else if(key==="31705,25,21" && state===2){phase="request31";setDialog("既然你有我们的秘宝");}
    else if(key==="31705,25,8"){phase="portal";setDialog("你得到了我们的秘宝");}
    else if(key==="31706,15,63"){phase="fight";setDialog("你觉得我是强者吗···");}
    else if(view.floor===31706 && y===4 && rewards[x]) {phase="reward";prize=rewards[x];setDialog("我是"+prize[2]+"，欢迎你来");}
    else throw Error("unexpected NPC "+key);
    return 11;
  },reply(w,b){
    if(w.seq===1 && b===4){
      if(phase==="portal"){view={...view,floor:31706,x:37,y:75,dialog:null};return true;}
      if(phase==="fight"){view={...view,dialog:null};return true;}
      const msg=phase==="start"?"那么就请你根据":phase.startsWith("quiz:")?"那请拿着答案用纸":phase==="exchange"?"智慧的结晶":phase==="request31"?"那你就跟我在里面的兄弟讲话吧":"那我依照约定收下";
      setDialog(msg,2,1);return true;
    }
    if(w.seq===2 && b===1){
      if(phase==="start")state=1;
      else if(phase.startsWith("quiz:")){if(fault!=="no-paper")add(Number(phase.slice(5)));}
      else if(phase==="exchange"){remove(2507,2509,2511,2513,2515);add(2517);state=2;}
      else if(phase==="request31")state=3;
      else if(phase==="reward") {remove(2517);state=4;if(fault!=="no-item")add(prize![0]);if(fault!=="no-pet")view={...view,pets:{...view.pets!,pets:[...view.pets!.pets,pet(0,prize![1])]}};}
      view={...view,dialog:null};return true;
    }
    return false;
  }};
  const host={view:()=>view,level:()=>31,quests:()=>state===4?[{id:17,state:"已完成"}]:state?[{id:17,state:"进行中"}]:[],available:()=>state===0?[{id:28,state:"可接"}]:state===1?[{id:31,state:"未满足"}]:state===2?[{id:31,state:"可接"}]:[],notice:()=>{},verify:async(f:()=>boolean)=>f(),
    goto:async(point:RoutePoint)=>{visited.push(point);view={...view,...point};return port;},
    fight:async(_port:QuestPort,target:unknown,start:()=>Promise<void>)=>{fights.push(target);await start();view={...view,floor:31706,x:15,y:16};},
  };
  return {host,visited,interactions,fights};
}

test("each player-selected reward follows all native exchanges and confirms a newly received pet",async()=>{
  const {runFiveBrothers}=await import("../src/quest-five-brothers.ts");
  for(const [name,itemId,enemyId,npcX] of [["利诺恩",2518,54,23],["吉诺",2519,57,29],["奇洛斯",2520,55,20],["浦洛斯",2526,56,26],["浦鲁德",2525,481,32]] as const){
    const f=fixture();const result=await runFiveBrothers(f.host,name,new AbortController().signal);
    assert.equal(result.item.id,itemId);assert.equal(result.pet.ext.enemyId,enemyId);
    assert.deepEqual(f.interactions,["31701,29,44","31701,8,5","31702,43,43","31703,27,43","31704,40,22","31705,17,40","31705,25,21","31705,25,21","31705,25,8","31706,15,63",`31706,${npcX},4`]);
    assert.deepEqual(f.fights,[{at:{floor:31706,x:15,y:63},enemy:{name:"布鲁德",sprite:100394},arrival:{floor:31706,x:15,y:16}}]);
  }
});

test("stops without claiming completion when the server omits an answer, item, or pet",async()=>{
  const {runFiveBrothers}=await import("../src/quest-five-brothers.ts");
  for(const fault of ["no-paper","no-item","no-pet"]){const f=fixture(fault);await assert.rejects(runFiveBrothers(f.host,"吉诺",new AbortController().signal),/确认/);}
});

test("rejects unknown reward, full inventory and full pet roster before travel",async()=>{
  const {runFiveBrothers}=await import("../src/quest-five-brothers.ts");
  for(const kind of ["choice","bag","pets","progress"]){
    const f=fixture(), v=f.host.view();
    if(kind==="bag")v.inventory!.items=Array.from({length:41},(_,i)=>item(i+9,100));
    if(kind==="pets")v.pets!.pets=Array.from({length:5},(_,i)=>pet(i,10));
    if(kind==="progress")f.host.available=()=>[];
    await assert.rejects(runFiveBrothers(f.host,kind==="choice"?"错误":"吉诺",new AbortController().signal));
    assert.deepEqual(f.visited,[]);
  }
});

test("starts from the reachable Dana village approach using the live origin",async()=>{
  const {runFiveBrothers}=await import("../src/quest-five-brothers.ts");
  const f=fixture();Object.assign(f.host.view(),{floor:5100,x:50,y:38});
  const result=await runFiveBrothers(f.host,"利诺恩",new AbortController().signal);
  assert.equal(result.item.id,2518);
  assert.deepEqual(f.visited[0],{floor:31701,x:29,y:45});
});

test("a matching pet acquired before the reward dialogue cannot stand in for the quest reward",async()=>{
  const {runFiveBrothers}=await import("../src/quest-five-brothers.ts");
  const f=fixture("no-pet"), goto=f.host.goto;
  f.host.goto=async point=>{const port=await goto(point);if(point.floor===31706&&point.y===5)f.host.view().pets!.pets.push(pet(0,57));return port;};
  await assert.rejects(runFiveBrothers(f.host,"吉诺",new AbortController().signal),/确认/);
});

test("resumes verified answer prefixes without repeating completed answers",async()=>{
  const {runFiveBrothers}=await import("../src/quest-five-brothers.ts");
  const f=fixture("",{state:1,items:[2507,2509],position:{floor:31702,x:42,y:43}});
  const result=await runFiveBrothers(f.host,"吉诺",new AbortController().signal);
  assert.equal(result.item.id,2519);
  assert.deepEqual(f.interactions.slice(0,3),["31703,27,43","31704,40,22","31705,17,40"]);
});

test("resumes a crystal awaiting event 31 and an active crystal at the guard",async()=>{
  const {runFiveBrothers}=await import("../src/quest-five-brothers.ts");
  const pending=fixture("",{state:2,items:[2517],position:{floor:31705,x:25,y:22}});
  await runFiveBrothers(pending.host,"吉诺",new AbortController().signal);
  assert.equal(pending.interactions[0],"31705,25,21");
  const guard=fixture("",{state:3,items:[2517],position:{floor:31706,x:37,y:75}});
  await runFiveBrothers(guard.host,"吉诺",new AbortController().signal);
  assert.equal(guard.interactions[0],"31706,15,63");
  assert.equal(guard.fights.length,1);
});

test("resumes from the confirmed guard victory landing without replaying the fight",async()=>{
  const {runFiveBrothers}=await import("../src/quest-five-brothers.ts");
  const f=fixture("",{state:3,items:[2517],position:{floor:31706,x:15,y:16}});
  await runFiveBrothers(f.host,"吉诺",new AbortController().signal);
  assert.equal(f.fights.length,0);
  assert.deepEqual(f.interactions,["31706,29,4"]);
});

test("refuses ambiguous missing or out-of-order papers before any travel",async()=>{
  const {runFiveBrothers}=await import("../src/quest-five-brothers.ts");
  for(const items of [[2509],[2507,2511],[2507,2507]]){
    const f=fixture("",{state:1,items,position:{floor:31702,x:42,y:43}});
    await assert.rejects(runFiveBrothers(f.host,"吉诺",new AbortController().signal));
    assert.deepEqual(f.visited,[]);
  }
});

test("resumes an accepted event 28 before the first answer without accepting it again",async()=>{
  const {runFiveBrothers}=await import("../src/quest-five-brothers.ts");
  const f=fixture("",{state:1,items:[],position:{floor:31701,x:29,y:45}});
  const result=await runFiveBrothers(f.host,"吉诺",new AbortController().signal);
  assert.equal(result.item.id,2519);
  assert.equal(f.interactions[0],"31701,8,5");
  assert.ok(!f.interactions.includes("31701,29,44"));
});

test("does not enter the final floor if the event 31 request remains unsatisfied",async()=>{
  const {runFiveBrothers}=await import("../src/quest-five-brothers.ts");
  const f=fixture("",{state:2,items:[2517],position:{floor:31705,x:25,y:22}}), previous=f.host.available;
  f.host.available=()=>{const status=previous();return status.length?status:[{id:31,state:"未满足"}];};
  await assert.rejects(runFiveBrothers(f.host,"吉诺",new AbortController().signal),/确认/);
  assert.deepEqual(f.interactions,["31705,25,21"]);
});
