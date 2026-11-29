import type { BattleFighter, QuestEntry, RoutePoint } from "./proto.gen.ts";
import { retryQuestRouteAfterBattle, runQuestRoute, type QuestPort, type QuestView } from "./quest-runner.ts";

export type QuestBattleOutcome = { result: string; skipped: boolean };
export interface QuestFight {
  at: RoutePoint;
  enemy: { name: string; sprite: number };
  arrival?: RoutePoint;
}
export interface NativeQuestHost {
  view(): QuestView | null;
  level(): number | null;
  quests(): readonly Pick<QuestEntry, "id" | "state">[];
  available(): readonly Pick<QuestEntry, "id" | "state">[];
  goto(point: RoutePoint): Promise<QuestPort>;
  verify(predicate: () => boolean): Promise<boolean>;
  notice(message: string): void;
  fight(port: QuestPort, target: QuestFight, start: () => Promise<void>, signal: AbortSignal): Promise<void>;
}
export interface GatheringSpot {
  tiles: readonly [RoutePoint, RoutePoint];
  enemies: readonly { sprite: number; name: string }[];
  label: string;
}
export interface NativeGatheringQuestHost extends NativeQuestHost {
  gather(spot: GatheringSpot, port: QuestPort, inspect: (view: QuestView) => boolean, signal: AbortSignal): Promise<void>;
}

const sameTile = (a: RoutePoint, b: RoutePoint) => a.floor === b.floor && a.x === b.x && a.y === b.y;

export function questFightSettled(from: QuestView, current: QuestView, arrival: RoutePoint | undefined, result: string | undefined): boolean {
  if (result !== undefined && result !== "win") throw new Error("未打赢首领，任务已停止");
  const revision = from.floorRevision ?? 0;
  const warped = (current.floorRevision ?? 0) !== revision;
  if (current.corrected !== from.corrected || current.moving || (warped
      ? result !== "win" || !arrival || current.floorRevision !== revision + 1 || !sameTile(current, arrival)
      : !sameTile(current, from))) throw new Error("挑战期间角色状态已变化");
  return result === "win" && !current.fighting && (!arrival || warped);
}

export function shouldSkipGatheringEncounter(spot: GatheringSpot, floor: number, x: number, y: number,
  fighters: readonly Pick<BattleFighter, "slot" | "name" | "sprite">[]): boolean {
  return spot.tiles.some(tile => sameTile(tile, {floor, x, y})) && !fighters.some(fighter =>
    fighter.slot >= 10 && spot.enemies.some(enemy => fighter.sprite === enemy.sprite && fighter.name === enemy.name));
}

export function battleCanContinue(outcome: QuestBattleOutcome): boolean {
  return outcome.result === "win" || (outcome.skipped && outcome.result === "escape");
}

export async function gatherQuestItems(spot: GatheringSpot, port: QuestPort, lastBattle: () => QuestBattleOutcome | null,
  inspect: (view: QuestView) => boolean, signal: AbortSignal): Promise<void> {
  const read = () => {
    signal.throwIfAborted();
    const view = port.view();
    if (!view || !spot.tiles.some(tile => sameTile(tile, view))) throw new Error(`角色已离开${spot.label}地点`);
    return view;
  };
  let last = lastBattle(), stepsWithoutBattle = 0;
  const checkBattle = () => {
    const latest = lastBattle();
    if (latest !== last) {
      if (latest && !battleCanContinue(latest)) throw new Error(`${spot.label}战斗未获胜，已停止采集`);
      stepsWithoutBattle = 0;
      last = latest;
    }
  };
  while (true) {
    const view = read();
    checkBattle();
    if (inspect(view)) return;
    if (++stepsWithoutBattle > 600) throw new Error(`${spot.label}地点长时间未遇敌，请检查驱魔效果或遇敌设置`);
    const from = sameTile(view, spot.tiles[0]) ? spot.tiles[0] : spot.tiles[1];
    const to = from === spot.tiles[0] ? spot.tiles[1] : spot.tiles[0];
    await retryQuestRouteAfterBattle(async () => {
      const current = read();
      checkBattle();
      if (sameTile(current, to)) return;
      await runQuestRoute([{ kind: "walk", from, enter: to, to }], from, port, signal);
    }, port, signal);
  }
}
