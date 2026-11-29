import type { CompanionSnapshot } from "./proto.gen.ts";

interface CompanionResult { seq?: number; ok?: boolean; message?: string }
type Incoming =
  | { t: "ready"; token: string; state: CompanionSnapshot; seq?: number; busy?: boolean; last?: CompanionResult }
  | { t: "state"; state: CompanionSnapshot }
  | ({ t: "result" } & CompanionResult)
  | { t: "ended"; message: string }
  | { t: "retry" };

const storageKey = "sa:companion:resume";
const connection = document.getElementById("companion-connection")!;
const rolePanel = document.getElementById("companion-content")!;
const role = document.getElementById("companion-role")!;
const position = document.getElementById("companion-position")!;
const quests = document.getElementById("companion-quests")!;
const current = document.getElementById("companion-current")!;
const progress = document.getElementById("companion-progress")!;
const result = document.getElementById("companion-result")!;
const starts = document.getElementById("companion-starts")!;
const stop = document.querySelector<HTMLButtonElement>("#companion-stop")!;
const buttons = new Map<string, HTMLButtonElement>();
const url = new URL("/companion/ws", location.href);
url.protocol = location.protocol === "https:" ? "wss:" : "ws:";

let invite = location.hash.slice(1);
let resume = "";
let socket: WebSocket | null = null;
let state: CompanionSnapshot | null = null;
let seq = 0, waiting = 0;
let ready = false, finished = false, delay = 1000;
let previousTasks = "";

try {
  if (invite) sessionStorage.removeItem(storageKey);
  else resume = sessionStorage.getItem(storageKey) ?? "";
} catch { /* Reconnection in this page still works without storage. */ }
if (invite) history.replaceState(null, "", location.pathname + location.search);

function setText(element: HTMLElement, value: string) {
  if (element.textContent !== value) element.textContent = value;
}

function render() {
  rolePanel.hidden = quests.hidden = state === null;
  if (!state) return;
  setText(role, state.name);
  setText(position, `${state.map || "地图加载中"} · 耐久 ${state.hp ?? 0}/${state.maxHp ?? 0}`);
  setText(current, state.current || "当前没有运行中的任务");
  setText(progress, state.status || "");
  const tasks = state.tasks ?? [];
  const serialized = JSON.stringify(tasks);
  if (serialized !== previousTasks) {
    previousTasks = serialized;
    buttons.clear();
    starts.replaceChildren(...tasks.map(task => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "开始 " + task.title;
      button.dataset.companionQuest = task.id;
      button.addEventListener("click", () => command("start", task.id));
      buttons.set(task.id, button);
      return button;
    }));
  }
  for (const button of buttons.values()) button.disabled = !ready || !!waiting || !state.canStart || !!state.running;
  stop.disabled = !ready || !!waiting || !state.running;
}

function command(action: "start" | "stop", quest = "") {
  if (!ready || waiting || socket?.readyState !== WebSocket.OPEN) return;
  waiting = ++seq;
  setText(result, "等待游戏页面确认……");
  render();
  socket.send(JSON.stringify({ t: "command", seq, action, quest }));
}

function end(message: string) {
  finished = true;
  state = null;
  try { sessionStorage.removeItem(storageKey); } catch { /* Storage is optional. */ }
  setText(connection, message);
  render();
}

function connect() {
  if (finished) return;
  const ws = new WebSocket(url);
  socket = ws;
  ws.addEventListener("open", () => ws.send(JSON.stringify({ t: invite ? "pair" : "resume", token: invite || resume })));
  ws.addEventListener("message", event => {
    if (socket !== ws || finished) return;
    const message = JSON.parse(String(event.data)) as Incoming;
    switch (message.t) {
      case "ready":
        ready = true;
        delay = 1000;
        resume = message.token;
        invite = "";
        try { sessionStorage.setItem(storageKey, resume); } catch { /* Storage is optional. */ }
        seq = message.seq ?? 0;
        waiting = message.busy ? seq : 0;
        setText(connection, "已连接当前游戏角色");
        setText(result, waiting ? "等待游戏页面确认……" : message.last?.message ?? "");
        state = message.state;
        break;
      case "state":
        state = message.state;
        break;
      case "result":
        if (message.seq === waiting) {
          waiting = 0;
          setText(result, message.message || (message.ok ? "已确认" : "操作失败"));
        }
        break;
      case "ended":
        end(message.message);
        return;
      case "retry":
        break;
    }
    render();
  });
  ws.addEventListener("close", () => {
    if (socket !== ws || finished) return;
    ready = false;
    setText(connection, "连接中断，正在尝试重连……");
    render();
    setTimeout(connect, delay);
    delay = Math.min(delay * 2, 8000);
  });
}

stop.addEventListener("click", () => command("stop"));
if (invite || resume) {
  setText(connection, "正在连接游戏角色……");
  connect();
} else {
  end("请在游戏页面的「任务」中生成助手链接，再在此浏览器打开。");
}
