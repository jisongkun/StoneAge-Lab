import assert from "node:assert/strict";
import test from "node:test";
import { runBandit, type BanditFight, type BanditRoute } from "../src/quest-bandit.ts";
import type { InvItem } from "../src/proto.gen.ts";
import type { QuestPort, QuestView } from "../src/quest-runner.ts";

const item = (slot: number, id: number) => ({slot, id, pile: 1, name: String(id)}) as InvItem;
function game(initial: number[] = [], initialState: string | undefined = undefined, fault = "") {
  let state = initialState;
  let view: QuestView = {floor:1112,x:15,y:15,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:"Inventory",gold:100,items:initial.map((id,i)=>item(i+9,id))}};
  const visited: BanditRoute[] = [], fights: number[] = [];
  let route: BanditRoute = "bandit-sadon", phase = "";
  const has = (id:number) => view.inventory!.items.some(i => i.id===id);
  const add = (id:number) => { const items=view.inventory!.items; let slot=9; while(items.some(i=>i.slot===slot)) slot++; view={...view,inventory:{...view.inventory!,items:[...items,item(slot,id)]}}; };
  const drop = (...ids:number[]) => {view={...view,inventory:{...view.inventory!,items:view.inventory!.items.filter(i=>!ids.includes(i.id))}};};
  const win=(text:string,seq:number,buttons:number)=>({t:"NpcWindow" as const,id:11,seq,kind:"message" as const,text,buttons});
  const port: QuestPort={view:()=>view,walk:()=>"blocked",stop(){},interact(x,y){
    if(route!=="bandit-sadon") { const texts={"bandit-first":[23,51,"那、那是我们的脚印"],"bandit-third":[6,63,"为什么你会有那个脚印"],"bandit-fifth":[44,41,"啊、那是我们的脚印耶"]} as const; const [a,b,text]=texts[route]; assert.deepEqual([x,y],[a,b]); phase="battle";view={...view,dialog:win(text,1,4)};return 11; }
    assert.deepEqual([x,y],[16,15]);
    if (!state) {phase="request";view={...view,dialog:win("传家宝被盗贼偷走了",1,4)};}
    else if (!has(2431) && ![2428,2429,2430].every(has)) {phase="recover";add(2431);view={...view,dialog:win("足以为证的脚印消失了",1,4)};}
    else {phase="redeem";view={...view,dialog:win("遭窃的三件传家之宝",1,4)};}
    return 11;
  },reply(w,b){
    if(phase==="battle" && b===4){view={...view,dialog:null};return true;}
    if(phase==="recover" && b===4){view={...view,dialog:null};return true;}
    if(w.seq===1 && b===4){view={...view,dialog:win(phase==="request"?"这是留在我家里盗贼的足迹":"这是我诚心诚意地",2,1)};return true;}
    if(w.seq===2 && b===1){if(phase==="request"){state="进行中";add(2431);}else{state="已完成";drop(2428,2429,2430,2431);if(fault!=="no-reward")add(2450);}view={...view,dialog:null};return true;}
    return false;
  }};
  const host={view:()=>view,level:()=>16,quests:()=>state?[{id:9,state}]:[],notice:()=>{},verify:async(f:()=>boolean)=>f(),
    goto:async(r:BanditRoute)=>{route=r;visited.push(r);return port;},
    fight:async(_port:QuestPort,target:BanditFight,start:()=>Promise<void>,signal:AbortSignal)=>{signal.throwIfAborted();await start();fights.push(target.enemy.sprite);if(fault!=="no-drop")add(({100405:2428,100436:2429,100230:2430} as Record<number,number>)[target.enemy.sprite]);}
  };
  return {host,visited,fights};
}

test("runs the native request, three fights and exact exchange",async()=>{
  const g=game(); assert.equal((await runBandit(g.host,new AbortController().signal)).id,2450);
  assert.deepEqual(g.visited,["bandit-sadon","bandit-first","bandit-third","bandit-fifth","bandit-sadon"]);
  assert.deepEqual(g.fights,[100405,100436,100230]);
  assert.deepEqual(g.host.view().inventory!.items.map(i=>i.id),[2450]);
});

test("resumes partial trophies and reacquires missing footprints",async()=>{
  const g=game([2428,2430],"进行中"); await runBandit(g.host,new AbortController().signal);
  assert.deepEqual(g.visited,["bandit-sadon","bandit-third","bandit-sadon"]); assert.deepEqual(g.fights,[100436]);
});

test("does not claim a win without a drop or reward",async()=>{
  for(const [initial,fault] of [[[2431],"no-drop"],[[2431,2428,2429,2430],"no-reward"]] as const){
    const g=game([...initial],"进行中",fault); await assert.rejects(runBandit(g.host,new AbortController().signal),/确认/);
  }
});

test("rejects low level, completed and contradictory state before travel",async()=>{
  const low=game(); low.host.level=()=>15; await assert.rejects(runBandit(low.host,new AbortController().signal),/等级/); assert.deepEqual(low.visited,[]);
  const done=game([2450],"已完成"); await assert.rejects(runBandit(done.host,new AbortController().signal),/年轻人/); assert.deepEqual(done.visited,[]);
  const bad=game([2428],undefined); await assert.rejects(runBandit(bad.host,new AbortController().signal),/不明确/); assert.deepEqual(bad.visited,[]);
});

test("turns in three trophies without reacquiring a lost footprint",async()=>{
  const g=game([2428,2429,2430],"进行中");
  assert.equal((await runBandit(g.host,new AbortController().signal)).id,2450);
  assert.deepEqual(g.visited,["bandit-sadon"]); assert.deepEqual(g.fights,[]);
});

test("accepts an omitted empty inventory list from the server",async()=>{
  const g=game(); delete (g.host.view().inventory as {items?: InvItem[]}).items;
  g.host.level=()=>15;
  await assert.rejects(runBandit(g.host,new AbortController().signal),/等级/);
});

test("stops before another fight if an existing trophy disappears",async()=>{
  const g=game([2431,2428],"进行中");
  g.host.fight=async (_port,_target,start)=>{
    await start();
    const inv=g.host.view().inventory!;
    inv.items=inv.items.filter(i=>i.id!==2428);
    inv.items.push(item(20,2429));
  };
  await assert.rejects(runBandit(g.host,new AbortController().signal),/确认/);
  assert.deepEqual(g.visited,["bandit-third"]);
});

test("requires enough space for all missing native drops",async()=>{
  const g=game(); g.host.view().inventory!.items.push(...Array.from({length:42},(_,i)=>item(i+9,100)));
  await assert.rejects(runBandit(g.host,new AbortController().signal),/背包空位/);
  assert.deepEqual(g.visited,[]);
});
