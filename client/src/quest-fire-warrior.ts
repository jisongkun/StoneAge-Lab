import { EQUIP_SLOTS } from "./items.ts";
import type { InvItem, QuestEntry, RoutePoint } from "./proto.gen.ts";
import { runQuestSteps, type QuestPort } from "./quest-runner.ts";
import type { NativeQuestHost, QuestFight } from "./quest-farm.ts";
import { parseQuestProgram } from "./quest-script.ts";

export type FireWarriorHost = NativeQuestHost & { warp(enter: RoutePoint, destination: RoutePoint): Promise<QuestPort> };
export type FireWarriorFight = QuestFight & { arrival: RoutePoint };

const heart = 20176, ring = 20177;
const fight: FireWarriorFight = {at:{floor:60336,x:10,y:11},enemy:{name:"勇士团员",sprite:101019},arrival:{floor:60342,x:8,y:11}};

function inventory(host: FireWarriorHost): InvItem[] {
  const view = host.view(), inv = view?.inventory;
  if (!view || view.moving || view.fighting || view.dialog || view.shop) throw new Error("请等待角色停下并关闭窗口");
  if (!inv || !Array.isArray(inv.items ?? []) || !Number.isSafeInteger(inv.gold ?? 0) || (inv.gold ?? 0) < 0) throw new Error("背包数据不可用");
  const items = inv.items ?? [], slots = items.map(i => i.slot ?? 0);
  if (slots.some(s => !Number.isInteger(s) || s < 0 || s >= EQUIP_SLOTS + 45) || new Set(slots).size !== slots.length ||
      items.some(i => !Number.isSafeInteger(i.id) || i.id <= 0 || !Number.isSafeInteger(i.pile) || i.pile < 1)) throw new Error("背包数据无效");
  if (items.some(i => (i.id === heart || i.id === ring) && ((i.slot ?? 0) < EQUIP_SLOTS || i.pile !== 1))) throw new Error("任务道具必须单独放在背包中");
  return items.filter(i => (i.slot ?? 0) >= EQUIP_SLOTS);
}
function entry(entries: readonly Pick<QuestEntry,"id"|"state">[], id:number): string | undefined {
  const found = entries.filter(q => q.id === id);
  if (found.length > 1) throw new Error("任务日志状态不明确");
  return found[0]?.state;
}
function state(host: FireWarriorHost): {progress:string|undefined; heart:number; ring:number; items:InvItem[]} {
  const level = host.level(), quests = host.quests(), items = inventory(host);
  if (level === null || !Number.isSafeInteger(level) || level < 101 || [4,32,40].some(id => entry(quests,id) !== "已完成")) throw new Error("需要 101 级并完成成人礼、金飞和火神祭");
  return {progress:entry(quests,41),heart:items.filter(i=>i.id===heart).length,ring:items.filter(i=>i.id===ring).length,items};
}
async function program(port:QuestPort, source:string, signal:AbortSignal):Promise<void> {
  const {steps,lines}=parseQuestProgram(source);
  await runQuestSteps(steps,port,signal,undefined,lines);
}
async function confirm(host:FireWarriorHost, predicate:()=>boolean, signal:AbortSignal):Promise<void> {
  const ok=await host.verify(()=>{try{return predicate();}catch{return false;}});
  signal.throwIfAborted();
  if(!ok)throw new Error("服务器尚未确认任务进度和道具变化");
}
function matches(host:FireWarriorHost, progress:string|undefined, h:number, r:number):boolean {
  const s=state(host);return s.progress===progress && s.heart===h && s.ring===r;
}
function requireState(host:FireWarriorHost, progress:string|undefined, h:number, r:number):void {
  if(!matches(host,progress,h,r))throw new Error("任务进度或道具已变化");
}

/** Follow the current native entrance, one final-team battle, and the two rewards. */
export async function runFireWarrior(host:FireWarriorHost, signal:AbortSignal):Promise<readonly InvItem[]> {
  signal.throwIfAborted();
  const initial=state(host), floor=host.view()!.floor;
  if(initial.heart>1 || initial.ring>0 || (initial.progress!==undefined && initial.progress!=="进行中" && initial.progress!=="已完成")) throw new Error("任务进度或已持道具不明确");
  if(initial.progress===undefined && (initial.heart!==0 || entry(host.available(),111)!=="可接")) throw new Error("火灵勇士任务尚不可接");
  if(initial.progress==="进行中" && initial.heart!==0) throw new Error("任务进度或已持道具不明确");
  if(initial.progress==="已完成" && (initial.heart!==1 || ![60342,60313].includes(floor))) throw new Error("请从国王或火精灵所在地图继续领奖，并保留忠诚之心");
  if(initial.items.length + (initial.progress==="已完成" ? 1 : 2) > 45) throw new Error("请先腾出足够的背包空位");

  if(initial.progress===undefined){
    host.notice("前往辛克莱尔接受火灵勇士挑战…");
    const captain=await host.goto({floor:60337,x:16,y:9});signal.throwIfAborted();
    requireState(host,undefined,0,0);
    await program(captain,'dir(16,8)\nwaitdlg("原来就是你帮德夫找到祭品")\nbutton("NEXT")\nwaitdlg("另外说明一下")\nbutton("YES")\nwaitdlg("那祝福你成功")\nbutton("OK")',signal);
    await confirm(host,()=>matches(host,"进行中",0,0),signal);
  }
  if(initial.progress!=="已完成") {
    const atKing=host.view()?.floor===60342;
    if(!atKing){
      host.notice("通过原生入口挑战第二十队勇士…");
      if(host.view()?.floor!==60336){
        await host.goto({floor:60337,x:11,y:9});signal.throwIfAborted();requireState(host,"进行中",0,0);
        await host.warp({floor:60337,x:11,y:8},{floor:60336,x:10,y:13});signal.throwIfAborted();requireState(host,"进行中",0,0);
      }
      const guard=await host.goto({floor:60336,x:10,y:12});signal.throwIfAborted();requireState(host,"进行中",0,0);
      await host.fight(guard,fight,()=>program(guard,'dir(10,11)',signal),signal);
      signal.throwIfAborted();requireState(host,"进行中",0,0);
    }
    host.notice("前往国王领取忠诚之心…");
    const king=await host.goto({floor:60342,x:10,y:11});signal.throwIfAborted();requireState(host,"进行中",0,0);
    await program(king,'dir(11,11)\nwaitdlg("我真是太高兴了")\nbutton("NEXT")\nwaitdlg("能够打败所有挑战者")\nbutton("NEXT")\nwaitdlg("从今以后，你就是我们的火灵勇士")\nbutton("NEXT")\nwaitdlg("根据传统，成为火灵勇士的人")\nbutton("YES")\nwaitdlg("现在我就把忠诚之心交给你")\nbutton("OK")',signal);
    await confirm(host,()=>matches(host,"已完成",1,0),signal);
  }
  host.notice("前往火精灵领取火魔法戒指…");
  const spirit=await host.goto({floor:60313,x:29,y:16});signal.throwIfAborted();requireState(host,"已完成",1,0);
  await program(spirit,'dir(29,15)\nwaitdlg("火灵勇士啊，千万不要以现在的成就而自满")\nbutton("NEXT")\nwaitdlg("为了使你的力量更上一层楼")\nbutton("YES")\nwaitdlg("这个戒指灌注了部分我的力量")\nbutton("OK")',signal);
  await confirm(host,()=>matches(host,"已完成",1,1),signal);
  const items=inventory(host);return [items.find(i=>i.id===heart)!,items.find(i=>i.id===ring)!];
}
