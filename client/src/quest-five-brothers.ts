import { EQUIP_SLOTS } from "./items.ts";
import type { InvItem, PetInfo, QuestEntry, RoutePoint } from "./proto.gen.ts";
import { runQuestSteps, type QuestPort, type QuestView } from "./quest-runner.ts";
import { parseQuestProgram } from "./quest-script.ts";

export const fiveBrothersChoices = [
  {name:"利诺恩",reward:2518,pet:54,petName:"利则诺顿",x:23,dialog:"利诺恩"},
  {name:"吉诺",reward:2519,pet:57,petName:"邦奇诺",x:29,dialog:"吉诺"},
  {name:"奇洛斯",reward:2520,pet:55,petName:"扬奇洛斯",x:20,dialog:"基洛斯"},
  {name:"浦洛斯",reward:2526,pet:56,petName:"邦浦洛斯",x:26,dialog:"浦洛斯"},
  {name:"浦鲁德",reward:2525,pet:481,petName:"布鲁顿",x:32,dialog:"浦鲁德"},
] as const;
export type FiveBrothersChoice = typeof fiveBrothersChoices[number]["name"];
export interface FiveBrothersFight {at:RoutePoint; enemy:{name:string;sprite:number}; arrival?:RoutePoint}
export interface FiveBrothersHost {
  view(): QuestView | null;
  level(): number | null;
  quests(): readonly Pick<QuestEntry,"id"|"state">[];
  available(): readonly Pick<QuestEntry,"id"|"state">[];
  goto(point:RoutePoint): Promise<QuestPort>;
  verify(predicate:()=>boolean): Promise<boolean>;
  notice(message:string): void;
  fight(port:QuestPort, target:FiveBrothersFight, start:()=>Promise<void>, signal:AbortSignal): Promise<void>;
}
const answers=[
  {point:{floor:31701,x:8,y:6},npc:{x:8,y:5},id:2507,text:"青"},
  {point:{floor:31702,x:42,y:43},npc:{x:43,y:43},id:2509,text:"４２４ＫＧ"},
  {point:{floor:31703,x:28,y:43},npc:{x:27,y:43},id:2511,text:"火风"},
  {point:{floor:31704,x:39,y:22},npc:{x:40,y:22},id:2513,text:"地"},
  {point:{floor:31705,x:17,y:41},npc:{x:17,y:40},id:2515,text:"火"},
] as const;
const relevant=[2507,2508,2509,2510,2511,2512,2513,2514,2515,2516,2517,2518,2519,2520,2525,2526];
function checked(host:FiveBrothersHost): {view:QuestView;items:InvItem[];pets:PetInfo[]} {
  const view=host.view();
  if (!view || view.moving || view.fighting || view.dialog || view.shop || !view.inventory || !view.pets ||
      !Array.isArray(view.inventory.items ?? []) || !Array.isArray(view.pets.pets ?? [])) throw new Error("请等待角色、背包和宠物数据就绪，并关闭窗口");
  const items=view.inventory.items ?? [], pets=view.pets.pets ?? [];
  const slots=items.map(i=>i.slot ?? 0), petSlots=pets.map(p=>p.slot ?? 0);
  if (slots.some(s=>!Number.isInteger(s)||s<0||s>=EQUIP_SLOTS+45)||new Set(slots).size!==slots.length ||
      petSlots.some(s=>!Number.isInteger(s)||s<0||s>=5)||new Set(petSlots).size!==petSlots.length ||
      items.some(i=>!Number.isSafeInteger(i.id)||i.id<1||!Number.isSafeInteger(i.pile)||i.pile<1) ||
      items.some(i=>relevant.includes(i.id)&&(i.slot<EQUIP_SLOTS||i.pile!==1))) throw new Error("背包或宠物栏数据无效");
  return {view,items,pets};
}
function available(host:FiveBrothersHost,id:number): boolean {
  const entries=host.available().filter(q=>q.id===id);
  if(entries.length>1)throw new Error("任务状态不明确");
  return entries[0]?.state==="可接";
}
function availability(host:FiveBrothersHost,id:number): string | undefined {
  const entries=host.available().filter(q=>q.id===id);
  if(entries.length>1)throw new Error("任务状态不明确");
  return entries[0]?.state;
}
function completed(host:FiveBrothersHost): boolean {
  const entries=host.quests().filter(q=>q.id===17);
  if(entries.length>1)throw new Error("任务状态不明确");
  return entries[0]?.state==="已完成";
}
function hasExactly(host:FiveBrothersHost,ids:readonly number[]): boolean {
  const present=checked(host).items.filter(i=>relevant.includes(i.id)).map(i=>i.id).sort((a,b)=>a-b);
  const wanted=[...ids].sort((a,b)=>a-b);
  return present.length===wanted.length&&present.every((id,i)=>id===wanted[i]);
}
async function program(port:QuestPort,source:string,signal:AbortSignal):Promise<void>{
  const {steps,lines}=parseQuestProgram(source); await runQuestSteps(steps,port,signal,undefined,lines);
}
async function confirm(host:FiveBrothersHost,predicate:()=>boolean,signal:AbortSignal):Promise<void>{
  const ok=await host.verify(()=>{try{return predicate();}catch{return false;}});
  signal.throwIfAborted();if(!ok)throw new Error("服务器尚未确认任务状态或奖励变化");
}
async function go(host:FiveBrothersHost,point:RoutePoint,expected:readonly number[],signal:AbortSignal):Promise<QuestPort>{
  if(!hasExactly(host,expected)||completed(host))throw new Error("途中任务状态或道具已变化");
  const port=await host.goto(point);signal.throwIfAborted();
  const {view}=checked(host);
  if(view.floor!==point.floor||view.x!==point.x||view.y!==point.y||!hasExactly(host,expected)||completed(host))throw new Error("途中位置、任务状态或道具已变化");
  return port;
}

/** Each irreversible exchange is witnessed before advancing or resuming. */
export async function runFiveBrothers(host:FiveBrothersHost,choice:FiveBrothersChoice,signal:AbortSignal):Promise<{item:InvItem;pet:PetInfo}>{
  signal.throwIfAborted();
  const selected=fiveBrothersChoices.find(c=>c.name===choice);
  if(!selected)throw new Error("请选择一名兄弟");
  const initial=checked(host);
  const progress=host.quests().filter(q=>q.id===17);
  if(progress.length>1)throw new Error("任务状态不明确");
  const state28=availability(host,28), state31=availability(host,31);
  const active=progress[0]?.state==="进行中", answerIds=answers.map(a=>a.id);
  if(!active&&(!Number.isSafeInteger(host.level())||host.level()!<=30))throw new Error("接取任务需要等级 31");
  const prefix=answerIds.findIndex((_,i)=>hasExactly(host,answerIds.slice(0,i+1)));
  const fresh=state28==="可接" && !progress.length && hasExactly(host,[]);
  const inAnswers=active && state28===undefined && state31==="未满足" && (prefix>=0||hasExactly(host,[]));
  const pending31=active && state28===undefined && state31==="可接" && hasExactly(host,[2517]);
  const active31=active && state28===undefined && state31===undefined && hasExactly(host,[2517]);
  if(!fresh&&!inAnswers&&!pending31&&!active31)throw new Error("角色任务进度或相关道具不明确，暂不能自动执行");
  const carriedBefore=fresh?[]:inAnswers?answerIds.slice(0,prefix+1):[2517];
  const needed=fresh?5:inAnswers?5-carriedBefore.length:0;
  if(45-initial.items.filter(i=>i.slot>=EQUIP_SLOTS).length<needed)throw new Error("请先腾出足够的背包空位");
  if(initial.pets.length>=5)throw new Error("请先腾出一个宠物空位");
  let carried:number[]=carriedBefore;
  let port:QuestPort;
  if(fresh){
    host.notice("前往吉诺接取五兄弟任务…");
    port=await go(host,{floor:31701,x:29,y:45},carried,signal);
    if(!available(host,28))throw new Error("接取状态已变化");
    await program(port,'dir(29,44)\nwaitdlg("依据此洞窟中散布的提示")\nbutton("YES")\nwaitdlg("那么就请你根据")\nbutton("OK")',signal);
    await confirm(host,()=>!available(host,28)&&!completed(host)&&hasExactly(host,[]),signal);
  }
  for(const answer of (fresh||inAnswers?answers.slice(carried.length):[])){
    host.notice("前往取得第 "+(carried.length+1)+" 张答案纸…");
    port=await go(host,answer.point,carried,signal);
    await program(port,`dir(${answer.npc.x},${answer.npc.y})\nwaitdlg("你认为是${answer.text}")\nbutton("YES")\nwaitdlg("那请拿着答案用纸")\nbutton("OK")`,signal);
    carried=[...carried,answer.id];
    await confirm(host,()=>!completed(host)&&hasExactly(host,carried),signal);
  }
  if(fresh||inAnswers){
    host.notice("交付五张答案纸…");
    port=await go(host,{floor:31705,x:25,y:22},carried,signal);
    await program(port,'dir(25,21)\nwaitdlg("看来你")\nbutton("YES")\nwaitdlg("智慧的")\nbutton("OK")',signal);
    carried=[2517];
    await confirm(host,()=>!completed(host)&&available(host,31)&&hasExactly(host,carried),signal);
  }
  if(!active31){
    port=await go(host,{floor:31705,x:25,y:22},carried,signal);
    if(!available(host,31))throw new Error("接取状态已变化");
    await program(port,'dir(25,21)\nwaitdlg("既然你有我们的秘宝")\nbutton("YES")\nwaitdlg("那你就跟我在里面的兄弟讲话吧")\nbutton("OK")',signal);
    await confirm(host,()=>!completed(host)&&availability(host,31)===undefined&&hasExactly(host,carried),signal);
  }
  if(checked(host).view.floor!==31706){
    host.notice("前往六楼…");
    port=await go(host,{floor:31705,x:25,y:9},carried,signal);
    await program(port,'dir(25,8)\nwaitdlg("你得到了我们的秘宝")\nbutton("YES")',signal);
    await confirm(host,()=>{const v=checked(host).view;return v.floor===31706&&v.x===37&&v.y===75&&hasExactly(host,carried);},signal);
  }
  const location=checked(host).view;
  if(location.x!==15||location.y!==16){
    host.notice("挑战布鲁德…");
    port=await go(host,{floor:31706,x:15,y:64},carried,signal);
    await host.fight(port,{at:{floor:31706,x:15,y:63},enemy:{name:"布鲁德",sprite:100394},arrival:{floor:31706,x:15,y:16}},
      ()=>program(port,'dir(15,63)\nwaitdlg("你觉得我是强者吗")\nbutton("YES")',signal),signal);
    await confirm(host,()=>{const v=checked(host).view;return v.floor===31706&&v.x===15&&v.y===16&&!completed(host)&&hasExactly(host,carried);},signal);
  }
  host.notice("前往选择"+selected.name+"的奖励…");
  port=await go(host,{floor:31706,x:selected.x,y:5},carried,signal);
  const petsBeforeReward=checked(host).pets;
  if(petsBeforeReward.length>=5)throw new Error("请先腾出一个宠物空位");
  const oldPetSlots=new Set(petsBeforeReward.map(p=>p.slot??0));
  await program(port,`dir(${selected.x},4)\nwaitdlg("我是${selected.dialog}")\nbutton("YES")\nwaitdlg("那我依照约定收下")\nbutton("OK")`,signal);
  await confirm(host,()=>completed(host)&&hasExactly(host,[selected.reward])&&checked(host).pets.some(p=>!oldPetSlots.has(p.slot??0)&&p.ext?.enemyId===selected.pet),signal);
  const after=checked(host), item=after.items.find(i=>i.id===selected.reward), pet=after.pets.find(p=>!oldPetSlots.has(p.slot??0)&&p.ext?.enemyId===selected.pet);
  if(!item||!pet)throw new Error("服务器尚未确认奖励");
  return {item,pet};
}
