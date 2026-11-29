import assert from 'node:assert/strict';
import test from 'node:test';
import { dragonCaveRewards, runDragonCave } from '../src/quest-dragon-cave.ts';
import type { InvItem, QuestEntry, RoutePoint } from '../src/proto.gen.ts';
import type { GatheringSpot } from '../src/quest-farm.ts';
import type { QuestPort, QuestView } from '../src/quest-runner.ts';

const item = (slot:number,id:number) => ({slot,id,pile:1,name:String(id)}) as InvItem;
const jewels = [2457,2458,2459];
function game(stage = 'fresh', fault = '') {
  let progress = stage === 'fresh' ? '' : '进行中', phase = '';
  const initial = stage === 'fresh' || stage === 'lost' ? [] : stage === 'partial' ? [2505,2457] : stage === 'collected' ? [2505,...jewels] : [2505];
  let view:QuestView = {floor:20801,x:12,y:63,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:'Inventory',gold:0,items:initial.map((id,i)=>item(i+9,id))}};
  const visited:RoutePoint[] = [], spots:GatheringSpot[] = [], talks:number[][]=[];
  const quests = ():Pick<QuestEntry,'id'|'state'>[] => progress ? [{id:12,state:progress}] : [];
  const available = ():Pick<QuestEntry,'id'|'state'>[] => progress ? [] : [{id:17,state:'可接'}];
  const win=(text:string,buttons:number)=>({t:'NpcWindow' as const,id:11,seq:1,kind:'message' as const,text,buttons});
  const replace=(items:InvItem[])=>{view={...view,inventory:{...view.inventory!,items}};};
  const add=(id:number)=>{const used=new Set(view.inventory!.items.map(i=>i.slot));const slot=Array.from({length:45},(_,i)=>i+9).find(i=>!used.has(i));assert.notEqual(slot,undefined);replace([...view.inventory!.items,item(slot!,id)]);};
  const next=(p:string,text:string,buttons:number)=>{phase=p;view={...view,dialog:win(text,buttons)};};
  let reward=0;
  const port:QuestPort = {view:()=>view,walk:()=>'blocked',stop(){},interact(x,y){talks.push([view.floor,x,y]);
    if(view.floor===20801){assert.deepEqual([x,y],[13,63]);next('start',progress?'你把龙之魅笛给搞丢了':'这里是龙的巢穴，维持自然界的平衡',12);}
    else if(x===11&&y===37){assert.equal(view.floor,20807);next('gate','疾速的龙之玉、刚气的龙之玉、钢格的龙之玉…你都有嘛！那就请进吧！',12);}
    else {assert.equal(view.floor,20807);const found=dragonCaveRewards.find(r=>r.npc.x===x&&r.npc.y===y);assert.ok(found);reward=found.id;next('reward',`你很想要${reward===2461?'龙之盔甲':found.name}，对吧！`,12);}
    return 11;
  },reply(_win,button){switch(phase){
    case 'start':assert.equal(button,4);next('start-done',progress?'真拿你没辄，可不要再搞丢了':'我现在将这个龙之魅笛就交付给你了',1);break;
    case 'start-done':assert.equal(button,1);view={...view,dialog:null};if(fault!=='flute'){progress='进行中';add(2505);}break;
    case 'gate':assert.equal(button,4);view={...view,dialog:null,...(fault==='gate'?{}:{x:13,y:35})};break;
    case 'reward':assert.equal(button,4);next('reward-done',reward===2462?'这个就是赐我疾速神力的衣服':reward===2460?'这个就是赐我刚强神力的枪':'这个就是赐我金钢神力的盔甲',1);break;
    case 'reward-done':assert.equal(button,1);view={...view,dialog:null};if(fault!=='finish')progress='已完成';replace(view.inventory!.items.filter(i=>![2505,...jewels].includes(i.id)));if(fault!=='reward')add(reward);break;
    default:throw new Error(`unexpected ${phase}`);
  }return true;}};
  const host={view:()=>view,level:()=>1,quests,available,notice:(_s:string)=>{},verify:async(f:()=>boolean)=>f(),
    goto:async(point:RoutePoint)=>{visited.push(point);view={...view,...point};return port;},
    fight:async()=>{throw new Error('unexpected fight');},
    gather:async(spot:GatheringSpot,_port:QuestPort,inspect:(view:QuestView)=>boolean,signal:AbortSignal)=>{
      signal.throwIfAborted();spots.push(spot);assert.equal(inspect(view),false);
      if(fault==='lost-flute'){replace(view.inventory!.items.filter(i=>i.id!==2505));inspect(view);return;}
      if(fault==='loot'){add(999);inspect(view);return;}
      add(jewels[[20804,20805,20806].indexOf(spot.tiles[0].floor)]);assert.equal(inspect(view),true);
    },
  };
  return {host,visited,spots,talks};
}

test('accepts, gathers three native dragon jewels and exchanges the selected equipment',async()=>{
  for (const selected of dragonCaveRewards) {
    const g=game();const reward=await runDragonCave(g.host,selected.id,new AbortController().signal);
    assert.equal(reward.id,selected.id);assert.deepEqual(g.talks.map(t=>t.slice(0,3)),[[20801,13,63],[20807,11,37],[20807,selected.npc.x,selected.npc.y]]);
    assert.deepEqual(g.spots.map(s=>[s.tiles,s.enemies]),[
      [[{floor:20804,x:32,y:5},{floor:20804,x:33,y:5}],[{name:'疾速之龙',sprite:100386}]],
      [[{floor:20805,x:35,y:4},{floor:20805,x:36,y:4}],[{name:'刚气之龙',sprite:100385}]],
      [[{floor:20806,x:45,y:31},{floor:20806,x:46,y:31}],[{name:'钢格之龙',sprite:100384}]],
    ]);
  }
});

test('resumes with held jewels or reissues a missing flute',async()=>{
  for(const [stage,count] of [['partial',2],['collected',0],['lost',3]] as const){const g=game(stage);const result=await runDragonCave(g.host,2462,new AbortController().signal);assert.equal(result.id,2462);assert.equal(g.spots.length,count);assert.equal(g.talks.some(t=>t[0]===20801),stage==='lost');}
});

test('rejects ambiguous state, invalid choice, missing eligibility, or insufficient room before movement',async()=>{
  for(const fault of ['choice','level','available','duplicates','room','conflict']){const g=game();
    if(fault==='level')g.host.level=()=>0;
    if(fault==='available')g.host.available=()=>[];
    if(fault==='duplicates')g.host.quests=()=>[{id:12,state:'进行中'},{id:12,state:'进行中'}];
    if(fault==='room')g.host.view().inventory!.items=Array.from({length:42},(_,i)=>item(i+9,100));
    if(fault==='conflict')g.host.view().inventory!.items=[item(9,2457)];
    await assert.rejects(runDragonCave(g.host,fault==='choice'?999:2462,new AbortController().signal));assert.deepEqual(g.visited,[]);
  }
});

test('halts if flute, gate, completion or reward are not confirmed',async()=>{
  for(const fault of ['flute','lost-flute','gate','finish','reward']){const g=game('fresh',fault);await assert.rejects(runDragonCave(g.host,2462,new AbortController().signal));if(fault==='gate')assert.equal(g.talks.length,2);}
});

test('halts gathering if unrelated loot consumes space needed for missing jewels',async()=>{
  const g=game('flute','loot');g.host.view().inventory!.items.push(...Array.from({length:41},(_,i)=>item(i+10,100)));
  await assert.rejects(runDragonCave(g.host,2462,new AbortController().signal),/腾出背包/);assert.equal(g.spots.length,1);
});

test('uses all remaining slots because the exchange consumes its four ingredients',async()=>{
  const g=game();g.host.view().inventory!.items=Array.from({length:41},(_,i)=>item(i+9,100));
  const result=await runDragonCave(g.host,2462,new AbortController().signal);
  assert.equal(result.id,2462);
});


test('accepts duplicate jewels and exchanges all copies',async()=>{
  const g=game('partial');g.host.view().inventory!.items.push(item(11,2457));
  const result=await runDragonCave(g.host,2462,new AbortController().signal);
  assert.equal(result.id,2462);assert.equal(g.spots.length,2);
  assert.equal(g.host.view().inventory!.items.some(i=>jewels.includes(i.id)),false);
});

test('resumes inside the seventh-floor reward area without returning to the gate',async()=>{
  const g=game('collected');Object.assign(g.host.view(),{floor:20807,x:30,y:38});
  const result=await runDragonCave(g.host,2462,new AbortController().signal);
  assert.equal(result.id,2462);assert.equal(g.talks.some(t=>t[1]===11&&t[2]===37),false);
});
