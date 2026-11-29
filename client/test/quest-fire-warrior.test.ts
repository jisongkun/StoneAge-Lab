import assert from "node:assert/strict";
import test from "node:test";
import { runFireWarrior, type FireWarriorFight } from "../src/quest-fire-warrior.ts";
import type { InvItem, QuestEntry, RoutePoint } from "../src/proto.gen.ts";
import type { QuestPort, QuestView } from "../src/quest-runner.ts";

const item = (slot:number,id:number) => ({slot,id,pile:1,name:String(id)}) as InvItem;
function game(stage = "fresh", fault = "") {
  let progress = stage === "fresh" ? "" : stage === "active" || stage === "king" ? "进行中" : "已完成";
  let phase = "";
  let view: QuestView = {floor:stage === "king" ? 60342 : stage === "spirit" ? 60313 : 60337,x:stage === "king" ? 8 : 16,y:stage === "king" ? 11 : 9,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:"Inventory",gold:0,items:stage === "spirit" ? [item(9,20176)] : []}};
  const visited: RoutePoint[] = [], fights: FireWarriorFight[] = [], warps: RoutePoint[][] = [];
  const quests = (): Pick<QuestEntry,"id"|"state">[] => [4,32,40].map(id=>({id,state:"已完成"})).concat(progress ? [{id:41,state:progress}] : []);
  const available = (): Pick<QuestEntry,"id"|"state">[] => !progress ? [{id:111,state:"可接"}] : [];
  const win = (text:string,buttons:number) => ({t:"NpcWindow" as const,id:11,seq:1,kind:"message" as const,text,buttons});
  const port: QuestPort = {view:()=>view,walk:()=>"blocked",stop(){},interact(x,y){
    if(view.floor===60337){assert.deepEqual([x,y],[16,8]);phase="captain1";view={...view,dialog:win("原来就是你帮德夫找到祭品啊",32)};}
    else if(view.floor===60336){assert.deepEqual([x,y],[10,11]);phase="fight";}
    else if(view.floor===60342){assert.deepEqual([x,y],[11,11]);phase="king1";view={...view,dialog:win("呵呵，我真是太高兴了",32)};}
    else {assert.deepEqual([x,y],[29,15]);phase="spirit1";view={...view,dialog:win("火灵勇士啊，千万不要以现在的成就而自满",32)};}
    return 11;
  },reply(_window,button){
    const next=(p:string,text:string,buttons:number)=>{phase=p;view={...view,dialog:win(text,buttons)};};
    switch(phase){
      case "captain1": assert.equal(button,32);next("captain2","对了，另外说明一下",12);break;
      case "captain2": assert.equal(button,4);progress="进行中";next("captain3","那祝福你成功",1);break;
      case "captain3": assert.equal(button,1);view={...view,dialog:null};break;
      case "king1": assert.equal(button,32);next("king2","能够打败所有挑战者",32);break;
      case "king2": assert.equal(button,32);next("king3","从今以后，你就是我们的火灵勇士",32);break;
      case "king3": assert.equal(button,32);next("king4","根据传统，成为火灵勇士的人",12);break;
      case "king4": assert.equal(button,4);next("king5","现在我就把忠诚之心交给你",1);break;
      case "king5": assert.equal(button,1);if(fault!=="king-progress")progress="已完成";view={...view,dialog:null,inventory:{...view.inventory!,items:fault==="king-item"?[]:[item(9,20176)]}};break;
      case "spirit1": assert.equal(button,32);next("spirit2","为了使你的力量更上一层楼",12);break;
      case "spirit2": assert.equal(button,4);next("spirit3","这个戒指灌注了部分我的力量",1);break;
      case "spirit3": assert.equal(button,1);view={...view,dialog:null,inventory:{...view.inventory!,items:[...view.inventory!.items,...(fault==="spirit-item"?[]:[item(10,20177)])]}};break;
      default: throw new Error(`unexpected dialog ${phase}`);
    }return true;
  }};
  const host={view:()=>view,level:()=>101,quests,available,notice:(_s:string)=>{},verify:async(f:()=>boolean)=>f(),
    goto:async(point:RoutePoint)=>{visited.push(point);view={...view,...point};return port;},
    warp:async(enter:RoutePoint,destination:RoutePoint)=>{warps.push([enter,destination]);assert.deepEqual([view.floor,view.x,view.y],[60337,11,9]);view={...view,...destination};return port;},
    fight:async(_port:QuestPort,target:FireWarriorFight,start:()=>Promise<void>)=>{fights.push(target);await start();if(fault==="battle")throw new Error("未打赢首领");view={...view,...target.arrival};},
  };
  return {host,visited,fights,warps};
}

test("fresh qualified role starts event, wins current native battle and receives both rewards",async()=>{
  const g=game();const rewards=await runFireWarrior(g.host,new AbortController().signal);
  assert.deepEqual(rewards.map(i=>i.id),[20176,20177]);
  assert.deepEqual(g.visited,[{floor:60337,x:16,y:9},{floor:60337,x:11,y:9},{floor:60336,x:10,y:12},{floor:60342,x:10,y:11},{floor:60313,x:29,y:16}]);
  assert.deepEqual(g.warps,[[{floor:60337,x:11,y:8},{floor:60336,x:10,y:13}]]);
  assert.deepEqual(g.fights,[{at:{floor:60336,x:10,y:11},enemy:{name:"勇士团员",sprite:101019},arrival:{floor:60342,x:8,y:11}}]);
});

test("rejects missing prerequisites and insufficient room before moving",async()=>{
  for(const fault of ["level","quest","available","room","existing"]){const g=game();
    if(fault==="level")g.host.level=()=>100;
    if(fault==="quest")g.host.quests=()=>[{id:4,state:"已完成"},{id:32,state:"已完成"}];
    if(fault==="available")g.host.available=()=>[];
    if(fault==="room")g.host.view().inventory!.items=Array.from({length:44},(_,i)=>item(i+9,100));
    if(fault==="existing")g.host.view().inventory!.items=[item(9,20176)];
    await assert.rejects(runFireWarrior(g.host,new AbortController().signal));assert.deepEqual(g.visited,[]);
  }
});

test("stops on lost battle or missing server reward and completion confirmation",async()=>{
  for(const fault of ["battle","king-item","king-progress","spirit-item"]){const g=game("fresh",fault);
    await assert.rejects(runFireWarrior(g.host,new AbortController().signal));
    if(fault==="battle")assert.equal(g.visited.some(p=>p.floor===60342),false);
    if(fault.startsWith("king"))assert.equal(g.visited.some(p=>p.floor===60313),false);
  }
});

test("resumes native progress at active battle, king, and spirit checkpoints",async()=>{
  for(const stage of ["active","king","spirit"]){const g=game(stage);const rewards=await runFireWarrior(g.host,new AbortController().signal);
    assert.deepEqual(rewards.map(i=>i.id),[20176,20177]);
    assert.equal(g.fights.length,stage==="active"?1:0);
  }
});

test("accepts an equipped item when wire encoding omits its zero slot",async()=>{
  const g=game();
  g.host.view().inventory!.items.push({id:100,pile:1,name:"装备"} as InvItem);
  const rewards=await runFireWarrior(g.host,new AbortController().signal);
  assert.deepEqual(rewards.map(i=>i.id),[20176,20177]);
});
