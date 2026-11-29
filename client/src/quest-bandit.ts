import { EQUIP_SLOTS } from "./items.ts";
import type { InvItem, QuestEntry, RoutePoint } from "./proto.gen.ts";
import { runQuestSteps, type QuestPort, type QuestView } from "./quest-runner.ts";
import { parseQuestProgram } from "./quest-script.ts";
import type { QuestFight } from "./quest-farm.ts";

export type BanditRoute = "bandit-sadon" | "bandit-first" | "bandit-third" | "bandit-fifth";
export const banditNpcs: Readonly<Record<BanditRoute, RoutePoint>> = {
  "bandit-sadon": {floor: 1112, x: 16, y: 15},
  "bandit-first": {floor: 10701, x: 23, y: 51},
  "bandit-third": {floor: 10703, x: 6, y: 63},
  "bandit-fifth": {floor: 10705, x: 44, y: 41},
};
// Same fixed ordering as banditNeighbors in route_start.go; inaccessible points
// remain in the array so the server's candidate index has a stable meaning.
export const banditRouteGoals: Readonly<Record<BanditRoute, readonly RoutePoint[]>> = Object.fromEntries(
  Object.entries(banditNpcs).map(([route, p]) => [route,
    [-1,0,1].flatMap(dx => [-1,0,1].filter(dy => dx !== 0 || dy !== 0).map(dy => ({floor:p.floor,x:p.x+dx,y:p.y+dy}))),
  ]),
) as Record<BanditRoute, readonly RoutePoint[]>;
export type BanditFight = QuestFight;
export interface BanditHost {
  view(): QuestView | null;
  level(): number | null;
  quests(): readonly Pick<QuestEntry, "id" | "state">[];
  goto(route: BanditRoute): Promise<QuestPort>;
  verify(predicate: () => boolean): Promise<boolean>;
  notice(message: string): void;
  fight(port: QuestPort, target: BanditFight, start: () => Promise<void>, signal: AbortSignal): Promise<void>;
}
const footprint = 2431, reward = 2450;
const trophies = [2428, 2429, 2430] as const;
const tracked = [footprint, ...trophies, reward];
const encounters = [
  {route:"bandit-first", item:2428, text:"那、那是我们的脚印", enemy:{name:"怪力的小马",sprite:100405}},
  {route:"bandit-third", item:2429, text:"为什么你会有那个脚印", enemy:{name:"铁壁的小玛摩",sprite:100436}},
  {route:"bandit-fifth", item:2430, text:"啊、那是我们的脚印耶", enemy:{name:"疾风的小秒",sprite:100230}},
] as const;

function inventory(view: QuestView | null): InvItem[] {
  if (!view?.inventory || !Array.isArray(view.inventory.items ?? []) || !Number.isSafeInteger(view.inventory.gold ?? 0) || (view.inventory.gold ?? 0) < 0) throw new Error("背包数据不可用");
  const items = view.inventory.items ?? [], slots = items.map(i => i.slot ?? 0);
  if (slots.some(s => !Number.isInteger(s) || s < 0 || s >= EQUIP_SLOTS + 45) || new Set(slots).size !== slots.length ||
      items.some(i => !Number.isSafeInteger(i.id) || i.id <= 0 || !Number.isSafeInteger(i.pile) || i.pile < 1)) throw new Error("背包数据无效");
  if (items.some(i => tracked.includes(i.id) && (i.slot < EQUIP_SLOTS || i.pile !== 1))) throw new Error("任务道具必须单独放在背包中");
  return items.filter(i => i.slot >= EQUIP_SLOTS);
}
function idle(host: BanditHost): QuestView {
  const v = host.view();
  if (!v || v.moving || v.fighting || v.dialog || v.shop) throw new Error("请等待角色停下并关闭窗口");
  inventory(v); return v;
}
function counts(view: QuestView | null): number[] { const items = inventory(view); return tracked.map(id => items.filter(i => i.id === id).length); }
function progress(host: BanditHost): string | undefined {
  const q = host.quests().filter(q => q.id === 9);
  if (q.length > 1) throw new Error("任务日志状态不明确");
  return q[0]?.state;
}
function check(host: BanditHost): { state: "start" | "active"; counts: number[] } {
  const c = counts(idle(host)), state = progress(host);
  if (state === "已完成") throw new Error("任务已完成；可找柯奥村关怀老人的年轻人重置后再接");
  if (c.slice(0,4).some(n => n > 1)) throw new Error("任务道具状态不明确");
  if ((!state || state === "可接") && c.slice(0,4).every(n => n === 0)) return {state:"start",counts:c};
  if (state === "进行中") return {state:"active",counts:c};
  throw new Error("任务日志或道具状态不明确");
}
function same(a: number[], b: number[]): boolean { return a.length === b.length && a.every((n,i) => n === b[i]); }
async function program(port: QuestPort, source: string, signal: AbortSignal): Promise<void> {
  const {steps,lines} = parseQuestProgram(source); await runQuestSteps(steps,port,signal,undefined,lines);
}
async function arrival(host: BanditHost, route: BanditRoute, signal: AbortSignal): Promise<QuestPort> {
  const before=check(host), port=await host.goto(route); signal.throwIfAborted();
  const after=check(host);
  if (before.state !== after.state || !same(before.counts,after.counts)) throw new Error("途中任务状态或道具已变化");
  return port;
}
async function confirm(host: BanditHost, predicate: () => boolean, signal: AbortSignal): Promise<void> {
  const ok = await host.verify(() => { try { return predicate(); } catch { return false; } });
  signal.throwIfAborted(); if (!ok) throw new Error("服务器尚未确认任务状态和道具变化");
}

export async function runBandit(host: BanditHost, signal: AbortSignal): Promise<InvItem> {
  signal.throwIfAborted(); let initial=check(host);
  if (initial.state === "start" && (!Number.isSafeInteger(host.level()) || host.level()! <= 15)) throw new Error("接取任务需要等级 16");
  const items=inventory(idle(host));
  const allTrophies = initial.counts.slice(1,4).every(n => n === 1);
  const missing = allTrophies ? 0 : initial.counts.slice(0,4).filter(n => n === 0).length;
  if (items.length + missing > 45) throw new Error("请先腾出足够的背包空位");
  if (initial.state === "start" || (initial.counts[0] === 0 && !allTrophies)) {
    const start = initial.state === "start";
    host.notice(start ? "前往萨顿领取盗贼足迹…" : "返回萨顿补领盗贼足迹…");
    const port = await arrival(host,"bandit-sadon",signal), expected = [...initial.counts]; expected[0]++;
    await program(port, start
      ? 'dir(16,15)\nwaitdlg("传家宝被盗贼偷走了")\nbutton("YES")\nwaitdlg("这是留在我家里盗贼的足迹")\nbutton("OK")'
      : 'dir(16,15)\nwaitdlg("足以为证的脚印消失了")\nbutton("YES")',signal);
    await confirm(host,()=>{const s=check(host);return s.state === "active" && same(s.counts,expected);},signal);
  }
  for (const encounter of encounters) {
    const before=check(host);
    if (before.counts[tracked.indexOf(encounter.item)] === 1) continue;
    host.notice("前往挑战" + encounter.enemy.name + "…");
    const port=await arrival(host,encounter.route,signal), expected=[...before.counts]; expected[tracked.indexOf(encounter.item)]++;
    await host.fight(port,{at:banditNpcs[encounter.route],enemy:encounter.enemy},
      () => program(port,`dir(${banditNpcs[encounter.route].x},${banditNpcs[encounter.route].y})\nwaitdlg("${encounter.text}")\nbutton("YES")`,signal),signal);
    signal.throwIfAborted();
    await confirm(host,()=>{const s=check(host);return s.state === "active" && same(s.counts,expected);},signal);
  }
  const before=check(host), previousRewardSlots=new Set(inventory(idle(host)).filter(i=>i.id===reward).map(i=>i.slot));
  host.notice("返回萨顿交还三件传家宝…");
  const port=await arrival(host,"bandit-sadon",signal), expected=[0,0,0,0,before.counts[4]+1];
  await program(port,'dir(16,15)\nwaitdlg("遭窃的三件传家之宝")\nbutton("YES")\nwaitdlg("这是我诚心诚意地")\nbutton("OK")',signal);
  await confirm(host,()=>progress(host)==="已完成" && same(counts(idle(host)),expected),signal);
  const result=inventory(idle(host)).find(i=>i.id===reward && !previousRewardSlots.has(i.slot));
  if (!result) throw new Error("服务器尚未确认奖励");
  return result;
}
