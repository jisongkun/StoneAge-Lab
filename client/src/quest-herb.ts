import { EQUIP_SLOTS } from "./items.ts";
import type { InvItem, QuestEntry } from "./proto.gen.ts";

export interface HerbQuestState {
  floor: number;
  level: number;
  items: readonly Pick<InvItem, "id" | "slot">[];
  quests: readonly Pick<QuestEntry, "id" | "state">[];
}

export const herbQuest = { id: 1, reward: 2427, startFloor: 3110, startX: 15, startY: 15 } as const;
const herb = 2401;
// Server map path sampled every twelve steps; entries with a third value are
// portal tiles and require the corresponding EnterFloor before continuing.
const outbound = [
  [15,21,3100], [39,60], [36,72], [32,78,200], [421,98], [419,110], [431,122],
  [441,134], [448,146], [448,158], [452,162,20101], [23,62], [19,50], [16,38],
  [28,29], [25,17], [16,7], [13,4,20102], [12,42], [15,30], [18,18],
  [20,8,20103], [21,7], [23,19], [25,31], [15,33], [14,32,20104],
  [25,18], [23,19,20105], [18,27], [16,21],
] as const;
const homeward = [
  [22,33], [25,33,20104], [28,23], [32,23,20103], [21,36], [23,25], [27,13],
  [20,7,20102], [16,12], [18,24], [12,36], [14,48], [12,49,20101], [22,11],
  [26,23], [22,32], [16,44], [20,56], [28,68], [29,69,200], [447,152],
  [446,140], [436,128], [425,116], [418,104], [427,92,3100], [36,66],
  [44,55,3110], [15,15],
] as const;

export function herbQuestComplete(state: HerbQuestState | null): boolean {
  return !!state && state.quests.some(q => q.id === herbQuest.id && q.state === "已完成")
    && state.items.some(item => item.id === herbQuest.reward) && !state.items.some(item => item.id === herb);
}

export function herbQuestScript(state: HerbQuestState): string {
  if (state.floor !== herbQuest.startFloor) throw new Error("请先到塔姆塔姆村小姑娘附近");
  if (state.level < 1) throw new Error("角色等级无效");
  // The summit doctor has higher-priority dialogues for these medicine items.
  if (state.quests.some(q => q.id === herbQuest.id && q.state !== "可接")
      || state.items.some(item => [herb, herbQuest.reward, 1982, 1983, 1984].includes(item.id))) {
    throw new Error("角色已有任务进度或冲突道具，暂不能自动执行");
  }
  if (state.items.filter(item => item.slot >= EQUIP_SLOTS).length >= 45) throw new Error("请先腾出一个背包空位");
  const walk = (points: readonly (readonly number[])[]) => points.flatMap(([x, y, floor]) => [
    `findpath(${x},${y})`, ...(floor ? [`waitmap(${floor})`] : []),
  ]);
  return [
    "waitmap(3110)",
    "dir(16,15)", 'waitdlg("不好意思")', 'button("YES")',
    'waitdlg("这种药草只有")', 'button("OK")',
    ...walk(outbound),
    "dir(16,20)", 'waitdlg("居然会有人来到这里")', 'button("NEXT")',
    'waitdlg("来和我拿草药")', 'button("YES")',
    'waitdlg("原来如此")', 'button("NEXT")',
    'waitdlg("药交给你")', 'button("NEXT")',
    'waitdlg("心脏病")', 'button("NEXT")',
    'waitdlg("医生的职责")', 'button("OK")',
    ...walk(homeward),
    "dir(16,15)", 'waitdlg("这个草药")', 'button("YES")',
    'waitdlg("护身符")', 'button("OK")',
  ].join("\n");
}
