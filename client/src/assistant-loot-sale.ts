import { simplified } from "./localization.ts";
import { planLootSale, runLootSale, type LootKind, type LootSalePort, type LootSaleRow } from "./shop-loot-sale.ts";

type SaleView = NonNullable<ReturnType<LootSalePort["view"]>>;

export function mountAssistantLootSale(parent: HTMLElement, view: () => SaleView | null, open: (before: SaleView) => LootSalePort | null) {
  const doc = parent.ownerDocument;
  const section = doc.createElement("section");
  section.className = "assistant-tool";
  const title = doc.createElement("h3");
  title.textContent = "卖战利品";
  const summary = doc.createElement("p");
  const category = doc.createElement("select");
  category.setAttribute("aria-label", "战利品类型");
  category.append(new Option("普通兽肉", "meat"), new Option("怪物壳", "shell"));
  const list = doc.createElement("ul");
  list.className = "assistant-tool-rows";
  const sell = doc.createElement("button");
  sell.type = "button";
  sell.className = "assistant-tool-button";
  sell.textContent = "出售清单中的战利品";
  const stop = doc.createElement("button");
  stop.type = "button";
  stop.className = "assistant-tool-button";
  stop.textContent = "停止出售";
  const status = doc.createElement("p");
  status.className = "assistant-tool-message";
  status.setAttribute("role", "status");
  section.append(title, category, summary, list, sell, stop, status);
  parent.append(section);

  let active: AbortController | null = null;
  let snapshot: SaleView | null = null;
  let rows: LootSaleRow[] = [];
  const kept = new Set<string>();
  const key = (row: LootSaleRow) => `${row.slot}:${row.id}`;
  const selected = () => rows.filter(row => !kept.has(key(row)));
  function summarize() {
    const window = snapshot?.window;
    const items = selected();
    const count = items.reduce((sum, row) => sum + row.quantity, 0);
    const proceeds = items.reduce((sum, row) => sum + row.price * row.quantity, 0);
    const overLimit = !!(window && snapshot && snapshot.inventory.gold + proceeds >= window.maxGold);
    sell.disabled = !!active || !items.length || overLimit;
    summary.textContent = !window ? "请先打开游戏内商店的卖出窗口。"
      : count && overLimit ? "所选物品售出后会达到石币上限，请减少选择。"
      : count ? `${simplified(window.title)}收购 ${count} 件，预计 ${proceeds} 石币。`
      : rows.length ? "请选择要出售的战利品。" : "当前没有符合条件的战利品。";
  }
  function render() {
    const window = snapshot?.window;
    rows = window && snapshot ? planLootSale(window, snapshot.inventory, category.value as LootKind) : [];
    category.hidden = !window;
    category.disabled = !!active;
    sell.hidden = !window;
    stop.hidden = !active;
    list.replaceChildren(...rows.map(row => {
      const item = doc.createElement("li");
      const label = doc.createElement("label");
      const check = doc.createElement("input");
      check.type = "checkbox";
      check.checked = !kept.has(key(row));
      check.disabled = !!active;
      check.addEventListener("change", () => {
        if (check.checked) kept.delete(key(row));
        else kept.add(key(row));
        summarize();
      });
      label.append(check, ` ${simplified(row.name)} ×${row.quantity} · ${row.price * row.quantity} 石币`);
      item.append(label);
      return item;
    }));
    summarize();
  }

  function refresh() {
    if (active) return;
    const next = view();
    if (next?.window === snapshot?.window && next?.inventory === snapshot?.inventory) return;
    if (next?.window?.id !== snapshot?.window?.id) kept.clear();
    snapshot = next;
    render();
  }

  category.addEventListener("change", () => { status.textContent = ""; render(); });
  function cancel() { active?.abort(new Error("已停止出售")); }
  stop.addEventListener("click", cancel);
  sell.addEventListener("click", async () => {
    const planned = selected();
    if (active || !snapshot?.window || !planned.length) return;
    const port = open(snapshot);
    if (!port) { refresh(); status.textContent = "商店或背包已变化，请核对后重试。"; return; }
    const controller = new AbortController();
    active = controller;
    render();
    status.textContent = "正在逐笔核对商店回执…";
    let count = 0, proceeds = 0;
    try {
      await runLootSale(planned, port, controller.signal, row => {
        if (active !== controller) return;
        count += row.quantity;
        proceeds += row.price * row.quantity;
        status.textContent = `已确认 ${count} 件，收到 ${proceeds} 石币。`;
      });
      if (active === controller) status.textContent = `已出售 ${count} 件，收到 ${proceeds} 石币。`;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (active === controller) status.textContent = `${message}。已确认 ${count} 件，收到 ${proceeds} 石币。`;
    } finally {
      if (active === controller) { active = null; snapshot = view(); render(); }
    }
  });

  render();
  return { refresh, cancel, get running() { return active !== null; }, reset() {
    cancel(); active = null; snapshot = null; kept.clear(); status.textContent = ""; render();
  } };
}
