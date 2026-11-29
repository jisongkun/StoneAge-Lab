import { EQUIP_SLOTS } from "./items.ts";
import type { InvItem, RoutePoint } from "./proto.gen.ts";
import type { NativeQuestHost } from "./quest-farm.ts";
import { runQuestSteps, type QuestPort } from "./quest-runner.ts";
import { parseQuestProgram } from "./quest-script.ts";

const flower = 2486, ornament = 2487, letter = 2488, flute = 2489;
const randomRewards = [2490, 2491, 2492, 2493, 2494];
const tracked = [flower, ornament, letter, flute, ...randomRewards];
const expectedItems: readonly (readonly number[])[] = [
  [], [flower], [], [ornament], [ornament], [], randomRewards,
  [letter, ...randomRewards], [flute, ...randomRewards],
];
const expectedQuestStates = [undefined, undefined, "进行中", "进行中", undefined, "进行中", "已完成", "已完成", "已完成"];

function bag(host: NativeQuestHost): InvItem[] {
  const view = host.view(), inventory = view?.inventory;
  if (!view || view.moving || view.fighting || view.dialog || view.shop || !inventory || !Array.isArray(inventory.items ?? [])) {
    throw new Error("请等待角色停下、背包就绪并关闭窗口");
  }
  const items = inventory.items ?? [], slots = items.map(item => item.slot ?? 0);
  if (slots.some(slot => !Number.isInteger(slot) || slot < 0 || slot >= EQUIP_SLOTS + 45) ||
      new Set(slots).size !== slots.length ||
      items.some(item => !Number.isSafeInteger(item.id) || item.id < 1 || !Number.isSafeInteger(item.pile) || item.pile < 1)) {
    throw new Error("背包数据无效");
  }
  if (items.some(item => tracked.includes(item.id) && ((item.slot ?? 0) < EQUIP_SLOTS || item.pile !== 1))) {
    throw new Error("任务道具必须单独放在背包中");
  }
  return items.filter(item => (item.slot ?? 0) >= EQUIP_SLOTS);
}

function phase(host: NativeQuestHost, stage: number): boolean {
  const items = bag(host).filter(item => tracked.includes(item.id));
  const expected = expectedItems[stage];
  const rewards = items.filter(item => randomRewards.includes(item.id));
  const required = expected.filter(id => !randomRewards.includes(id));
  if (items.some(item => !expected.includes(item.id)) || new Set(items.map(item => item.id)).size !== items.length ||
      required.some(id => !items.some(item => item.id === id)) || rewards.length !== (stage >= 6 ? 1 : 0)) return false;

  const quests = host.quests().filter(quest => quest.id === 14);
  const state = expectedQuestStates[stage];
  if (quests.length !== (state ? 1 : 0) || quests[0]?.state !== state) return false;
  const available = host.available().filter(quest => quest.id === 20);
  if (stage <= 1) return available.length === 1 && available[0].state === (stage === 0 ? "未满足" : "可接");
  return available.length === 0;
}

async function confirm(host: NativeQuestHost, stage: number, signal: AbortSignal): Promise<void> {
  const ok = await host.verify(() => { try { return phase(host, stage); } catch { return false; } });
  signal.throwIfAborted();
  if (!ok) throw new Error("服务器尚未确认任务进度或道具变化");
}

async function go(host: NativeQuestHost, point: RoutePoint, stage: number, signal: AbortSignal): Promise<QuestPort> {
  if (!phase(host, stage)) throw new Error("途中任务状态或道具已变化");
  const port = await host.goto(point);
  signal.throwIfAborted();
  const view = host.view();
  if (!view || view.floor !== point.floor || view.x !== point.x || view.y !== point.y || !phase(host, stage)) {
    throw new Error("途中位置、任务状态或道具已变化");
  }
  return port;
}

async function program(port: QuestPort, source: string, signal: AbortSignal): Promise<void> {
  const {steps, lines} = parseQuestProgram(source);
  await runQuestSteps(steps, port, signal, undefined, lines);
}

async function talk(port: QuestPort, x: number, y: number, first: string, last: string, signal: AbortSignal): Promise<void> {
  await program(port, `dir(${x},${y})\nwaitdlg("${first}")\nbutton("YES")\nwaitdlg("${last}")\nbutton("OK")`, signal);
}

async function gate(host: NativeQuestHost, from: RoutePoint, direction: string, word: string, to: RoutePoint, stage: number, signal: AbortSignal): Promise<void> {
  const port = await go(host, from, stage, signal);
  await program(port, `W ${from.x},${from.y},${direction}\nsay ${word}\nwaitmap ${to.floor},10`, signal);
  const view = host.view();
  if (!view || view.floor !== to.floor || view.x !== to.x || view.y !== to.y || !phase(host, stage)) {
    throw new Error("服务器未确认暗号传送落点");
  }
}

/** Run the entire native John clan quest from an untouched character. */
export async function runJohn(host: NativeQuestHost, signal: AbortSignal): Promise<InvItem[]> {
  signal.throwIfAborted();
  if (!Number.isSafeInteger(host.level()) || host.level()! < 1 || !phase(host, 0)) throw new Error("任务已有进度或角色条件不满足，暂不能从头执行");
  if (bag(host).length > 42) throw new Error("请先腾出三个背包空位");

  host.notice("前往奇喀喀村领取花与发饰…");
  let port = await go(host, {floor:3400,x:58,y:66}, 0, signal);
  await talk(port, 59, 66, "我是吉德的朋友，我叫做凯伊", "谢谢你！吉德在１６年前", signal);
  await confirm(host, 1, signal);
  port = await go(host, {floor:3406,x:26,y:14}, 1, signal);
  await talk(port, 27, 14, "我女儿被带走已经有１６年了", "是吗？那就拜托你了", signal);
  await confirm(host, 2, signal);
  port = await go(host, {floor:3406,x:28,y:16}, 2, signal);
  await talk(port, 28, 17, "这个大概是我妹妹唯一记得的东西吧", "谢谢！这是我妈妈的遗物", signal);
  await confirm(host, 3, signal);

  host.notice("进入强恩洞窟，通过三道暗号…");
  await gate(host, {floor:20604,x:10,y:53}, "B", "红色月亮的光芒", {floor:20605,x:4,y:71}, 3, signal);
  await gate(host, {floor:20605,x:51,y:5}, "H", "蓝色山脉即力量", {floor:20606,x:64,y:3}, 3, signal);
  await gate(host, {floor:20606,x:9,y:22}, "D", "白色之风即速度", {floor:20607,x:7,y:5}, 3, signal);

  host.notice("挑战山贼三人组…");
  port = await go(host, {floor:20607,x:28,y:30}, 3, signal);
  await host.fight(port, {at:{floor:20607,x:29,y:30},enemy:{name:"玛琼拉",sprite:100230},arrival:{floor:20607,x:36,y:31}},
    () => program(port, 'dir(29,30)\nwaitdlg("我们就是有名的山贼三人组")\nbutton("YES")', signal), signal);
  signal.throwIfAborted();
  if (!phase(host, 3)) throw new Error("战斗后任务状态已变化");

  host.notice("见强恩与沙拉，交付发饰…");
  port = await go(host, {floor:20607,x:67,y:5}, 3, signal);
  await talk(port, 68, 5, "你是受了奇喀喀长老之子的所托", "在那个时候啊", signal);
  await confirm(host, 4, signal);
  port = await go(host, {floor:20608,x:8,y:3}, 4, signal);
  await talk(port, 9, 3, "咦？请问你找我有什么事吗", "事情我都知道了", signal);
  await confirm(host, 5, signal);
  port = await go(host, {floor:20607,x:67,y:5}, 5, signal);
  await talk(port, 68, 5, "是吗？沙拉这样讲吗", "不过你好不容易才来到这里", signal);
  await confirm(host, 6, signal);
  port = await go(host, {floor:20608,x:8,y:3}, 6, signal);
  await talk(port, 9, 3, "我想了很久，我还是觉得现在的父母比较重要", "那就拜托你了", signal);
  await confirm(host, 7, signal);

  host.notice("返回奇喀喀村交信…");
  port = await go(host, {floor:3406,x:26,y:14}, 7, signal);
  await talk(port, 27, 14, "这是我女儿寄给我的信", "请收下卡娜生前制作的", signal);
  await confirm(host, 8, signal);
  const items = bag(host), reward = items.find(item => randomRewards.includes(item.id)), result = items.find(item => item.id === flute);
  if (!reward || !result) throw new Error("服务器尚未确认奖励");
  return [reward, result];
}
