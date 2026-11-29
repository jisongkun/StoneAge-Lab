import type { BattleFighter } from "./proto.gen.ts";
import { EQUIP_SLOTS } from "./items.ts";
import { lumberRequiredWood, lumberWoodCount } from "./quest-lumber.ts";
import { retryQuestRouteAfterBattle, runQuestRoute, type QuestPort } from "./quest-runner.ts";

const left = { floor: 200, x: 543, y: 398 };
const right = { ...left, x: 544 };

export interface LumberBattleOutcome { result: string; skipped: boolean }

function harvestingTile(floor: number, x: number, y: number): boolean {
  return floor === left.floor && y === left.y && (x === left.x || x === right.x);
}

export function shouldSkipLumberEncounter(floor: number, x: number, y: number,
  fighters: readonly Pick<BattleFighter, "slot" | "name" | "sprite">[]): boolean {
  return harvestingTile(floor, x, y) && !fighters.some(fighter => fighter.slot >= 10 && fighter.sprite === 100468 && fighter.name === "木");
}

export function lumberBattleCanContinue(outcome: LumberBattleOutcome): boolean {
  return outcome.result === "win" || (outcome.skipped && outcome.result === "escape");
}

export async function farmLumber(port: QuestPort, lastBattle: () => LumberBattleOutcome | null,
  notice: (message: string) => void, signal: AbortSignal): Promise<void> {
  const read = () => {
    signal.throwIfAborted();
    const view = port.view();
    if (!view?.inventory || !harvestingTile(view.floor, view.x, view.y)) {
      throw new Error("角色已离开伐木地点");
    }
    return view;
  };
  let last = lastBattle(), stepsWithoutBattle = 0;
  while (true) {
    const view = read();
    const latest = lastBattle();
    if (latest !== last) {
      if (latest && !lumberBattleCanContinue(latest)) throw new Error("伐木战斗未获胜，已停止采集");
      stepsWithoutBattle = 0;
      last = latest;
    }
    const wood = lumberWoodCount(view);
    if (wood >= lumberRequiredWood) return;
    const bagUsed = view.inventory!.items.filter(item => item.slot >= EQUIP_SLOTS).length;
    if (45 - bagUsed < lumberRequiredWood - wood) throw new Error("背包空位不足，请腾出空间后继续伐木");
    if (++stepsWithoutBattle > 600) throw new Error("伐木地点长时间未遇敌，请检查驱魔效果或遇敌设置");
    notice(`正在伐木，已取得 ${wood}/${lumberRequiredWood} 份木材…`);
    const from = view.x === left.x ? left : right;
    const to = from === left ? right : left;
    await retryQuestRouteAfterBattle(async () => {
      if (read().x === to.x) return;
      await runQuestRoute([{ kind: "walk", from, enter: to, to }], from, port, signal);
    }, port, signal);
  }
}
