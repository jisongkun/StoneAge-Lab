import { EQUIP_SLOTS } from './items.ts';
import type { InvItem, QuestEntry, RoutePoint } from './proto.gen.ts';
import { runQuestSteps, type QuestPort, type QuestView } from './quest-runner.ts';
import type { GatheringSpot, NativeQuestHost } from './quest-farm.ts';
import { parseQuestProgram } from './quest-script.ts';

export type FireFestivalHost = NativeQuestHost & {
  gather(spot: GatheringSpot, port: QuestPort, inspect: (view: QuestView) => boolean, signal: AbortSignal): Promise<void>;
};

const torch = 20173;
const extinguished = 20174;
const reward = 20175;
const drops = [20202, 20201, 20203, 20204] as const;
const spots: readonly GatheringSpot[] = [
  {tiles:[{floor:60338,x:8,y:43},{floor:60338,x:9,y:43}], enemies:[{name:'火山拉斯基',sprite:100853}], label:'火山拉斯基'},
  {tiles:[{floor:60339,x:22,y:6},{floor:60339,x:21,y:6}], enemies:[{name:'火山瑞德宝',sprite:100865}], label:'火山瑞德宝'},
  {tiles:[{floor:60340,x:44,y:27},{floor:60340,x:45,y:27}], enemies:[{name:'火山耶普鲁',sprite:100869}], label:'火山耶普鲁'},
  {tiles:[{floor:60341,x:27,y:3},{floor:60341,x:27,y:4}], enemies:[{name:'火山贝洛波波',sprite:100837}], label:'火山贝洛波波'},
];

function entry(entries: readonly Pick<QuestEntry, 'id' | 'state'>[], id: number): string | undefined {
  const found = entries.filter(q => q.id === id);
  if (found.length > 1) throw new Error('任务日志状态不明确');
  return found[0]?.state;
}

function inventory(view: QuestView | null): InvItem[] {
  const inv = view?.inventory;
  if (!view || view.moving || view.fighting || view.dialog || view.shop) throw new Error('请等待角色停下并关闭窗口');
  if (!inv || !Array.isArray(inv.items ?? [])) throw new Error('背包数据不可用');
  const items = inv.items ?? [];
  const slots = items.map(i => i.slot ?? 0);
  if (slots.some(s => !Number.isInteger(s) || s < 0 || s >= EQUIP_SLOTS + 45) || new Set(slots).size !== slots.length ||
      items.some(i => !Number.isSafeInteger(i.id) || i.id <= 0 || !Number.isSafeInteger(i.pile) || i.pile < 1)) {
    throw new Error('背包数据无效');
  }
  if (items.some(i => [torch, extinguished, reward, ...drops].includes(i.id) && ((i.slot ?? 0) < EQUIP_SLOTS || i.pile !== 1))) {
    throw new Error('任务道具必须单独放在背包中');
  }
  return items.filter(i => (i.slot ?? 0) >= EQUIP_SLOTS);
}

function state(host: FireFestivalHost, view: QuestView | null = host.view()) {
  const level = host.level();
  const quests = host.quests();
  const items = inventory(view);
  if (level === null || !Number.isSafeInteger(level) || level < 91 || [4, 32].some(id => entry(quests, id) !== '已完成')) {
    throw new Error('需要 91 级并完成成人礼和金飞');
  }
  const count = (id: number) => items.filter(i => i.id === id).length;
  return {items, progress: entry(quests, 40), torch: count(torch), extinguished: count(extinguished), reward: count(reward), meats: drops.map(count)};
}

async function program(port: QuestPort, source: string, signal: AbortSignal): Promise<void> {
  const {steps, lines} = parseQuestProgram(source);
  await runQuestSteps(steps, port, signal, undefined, lines);
}

async function confirm(host: FireFestivalHost, predicate: () => boolean, signal: AbortSignal): Promise<void> {
  const ok = await host.verify(() => {
    try { return predicate(); }
    catch { return false; }
  });
  signal.throwIfAborted();
  if (!ok) throw new Error('服务器尚未确认任务进度和道具变化');
}

function check(host: FireFestivalHost, minMeats: readonly number[], requireTorch: boolean, view: QuestView | null = host.view()) {
  const s = state(host, view);
  if (s.progress !== '进行中' || s.reward || s.meats.some((n, i) => n < minMeats[i]) ||
      (requireTorch && (s.torch !== 1 || s.extinguished !== 0))) {
    throw new Error('任务进度或道具已变化，火把可能已经熄灭');
  }
  return s;
}

function requireGatheringRoom(s: ReturnType<typeof state>): void {
  if (s.items.length + s.meats.filter(n => !n).length > 45) {
    throw new Error('请腾出背包空位后继续收集祭品');
  }
}

const outbound: readonly RoutePoint[] = [
  {floor:7300,x:13,y:73},{floor:706,x:192,y:152},{floor:706,x:11,y:368},
  {floor:707,x:390,y:367},{floor:707,x:385,y:156},{floor:60314,x:34,y:6},
  {floor:60314,x:35,y:53},{floor:7301,x:48,y:28},{floor:7302,x:22,y:22},
];
async function toPriest(host: FireFestivalHost, signal: AbortSignal): Promise<QuestPort> {
  const start = state(host);
  const floor = host.view()?.floor;
  const firstWaypoint = outbound.findIndex(point => point.floor === floor);
  const index = floor === 7303 ? 0 : firstWaypoint >= 0 ? firstWaypoint : outbound.length - 1;
  let port: QuestPort | undefined;
  for (const point of outbound.slice(index)) {
    port = await host.goto(point);
    signal.throwIfAborted();
    const now = check(host, start.meats, false);
    if (now.torch !== start.torch || now.extinguished !== start.extinguished) throw new Error('途中火把状态已变化');
  }
  return port!;
}

/** Native event 110: collect the four drops and verify the server reward. */
export async function runFireFestival(host: FireFestivalHost, signal: AbortSignal): Promise<InvItem> {
  signal.throwIfAborted();
  let s = state(host);
  if (s.reward || s.torch > 1 || s.extinguished > 1 || (s.torch && s.extinguished) ||
      (s.progress !== undefined && s.progress !== '进行中')) throw new Error('任务进度或已持道具不明确');
  const hasMeat = s.meats.some(Boolean);
  const allMeat = s.meats.every(Boolean);
  if (s.progress === undefined && (s.torch || s.extinguished || hasMeat || entry(host.available(), 110) !== '可接')) {
    throw new Error('火神祭任务尚不可接或已有冲突道具');
  }
  if (s.progress === '进行中' && !allMeat && !s.torch && hasMeat) throw new Error('火把不可用，已有祭品不能自动换发');
  const needed = s.meats.filter(n => !n).length + (!s.torch && !s.extinguished && !allMeat ? 1 : 0);
  if (s.items.length + needed > 45) throw new Error('请先腾出足够的背包空位');
  if (s.progress === undefined) {
    host.notice('前往德夫接受火神祭任务…');
    const port = await host.goto({floor:7303,x:12,y:10});
    signal.throwIfAborted();
    s = state(host);
    if (s.progress !== undefined || s.torch || s.extinguished || s.reward || s.meats.some(Boolean) || entry(host.available(), 110) !== '可接') {
      throw new Error('任务进度或道具已变化');
    }
    await program(port,
      'dir(13,10)\nwaitdlg("一年一度的火灵祭")\nbutton("NEXT")\nwaitdlg("糟糕的是")\nbutton("YES")\nwaitdlg("太好了")\nbutton("OK")',
      signal);
    await confirm(host, () => {
      const v = state(host);
      return v.progress === '进行中' && !v.torch && !v.extinguished && !v.reward && !v.meats.some(Boolean);
    }, signal);
  }
  s = check(host, [0, 0, 0, 0], false);
  if (!s.torch && !s.meats.every(Boolean)) {
    if (s.meats.some(Boolean)) throw new Error('已有祭品时不能自动换发火把');
    host.notice('前往拉法特领取圣火火把…');
    const port = await toPriest(host, signal);
    s = check(host, [0, 0, 0, 0], false);
    if (s.torch || s.extinguished > 1 || s.meats.some(Boolean)) throw new Error('已有祭品时不能自动换发火把');
    const dialogue = s.extinguished
      ? 'dir(22,21)\nwaitdlg("火把熄灭了呀")\nbutton("YES")\nwaitdlg("把熄灭的火把交给我吧")\nbutton("OK")'
      : 'dir(22,21)\nwaitdlg("德夫那家伙真是不小心")\nbutton("NEXT")\nwaitdlg("那四种生物分别是")\nbutton("NEXT")\nwaitdlg("这四种生物喜欢我们的圣火")\nbutton("YES")\nwaitdlg("要注意的是火把最多只能燃烧一个小时")\nbutton("OK")';
    await program(port, dialogue, signal);
    await confirm(host, () => {
      const v = state(host);
      return v.progress === '进行中' && v.torch === 1 && !v.extinguished && !v.reward && !v.meats.some(Boolean);
    }, signal);
  }
  for (const [i, spot] of spots.entries()) {
    s = check(host, [0, 0, 0, 0], false);
    if (s.meats[i]) continue;
    if (s.torch !== 1 || s.extinguished) throw new Error('火把已经熄灭，请保留已有祭品');
    const before = s.meats;
    host.notice(`前往${spot.label}收集祭品…`);
    const port = await host.goto(spot.tiles[0]);
    signal.throwIfAborted();
    await host.gather(spot, port, view => {
      const current = check(host, before, true, view);
      requireGatheringRoom(current);
      return current.meats[i] > 0;
    }, signal);
    signal.throwIfAborted();
    s = check(host, before, true);
    if (!s.meats[i]) throw new Error('服务器尚未确认祭品掉落');
  }
  host.notice('返回德夫交付祭品…');
  const port = await host.goto({floor:7303,x:12,y:10});
  signal.throwIfAborted();
  check(host, [1, 1, 1, 1], false);
  await program(port, 'dir(13,10)\nwaitdlg("真是太感谢你了")\nbutton("YES")\nwaitdlg("根据我们村里的传统")\nbutton("OK")', signal);
  await confirm(host, () => {
    const v = state(host);
    return v.progress === '已完成' && v.reward === 1 && !v.torch && !v.extinguished && !v.meats.some(Boolean);
  }, signal);
  return state(host).items.find(i => i.id === reward)!;
}
