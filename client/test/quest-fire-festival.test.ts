import assert from 'node:assert/strict';
import test from 'node:test';
import { runFireFestival } from '../src/quest-fire-festival.ts';
import type { InvItem, QuestEntry, RoutePoint } from '../src/proto.gen.ts';
import type { GatheringSpot } from '../src/quest-farm.ts';
import type { QuestPort, QuestView } from '../src/quest-runner.ts';

const item = (slot:number,id:number) => ({slot,id,pile:1,name:String(id)}) as InvItem;
const ids = [20202,20201,20203,20204];
function game(stage = 'fresh', fault = '') {
  let progress = stage === 'fresh' ? '' : '进行中', phase = '';
  const initial = stage === 'torch' ? [20173] : stage === 'partial' ? [20173,20202,20201] : stage === 'collected' ? [20173,...ids] : stage === 'delivered' ? ids : stage === 'expired' ? [20174,20202] : stage === 'expired-empty' ? [20174] : [];
  let view: QuestView = {floor:7303,x:12,y:10,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:'Inventory',gold:0,items:initial.map((id,i)=>item(i+9,id))}};
  const visited:RoutePoint[] = [], spots:GatheringSpot[] = [];
  const quests = ():Pick<QuestEntry,'id'|'state'>[] => [{id:4,state:'已完成'},{id:32,state:'已完成'},...(progress?[{id:40,state:progress}]:[])];
  const available = ():Pick<QuestEntry,'id'|'state'>[] => progress ? [] : [{id:110,state:'可接'}];
  const win = (text:string,buttons:number) => ({t:'NpcWindow' as const,id:11,seq:1,kind:'message' as const,text,buttons});
  const replace = (items:InvItem[]) => {view={...view,inventory:{...view.inventory!,items}};};
  const add = (id:number) => {const used=new Set(view.inventory!.items.map(i=>i.slot));const slot=Array.from({length:45},(_,i)=>i+9).find(i=>!used.has(i));assert.notEqual(slot,undefined);replace([...view.inventory!.items,item(slot!,id)]);};
  const next = (p:string,text:string,buttons:number) => {phase=p;view={...view,dialog:win(text,buttons)};};
  const port:QuestPort = {view:()=>view,walk:()=>'blocked',stop(){},interact(x,y){
    if(view.floor===7303) {assert.deepEqual([x,y],[13,10]); if(!progress)next('start1','一年一度的火灵祭又到了',32);else next('finish1','真是太感谢你了，顺利帮我拿到祭品',12);}
    else {assert.equal(view.floor,7302);assert.deepEqual([x,y],[22,21]);if(view.inventory!.items.some(i=>i.id===20174))next('reissue1','火把熄灭了呀',12);else next('torch1','德夫那家伙真是不小心',32);}
    return 11;
  },reply(_window,button){switch(phase){
    case 'start1':assert.equal(button,32);next('start2','糟糕的是',12);break;
    case 'start2':assert.equal(button,4);next('start3','太好了',1);break;
    case 'start3':assert.equal(button,1);progress='进行中';view={...view,dialog:null};break;
    case 'reissue1':assert.equal(button,4);next('reissue2','把熄灭的火把交给我吧',1);break;
    case 'reissue2':assert.equal(button,1);view={...view,dialog:null};replace(view.inventory!.items.filter(i=>i.id!==20174));add(20173);break;
    case 'torch1':assert.equal(button,32);next('torch2','那四种生物分别是',32);break;
    case 'torch2':assert.equal(button,32);next('torch3','这四种生物喜欢我们的圣火',12);break;
    case 'torch3':assert.equal(button,4);next('torch4','要注意的是火把最多只能燃烧一个小时',1);break;
    case 'torch4':assert.equal(button,1);view={...view,dialog:null};if(fault!=='torch')add(20173);break;
    case 'finish1':assert.equal(button,4);next('finish2','根据我们村里的传统',1);break;
    case 'finish2':assert.equal(button,1);view={...view,dialog:null};if(fault!=='progress')progress='已完成';replace(view.inventory!.items.filter(i=>!ids.includes(i.id)&&i.id!==20173&&i.id!==20174));if(fault!=='reward')add(20175);break;
    default:throw new Error(`unexpected ${phase}`);
  }return true;}};
  const host={view:()=>view,level:()=>91,quests,available,notice:(_s:string)=>{},verify:async(f:()=>boolean)=>f(),
    goto:async(point:RoutePoint)=>{visited.push(point);view={...view,...point};return port;},
    fight:async()=>{throw new Error('unexpected fight');},
    gather:async(spot:GatheringSpot,_port:QuestPort,inspect:(view:QuestView)=>boolean,signal:AbortSignal)=>{
      signal.throwIfAborted();spots.push(spot);assert.equal(inspect(view),false);
      if(fault==='expired') {replace(view.inventory!.items.map(i=>i.id===20173?item(i.slot,20174):i));inspect(view);return;}
      if(fault==='loot') {add(1238);inspect(view);return;}
      const id=ids[[60338,60339,60340,60341].indexOf(spot.tiles[0].floor)];add(id);assert.equal(inspect(view),true);
    },
  };
  return {host,visited,spots};
}

test('accepts, gathers four native drops, delivers and verifies reward and log',async()=>{
  const g=game();const reward=await runFireFestival(g.host,new AbortController().signal);
  assert.equal(reward.id,20175);
  assert.deepEqual(g.spots.map(s=>[s.tiles,s.enemies]),[
    [[{floor:60338,x:8,y:43},{floor:60338,x:9,y:43}],[{name:'火山拉斯基',sprite:100853}]],
    [[{floor:60339,x:22,y:6},{floor:60339,x:21,y:6}],[{name:'火山瑞德宝',sprite:100865}]],
    [[{floor:60340,x:44,y:27},{floor:60340,x:45,y:27}],[{name:'火山耶普鲁',sprite:100869}]],
    [[{floor:60341,x:27,y:3},{floor:60341,x:27,y:4}],[{name:'火山贝洛波波',sprite:100837}]],
  ]);
});

test('resumes held materials without reissuing a torch',async()=>{
  for(const stage of ['torch','partial','collected','delivered']) {const g=game(stage);const result=await runFireFestival(g.host,new AbortController().signal);assert.equal(result.id,20175);
    assert.equal(g.spots.length,stage==='torch'?4:stage==='partial'?2:0);
    assert.equal(g.visited.filter(p=>p.floor===7302).length,0);
  }
});

test('rejects ambiguous stages or missing prerequisites without moving',async()=>{
  for(const fault of ['level','quest','available','room','expired','duplicates']) {const g=game(fault==='expired'?'expired':'fresh');
    if(fault==='level')g.host.level=()=>90;
    if(fault==='quest')g.host.quests=()=>[{id:4,state:'已完成'}];
    if(fault==='available')g.host.available=()=>[];
    if(fault==='room')g.host.view().inventory!.items=Array.from({length:41},(_,i)=>item(i+9,100));
    if(fault==='duplicates')g.host.quests=()=>[{id:4,state:'已完成'},{id:32,state:'已完成'},{id:40,state:'进行中'},{id:40,state:'进行中'}];
    await assert.rejects(runFireFestival(g.host,new AbortController().signal));assert.deepEqual(g.visited,[]);
  }
});

test('stops on an expired torch or missing server confirmations',async()=>{
  for(const fault of ['torch','expired','progress','reward']) {const g=game('fresh',fault);await assert.rejects(runFireFestival(g.host,new AbortController().signal));
    if(fault==='torch'||fault==='expired')assert.equal(g.visited.filter(p=>p.floor===7303).length,1);
  }
});

test('reissues an extinguished torch only when no meat would be lost',async()=>{
  const g=game('expired-empty');const result=await runFireFestival(g.host,new AbortController().signal);
  assert.equal(result.id,20175);assert.equal(g.spots.length,4);
});

test('accepts four free slots when replacing an extinguished torch',async()=>{
  const g=game('expired-empty');
  g.host.view().inventory!.items.push(...Array.from({length:40},(_,i)=>item(i+10,100)));
  const result=await runFireFestival(g.host,new AbortController().signal);
  assert.equal(result.id,20175);
});

test('stops with the torch intact when unrelated loot takes a slot needed for the offerings', async () => {
  const g=game('torch','loot');
  g.host.view().inventory!.items.push(...Array.from({length:40},(_,i)=>item(i+10,100)));
  await assert.rejects(runFireFestival(g.host,new AbortController().signal), /腾出背包.*继续/);
  assert.equal(g.spots.length,1);
  assert.ok(g.host.view().inventory!.items.some(i=>i.id===20173));
});

test('segments the outbound journey from Druve through native route checkpoints',async()=>{
  const g=game();await runFireFestival(g.host,new AbortController().signal);
  assert.deepEqual(g.visited.slice(0,10),[
    {floor:7303,x:12,y:10},{floor:7300,x:13,y:73},{floor:706,x:192,y:152},
    {floor:706,x:11,y:368},{floor:707,x:390,y:367},{floor:707,x:385,y:156},
    {floor:60314,x:34,y:6},{floor:60314,x:35,y:53},{floor:7301,x:48,y:28},{floor:7302,x:22,y:22},
  ]);
});
