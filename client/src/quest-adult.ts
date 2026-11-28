import { EQUIP_SLOTS } from "./items.ts";
import type { InvItem, QuestEntry } from "./proto.gen.ts";

export interface AdultQuestState {
  floor: number;
  level: number;
  items: readonly Pick<InvItem, "id" | "slot">[];
  quests: readonly Pick<QuestEntry, "id" | "state">[];
}

const event = 4, jade = 2417, helmet = 2418;
const gateFloor = 10202, ceremonyFloor = 10204;
const bagSlots = 45, jadeRequired = 15;

// 本服 10204 的通行图，每段的周围都可由原生 MapReq 加载。两端各站在 NPC 旁边。
const aisle = [
  [14, 7], [19, 13], [34, 16], [50, 13], [66, 13], [82, 18], [98, 26],
  [114, 25], [130, 22], [146, 36], [162, 25], [178, 32], [187, 25], [188, 14],
] as const;

export function adultQuestComplete(state: AdultQuestState | null): boolean {
  return !!state && state.quests.some(q => q.id === event && q.state === "已完成")
    && state.items.some(item => item.id === helmet)
    && !state.items.some(item => item.id === jade);
}

export function adultQuestScript(state: AdultQuestState, x: number, y: number): string {
  const quest = state.quests.find(q => q.id === event);
  if (quest?.state === "已完成") throw new Error("该角色已完成成人仪式");
  if (state.level < 30) throw new Error("成人仪式需要达到 30 级");
  if (state.floor !== gateFloor && state.floor !== ceremonyFloor) {
    throw new Error("请先到柯奥村海底通路地下二楼的仪的值班者附近");
  }
  const bag = state.items.filter(item => item.slot >= EQUIP_SLOTS);
  const carried = bag.filter(item => item.id === jade).length;
  if (carried && carried !== jadeRequired) throw new Error("背包里的仪玉数量有误，交付需要 15 枚仪玉");
  if (!carried && bagSlots - bag.length < jadeRequired) throw new Error("请先腾出 15 个背包空位领取仪玉");

  const steps = [`waitmap(${state.floor})`];
  if (state.floor === gateFloor) {
    steps.push("findpath(30,13)", "dir(31,13)", 'waitdlg("程度已达到30")', 'button("YES")', "waitmap(10204)");
    x = 2; y = 6;
  }
  let nearest = 0;
  for (let i = 1; i < aisle.length; i++) {
    if (Math.hypot(aisle[i][0] - x, aisle[i][1] - y) < Math.hypot(aisle[nearest][0] - x, aisle[nearest][1] - y)) nearest = i;
  }
  const walk = (points: readonly (readonly [number, number])[]) => {
    for (const [px, py] of points) steps.push(`findpath(${px},${py})`);
  };
  if (!carried) {
    if (!quest) {
      walk(aisle.slice(0, nearest + 1).reverse());
      steps.push("dir(14,6)", 'waitdlg("仪式的审判官")', 'button("YES")', 'waitdlg("仪之玉")', 'button("OK")');
      nearest = 0;
    }
    walk(aisle.slice(nearest));
    steps.push("dir(188,13)", 'waitdlg("举行仪式")', 'button("YES")', 'waitdlg("个仪玉")', 'button("OK")');
    nearest = aisle.length - 1;
  }
  walk(aisle.slice(0, nearest + 1).reverse());
  steps.push("dir(14,6)", 'waitdlg("做见证")', 'button("YES")', 'waitdlg("顶天立地的成人")', 'button("OK")');
  return steps.join("\n");
}
