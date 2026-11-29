import type { RoutePoint, S2CQuestRouteResult } from "./proto.gen.ts";
import { retryQuestRouteAfterBattle, runQuestRoute, runQuestSteps, type QuestPort } from "./quest-runner.ts";
import type { QuestStep } from "./quest-script.ts";

export interface QuestTrial {
  id: `trial-${string}`;
  title: string;
  sourcePaths: readonly string[];
  group: "stw" | "assa";
  start: RoutePoint | null;
  floor: number | null;
  steps: readonly QuestStep[];
  lines: readonly number[];
}

export async function runQuestTrial(
  trial: QuestTrial, port: QuestPort, signal: AbortSignal, plan: () => Promise<S2CQuestRouteResult>,
  notice?: (text: string) => void, requestResume?: (signal: AbortSignal) => Promise<void>,
) {
  const start = trial.start;
  if (start) {
    await retryQuestRouteAfterBattle(async () => {
      notice?.("正在规划前往脚本入口…");
      const route = await plan();
      if (!route.ok) {
        if (port.view()?.floor === start.floor) return;
        throw new Error(route.message || `无法前往脚本入口，请先到地图 ${start.floor}`);
      }
      const segments = route.segments ?? [];
      const endpoint = segments.at(-1)?.to ?? route.origin;
      if (endpoint.floor !== start.floor || endpoint.x !== start.x || endpoint.y !== start.y) {
        throw new Error("服务端返回的入口与脚本不符");
      }
      notice?.("正在前往脚本入口…");
      await runQuestRoute(segments, route.origin, port, signal);
    }, port, signal, () => notice?.("战斗中，结束后继续前往脚本入口…"));
  } else if (trial.floor !== null && port.view()?.floor !== trial.floor) {
    throw new Error(`请先到地图 ${trial.floor} 再启动脚本`);
  }

  await runQuestSteps(trial.steps, port, signal, (index) => {
    notice?.(`原脚本第 ${trial.lines[index]} 行 · 第 ${index+1} / ${trial.steps.length} 步`);
  }, trial.lines, requestResume);
  const arrived = port.view();
  if (!arrived) throw new Error("角色已离开游戏");
  return arrived;
}
