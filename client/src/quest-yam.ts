import { EQUIP_SLOTS } from "./items.ts";
import type { InvItem, QuestEntry } from "./proto.gen.ts";

export interface YamQuestState {
  floor: number;
  level: number;
  items: readonly Pick<InvItem, "id" | "slot">[];
  quests: readonly Pick<QuestEntry, "id" | "state">[];
}

export const yamQuest = { id: 5, reward: 2448, startFloor: 1400, startX: 70, startY: 90 } as const;
const axe = 2416, letter = 2423;

// From the server's walkability and warp map, sampled at most 15 native steps apart.
// A third value is the floor expected after walking onto that portal.
const outbound = [
  [63,105], [72,116,100], [262,173], [277,173], [292,175], [307,166], [322,154],
  [337,141], [352,126], [367,111], [382,97], [397,97], [412,109], [427,114],
  [442,129], [457,134], [472,131], [487,130], [502,135], [517,142], [532,135],
  [547,133], [562,138], [577,153], [592,168], [607,183], [622,190,1300], [20,45], [18,43],
] as const;
const homeward = [
  [25,58], [23,60,100], [609,202], [594,217], [579,232], [564,247], [549,262],
  [534,277], [519,292], [504,305], [489,293], [474,292], [459,289], [444,296],
  [429,307], [414,299], [399,284], [384,269], [369,254], [354,252], [339,246],
  [324,232], [309,217], [294,203], [279,188], [264,174], [258,170,1400], [65,107], [70,92], [70,90],
] as const;

export function yamQuestComplete(state: YamQuestState | null): boolean {
  if (!state) return false;
  const done = (id: number) => state.quests.some(q => q.id === id && q.state === "已完成");
  return done(3) && done(yamQuest.id)
    && state.items.some(item => item.id === yamQuest.reward)
    && !state.items.some(item => item.id === axe || item.id === letter);
}

export function yamQuestScript(state: YamQuestState): string {
  if (state.floor !== yamQuest.startFloor) throw new Error("请先到卡坦村亚姆亚姆附近");
  if (state.level < 1) throw new Error("角色等级无效");
  const relevant = state.quests.filter(q => q.id === 3 || q.id === 5);
  const questItems = state.items.filter(item => [axe, letter, yamQuest.reward].includes(item.id));
  const has = (id: number) => state.items.filter(item => item.id === id && item.slot >= EQUIP_SLOTS).length;
  const only = (id: number, value: string) => relevant.filter(q => q.id === id && q.state === value).length === 1;
  const fresh = relevant.every(q => q.state === "可接") && !state.items.some(item => [axe, letter, yamQuest.reward].includes(item.id));
  const carryingAxe = relevant.length === 1 && only(3, "进行中") && has(axe) === 1 && questItems.length === 1;
  const carryingLetter = relevant.length === 2 && only(3, "已完成") && only(5, "进行中") && has(letter) === 1 && questItems.length === 1;
  if (!fresh && !carryingAxe && !carryingLetter) {
    throw new Error("角色已有任务进度或相关道具，暂不能自动执行");
  }
  if (fresh && state.items.filter(item => item.slot >= EQUIP_SLOTS).length >= 45) throw new Error("请先腾出一个背包空位");
  const walk = (points: readonly (readonly number[])[]) => points.flatMap(([x, y, floor]) => [
    `findpath(${x},${y})`, ...(floor ? [`waitmap(${floor})`] : []),
  ]);
  return [
    "waitmap(1400)",
    ...(fresh ? ["dir(69,89)", 'waitdlg("你能不能听听我的请求")', 'button("YES")',
      'waitdlg("这把我所做的")', 'button("OK")'] : []),
    ...(!carryingLetter ? [...walk(outbound),
      "dir(18,42)", 'waitdlg("叔叔说要把这把斧头交给我")', 'button("YES")',
      'waitdlg("谢谢你特地大老远送来给我")', 'button("OK")',
      "dir(18,42)", 'waitdlg("关于之前收到的斧头")', 'button("YES")',
      'waitdlg("谢谢你")', 'button("OK")', ...walk(homeward)] : []),
    "dir(69,89)", 'waitdlg("你是不是有帮我带来我孙子的来信")', 'button("YES")',
    'waitdlg("真是谢谢你了")', 'button("OK")',
  ].join("\n");
}
