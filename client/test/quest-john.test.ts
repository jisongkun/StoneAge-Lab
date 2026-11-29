import assert from "node:assert/strict";
import test from "node:test";
import type { InvItem, RoutePoint } from "../src/proto.gen.ts";
import type { QuestPort, QuestView } from "../src/quest-runner.ts";

async function load(){try{return await import("../src/quest-john.ts");}catch(e){if((e as NodeJS.ErrnoException).code==="ERR_MODULE_NOT_FOUND")return null;throw e;}}
const item=(slot:number,id:number)=>({slot,id,pile:1,name:String(id)}) as InvItem;
function game(fault="") {
 let stage=0, page=0;
 let view:QuestView={floor:3400,x:50,y:65,direction:0,moving:false,fighting:false,corrected:0,floorRevision:0,dialog:null,inventory:{t:"Inventory",gold:0,items:[]}};
 const visited:RoutePoint[]=[], words:string[]=[], fights:unknown[]=[];
 const dialogs=[
  [[59,66],"我是吉德的朋友，我叫做凯伊","谢谢你！吉德在１６年前"],
  [[27,14],"我女儿被带走已经有１６年了","是吗？那就拜托你了"],
  [[28,17],"这个大概是我妹妹唯一记得的东西吧","谢谢！这是我妈妈的遗物"],
  [[68,5],"你是受了奇喀喀长老之子的所托","在那个时候啊"],
  [[9,3],"咦？请问你找我有什么事吗","事情我都知道了"],
  [[68,5],"是吗？沙拉这样讲吗","不过你好不容易才来到这里"],
  [[9,3],"我想了很久，我还是觉得现在的父母比较重要","那就拜托你了"],
  [[27,14],"这是我女儿寄给我的信","请收下卡娜生前制作的"],
 ] as const;
 const win=(text:string,buttons:number)=>({t:"NpcWindow" as const,id:11,seq:1,kind:"message" as const,text,buttons});
 const port:QuestPort={view:()=>view,walk:()=>"blocked",stop(){},turn(dir){view={...view,direction:dir};return true;},say(text){const facing:Record<string,number>={"红色月亮的光芒":5,"蓝色山脉即力量":3,"白色之风即速度":7};assert.equal(view.direction,facing[text]);words.push(text);const next:Record<string,RoutePoint>={"红色月亮的光芒":{floor:20605,x:4,y:71},"蓝色山脉即力量":{floor:20606,x:64,y:3},"白色之风即速度":{floor:20607,x:7,y:5}};view={...view,...next[text],floorRevision:view.floorRevision!+1};return true;},interact(x,y){
  if(view.floor===20607 && x===29 && y===30){view={...view,dialog:win("我们就是有名的山贼三人组",4)};return 11;}
  assert.deepEqual([x,y],dialogs[stage][0]);page=0;view={...view,dialog:win(dialogs[stage][1],4)};return 11;
 },reply(_w,button){
  if(view.dialog?.text.includes("山贼三人组")){assert.equal(button,4);view={...view,dialog:null};return true;}
  if(page++===0){assert.equal(button,4);view={...view,dialog:win(dialogs[stage][2],1)};return true;}
  assert.equal(button,1);stage++;let items=view.inventory!.items;
  if(stage===1)items=[item(9,2486)];if(stage===2)items=[];if(stage===3)items=[item(9,2487)];if(stage===5)items=[];
  if(stage===6)items=[item(9,2492)];if(stage===7)items=[item(9,2492),item(10,2488)];if(stage===8)items=fault==="missing-flute"?[item(9,2492)]:[item(9,2492),item(10,2489)];
  view={...view,dialog:null,inventory:{...view.inventory!,items}};return true;
 }};
 const host={view:()=>view,level:()=>50,quests:()=>stage>=6?[{id:14,state:"已完成"}]:stage>=2&&stage!==4?[{id:14,state:"进行中"}]:[],available:()=>stage<2?[{id:20,state:stage===1?"可接":"未满足"}]:[],notice:(_s:string)=>{},verify:async(p:()=>boolean)=>p(),
 goto:async(p:RoutePoint)=>{visited.push(p);view={...view,...p};return port;},
 fight:async(_p:QuestPort,target:{arrival?:RoutePoint},start:()=>Promise<void>)=>{fights.push(target);await start();if(fault==="battle")throw Error("未打赢首领");view={...view,...target.arrival,floorRevision:view.floorRevision!+1};}};
 return {host,visited,words,fights};
}
test("completes the whole native John quest through passwords, battle and both rewards",async()=>{
 const mod=await load();assert.ok(mod,"complete quest implementation exists");const g=game();
 assert.deepEqual((await mod.runJohn(g.host,new AbortController().signal)).map(i=>i.id),[2492,2489]);
 assert.deepEqual(g.words,["红色月亮的光芒","蓝色山脉即力量","白色之风即速度"]);
 assert.equal(g.fights.length,1);
 assert.equal(g.visited.filter(p=>p.floor===20607&&p.x===67&&p.y===5).length,2);
});
test("rejects existing progress before traveling and stops on lost battle or missing final reward",async()=>{
 const mod=await load();assert.ok(mod);
 const prior=game();prior.host.quests=()=>[{id:14,state:"进行中"}];await assert.rejects(mod.runJohn(prior.host,new AbortController().signal));assert.deepEqual(prior.visited,[]);
 for(const fault of ["battle","missing-flute"]){const g=game(fault);await assert.rejects(mod.runJohn(g.host,new AbortController().signal));}
});
