import { EQUIP_SLOTS, cookingSkill, isCookingMaterial } from "./items.ts";
import { simplified } from "./localization.ts";
import type { InvItem, ShopItem } from "./proto.gen.ts";
import { confirmedMixProduct, runQuestSteps, type QuestPort, type QuestView } from "./quest-runner.ts";
import { parseQuestProgram } from "./quest-script.ts";

export const cucumberJuiceEntrance = { floor: 2009, x: 25, y: 37 } as const;
const productId = 12871;
// gamedata/npc/genout/ss_2009_27_37 and gamedata/item/itemset6.txt.
const shopTitle = "地方特产品贩卖员";
const ingredients = [
  { id: 12141, name: "多多产的小黄瓜", index: 27, image: 24193, price: 100 },
  { id: 12209, name: "多多的好喝的水", index: 28, image: 24144, price: 120 },
] as const;
const firstPageEnd = EQUIP_SLOTS + 15;
const bagEnd = EQUIP_SLOTS + 45;

export function planCucumberJuice(view: QuestView | null) {
  if (!view || !view.inventory || !view.pets || view.moving || view.fighting || view.dialog || view.shop) {
    throw new Error("请在地图上停下并关闭当前窗口后运行料理");
  }
  const { inventory, pets } = view;
  const cooks = (pets.pets ?? []).filter(pet => pet.hp > 0 && pet.state !== "mail" && pet.state !== "ride" && pet.slot !== (pets.ride ?? 0));
  const pet = cooks.find(entry => cookingSkill(entry));
  const skill = pet && cookingSkill(pet);
  if (!pet || !skill) throw new Error("需要会料理的宠物。可在渔村饲育所向饲育员学习料理");

  const bag = inventory.items.filter(item => item.slot >= EQUIP_SLOTS && item.slot < bagEnd);
  const page = bag.filter(item => item.slot < firstPageEnd);
  const existing = ingredients.map(ingredient => page.find(item => item.id === ingredient.id && isCookingMaterial(item)));
  const missing = ingredients.filter((_, index) => !existing[index]);
  if (missing.some(ingredient => bag.some(item => item.id === ingredient.id))) {
    throw new Error("请先把小黄瓜和水移到第一页背包");
  }
  if (15 - page.length < missing.length || 45 - bag.length <= missing.length) {
    throw new Error("第一页需要放材料，背包还需留一个空格放料理结果");
  }
  const cost = missing.reduce((sum, ingredient) => sum + ingredient.price, 0);
  if (cost > (inventory.gold ?? 0)) throw new Error(`需要 ${cost} 石币购买材料`);
  return { petSlot: pet.slot, skillSlot: skill.slot, inventory, existing, missing };
}

function matchesIngredient(row: ShopItem | undefined, ingredient: typeof ingredients[number]): boolean {
  return !!row && !row.sealed && row.fame === -1 && simplified(row.name) === ingredient.name &&
    row.image === ingredient.image && row.price === ingredient.price;
}

export async function runCucumberJuice(port: QuestPort, signal: AbortSignal, progress: (message: string) => void): Promise<InvItem> {
  const plan = planCucumberJuice(port.view());
  if (plan.missing.length) {
    const { floor, x, y } = cucumberJuiceEntrance;
    const current = port.view();
    if (current?.floor !== floor || current.x !== x || current.y !== y) throw new Error("还未到达特产店入口");
    const { steps, lines } = parseQuestProgram([
      "W 0,0,东", "say 买", `waitdlg ${shopTitle},1,5`,
      ...plan.missing.map(ingredient => `buy ${ingredient.index},1`),
      `walkpos ${x},${y}`,
    ].join("\n"));
    const purchasePort: QuestPort = {
      ...port,
      buy(win, index, quantity) {
        if (plan.missing.some(ingredient => !matchesIngredient(win.items[ingredient.index - 1], ingredient))) {
          throw new Error("商店的料理材料或价格已变化");
        }
        return port.buy?.(win, index, quantity) ?? false;
      },
    };
    progress("正在核对并购买缺少的料理材料…");
    await runQuestSteps(steps, purchasePort, signal, undefined, lines);
  }

  const ready = planCucumberJuice(port.view());
  const slots = ready.existing.flatMap(item => item ? [item.slot] : []);
  if (slots.length !== ingredients.length) throw new Error("未能核对第一页的料理材料");
  progress("正在料理，等待服务器确认背包结果…");
  await runQuestSteps([{kind: "assaMix", petSlot: ready.petSlot, skillSlot: ready.skillSlot, slots}], port, signal);
  const after = port.view()?.inventory;
  const output = after && confirmedMixProduct(ready.inventory, after, slots);
  if (!output) throw new Error("无法核对料理结果");
  return output;
}

export function cucumberJuiceResult(item: InvItem): string {
  const name = simplified(item.name);
  if (item.id === productId) return `料理完成，获得${name}`;
  if (ingredients.some(ingredient => item.id === ingredient.id)) return `本次料理返还材料：${name}`;
  return `本次料理产出：${name}`;
}
