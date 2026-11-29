import { copyText } from "./assistant-tools.ts";
import type { Connection } from "./net.ts";
import type { CompanionSnapshot, S2CCompanionCommand } from "./proto.gen.ts";

interface OwnerContext { net: Connection; role: number; state: CompanionSnapshot }
interface OwnerResult { ok: boolean; message: string }

export function mountCompanionOwner(
  parent: HTMLElement,
  getContext: () => OwnerContext | null,
  run: (command: S2CCompanionCommand) => OwnerResult,
) {
  const section = document.createElement("section");
  section.className = "assistant-tool";
  const heading = document.createElement("h3");
  heading.textContent = "双屏助手";
  function button(label: string) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = "assistant-button assistant-tool-button";
    element.textContent = label;
    return element;
  }
  const generate = button("生成助手链接");
  const copy = button("复制链接");
  const disconnect = button("断开助手");
  const controls = document.createElement("div");
  controls.className = "assistant-actions";
  controls.append(generate, copy, disconnect);
  const link = document.createElement("input");
  link.id = "companion-link";
  link.readOnly = true;
  link.type = "url";
  link.setAttribute("aria-label", "双屏助手链接");
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.className = "assistant-tool-message";
  status.textContent = "进入角色后可生成助手链接。";
  section.append(heading, controls, link, status);
  parent.prepend(section);

  let net: Connection | undefined;
  let role: number | undefined;
  let remove: (() => void)[] = [];
  let id = "", lastState = "", expires = 0, pending = 0;
  function render() {
    const now = Date.now();
    copy.disabled = disconnect.disabled = pending > now;
    generate.disabled = !net || pending > now;
    copy.hidden = link.hidden = !id || expires <= now;
    disconnect.hidden = !id;
  }

  function publish(context: OwnerContext) {
    const serialized = JSON.stringify(context.state);
    if (id && serialized !== lastState) {
      lastState = serialized;
      context.net.send({ t: "CompanionState", id, state: context.state });
    }
  }

  function refresh() {
    const context = getContext();
    if (net !== context?.net || role !== context?.role) {
      if (id) net?.send({ t: "CompanionRevoke", id });
      remove.forEach(off => off());
      net = context?.net;
      role = context?.role;
      id = lastState = link.value = "";
      status.textContent = net ? "" : "进入角色后可生成助手链接。";
      expires = pending = 0;
      remove = [];
      if (net) {
        remove.push(net.on("CompanionLink", message => {
          const current = getContext();
          if (!current || current.net !== net || current.role !== role || !pending) return;
          pending = 0;
          id = message.token;
          lastState = "";
          expires = Date.now() + message.ttlSeconds * 1000;
          const url = new URL("/companion", location.href);
          url.hash = message.token;
          link.value = url.href;
          status.textContent = "用另一个浏览器打开链接。链接只可使用一次，2 分钟内有效。";
          publish(current);
          render();
        }));
        remove.push(net.on("CompanionCommand", command => {
          const current = getContext();
          if (!current || current.net !== net || current.role !== role || command.id !== id) return;
          const result = run(command);
          const changed = getContext();
          if (changed && changed.net === net && changed.role === role) publish(changed);
          current.net.send({ t: "CompanionResult", id, seq: command.seq, ...result });
        }));
      }
    }
    if (pending && pending <= Date.now()) {
      pending = 0;
      status.textContent = "未能生成助手链接，请重试。";
    }
    if (context) publish(context);
    render();
  }

  generate.addEventListener("click", () => {
    refresh();
    const context = getContext();
    if (!context || pending) return;
    pending = Date.now() + 8000;
    status.textContent = "正在生成助手链接……";
    context.net.send({ t: "CompanionCreate", state: context.state });
    render();
  });
  copy.addEventListener("click", async () => {
    if (copy.hidden) return;
    const value = link.value;
    let copied = false;
    try { copied = await copyText(value); } catch { /* Leave the link selectable. */ }
    if (link.value !== value) return;
    if (copied) status.textContent = "已复制链接，请在另一屏打开。";
    else {
      link.select();
      status.textContent = "请选择链接并手动复制。";
    }
  });
  disconnect.addEventListener("click", () => {
    net?.send({ t: "CompanionRevoke", id });
    id = lastState = link.value = "";
    status.textContent = "双屏助手已断开。";
    render();
  });
  refresh();
  window.setInterval(refresh, 600);
}
