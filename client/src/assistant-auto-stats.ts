import type { Connection } from "./net.ts";
import type { S2CStatus } from "./proto.gen.ts";

const attributes = ["vital", "str", "tgh", "dex"] as const;
const names = ["体力", "腕力", "耐力", "敏捷"];
const validTarget = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const key = (role: number) => `sa:assistant:v1:${role}:stat-targets`;
type View = { net: Connection; role: number; stats: S2CStatus; available: boolean };

function loadTargets(role: number): (number | null)[] {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(key(role)) ?? "null");
    if (Array.isArray(values) && values.length === attributes.length && values.every(value => value === null || validTarget(value))) return values;
  } catch { /* Default to unset targets. */ }
  return attributes.map(() => null);
}

export function mountAssistantAutoStats(parent: HTMLElement, view: () => View | null) {
  const doc = parent.ownerDocument;
  const card = doc.createElement("section");
  card.className = "assistant-tool";
  const heading = doc.createElement("h3");
  heading.textContent = "自动加点";
  const summary = doc.createElement("p");
  const instructions = doc.createElement("p");
  instructions.textContent = "按体力、腕力、耐力、敏捷的顺序补到目标，留空可跳过。";
  const inputs = names.map(name => {
    const label = doc.createElement("label");
    label.textContent = `${name}目标 `;
    const input = doc.createElement("input");
    input.type = "number"; input.min = "0"; input.step = "1"; input.inputMode = "numeric";
    label.append(input);
    return {label,input};
  });
  const actions = doc.createElement("div");
  actions.className = "assistant-actions";
  const save = doc.createElement("button"), toggle = doc.createElement("button");
  save.type = toggle.type = "button";
  save.className = toggle.className = "assistant-tool-button";
  save.textContent = "保存目标";
  actions.append(save, toggle);
  const message = doc.createElement("p");
  message.className = "assistant-tool-message";
  message.setAttribute("role", "status");
  card.append(heading, summary, instructions, ...inputs.map(field => field.label), actions, message);
  parent.append(card);

  let owner: View | null = null;
  let goals: { targets: (number | null)[]; trans: number } | null = null;
  let pending: { stats: S2CStatus; index: number; deadline: number } | null = null;
  let uncertain = false;
  let rearmAt = 0;

  function say(text: string) { if (message.textContent !== text) message.textContent = text; }
  function stop(text: string) { goals = null; say(text); }

  function applyNext(current: View, now: number) {
    const { stats } = current;
    if (goals && stats.trans !== goals.trans) stop("转生状态变化，加点已停止。");
    if (pending) {
      const { stats: previous, index: requested, deadline } = pending;
      const differences = attributes.map(key => stats[key] - previous[key]);
      if (stats.trans !== previous.trans || stats.level !== previous.level) {
        pending = null;
        return stop("等级或转生变化，加点已停止。");
      }
      if (stats.points === previous.points - 1 && differences.every((amount, i) => amount === Number(i === requested))) {
        pending = null;
        rearmAt = now + 100;
      } else if (stats.points !== previous.points || differences.some(Boolean)) {
        pending = null;
        return stop("点数发生其他变化，加点已停止。");
      } else if (now > deadline) {
        pending = null;
        uncertain = true;
        return stop("未收到加点回执，请先刷新角色资料。");
      } else return;
    }
    if (!goals) return;
    const index = goals.targets.findIndex((value, i) => value !== null && stats[attributes[i]] < value);
    if (index < 0) return stop("已达到加点目标。");
    if (!stats.points) return say("等待可用的升级点数。");
    if (!current.available) return say("等待角色停下或结束当前操作。");
    if (now < rearmAt) return;
    pending = {stats,index,deadline:now + 5000};
    current.net.send({t:"StatUp",stat:index});
    say(`正在增加${names[index]}…`);
  }

  function refresh() {
    const current = view();
    if (owner?.net !== current?.net || owner?.role !== current?.role) {
      stop("");
      pending = null;
      uncertain = false;
      rearmAt = 0;
      const values = current ? loadTargets(current.role) : [];
      inputs.forEach(({input}, i) => { input.value = values[i] == null ? "" : String(values[i]); });
    }
    owner = current;
    if (current) applyNext(current, performance.now());
    const label = goals ? "停止自动加点" : "启用自动加点";
    if (toggle.textContent !== label) toggle.textContent = label;
    const text = current ? names.map((name, i) => `${name} ${current.stats[attributes[i]]}`).join(" · ") + ` · 剩余 ${current.stats.points} 点` : "进入角色后可设置目标。";
    if (summary.textContent !== text) summary.textContent = text;
    toggle.disabled = !current || (!goals && (!current.available || !!pending || !!uncertain));
    save.disabled = !current || !!goals;
    inputs.forEach(({input}) => { input.disabled = save.disabled; });
  }

  function read() {
    if (!inputs.every(({input}) => input.validity.valid && (!input.value || validTarget(Number(input.value))))) {
      say("请输入非负整数目标，或留空。");
      return null;
    }
    return inputs.map(({input}) => input.value ? Number(input.value) : null);
  }
  function persist(values: (number | null)[]) {
    if (!owner) return false;
    try { localStorage.setItem(key(owner.role), JSON.stringify(values)); return true; }
    catch { return false; }
  }
  save.addEventListener("click", () => {
    refresh();
    if (save.disabled) return;
    const values = read();
    if (values) say(persist(values) ? "已保存本角色的加点目标。" : "当前浏览器无法保存目标。");
  });
  toggle.addEventListener("click", () => {
    if (goals) { stop("已停止自动加点。"); refresh(); return; }
    refresh();
    if (toggle.disabled) return;
    const values = read();
    if (!values) return;
    if (values.every(value => value === null)) { say("至少填写一项目标。"); return; }
    persist(values);
    if (!owner) return;
    goals = {targets:values,trans:owner.stats.trans};
    refresh();
  });
  refresh();
  return {refresh, confirmRefresh(net: Connection, role: number) {
    if (owner?.net === net && owner.role === role) uncertain = false;
  }};
}
