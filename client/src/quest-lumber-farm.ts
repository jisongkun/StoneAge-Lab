import type { BattleFighter } from "./proto.gen.ts";
import { EQUIP_SLOTS } from "./items.ts";
import { lumberRequiredWood, lumberWoodCount } from "./quest-lumber.ts";
import { battleCanContinue, gatherQuestItems, shouldSkipGatheringEncounter, type GatheringSpot, type QuestBattleOutcome } from "./quest-farm.ts";
import type { QuestPort } from "./quest-runner.ts";

export type LumberBattleOutcome = QuestBattleOutcome;
export const lumberGatheringSpot: GatheringSpot = {
  tiles: [{ floor: 200, x: 543, y: 398 }, { floor: 200, x: 544, y: 398 }],
  enemies: [{ sprite: 100468, name: "木" }],
  label: "伐木",
};

export function shouldSkipLumberEncounter(floor: number, x: number, y: number,
  fighters: readonly Pick<BattleFighter, "slot" | "name" | "sprite">[]): boolean {
  return shouldSkipGatheringEncounter(lumberGatheringSpot, floor, x, y, fighters);
}

export const lumberBattleCanContinue = battleCanContinue;

export async function farmLumber(port: QuestPort, lastBattle: () => LumberBattleOutcome | null,
  notice: (message: string) => void, signal: AbortSignal): Promise<void> {
  await gatherQuestItems(lumberGatheringSpot, port, lastBattle, view => {
    if (!view.inventory) throw new Error("背包数据不可用");
    const wood = lumberWoodCount(view);
    if (wood >= lumberRequiredWood) return true;
    const bagUsed = view.inventory.items.filter(item => item.slot >= EQUIP_SLOTS).length;
    if (45 - bagUsed < lumberRequiredWood - wood) throw new Error("背包空位不足，请腾出空间后继续伐木");
    notice(`正在伐木，已取得 ${wood}/${lumberRequiredWood} 份木材…`);
    return false;
  }, signal);
}
