import { EQUIP_SLOTS } from "./items.ts";
import type { InvItem, QuestEntry } from "./proto.gen.ts";
import { runQuestSteps, type QuestPort, type QuestView } from "./quest-runner.ts";
import { parseQuestProgram } from "./quest-script.ts";

export type LumberRoute = "lumber-bal" | "lumber-haen" | "lumber-water" | "lumber-saisan" | "lumber-field";
export interface LumberHost {
  quests(): readonly Pick<QuestEntry, "id" | "state">[];
  view(): QuestView | null;
  level(): number | null;
  goto(destination: LumberRoute): Promise<QuestPort>;
  verify(predicate: () => boolean): Promise<boolean>;
  gather(port: QuestPort, signal: AbortSignal): Promise<void>;
  notice(message: string): void;
}
export const lumberRequiredWood = 14;
const letter = 2466, empty = 2463, water = 2464, axe = 2465, intro = 2467, wood = 2468, permit = 2478, broken = 2484, reward = 2481;
const tracked = [letter, empty, water, axe, intro, wood, permit, broken, reward];
const bagEnd = EQUIP_SLOTS + 45;

function inventory(view: QuestView | null): InvItem[] {
  if (!view?.inventory || !Array.isArray(view.inventory.items ?? []) || !Number.isSafeInteger(view.inventory.gold ?? 0) || (view.inventory.gold ?? 0) < 0) throw new Error("背包数据不可用");
  const items = view.inventory.items ?? [], slots = items.map(item => item.slot ?? 0);
  if (slots.some(slot => !Number.isInteger(slot) || slot < 0 || slot >= bagEnd) || new Set(slots).size !== slots.length ||
      items.some(item => !Number.isSafeInteger(item.id) || item.id <= 0 || !Number.isSafeInteger(item.pile) || item.pile < 1)) throw new Error("背包数据无效");
  if (items.some(item => tracked.includes(item.id) && item.slot < EQUIP_SLOTS)) throw new Error("任务道具必须放在背包中");
  return items.filter(item => item.slot >= EQUIP_SLOTS);
}
function count(view: QuestView | null, id: number): number { return inventory(view).filter(item => item.id === id).reduce((n, item) => n + item.pile, 0); }
export function lumberWoodCount(view: QuestView): number {
  const items = inventory(view).filter(item => item.id === wood);
  if (items.some(item => item.pile !== 1)) throw new Error("木材堆叠状态无效");
  return items.length;
}
function idle(host: LumberHost): QuestView {
  const view = host.view();
  if (!view || view.moving || view.fighting || view.dialog || view.shop) throw new Error("请等待角色停下并关闭窗口");
  inventory(view);
  return view;
}
function progress(host: LumberHost): string | undefined {
  const entries = host.quests().filter(entry => entry.id === 13);
  if (entries.length > 1) throw new Error("任务日志状态不明确");
  return entries[0]?.state;
}
function signature(host: LumberHost, omitWood = false): string {
  const v = host.view();
  return JSON.stringify([progress(host), ...tracked.filter(id => !omitWood || id !== wood).map(id => count(v, id))]);
}
function checkState(host: LumberHost): string {
  const v = idle(host), s = progress(host), n = (id: number) => count(v, id);
  const [l,e,w,a,i,p,b,r] = [letter,empty,water,axe,intro,permit,broken,reward].map(n), logs = lumberWoodCount(v);
  if ([l,e,w,a,i,p,b,r].some(x => x > 1)) throw new Error("任务道具状态不明确");
  const early = l + e + w + a;
  if ((!s || s === "可接") && !early && !i && !p && !b && !r && !logs) return "start";
  if (s === "进行中" && !i && !p && !b && !r && !logs) {
    if (l === 1 && !e && !w && !a) return "letter";
    if (l === 1 && e === 1 && !w && !a) return "empty";
    if (l === 1 && w === 1 && !e && !a) return "water";
    if (a === 1 && !l && !e && !w) return "axe";
  }
  if (s === "已完成" && !early && !r) {
    if (i === 1 && !p && !logs) return "intro";
    if (p === 1 && !i) return "permit";
  }
  if (s === "已完成" && r === 1 && !early && !i && !p && !logs) return "reward";
  throw new Error("任务日志或道具状态不明确");
}
async function dialogue(port: QuestPort, x: number, y: number, first: string, second: string, signal: AbortSignal): Promise<void> {
  const {steps, lines} = parseQuestProgram(`dir(${x},${y})\nwaitdlg("${first}")\nbutton("YES")\nwaitdlg("${second}")\nbutton("OK")`);
  await runQuestSteps(steps, port, signal, undefined, lines);
}
async function arrival(host: LumberHost, route: LumberRoute, signal: AbortSignal): Promise<QuestPort> {
  const permitStage = checkState(host) === "permit";
  const before = signature(host, permitStage), woodBefore = permitStage ? lumberWoodCount(idle(host)) : 0;
  const port = await host.goto(route);
  signal.throwIfAborted(); const after = idle(host);
  if (signature(host, permitStage) !== before || (permitStage && lumberWoodCount(after) < woodBefore)) throw new Error("途中任务状态或道具已变化");
  return port;
}
function unchangedItems(view: QuestView): string {
  return JSON.stringify(inventory(view).filter(item => !tracked.includes(item.id)).map(item => JSON.stringify(Object.entries(item).sort(([a],[b]) => a.localeCompare(b)))).sort());
}
async function transaction(host: LumberHost, signal: AbortSignal, port: QuestPort, x: number, y: number, first: string, second: string, expected: string, changes: Readonly<Record<number, number>>, goldChange = 0): Promise<void> {
  const before = idle(host), originalItems = unchangedItems(before), gold = before.inventory!.gold ?? 0;
  const expectedCounts = tracked.map(id => count(before, id) + (changes[id] ?? 0));
  await dialogue(port, x, y, first, second, signal);
  const ok = await host.verify(() => {
    try {
      const next = host.view();
      return !!next && checkState(host) === expected && tracked.every((id, index) => count(next, id) === expectedCounts[index]) &&
        (next.inventory!.gold ?? 0) === gold + goldChange && unchangedItems(next) === originalItems;
    } catch { return false; }
  });
  signal.throwIfAborted();
  if (!ok) throw new Error("服务器尚未确认任务道具和石币变化");
}

export async function runLumber(host: LumberHost, signal: AbortSignal): Promise<InvItem> {
  signal.throwIfAborted();
  let stage = checkState(host);
  if (stage === "reward") throw new Error("该角色已完成伐木任务");
  if (stage === "start" && (!Number.isSafeInteger(host.level()) || host.level()! < 15)) throw new Error("接取伐木任务需要等级 15");
  const initial = idle(host), items = inventory(initial), woodCount = lumberWoodCount(initial);
  // The local server does not stack wood. Reserve the permit, broken axe, and every needed log.
  const other = items.filter(item => !tracked.includes(item.id)).length;
  if (other + 2 + Math.max(lumberRequiredWood, woodCount) > 45) throw new Error("请先腾出足够的背包空位");
  if (stage === "start") {
    host.notice("前往巴尔领取委托书…");
    const port = await arrival(host, "lumber-bal", signal);
    await transaction(host, signal, port, 60, 75, "可以说是樵夫第二条命", "哦哦！你愿意帮我吗", "letter", {[letter]: 1}); stage = "letter";
  }
  if (stage === "letter") {
    host.notice("前往哈恩领取水壶…");
    const port = await arrival(host, "lumber-haen", signal);
    await transaction(host, signal, port, 12, 11, "这不是巴尔的委托书", "看来你准备好了", "empty", {[empty]: 1}); stage = "empty";
  }
  if (stage === "empty") {
    host.notice("前往水源装水…");
    const port = await arrival(host, "lumber-water", signal);
    await transaction(host, signal, port, 32, 29, "这的确是哈恩先生的水壶", "我知道了，请等一下", "water", {[empty]: -1, [water]: 1}); stage = "water";
  }
  if (stage === "water") {
    host.notice("返回哈恩取得斧头…");
    const port = await arrival(host, "lumber-haen", signal);
    await transaction(host, signal, port, 12, 11, "提来了嘛", "做好了", "axe", {[letter]: -1, [water]: -1, [axe]: 1}); stage = "axe";
  }
  if (stage === "axe") {
    host.notice("返回巴尔交付斧头…");
    const port = await arrival(host, "lumber-bal", signal);
    await transaction(host, signal, port, 60, 75, "这不是哈恩做的石斧", "真是太感谢了", "intro", {[axe]: -1, [intro]: 1, [broken]: 1}); stage = "intro";
  }
  if (stage === "intro") {
    host.notice("前往赛尚领取采伐许可证…");
    const port = await arrival(host, "lumber-saisan", signal);
    await transaction(host, signal, port, 114, 69, "这是介绍信嘛", "这是采伐许可证", "permit", {[intro]: -1, [permit]: 1}); stage = "permit";
  }
  if (lumberWoodCount(idle(host)) < lumberRequiredWood) {
    host.notice("前往森林收集木材…");
    const port = await arrival(host, "lumber-field", signal);
    const before = tracked.filter(id => id !== wood).map(id => count(host.view(), id));
    await host.gather(port, signal); signal.throwIfAborted();
    if (checkState(host) !== "permit" || tracked.filter(id => id !== wood).some((id, index) => count(host.view(), id) !== before[index])) throw new Error("采集期间任务道具已变化");
    if (lumberWoodCount(idle(host)) < lumberRequiredWood) throw new Error("木材不足，采集已停止");
  }
  host.notice("返回赛尚兑换报酬…");
  const port = await arrival(host, "lumber-saisan", signal);
  if (checkState(host) !== "permit" || lumberWoodCount(idle(host)) < lumberRequiredWood) throw new Error("任务道具已变化");
  await transaction(host, signal, port, 114, 69, "你带了这么多来", "特别的奖赏", "reward", {[permit]: -1, [wood]: -lumberWoodCount(idle(host)), [reward]: 1}, 20000);
  return inventory(host.view()).find(item => item.id === reward)!;
}
