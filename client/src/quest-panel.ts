import { adultQuestScript, type AdultQuestState } from "./quest-adult.ts";
import { retryQuestRouteAfterBattle, runQuestRoute, runQuestSteps, type QuestPort } from "./quest-runner.ts";
import type { S2CQuestRouteResult } from "./proto.gen.ts";
import { parseQuestProgram } from "./quest-script.ts";
import { yamQuest, yamQuestScript } from "./quest-yam.ts";
import { herbQuest, herbQuestScript } from "./quest-herb.ts";

export type QuestPreset = "friendship" | "adult" | "yam" | "herb";

export const friendshipQuest = {
  id: 2,
  reward: 2414,
  delivery: 2415,
  startFloor: 1006,
  hometown: 0,
};

const travelToHimiko = [
  [10, 21, 1000], [83, 68], [59, 92], [51, 116], [56, 123],
];
const travelToYayoi = [
  [49, 119, 100], [613, 518], [589, 538], [565, 562], [541, 586], [517, 576],
  [493, 552], [469, 528], [445, 504], [421, 480], [397, 463], [373, 486],
  [349, 505], [325, 527], [301, 546], [277, 570], [253, 594], [229, 615],
  [205, 633], [181, 629], [157, 647], [133, 662], [113, 663, 2000],
  [83, 97], [59, 96], [56, 93],
];

const walk = (points: number[][]) => points.flatMap(([x, y, floor]) => [
  `findpath(${x}, ${y})`,
  ...(floor ? [`waitmap(${floor})`] : []),
]);

export const friendshipScript = [
  "-- 弥生与日美子的友谊：从萨姆吉尔村村长家开始",
  `waitmap(${friendshipQuest.startFloor})`,
  ...walk(travelToHimiko),
  "dir(57, 124)",
  'waitdlg("有些事情想拜托你")',
  'button("YES")',
  'waitdlg("这朵花")',
  'button("OK")',
  ...walk(travelToYayoi),
  "dir(55, 92)",
  'waitdlg("日美子要你交给我")',
  'button("YES")',
  'waitdlg("这个贝壳")',
  'button("OK")',
].join("\n");

export interface QuestPanelHost {
  open(friendship: boolean): QuestPort;
  adultState(): AdultQuestState | null;
  inParty(): boolean;
  route(quest: QuestPreset, port: QuestPort, signal: AbortSignal): Promise<S2CQuestRouteResult>;
  verifyAdult(signal: AbortSignal): Promise<boolean>;
  verifyFriendship(signal: AbortSignal): Promise<boolean>;
  verifyYam(signal: AbortSignal): Promise<boolean>;
  verifyHerb(signal: AbortSignal): Promise<boolean>;
}

export function mountQuestPanel(parent: HTMLElement, host: QuestPanelHost) {
  const panel = document.createElement("section");
  panel.className = "assistant-tool";
  const heading = document.createElement("h3");
  heading.textContent = "自动任务";
  const description = document.createElement("p");
  description.textContent = "选择任务后，将自动规划前往入口并执行。";
  const current = document.createElement("p");
  current.textContent = "尚未开始任务";
  const status = document.createElement("p");
  status.className = "assistant-tool-message";
  status.setAttribute("role", "status");
  let active: AbortController | null = null;
  let activeQuest: QuestPreset | null = null;
  let activePort: QuestPort | null = null;

  function button(text: string, click: () => void) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = "assistant-button assistant-tool-button";
    element.textContent = text;
    element.addEventListener("click", click);
    return element;
  }

  function startPreset(quest: QuestPreset) {
    void run(quest);
  }
  const start = button("运行友谊任务", () => startPreset("friendship"));
  const adult = button("运行成人仪式", () => startPreset("adult"));
  const yam = button("运行亚姆亚姆的斧头", () => startPreset("yam"));
  const herb = button("运行塔姆塔姆的药草", () => startPreset("herb"));
  const starts = [start, adult, yam, herb];
  const names = { friendship: "友谊任务", adult: "成人仪式", yam: "亚姆亚姆的斧头", herb: "塔姆塔姆的药草" };
  const goals = {
    friendship: [{ floor: 1006, x: 15, y: 22 }],
    adult: [{ floor: 10202, x: 30, y: 13 }, { floor: 10204, x: 14, y: 7 }],
    yam: [{ floor: yamQuest.startFloor, x: yamQuest.startX, y: yamQuest.startY }],
    herb: [{ floor: herbQuest.startFloor, x: herbQuest.startX, y: herbQuest.startY }],
  };
  const stop = button("停止任务", () => cancel("已手动停止任务"));
  function card(title: string, summary: string, action: HTMLButtonElement) {
    const element = document.createElement("section");
    element.className = "assistant-quest-card";
    const name = document.createElement("h4");
    name.textContent = title;
    const text = document.createElement("p");
    text.textContent = summary;
    element.append(name, text, action);
    return element;
  }
  stop.disabled = true;
  panel.append(heading, description,
    card("弥生与日美子的友谊", "萨姆吉尔出生且尚未接取任务；完成后获得不可思议的贝壳。", start),
    card("成人仪式", "需要单人、30 级和 15 个背包空位；完成后获得仪之兜。", adult),
    card(names.yam, "从卡坦村取斧头、送给马提，再送回家书。需要一个背包空位。", yam),
    card(names.herb, "从塔姆塔姆村上山取药，送回小姑娘处。需要一个背包空位，奖励老爷爷的护身符。", herb),
    current, status, stop);
  parent.prepend(panel);

  function cancel(reason: string) {
    active?.abort(new Error(reason));
  }

  async function run(quest: QuestPreset) {
    if (active) return;
    const controller = new AbortController();
    active = controller;
    activeQuest = quest;
    for (const startButton of starts) startButton.disabled = true;
    current.textContent = `正在执行：${names[quest]}`;
    stop.disabled = false;
    try {
      let program;
      if (quest === "friendship") program = parseQuestProgram(friendshipScript);
      const solo = () => { if (quest === "adult" && host.inParty()) throw new Error("成人仪式需要单人，请先离开队伍"); };
      const open = () => {
        solo();
        const port = host.open(quest === "friendship");
        if (quest !== "adult") return port;
        return {
          view() { solo(); return port.view(); },
          walk(x: number, y: number, direct?: boolean) { solo(); return port.walk(x, y, direct); },
          interact(x: number, y: number) { solo(); return port.interact(x, y); },
          reply(window: Parameters<QuestPort["reply"]>[0], button: number, data: string) { solo(); return port.reply(window, button, data); },
          stop() { port.stop(); },
        } satisfies QuestPort;
      };
      let port = open();
      activePort = port;
      const itemQuest = quest === "yam" ? { floor: yamQuest.startFloor, script: yamQuestScript }
        : quest === "herb" ? { floor: herbQuest.startFloor, script: herbQuestScript } : null;
      let expectedItemSource: string | null = null;
      const verifyItemStage = (source: string) => {
        if (expectedItemSource !== null && source !== expectedItemSource) throw new Error("任务阶段已变化，请重新启动");
        expectedItemSource = source;
        return source;
      };
      await retryQuestRouteAfterBattle(async () => {
        const state = host.adultState();
        if (!state) throw new Error("还未收到角色状态");
        if (quest === "friendship" && state.quests.some(q => q.id === friendshipQuest.id)) throw new Error("该角色已接取或完成友谊任务");
        if (quest === "adult") adultQuestScript({...state, floor: state.floor === 10204 ? 10204 : 10202}, 30, 13);
        if (itemQuest) verifyItemStage(itemQuest.script({ ...state, floor: itemQuest.floor }));
        status.textContent = "正在规划前往任务入口的路线…";
        const route = await host.route(quest, port, controller.signal);
        if (!route.ok) throw new Error(route.message || "没有可用路线");
        status.textContent = "正在前往任务入口…";
        await runQuestRoute(route.segments, route.origin, port, controller.signal);
        const goal = goals[quest][route.candidate], arrived = port.view();
        if (!goal || !arrived || arrived.floor !== goal.floor || arrived.x !== goal.x || arrived.y !== goal.y || arrived.moving || arrived.fighting) throw new Error("未到达任务入口，任务停止");
        // A second session snapshot follows all Move messages on the socket. It
        // confirms arrival on the server, including the zero-step case.
        status.textContent = "正在向服务器核对入口位置…";
        controller.signal.throwIfAborted();
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => { controller.signal.removeEventListener("abort", abort); resolve(); }, 1100);
          const abort = () => { clearTimeout(timer); reject(controller.signal.reason); };
          controller.signal.addEventListener("abort", abort, {once:true});
        });
        controller.signal.throwIfAborted();
        const confirmed = await host.route(quest, port, controller.signal);
        if (!confirmed.ok || confirmed.candidate !== route.candidate || confirmed.segments.length !== 0 || confirmed.origin.floor !== goal.floor || confirmed.origin.x !== goal.x || confirmed.origin.y !== goal.y) throw new Error("服务器未确认抵达任务入口，任务停止");
        port = open();
        activePort = port;
      }, port, controller.signal, () => { status.textContent = "战斗中，等待战斗结束后重新规划路线…"; });
      if (!program) {
        const state = host.adultState();
        const view = port.view();
        if (!state || !view) throw new Error("还未收到角色状态");
        const source = itemQuest ? verifyItemStage(itemQuest.script(state)) : adultQuestScript(state, view.x, view.y);
        program = parseQuestProgram(source);
      }
      const { steps, lines } = program;
      await runQuestSteps(steps, port, controller.signal, (index, step) => {
        const action = step.kind === "walk" ? "前往目标" : step.kind === "waitmap" ? "确认地图" : "与角色对话";
        status.textContent = `第 ${index + 1} / ${steps.length} 步 · ${action}`;
      }, lines);
      if (quest === "adult") {
        status.textContent = "正在核对成人仪式的任务记录与仪之兜…";
        if (!await host.verifyAdult(controller.signal)) throw new Error("服务器尚未确认成人仪式完成并换得仪之兜");
        status.textContent = "成人仪式已完成，已收到仪之兜";
      } else if (quest === "friendship") {
        status.textContent = "正在向服务器核对任务状态与奖励…";
        if (!await host.verifyFriendship(controller.signal)) throw new Error("没有收到任务完成状态和贝壳奖励");
        status.textContent = "任务已完成，已收到不可思议的贝壳";
      } else if (quest === "yam") {
        status.textContent = "正在向服务器核对任务状态与奖励…";
        if (!await host.verifyYam(controller.signal)) throw new Error("服务器尚未确认已收回家书并获得亚姆亚姆的斧头");
        status.textContent = "任务已完成，已收到亚姆亚姆的斧头";
      } else {
        status.textContent = "正在向服务器核对任务状态与奖励…";
        if (!await host.verifyHerb(controller.signal)) throw new Error("服务器尚未确认已交付草药并获得护身符");
        status.textContent = "任务已完成，已收到老爷爷的护身符";
      }
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      active = null;
      activeQuest = null;
      activePort = null;
      for (const startButton of starts) startButton.disabled = false;
      current.textContent = "当前没有运行中的任务";
      stop.disabled = true;
    }
  }

  return { cancel, startPreset, partyChanged() {
    if (activeQuest === "adult" && host.inParty()) {
      activePort?.stop();
      cancel("成人仪式需要单人，加入队伍后任务已停止");
    }
  } };
}
