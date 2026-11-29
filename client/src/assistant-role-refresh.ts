import type { Connection } from "./net.ts";

interface RoleRefreshView { net: Connection; role: number; available: boolean }

export function mountAssistantRoleRefresh(parent: HTMLElement, view: () => RoleRefreshView | null,
  onConfirmed?: (net: Connection, role: number) => void) {
  const doc = parent.ownerDocument;
  const card = doc.createElement("section");
  card.className = "assistant-tool";
  const heading = doc.createElement("h3");
  heading.textContent = "角色同步";
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "assistant-tool-button";
  button.textContent = "刷新角色资料";
  const status = doc.createElement("p");
  status.className = "assistant-tool-message";
  status.setAttribute("role", "status");
  card.append(heading, button, status);
  parent.append(card);

  let owner: RoleRefreshView | null = null;
  let cancel: (() => void) | undefined;
  let request = 0;

  function refresh() {
    const current = view();
    if (owner?.net !== current?.net || owner?.role !== current?.role) {
      cancel?.();
      status.textContent = "";
    }
    owner = current;
    button.disabled = !current?.available || !!cancel;
  }

  button.addEventListener("click", () => {
    refresh();
    if (!owner?.available || cancel) return;
    const {net, role} = owner;
    const id = ++request;
    const finish = (message: string) => {
      cancel?.();
      const current = view();
      if (current?.net === net && current.role === role) status.textContent = message;
      refresh();
    };
    const off = net.on("RoleRefreshResult", result => {
      if (result.request !== id) return;
      const current = view();
      if (result.ok && current?.net === net && current.role === role) onConfirmed?.(net,role);
      finish(result.ok ? "角色、背包、宠物和任务记录已更新。" : result.message || "角色资料刷新失败。");
    });
    const timer = setTimeout(() => finish("未收到刷新结果，请重试。"), 8000);
    cancel = () => { off(); clearTimeout(timer); cancel = undefined; };
    status.textContent = "正在刷新角色资料…";
    button.disabled = true;
    net.send({t:"RoleRefreshReq", request:id});
  });
  refresh();
  return {refresh};
}
