import { EQUIP_SLOTS } from './items.ts';
import type { InvItem, QuestEntry, RoutePoint } from './proto.gen.ts';
import type { GatheringSpot, NativeGatheringQuestHost } from './quest-farm.ts';
import { runQuestSteps, type QuestPort, type QuestView } from './quest-runner.ts';
import { parseQuestProgram } from './quest-script.ts';

export const dragonCaveRewards = [
  {id:2462, name:'龙之衣', npc:{x:7,y:8}, text:'龙之衣', thanks:'这个就是赐我疾速神力的衣服'},
  {id:2460, name:'龙之枪', npc:{x:23,y:6}, text:'龙之枪', thanks:'这个就是赐我刚强神力的枪'},
  {id:2461, name:'龙之铠', npc:{x:41,y:14}, text:'龙之盔甲', thanks:'这个就是赐我金钢神力的盔甲'},
] as const;

const flute = 2505;
const jewels = [2457,2458,2459] as const;
const spots:readonly GatheringSpot[] = [
  {tiles:[{floor:20804,x:32,y:5},{floor:20804,x:33,y:5}],enemies:[{name:'疾速之龙',sprite:100386}],label:'疾速之龙'},
  {tiles:[{floor:20805,x:35,y:4},{floor:20805,x:36,y:4}],enemies:[{name:'刚气之龙',sprite:100385}],label:'刚气之龙'},
  {tiles:[{floor:20806,x:45,y:31},{floor:20806,x:46,y:31}],enemies:[{name:'钢格之龙',sprite:100384}],label:'钢格之龙'},
];

function entry(entries:readonly Pick<QuestEntry,'id'|'state'>[], id:number):string|undefined {
  const matches=entries.filter(q=>q.id===id);
  if(matches.length>1)throw new Error('任务日志状态不明确');
  return matches[0]?.state;
}

function state(host:NativeGatheringQuestHost, view:QuestView|null=host.view()) {
  const level=host.level();
  if(level===null||!Number.isSafeInteger(level)||level<1)throw new Error('角色等级不可用');
  if(!view||view.moving||view.fighting||view.dialog||view.shop)throw new Error('请等待角色停下并关闭窗口');
  const inv=view.inventory;
  if(!inv||!Array.isArray(inv.items??[]))throw new Error('背包数据不可用');
  const all=inv.items??[], slots=all.map(i=>i.slot??0);
  if(slots.some(s=>!Number.isInteger(s)||s<0||s>=EQUIP_SLOTS+45)||new Set(slots).size!==slots.length||
    all.some(i=>!Number.isSafeInteger(i.id)||i.id<=0||!Number.isSafeInteger(i.pile)||i.pile<1))throw new Error('背包数据无效');
  const relevant=[flute,...jewels,...dragonCaveRewards.map(r=>r.id)];
  if(all.some(i=>relevant.includes(i.id)&&((i.slot??0)<EQUIP_SLOTS||i.pile!==1)))throw new Error('任务道具必须单独放在背包中');
  const items=all.filter(i=>(i.slot??0)>=EQUIP_SLOTS);
  const count=(id:number)=>items.filter(i=>i.id===id).length;
  return {items,progress:entry(host.quests(),12),flute:count(flute),jewels:jewels.map(count),rewards:dragonCaveRewards.map(r=>count(r.id))};
}

async function program(port:QuestPort,source:string,signal:AbortSignal) {
  const {steps,lines}=parseQuestProgram(source);
  await runQuestSteps(steps,port,signal,undefined,lines);
}
async function confirm(host:NativeGatheringQuestHost,predicate:()=>boolean,signal:AbortSignal) {
  const ok=await host.verify(()=>{try{return predicate();}catch{return false;}});
  signal.throwIfAborted();
  if(!ok)throw new Error('服务器尚未确认任务进度或道具变化');
}
function check(host:NativeGatheringQuestHost,minimum:readonly number[],view:QuestView|null=host.view()) {
  const s=state(host,view);
  if(s.progress!=='进行中'||s.flute!==1||s.rewards.some(Boolean)||s.jewels.some((n,i)=>n<minimum[i]))throw new Error('任务进度或道具已变化');
  return s;
}
function room(s:ReturnType<typeof state>) {
  // The native exchange accounts for the four ingredients it consumes.
  if(s.items.length+s.jewels.filter(n=>!n).length>45)throw new Error('请腾出背包空位后继续收集龙玉');
}

/** Native event 17: gather three jewels and exchange them for the chosen reward. */
export async function runDragonCave(host:NativeGatheringQuestHost,rewardId:number,signal:AbortSignal):Promise<InvItem> {
  signal.throwIfAborted();
  const selected=dragonCaveRewards.find(r=>r.id===rewardId);
  if(!selected)throw new Error('请先选择龙洞奖励');
  let s=state(host);
  if(s.rewards.some(Boolean)||s.flute>1||!['进行中',undefined].includes(s.progress))throw new Error('任务进度或已持道具不明确');
  if(s.progress===undefined&&(s.flute||s.jewels.some(Boolean)||entry(host.available(),17)!=='可接'))throw new Error('龙洞任务尚不可接或已有冲突道具');
  if(s.items.length+(s.flute?0:1)+s.jewels.filter(n=>!n).length>45)throw new Error('请先腾出足够的背包空位');
  if(!s.flute){
    const wasFresh=s.progress===undefined;
    const before=s.jewels;
    host.notice('前往守护者领取龙之魅笛…');
    const port=await host.goto({floor:20801,x:12,y:63});
    signal.throwIfAborted();
    s=state(host);
    if(s.progress!==(wasFresh?undefined:'进行中')||s.flute||s.rewards.some(Boolean)||s.jewels.some((n,i)=>n!==before[i])||
      (wasFresh&&entry(host.available(),17)!=='可接'))throw new Error('任务进度或道具已变化');
    await program(port,wasFresh
      ? 'dir(13,63)\nwaitdlg("这里是龙的巢穴")\nbutton("YES")\nwaitdlg("我现在将这个龙之魅笛就交付给你了")\nbutton("OK")'
      : 'dir(13,63)\nwaitdlg("你把龙之魅笛给搞丢了")\nbutton("YES")\nwaitdlg("真拿你没辄")\nbutton("OK")',signal);
    await confirm(host,()=>{const v=state(host);return v.progress==='进行中'&&v.flute===1&&!v.rewards.some(Boolean)&&v.jewels.every((n,i)=>n===before[i]);},signal);
  }
  for(const [i,spot] of spots.entries()){
    s=check(host,[0,0,0]);
    if(s.jewels[i])continue;
    room(s);
    const before=s.jewels;
    host.notice(`前往${spot.label}收集龙玉…`);
    const port=await host.goto(spot.tiles[0]);
    signal.throwIfAborted();
    await host.gather(spot,port,view=>{const current=check(host,before,view);room(current);return current.jewels[i]>0;},signal);
    signal.throwIfAborted();
    s=check(host,before);
    if(!s.jewels[i])throw new Error('服务器尚未确认龙玉掉落');
  }
  // The WarpMan is an NPC rather than a map warp; the route planner cannot cross it.
  const position=host.view();
  if(!(position?.floor===20807&&(position.y<35||position.x>=13))){
    host.notice('前往七楼守卫…');
    const gate=await host.goto({floor:20807,x:10,y:37});
    signal.throwIfAborted();check(host,[1,1,1]);
    await program(gate,'dir(11,37)\nwaitdlg("你都有嘛")\nbutton("YES")',signal);
    await confirm(host,()=>{const v=host.view();check(host,[1,1,1],v);return v?.floor===20807&&v.x===13&&v.y===35;},signal);
  }
  host.notice(`前往兑换${selected.name}…`);
  const target:RoutePoint={floor:20807,x:selected.npc.x,y:selected.npc.y+1};
  const port=await host.goto(target);
  signal.throwIfAborted();s=check(host,[1,1,1]);room(s);
  await program(port,`dir(${selected.npc.x},${selected.npc.y})\nwaitdlg("你很想要${selected.text}")\nbutton("YES")\nwaitdlg("${selected.thanks}")\nbutton("OK")`,signal);
  await confirm(host,()=>{const v=state(host);return v.progress==='已完成'&&!v.flute&&!v.jewels.some(Boolean)&&v.rewards.every((n,i)=>n===(dragonCaveRewards[i].id===selected.id?1:0));},signal);
  return state(host).items.find(i=>i.id===selected.id)!;
}
