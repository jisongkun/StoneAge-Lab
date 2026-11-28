import { adultQuestScript, type AdultQuestState } from "./quest-adult.ts";
import { runQuestRoute, runQuestSteps, type QuestPort } from "./quest-runner.ts";
import type { S2CQuestRouteResult } from "./proto.gen.ts";
import { parseQuestProgram } from "./quest-script.ts";
import { decodeAssaText } from "./quest-assa.ts";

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

const introductionScript = [
  "-- 在萨姆吉尔村村长家向万事通询问操作方法",
  "waitmap 1006,5",
  "walkpos 18,25",
  "dir(18, 26)",
  'waitdlg("万事通")',
  "button(2)",
  'waitdlg("关于操作吗")',
  "button(2)",
  'waitdlg("移动’的方法")',
  'button("NEXT")',
  'waitdlg("持续按着左键")',
  'button("OK")',
].join("\n");

export interface QuestPanelHost {
  open(friendship: boolean): QuestPort;
  adultState(): AdultQuestState | null;
  inParty(): boolean;
  route(quest: "friendship" | "adult", port: QuestPort, signal: AbortSignal): Promise<S2CQuestRouteResult>;
  verifyAdult(signal: AbortSignal): Promise<boolean>;
  verifyFriendship(signal: AbortSignal): Promise<boolean>;
}

export function mountQuestPanel(parent: HTMLElement, host: QuestPanelHost) {
  const panel = document.createElement("section");
  panel.className = "assistant-tool";
  const heading = document.createElement("h3");
  heading.textContent = "自动任务";
  const description = document.createElement("p");
  description.textContent = "友谊任务适用于出生在萨姆吉尔且尚未接取任务的角色。成人仪式需单人、30 级及 15 个背包空位。将自动规划前往任务入口的普通道路。";
  const scripts = document.createElement("details");
  const scriptLabel = document.createElement("summary");
  scriptLabel.textContent = "旧版兼容脚本";
  const source = document.createElement("textarea");
  source.setAttribute("aria-label", "SaSH 任务脚本");
  source.className = "assistant-quest-source";
  source.rows = 7;
  source.spellcheck = false;
  source.value = friendshipScript;
  const status = document.createElement("p");
  status.className = "assistant-tool-message";
  status.setAttribute("role", "status");
  let active: AbortController | null = null;
  let activeQuest: "friendship" | "adult" | "custom" | null = null;
  let activePort: QuestPort | null = null;

  function button(text: string, click: () => void) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = "assistant-button assistant-tool-button";
    element.textContent = text;
    element.addEventListener("click", click);
    return element;
  }

  function startPreset(quest: "friendship" | "adult") {
    void run(quest === "friendship" ? friendshipScript : "", quest);
  }
  const start = button("运行友谊任务", () => startPreset("friendship"));
  const adult = button("运行成人仪式", () => startPreset("adult"));
  const stop = button("停止任务", () => cancel("已手动停止任务"));
  const example = button("载入万事通示例", () => { source.value = introductionScript; });
  const submit = button("运行脚本", () => void run(source.value, source.value.trim() === friendshipScript ? "friendship" : "custom"));
  const uploadLabel = document.createElement("label");
  uploadLabel.textContent = "载入 .lua / .asc";
  const encodingLabel = document.createElement("label");
  encodingLabel.textContent = "文件编码";
  const encoding = document.createElement("select");
  encoding.setAttribute("aria-label", "文件编码");
  for (const [value, label] of [["auto", "自动（UTF-8 / Big5）"], ["utf-8", "UTF-8"], ["big5", "Big5"], ["gb18030", "GB18030"]]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    encoding.append(option);
  }
  encodingLabel.append(encoding);
  const upload = document.createElement("input");
  upload.type = "file";
  upload.accept = ".lua,.asc,.txt";
  uploadLabel.append(upload);
  upload.addEventListener("change", async () => {
    const file = upload.files?.[0];
    if (!file || active) return;
    try {
      if (file.size > 128 * 1024) throw new Error("脚本文件超过 128 KiB");
      const bytes = new Uint8Array(await file.arrayBuffer());
      let selected = encoding.value as "auto" | "utf-8" | "big5" | "gb18030";
      if (selected === "auto") {
        try { source.value = decodeAssaText(bytes, "utf-8", { fatal: true }); selected = "utf-8"; }
        catch { source.value = decodeAssaText(bytes, "big5", { fatal: true }); selected = "big5"; }
      } else source.value = decodeAssaText(bytes, selected, { fatal: true });
      status.textContent = `已载入 ${file.name}（${selected}）。请检查文字；编码无法可靠自动识别。`;
    } catch (error) {
      status.textContent = error instanceof RangeError || error instanceof TypeError
        ? "读取失败，请选择正确的文件编码。"
        : error instanceof Error ? error.message : "读取失败";
    } finally {
      upload.value = "";
    }
  });
  stop.disabled = true;
  const inspect = button("检查脚本", () => {
    try {
      const program = parseQuestProgram(source.value);
      status.textContent = `检查通过：${program.steps.length} 步可执行；运行时仍会核对角色状态。`;
    } catch (error) { status.textContent = error instanceof Error ? error.message : String(error); }
  });
  scripts.append(scriptLabel, source, encodingLabel, uploadLabel, example, inspect, submit);
  panel.append(heading, description, start, adult, stop, scripts, status);
  parent.prepend(panel);

  function cancel(reason: string) {
    active?.abort(new Error(reason));
  }

  async function run(text: string, quest: "friendship" | "adult" | "custom") {
    if (active) return;
    const controller = new AbortController();
    active = controller;
    activeQuest = quest;
    start.disabled = adult.disabled = submit.disabled = example.disabled = inspect.disabled = source.disabled = upload.disabled = encoding.disabled = true;
    stop.disabled = false;
    try {
      let program;
      if (quest !== "adult") program = parseQuestProgram(text);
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
      if (quest === "adult") {
        const state = host.adultState();
        if (!state) throw new Error("还未收到角色状态");
        // Validate prerequisites before embarking on a potentially long route.
        adultQuestScript({...state, floor: state.floor === 10204 ? 10204 : 10202}, 30, 13);
      }
      if (quest !== "custom") {
        status.textContent = "正在规划前往任务入口的路线…";
        const route = await host.route(quest, port, controller.signal);
        if (!route.ok) throw new Error(route.message || "没有可用路线");
        status.textContent = "正在前往任务入口…";
        await runQuestRoute(route.segments, route.origin, port, controller.signal);
        const goals = quest === "friendship" ? [{floor:1006,x:15,y:22}] : [{floor:10202,x:30,y:13},{floor:10204,x:14,y:7}];
        const goal = goals[route.candidate], arrived = port.view();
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
      }
      if (!program) {
        const state = host.adultState();
        const view = port.view();
        if (!state || !view) throw new Error("还未收到角色状态");
        program = parseQuestProgram(adultQuestScript(state, view.x, view.y));
      }
      const { steps, lines } = program;
      await runQuestSteps(steps, port, controller.signal, (index, step) => {
        status.textContent = `第 ${lines[index]} 行 · 第 ${index + 1} / ${steps.length} 步 · ${step.kind === "walk" ? `走路 ${step.x},${step.y}` : step.kind}`;
      }, lines);
      if (quest === "adult") {
        status.textContent = "正在核对成人仪式的任务记录与仪之兜…";
        if (!await host.verifyAdult(controller.signal)) throw new Error("服务器尚未确认成人仪式完成并换得仪之兜");
        status.textContent = "成人仪式已完成，已收到仪之兜";
      } else if (quest === "friendship") {
        status.textContent = "正在向服务器核对任务状态与奖励…";
        if (!await host.verifyFriendship(controller.signal)) throw new Error("没有收到任务完成状态和贝壳奖励");
        status.textContent = "任务已完成，已收到不可思议的贝壳";
      } else {
        status.textContent = "脚本步骤已执行完毕";
      }
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      active = null;
      activeQuest = null;
      activePort = null;
      start.disabled = adult.disabled = submit.disabled = example.disabled = inspect.disabled = source.disabled = upload.disabled = encoding.disabled = false;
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
