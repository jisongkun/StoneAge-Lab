import type { InvItem, S2CInventory, S2CShopWindow } from "./proto.gen.ts";

export type LootKind = "meat" | "shell";
export interface LootSaleRow { slot: number; id: number; name: string; quantity: number; price: number }
export interface LootSalePort {
  view(): { window: S2CShopWindow | null; inventory: S2CInventory } | null;
  sell(window: S2CShopWindow, slot: number, quantity: number): boolean;
}

// itemset6.txt IDs also present with nonzero probabilities in battle/enemy1.txt.
// Keep quest offerings, task shells (11869/11879), prepared dishes and feed out.
const meat = new Set([1234,1235,1236,1237,1238,1239,1612,1613,1616,1642,1643,1646,1684,1685,1689,
  1708,1710,1713,1732,1734,1737,1762,1763,1766,1768,1769,1772,1773,1798,1799,1802,1803,
  1846,1851,1864,1868,1882,1886,1887,1900,1901,1930,1931,1932,1933,1934,1936,1937,1940,1941,
  1990,1991,1995,1996,1997,2014,2015,2044,2045,2049,2062,2063,2065,2138,
  2213,2214,2215,2216,2218,2219,2220,2221,2223,2230,2231,2232,2233,2320,2322,2323,
  19288,19289,19373,19432,19533,19600,21597,2976,2977,2978,2985,2986]);
const shell = new Set([11868,11878,13080,13081]);
const integer = (n: number) => Number.isSafeInteger(n) && n >= 0;

function validInventory(inv: S2CInventory): boolean {
  if (!inv || inv.t !== "Inventory" || !integer(inv.gold) || !Array.isArray(inv.items)) return false;
  const slots = new Set<number>();
  for (const item of inv.items) {
    if (!integer(item.slot) || item.slot >= 54 || !integer(item.id) || typeof item.name !== "string" ||
        !integer(item.pile) || item.pile < 1 || slots.has(item.slot)) return false;
    slots.add(item.slot);
  }
  return true;
}

export function planLootSale(win: S2CShopWindow | null, inventory: S2CInventory, kind: LootKind): LootSaleRow[] {
  if (!win || win.mode !== "sell" || !Array.isArray(win.items) || !validInventory(inventory)) return [];
  const ids = { meat, shell }[kind];
  if (!ids) return [];
  return inventory.items.flatMap(it => {
    if (it.slot < 9 || it.merged || !ids.has(it.id)) return [];
    const matches = win.items.filter(row => row.slot === it.slot);
    if (matches.length !== 1) return [];
    const row = matches[0];
    if (row.sealed || row.name !== it.name || row.pile !== it.pile || !integer(row.price)) return [];
    return [{slot:it.slot,id:it.id,name:it.name,quantity:it.pile,price:row.price}];
  });
}

function snapshot(items: InvItem[], except: number): string {
  return JSON.stringify(items.filter(it => it.slot !== except).map(it => [it.slot,it.id,it.name,it.pile]).sort((a,b) => Number(a[0])-Number(b[0])));
}

const pause = () => new Promise<void>(resolve => setTimeout(resolve, 30));

export async function runLootSale(rows: readonly LootSaleRow[], port: LootSalePort, signal: AbortSignal, onSale?: (row: LootSaleRow) => void): Promise<void> {
  for (const row of rows) {
    if (signal.aborted) throw new Error("出售已停止");
    const before = port.view();
    if (!before?.window || before.window.mode !== "sell" || !validInventory(before.inventory)) throw new Error("出售窗口或背包已改变");
    const {window: win, inventory: inv} = before;
    const candidates = [...planLootSale(win, inv, "meat"), ...planLootSale(win, inv, "shell")];
    if (!candidates.some(c => c.slot === row.slot && c.id === row.id && c.name === row.name && c.quantity === row.quantity && c.price === row.price)) throw new Error("出售物品已改变");
    const total = row.price * row.quantity, expectedGold = inv.gold + total;
    if (!integer(total) || !integer(expectedGold) || !integer(win.maxGold) || expectedGold >= win.maxGold) throw new Error("出售将达到石币上限");
    const beforeOthers = snapshot(inv.items,row.slot);
    if (signal.aborted) throw new Error("出售已停止");
    if (!port.sell(win,row.slot,row.quantity)) throw new Error("出售请求未发送");
    const deadline = Date.now() + 8000;
    while (true) {
      if (signal.aborted) throw new Error("出售已停止，已发送的交易需核对");
      const after = port.view();
      if (!after || !validInventory(after.inventory)) throw new Error("角色或背包状态已改变，交易需核对");
      const fresh = after.window;
      if (fresh && (fresh.mode !== "sell" || fresh.id !== win.id || fresh.seq !== win.seq)) throw new Error("商店窗口已改变，交易需核对");
      const items = after.inventory.items;
      const sameInventory = after.inventory.gold === inv.gold && JSON.stringify(items) === JSON.stringify(inv.items);
      const exact = after.inventory.gold === expectedGold && !items.some(it => it.slot === row.slot)
        && snapshot(items,row.slot) === beforeOthers;
      if (!sameInventory && !exact) throw new Error("出售结果与预期不符");
      if (fresh && fresh !== win && exact && !fresh.items.some(it => it.slot === row.slot)) { onSale?.(row); break; }
      if (Date.now() >= deadline) throw new Error("出售结果等待超时，请核对背包");
      await pause();
    }
  }
}
