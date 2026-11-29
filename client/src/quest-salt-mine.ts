import { EQUIP_SLOTS } from "./items.ts";
import type { InvItem, QuestEntry, RoutePoint } from "./proto.gen.ts";
import type { NativeQuestHost } from "./quest-farm.ts";
import { runQuestSteps, type QuestPort } from "./quest-runner.ts";
import { parseQuestProgram } from "./quest-script.ts";

const saltWorker={floor:7109,x:14,y:13}, merchant={floor:7019,x:9,y:9};
function state(entries:readonly Pick<QuestEntry,"id"|"state">[],id:number):string|undefined {
  const matches=entries.filter(q=>q.id===id);if(matches.length>1)throw new Error("任务日志状态不明确");return matches[0]?.state;
}
function items(host:NativeQuestHost):InvItem[]{
  const v=host.view(),inv=v?.inventory;
  if(!v||v.moving||v.fighting||v.dialog||v.shop||!inv||!Array.isArray(inv.items??[]))throw new Error("请等待角色停下、背包数据就绪并关闭窗口");
  const all=inv.items??[],slots=all.map(i=>i.slot??0);
  if(slots.some(s=>!Number.isInteger(s)||s<0||s>=EQUIP_SLOTS+45)||new Set(slots).size!==slots.length||all.some(i=>!Number.isSafeInteger(i.id)||i.id<1||!Number.isSafeInteger(i.pile)||i.pile<1))throw new Error("背包数据无效");
  if(all.some(i=>[2401,20122].includes(i.id)&&((i.slot??0)<EQUIP_SLOTS||i.pile!==1)))throw new Error("任务道具必须单独放在背包中");
  return all.filter(i=>(i.slot??0)>=EQUIP_SLOTS);
}
function count(host:NativeQuestHost,id:number):number{return items(host).filter(i=>i.id===id).length;}
function phase(host:NativeQuestHost,stage:number,herb:boolean):boolean {
  return state(host.quests(),32)==="已完成" && state(host.quests(),36)===(stage===0?undefined:stage===5?"已完成":"进行中") &&
    (stage===0?state(host.available(),86)==="可接":state(host.available(),86)===undefined) &&
    (stage===1?state(host.available(),87)==="未满足":stage===2?state(host.available(),87)==="可接":stage>=3?state(host.available(),87)===undefined:true) &&
    count(host,2401)===(herb?1:0) && count(host,20122)===(stage===5?1:0);
}
async function run(port:QuestPort,source:string,signal:AbortSignal):Promise<void>{const {steps,lines}=parseQuestProgram(source);await runQuestSteps(steps,port,signal,undefined,lines);}
async function confirm(host:NativeQuestHost,predicate:()=>boolean,signal:AbortSignal):Promise<void>{const ok=await host.verify(()=>{try{return predicate();}catch{return false;}});signal.throwIfAborted();if(!ok)throw new Error("服务器尚未确认任务进度或道具变化");}
async function go(host:NativeQuestHost,point:RoutePoint,stage:number,herb:boolean,signal:AbortSignal):Promise<QuestPort>{
  if(!phase(host,stage,herb))throw new Error("途中任务状态或道具已变化");
  const port=await host.goto(point);signal.throwIfAborted();const v=host.view();
  if(!v||v.floor!==point.floor||v.x!==point.x||v.y!==point.y||!phase(host,stage,herb))throw new Error("途中位置、任务状态或道具已变化");return port;
}
/** Complete events 86 and 87, ending with the native mining permit. */
export async function runSaltMine(host:NativeQuestHost,signal:AbortSignal):Promise<InvItem>{
  signal.throwIfAborted();const all=items(host),herbs=count(host,2401),herb=herbs===1;
  if(!Number.isSafeInteger(host.level())||host.level()!<=90)throw new Error("盐矿任务需要等级 91");
  if(herbs!==1)throw new Error("请先准备一份哈罗山香草（2401）再开始");
  if(all.some(i=>i.id===20122)||!phase(host,0,herb))throw new Error("前置任务、进度或道具不明确，暂不能自动执行");
  host.notice("前往沙尔特接取盐矿委托…");
  let port=await go(host,saltWorker,0,herb,signal);
  await run(port,'dir(14,12)\nwaitdlg("我们正忙着采集岩盐")\nbutton("NEXT")\nwaitdlg("看你的衣着")\nbutton("YES")\nwaitdlg("长得没什么两样")\nbutton("NEXT")\nwaitdlg("对我们的岩盐有兴趣")\nbutton("NEXT")\nwaitdlg("还请你见谅")\nbutton("OK")',signal);
  await confirm(host,()=>phase(host,1,herb),signal);
  // Avoid the nearby girl’s entire random spawn rectangle in both directions.
  await go(host,{floor:7000,x:54,y:56},1,herb,signal);
  host.notice("前往比兹接下运盐委托…");port=await go(host,merchant,1,herb,signal);
  await run(port,'dir(9,8)\nwaitdlg("你是个冒险家")\nbutton("NEXT")\nwaitdlg("这不是坏事")\nbutton("YES")\nwaitdlg("有兴趣就答应")\nbutton("NEXT")\nwaitdlg("该提正事")\nbutton("NEXT")\nwaitdlg("自己想想办法")\nbutton("OK")',signal);
  await confirm(host,()=>phase(host,2,herb),signal);
  // The unrestricted route search exceeds its state budget on this return trip.
  // This native outdoor checkpoint splits it into two independently reachable routes.
  host.notice("返回塔耳塔城…");await go(host,{floor:7000,x:54,y:56},2,herb,signal);
  await go(host,{floor:708,x:389,y:383},2,herb,signal);
  host.notice("向沙尔特接取草药委托…");port=await go(host,saltWorker,2,herb,signal);
  await run(port,'dir(14,12)\nwaitdlg("又是你啊")\nbutton("NEXT")\nwaitdlg("不情之请")\nbutton("YES")\nwaitdlg("我的心脏不太好")\nbutton("NEXT")\nwaitdlg("不用特地")\nbutton("NEXT")\nwaitdlg("喝杯茶")\nbutton("OK")',signal);
  await confirm(host,()=>phase(host,3,herb),signal);
  host.notice("交付草药领取采盐证…");port=await go(host,saltWorker,3,true,signal);
  await run(port,'dir(14,12)\nwaitdlg("好久不见")\nbutton("NEXT")\nwaitdlg("医生很会治疗心脏病")\nbutton("NEXT")\nwaitdlg("那位医生在尼斯")\nbutton("NEXT")\nwaitdlg("帮我把药拿来了")\nbutton("YES")\nwaitdlg("好苦啊")\nbutton("NEXT")\nwaitdlg("制造这草药")\nbutton("NEXT")\nwaitdlg("胸口那种")\nbutton("NEXT")\nwaitdlg("采集许可证")\nbutton("OK")',signal);
  await confirm(host,()=>phase(host,5,false),signal);
  const result=items(host).find(i=>i.id===20122);if(!result)throw new Error("服务器尚未确认奖励");return result;
}
