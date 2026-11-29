import assert from "node:assert/strict";
import test from "node:test";
import type { InvItem, QuestEntry, RoutePoint } from "../src/proto.gen.ts";
import type { QuestPort, QuestView } from "../src/quest-runner.ts";

const item=(id:number)=>({slot:9,id,pile:1,name:String(id)}) as InvItem;
async function load(){try{return await import("../src/quest-salt-mine.ts");}catch(e){if((e as NodeJS.ErrnoException).code==="ERR_MODULE_NOT_FOUND")return null;throw e;}}
function game(fault="", initialHerb=false) {
 let stage=0, page=0;
 let view:QuestView={floor:7109,x:14,y:13,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:"Inventory",gold:0,items:initialHerb?[item(2401)]:[]}};
 const visited:RoutePoint[]=[];
 const dialogs=[
  [["我们正忙着采集岩盐",32],["看你的衣着",4],["长得没什么两样",32],["对我们的岩盐有兴趣",32],["还请你见谅",1]],
  [["你是个冒险家",32],["这不是坏事",4],["有兴趣就答应",32],["该提正事",32],["自己想想办法",1]],
  [["又是你啊",32],["不情之请",4],["我的心脏不太好",32],["不用特地",32],["喝杯茶",1]],
  [["居然会有人来到这里",32],["来和我拿草药",4],["原来如此",32],["药交给你",32],["心脏病",32],["医生的职责",1]],
  [["好久不见",32],["医生很会治疗心脏病",32],["那位医生在尼斯",32],["帮我把药拿来了",4],["好苦啊",32],["制造这草药",32],["胸口那种",32],["采集许可证",1]],
 ] as const;
 const win=(text:string,buttons:number)=>({t:"NpcWindow" as const,id:11,seq:1,kind:"message" as const,text,buttons});
 const port:QuestPort={view:()=>view,walk:()=>"blocked",stop(){},interact(x,y){
  const expected=[[14,12],[9,8],[14,12],[16,20],[14,12]][stage];assert.deepEqual([x,y],expected);
  page=0;const [text,buttons]=dialogs[stage][page];view={...view,dialog:win(text,buttons)};return 11;
 },reply(_window,button){const sequence=dialogs[stage];assert.equal(button,sequence[page][1]);page++;
  if(page<sequence.length){const [text,buttons]=sequence[page];view={...view,dialog:win(text,buttons)};}
  else {stage++;if(stage===3&&initialHerb)stage=4;let items=view.inventory!.items;if(stage===4)items=[item(2401)];if(stage===5)items=fault==="missing-reward"?[]:[item(20122)];view={...view,dialog:null,inventory:{...view.inventory!,items}};}return true;
 }};
 const host={view:()=>view,level:()=>91,quests:():Pick<QuestEntry,"id"|"state">[]=>[{id:32,state:"已完成"},...(stage?[{id:36,state:stage===5?"已完成":"进行中"}]:[])],
  available:():Pick<QuestEntry,"id"|"state">[]=>stage===0?[{id:86,state:"可接"},{id:87,state:"未满足"}]:stage===1?[{id:87,state:"未满足"}]:stage===2?[{id:87,state:"可接"}]:[],
  goto:async(point:RoutePoint)=>{visited.push(point);view={...view,...point};return port;},verify:async(p:()=>boolean)=>p(),notice:(_s:string)=>{},fight:async()=>{throw new Error("unexpected fight");}};
 return {host,visited};
}
test("completes native salt events and exchanges a prepared herb for the permit",async()=>{
 const mod=await load();assert.ok(mod,"salt mine implementation exists");const g=game("",true);
 const result=await mod.runSaltMine(g.host,new AbortController().signal);assert.equal(result.id,20122);
 assert.deepEqual(g.visited,[{floor:7109,x:14,y:13},{floor:7000,x:54,y:56},{floor:7019,x:9,y:9},{floor:7000,x:54,y:56},{floor:708,x:389,y:383},{floor:7109,x:14,y:13},{floor:7109,x:14,y:13}]);
});
test("requires gold-flight completion and server confirmation of the permit",async()=>{
 const mod=await load();assert.ok(mod,"salt mine implementation exists");
 const g=game("",true);g.host.quests=()=>[];await assert.rejects(mod.runSaltMine(g.host,new AbortController().signal));assert.deepEqual(g.visited,[]);
 const bad=game("missing-reward",true);await assert.rejects(mod.runSaltMine(bad.host,new AbortController().signal),/确认/);
});

 test("uses a previously acquired herb without revisiting the doctor",async()=>{
 const mod=await load();assert.ok(mod);const g=game("",true);
 assert.equal((await mod.runSaltMine(g.host,new AbortController().signal)).id,20122);
 assert.equal(g.visited.some(p=>p.floor===20105),false);
});

test("requires a herb before accepting any salt quest step",async()=>{
 const mod=await load();assert.ok(mod);const g=game();
 await assert.rejects(mod.runSaltMine(g.host,new AbortController().signal),/香草/);
 assert.deepEqual(g.visited,[]);
});

test("accepts an equipped slot-zero item whose default slot is omitted by the protocol",async()=>{
 const mod=await load();assert.ok(mod);const g=game("",true);
 g.host.view().inventory!.items.push({id:100,pile:1,name:"equipment"} as InvItem);
 assert.equal((await mod.runSaltMine(g.host,new AbortController().signal)).id,20122);
});

test("unrelated medicines do not block the salt quest when herb is already carried",async()=>{
 const mod=await load();assert.ok(mod);const g=game("",true);
 g.host.view().inventory!.items.push(...[1982,1983,1984].map((id,i)=>({...item(id),slot:10+i})));
 assert.equal((await mod.runSaltMine(g.host,new AbortController().signal)).id,20122);
});
