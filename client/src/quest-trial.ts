import type { RoutePoint, S2CQuestRouteResult } from "./proto.gen.ts";
import { retryQuestRouteAfterBattle, runQuestRoute, runQuestSteps, type QuestPort, type QuestResume } from "./quest-runner.ts";
import type { QuestStep } from "./quest-script.ts";

export interface QuestTrial {
  id: `trial-${string}`;
  title: string;
  sourcePaths: readonly string[];
  group: "stw" | "assa";
  start: RoutePoint | null;
  floor: number | null;
  nearpos?: { index: number; checkpoints: readonly (RoutePoint & {index:number})[]; afterFeather?: {index:number; firstWalk:number; floor:number}; afterDelay?: true };
  steps: readonly QuestStep[];
  lines: readonly number[];
}

export async function runQuestTrial(
  trial: QuestTrial, port: QuestPort, signal: AbortSignal, plan: () => Promise<S2CQuestRouteResult>,
  notice?: (text: string) => void, requestResume?: QuestResume,
) {
  const spec = trial.nearpos;
  const afterFeather = spec?.afterFeather;
  if (afterFeather) {
    const {index,firstWalk,floor} = afterFeather;
    const waitmap = trial.steps[index + 1];
    const item = trial.steps[index - 1];
    if (!Number.isInteger(trial.nearpos!.index) || !Number.isInteger(index) || index <= trial.nearpos!.index || trial.steps[trial.nearpos!.index]?.kind !== "assaNearPos" ||
        trial.steps[index]?.kind !== "assaNearPos" || firstWalk !== index + 3 || trial.steps[firstWalk]?.kind !== "walk" ||
        waitmap?.kind !== "waitmap" || waitmap.floor !== floor || !Number.isSafeInteger(floor) || floor < 1 || floor > 65535 ||
        (waitmap.onTimeout !== undefined && waitmap.onTimeout !== index) ||
        item?.kind !== "assaUseItem" || item.text !== "达那村" ||
        trial.steps.slice(trial.nearpos!.index + 1, index - 1).some(step => !["label", "delay", "assaPrint"].includes(step.kind)) ||
        trial.steps[index + 2]?.kind !== "delay" || !trial.nearpos!.checkpoints.length ||
        !trial.nearpos!.checkpoints.some(checkpoint => checkpoint.floor === floor) ||
        trial.nearpos!.checkpoints.some(checkpoint => {
          const step = trial.steps[checkpoint.index];
          return !Number.isInteger(checkpoint.index) || checkpoint.index < firstWalk || step?.kind !== "walk" ||
            step.x !== checkpoint.x || step.y !== checkpoint.y || !Number.isSafeInteger(checkpoint.floor) || checkpoint.floor < 1 || checkpoint.floor > 65535;
        })) {
      throw new Error("nearpos 两阶段检查点无效");
    }
  }
  if (spec?.afterDelay && (afterFeather || !Number.isInteger(spec.index) || trial.steps[spec.index]?.kind !== "assaNearPos" ||
      trial.steps[spec.index + 1]?.kind !== "delay" || trial.steps[spec.index + 2]?.kind !== "walk" ||
      spec.checkpoints.some(checkpoint => checkpoint.index < spec.index + 2))) {
    throw new Error("nearpos 起步等待无效");
  }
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

  const resolveNearpos = spec ? async (_signal: AbortSignal, phase?: "afterPrelude") => {
    const current = port.view();
    if (!current) throw new Error("角色已离开游戏");
    if (!Number.isInteger(spec.index) || trial.steps[spec.index]?.kind !== "assaNearPos" || !spec.checkpoints.length) throw new Error("nearpos 检查点无效");
    if (phase === "afterPrelude" && afterFeather && current.floor !== afterFeather.floor) throw new Error("nearpos 等待后地图已变化");
    if (afterFeather && !spec.checkpoints.some(checkpoint => checkpoint.floor === current.floor)) return null;
    let selected = -1;
    await retryQuestRouteAfterBattle(async () => {
      notice?.("正在规划本地图的路线检查点…");
      const route = await plan();
      if (!route.ok) throw new Error(route.message || "当前地图没有可达的路线检查点");
      const checkpoint = spec.checkpoints[route.candidate];
      const endpoint = route.segments?.at(-1)?.to ?? route.origin;
      const step = checkpoint && trial.steps[checkpoint.index];
      const now = port.view();
      if (!checkpoint || !now || !Number.isInteger(checkpoint.index) || checkpoint.index <= spec.index || step?.kind !== "walk" ||
          (phase === "afterPrelude" && afterFeather && now.floor !== afterFeather.floor) ||
          checkpoint.floor !== now.floor || checkpoint.x !== step.x || checkpoint.y !== step.y ||
          endpoint.floor !== checkpoint.floor || endpoint.x !== checkpoint.x || endpoint.y !== checkpoint.y ||
          route.segments?.some(segment => segment.kind !== "walk" || segment.from.floor !== checkpoint.floor || segment.to.floor !== checkpoint.floor)) {
        throw new Error("服务端返回的路线检查点无效");
      }
      // The outer runner owns and cleans up staged settings. Its route subtask
      // must not release them when it reaches the selected checkpoint.
      await runQuestRoute(route.segments ?? [], route.origin, {...port,stop() {}}, signal);
      selected = checkpoint.index;
    }, port, signal, () => notice?.("战斗中，结束后继续前往路线检查点…"));
    return selected;
  } : undefined;
  await runQuestSteps(trial.steps, port, signal, (index) => {
    notice?.(`原脚本第 ${trial.lines[index]} 行 · 第 ${index+1} / ${trial.steps.length} 步`);
  }, trial.lines, requestResume, resolveNearpos, afterFeather ?? (spec?.afterDelay ? {index:spec.index, firstWalk:spec.index + 2} : undefined));
  const arrived = port.view();
  if (!arrived) throw new Error("角色已离开游戏");
  return arrived;
}
