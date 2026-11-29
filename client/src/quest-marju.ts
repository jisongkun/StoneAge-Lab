import { EQUIP_SLOTS } from "./items.ts";
import type { InvItem, RoutePoint } from "./proto.gen.ts";
import type { NativeQuestHost } from "./quest-farm.ts";
import { runQuestSteps, type QuestPort } from "./quest-runner.ts";
import { parseQuestProgram } from "./quest-script.ts";
import { stwBattleGuard } from "./quest-stw-guard.ts";

const letter = 2687,
  stone = 2697,
  rewards = [2688, 2689, 2690];
const tracked = [letter, stone, ...rewards];
// Each leg was checked against the live data route planner. A single search
// from the entrance exceeds its exploration budget because it can exit the maze.
const maze: readonly RoutePoint[] = [
  { floor: 122, x: 29, y: 24 },
  { floor: 122, x: 61, y: 42 },
  { floor: 122, x: 120, y: 53 },
  { floor: 122, x: 167, y: 5 },
  { floor: 122, x: 233, y: 5 },
  { floor: 122, x: 271, y: 23 },
  { floor: 122, x: 289, y: 49 },
  { floor: 122, x: 289, y: 109 },
  { floor: 122, x: 282, y: 133 },
  { floor: 122, x: 284, y: 139 },
  { floor: 118, x: 231, y: 45 },
  { floor: 118, x: 213, y: 71 },
  { floor: 118, x: 183, y: 93 },
  { floor: 118, x: 183, y: 117 },
  { floor: 118, x: 141, y: 87 },
  { floor: 118, x: 129, y: 103 },
  { floor: 118, x: 117, y: 113 },
  { floor: 118, x: 102, y: 105 },
  { floor: 118, x: 74, y: 116 },
  { floor: 118, x: 34, y: 123 },
  { floor: 118, x: 48, y: 75 },
  { floor: 118, x: 87, y: 54 },
  { floor: 118, x: 69, y: 36 },
  { floor: 118, x: 54, y: 9 },
  { floor: 119, x: 143, y: 19 },
  { floor: 119, x: 167, y: 119 },
  { floor: 119, x: 77, y: 166 },
  { floor: 119, x: 108, y: 144 },
  { floor: 119, x: 56, y: 73 },
  { floor: 119, x: 126, y: 71 },
  { floor: 119, x: 67, y: 94 },
  { floor: 119, x: 91, y: 83 },
  { floor: 119, x: 97, y: 87 },
];

function bag(host: NativeQuestHost): InvItem[] {
  const view = host.view();
  if (
    !view ||
    view.moving ||
    view.fighting ||
    view.dialog ||
    view.shop ||
    !view.inventory ||
    !Array.isArray(view.inventory.items)
  )
    throw new Error("请等待角色停下、背包就绪并关闭窗口");
  const items = view.inventory.items,
    slots = items.map((i) => i.slot);
  if (
    slots.some((s) => !Number.isInteger(s) || s < 0 || s >= EQUIP_SLOTS + 45) ||
    new Set(slots).size !== slots.length ||
    items.some(
      (i) =>
        !Number.isSafeInteger(i.id) ||
        i.id < 1 ||
        !Number.isSafeInteger(i.pile) ||
        i.pile < 1,
    ) ||
    items.some(
      (i) => tracked.includes(i.id) && (i.slot < EQUIP_SLOTS || i.pile !== 1),
    )
  )
    throw new Error("背包或任务道具数据无效");
  return items.filter((i) => i.slot >= EQUIP_SLOTS);
}
function phase(host: NativeQuestHost, stage: number): boolean {
  const items = bag(host).filter((i) => tracked.includes(i.id));
  const expected =
    stage === 0
      ? []
      : stage === 1
        ? [letter]
        : stage === 2
          ? [stone]
          : [stone, ...rewards];
  if (
    items.some((i) => !expected.includes(i.id)) ||
    new Set(items.map((i) => i.id)).size !== items.length ||
    (stage === 0
      ? items.length !== 0
      : stage === 1
        ? items.length !== 1 || items[0].id !== letter
        : stage === 2
          ? items.length !== 1 || items[0].id !== stone
          : items.length !== 2 ||
            !items.some((i) => i.id === stone) ||
            items.filter((i) => rewards.includes(i.id)).length !== 1)
  )
    return false;
  const quests = host.quests().filter((q) => q.id === 21);
  if (
    stage === 0
      ? quests.length !== 0
      : quests.length !== 1 ||
        quests[0].state !== (stage === 3 ? "已完成" : "进行中")
  )
    return false;
  const a = host.available().filter((q) => q.id === 37),
    b = host.available().filter((q) => q.id === 38);
  return stage === 0
    ? a.length === 1 && a[0].state === "可接"
    : stage === 1
      ? a.length === 0 && b.length === 1 && b[0].state === "可接"
      : stage === 2
        ? a.length === 0 && b.length === 1 && b[0].state === "未满足"
        : a.length === 0 && b.length === 0;
}
async function confirm(
  host: NativeQuestHost,
  stage: number,
  signal: AbortSignal,
): Promise<void> {
  const ok = await host.verify(() => {
    try {
      return phase(host, stage);
    } catch {
      return false;
    }
  });
  signal.throwIfAborted();
  if (!ok) throw new Error("服务器尚未确认马祖任务进度或奖励");
}
async function go(
  host: NativeQuestHost,
  p: RoutePoint,
  stage: number,
  signal: AbortSignal,
): Promise<QuestPort> {
  if (!phase(host, stage)) throw new Error("途中任务状态或道具已变化");
  const port = await host.goto(p);
  signal.throwIfAborted();
  const view = host.view();
  if (
    !view ||
    view.floor !== p.floor ||
    view.x !== p.x ||
    view.y !== p.y ||
    !phase(host, stage)
  )
    throw new Error("途中位置或任务状态已变化");
  return port;
}
async function program(
  port: QuestPort,
  source: string,
  signal: AbortSignal,
): Promise<void> {
  const { steps, lines } = parseQuestProgram(source);
  await runQuestSteps(steps, port, signal, undefined, lines);
}
async function crossGanzo(
  host: NativeQuestHost,
  fromY: 296 | 298,
  stage: number,
  signal: AbortSignal,
): Promise<void> {
  const port = await go(host, { floor: 100, x: 472, y: fromY }, stage, signal);
  const guard = stwBattleGuard(100, 472, fromY);
  if (!guard || !port.stwGuardActor) throw new Error("无法确认战斗守卫");
  const actor = port.stwGuardActor(guard);
  if (actor === undefined) throw new Error("无法确认战斗守卫");
  if (actor !== null) {
    await host.fight(
      port,
      { at: guard.at, enemy: guard.enemy },
      () =>
        program(
          port,
          `dir(472,297)\nwaitdlg("${guard.prompt}")\nbutton("YES")`,
          signal,
        ),
      signal,
    );
    signal.throwIfAborted();
    const cleared = await host.verify(
      () => port.stwGuardActor?.(guard) === null,
    );
    signal.throwIfAborted();
    if (!cleared) throw new Error("未确认守卫让路");
  }
  if (!phase(host, stage)) throw new Error("守卫战后任务状态或道具已变化");
  await go(
    host,
    { floor: 100, x: 472, y: fromY === 296 ? 298 : 296 },
    stage,
    signal,
  );
}
async function talk(
  port: QuestPort,
  x: number,
  y: number,
  first: string,
  last: string,
  signal: AbortSignal,
  npcName?: string,
): Promise<void> {
  const { steps, lines } = parseQuestProgram(
    `dir(${x},${y})\nwaitdlg("${first}")\nbutton("YES")\nwaitdlg("${last}")\nbutton("OK")`,
  );
  const [firstStep, ...rest] = steps;
  if (firstStep.kind !== "dir") throw new Error("对话目标无效");
  await runQuestSteps(
    [{ ...firstStep, ...(npcName ? { npcName } : {}) }, ...rest],
    port,
    signal,
    undefined,
    lines,
  );
}

/** Run the original 50+ Marju letter quest from a character without progress. */
export async function runMarju(
  host: NativeQuestHost,
  signal: AbortSignal,
): Promise<InvItem> {
  signal.throwIfAborted();
  if (
    !Number.isSafeInteger(host.level()) ||
    host.level()! < 50 ||
    !phase(host, 0)
  )
    throw new Error("需要 50 级且尚未接取马祖任务");
  if (bag(host).length > 43) throw new Error("请先腾出两个背包空位");
  host.notice("前往霍特尔村领取马祖的信…");
  let port = await go(host, { floor: 1300, x: 69, y: 51 }, 0, signal);
  await talk(
    port,
    70,
    51,
    "我在帮萨伊那斯的邮件递送",
    "啊？你愿意帮我吗",
    signal,
    "马祖",
  );
  await confirm(host, 1, signal);
  host.notice("进入水田迷宫并前往卡伊特…");
  await crossGanzo(host, 296, 1, signal);
  port = await go(host, { floor: 120, x: 19, y: 14 }, 1, signal);
  await program(
    port,
    'dir(19,15)\nwaitdlg("你就算进入地下的迷宫洞窟")\nbutton("YES")\nwaitmap 122,10',
    signal,
  );
  const entered = host.view();
  if (
    !entered ||
    entered.floor !== 122 ||
    entered.x !== 6 ||
    entered.y !== 5 ||
    !phase(host, 1)
  )
    throw new Error("服务器未确认迷宫入口落点");
  for (const p of maze) port = await go(host, p, 1, signal);
  await talk(port, 97, 88, "递送邮件", "特意送到这里来", signal);
  await confirm(host, 2, signal);
  host.notice("返回霍特尔村领取奖励…");
  await crossGanzo(host, 298, 2, signal);
  port = await go(host, { floor: 1300, x: 69, y: 51 }, 2, signal);
  await talk(
    port,
    70,
    51,
    "哎呀、你就是帮我送邮件",
    "给你那个时候跟你约好的",
    signal,
    "马祖",
  );
  await confirm(host, 3, signal);
  const reward = bag(host).find((i) => rewards.includes(i.id));
  if (!reward) throw new Error("服务器尚未确认奖励");
  return reward;
}
