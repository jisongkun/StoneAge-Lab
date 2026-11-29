import { EQUIP_SLOTS } from "./items.ts";
import type { InvItem, QuestEntry, RoutePoint } from "./proto.gen.ts";
import { runQuestSteps, type QuestPort } from "./quest-runner.ts";
import type { NativeQuestHost, QuestFight } from "./quest-farm.ts";
import { parseQuestProgram } from "./quest-script.ts";

export type DreamCaveHost = NativeQuestHost;
export type DreamCaveFight = QuestFight & { arrival: RoutePoint };

const light = 2603;
const rewards = [2606, 2605, 2604] as const;
const tracked = [light, ...rewards];
const elder = {floor:6000,x:73,y:55};
const guard = {floor:41,x:33,y:42};
const sage = {floor:41,x:34,y:27};
const battle: DreamCaveFight = {at:{floor:41,x:33,y:41},enemy:{name:"卡卡金宝",sprite:100346},arrival:{floor:41,x:33,y:39}};

function inventory(host: DreamCaveHost): InvItem[] {
  const view = host.view(), inv = view?.inventory;
  if (!view || view.moving || view.fighting || view.dialog || view.shop) throw new Error("请等待角色停下并关闭窗口");
  if (!inv || !Array.isArray(inv.items ?? []) || !Number.isSafeInteger(inv.gold ?? 0) || (inv.gold ?? 0) < 0) throw new Error("背包数据不可用");
  const items = inv.items ?? [], slots = items.map(i => i.slot ?? 0);
  if (slots.some(s => !Number.isInteger(s) || s < 0 || s >= EQUIP_SLOTS + 45) || new Set(slots).size !== slots.length ||
      items.some(i => !Number.isSafeInteger(i.id) || i.id <= 0 || !Number.isSafeInteger(i.pile) || i.pile < 1)) throw new Error("背包数据无效");
  if (items.some(i => tracked.includes(i.id) && (i.slot < EQUIP_SLOTS || i.pile !== 1))) throw new Error("任务道具必须单独放在背包中");
  return items.filter(i => i.slot >= EQUIP_SLOTS);
}
function count(host: DreamCaveHost, id: number): number { return inventory(host).filter(i => i.id === id).length; }
function entry(entries: readonly Pick<QuestEntry,"id"|"state">[], id: number): string | undefined {
  const found = entries.filter(q => q.id === id);
  if (found.length > 1) throw new Error("任务日志状态不明确");
  return found[0]?.state;
}
async function program(port: QuestPort, source: string, signal: AbortSignal): Promise<void> {
  const {steps, lines} = parseQuestProgram(source);
  await runQuestSteps(steps, port, signal, undefined, lines);
}
async function confirm(host: DreamCaveHost, predicate: () => boolean, signal: AbortSignal): Promise<void> {
  const ok = await host.verify(() => { try { return predicate(); } catch { return false; } });
  signal.throwIfAborted();
  if (!ok) throw new Error("服务器尚未确认任务进度和道具变化");
}
function initial(host: DreamCaveHost): number {
  const items = inventory(host);
  if (entry(host.quests(),4) !== "已完成") throw new Error("请先完成成人礼");
  const starts = [0,1,2].filter(round => phase(host, round, false));
  if (starts.length !== 1) throw new Error("任务进度或已持道具不明确，暂不能自动执行");
  const round = starts[0];
  if (items.length + rewards.length - round > 45) throw new Error(`请先腾出 ${rewards.length - round} 个背包空位`);
  return round;
}
function phase(host: DreamCaveHost, completed: number, carrying: boolean): boolean {
  const progress = entry(host.quests(),19);
  return entry(host.quests(),4) === "已完成" &&
    progress === (completed === 3 ? "已完成" : completed || carrying ? "进行中" : undefined) &&
    count(host,light) === (carrying ? 1 : 0) &&
    rewards.every((id, index) => count(host,id) === (index < completed ? 1 : 0)) &&
    (carrying || completed === 3 || entry(host.available(),32 + completed) === "可接");
}

/** All three deliveries, confirmed by server-side progress and native rewards. */
export async function runDreamCave(host: DreamCaveHost, signal: AbortSignal): Promise<readonly InvItem[]> {
  signal.throwIfAborted(); const firstRound = initial(host);
  for (let round = firstRound; round < rewards.length; round++) {
    if (!phase(host, round, false)) throw new Error("任务进度或奖励道具已变化");
    host.notice(`第 ${round + 1} 次前往奇努伊村领取先见之光…`);
    const position = host.view();
    // The exit lands on (97,120), beside a time-dependent NPC at (98,120).
    // The static server planner ignores TimeMan actors; use two clear tiles so
    // its next shortest path does not cross that NPC when it is visible.
    if (position && (position.floor === 41 || position.floor === 400 && position.x === 97 && (position.y === 120 || position.y === 121))) {
      for (const point of [{floor:400,x:97,y:121},{floor:400,x:98,y:121}]) {
        await host.goto(point); signal.throwIfAborted();
        if (!phase(host, round, false)) throw new Error("途中任务进度或奖励道具已变化");
      }
    }
    const start = await host.goto(elder); signal.throwIfAborted();
    if (!phase(host, round, false)) throw new Error("途中任务进度或奖励道具已变化");
    await program(start, 'dir(73,54)\nwaitdlg("我在等可以帮我把这个")\nbutton("NEXT")\nwaitdlg("能帮我把这个")\nbutton("YES")\nwaitdlg("你答应了吗")\nbutton("NEXT")\nwaitdlg("梦幻的洞窟只有早上或是晚上")\nbutton("OK")', signal);
    await confirm(host, () => phase(host, round, true), signal);
    host.notice("穿过梦幻洞窟，挑战卡卡金宝…");
    const entrance = await host.goto(guard); signal.throwIfAborted();
    if (!phase(host, round, true)) throw new Error("途中任务状态或道具已变化");
    await host.fight(entrance, battle, () => program(entrance, 'dir(33,41)\nwaitdlg("打倒它并向前进吗")\nbutton("YES")', signal), signal);
    signal.throwIfAborted();
    if (!phase(host, round, true)) throw new Error("战斗后任务状态或道具已变化");
    host.notice("前往仙人交付先见之光…");
    const finish = await host.goto(sage); signal.throwIfAborted();
    if (!phase(host, round, true)) throw new Error("途中任务状态或道具已变化");
    await program(finish, 'dir(34,25)\nwaitdlg("拿“先见之光”来给我吗")\nbutton("NEXT")\nwaitdlg("竟然能够来到这里")\nbutton("YES")\nwaitdlg("那么请收下吧")\nbutton("OK")', signal);
    await confirm(host, () => phase(host, round + 1, false), signal);
  }
  const items = inventory(host);
  return rewards.map(id => {
    const result = items.find(item => item.id === id);
    if (!result) throw new Error("服务器尚未确认奖励");
    return result;
  });
}
