import { EQUIP_SLOTS, cookingSkill, isCookingMaterial } from "./items.ts";
import { simplified } from "./localization.ts";
import type { InvItem, ShopItem } from "./proto.gen.ts";
import { confirmedMixProduct, runQuestSteps, type QuestPort, type QuestView } from "./quest-runner.ts";
import { parseQuestProgram } from "./quest-script.ts";

export const cucumberJuiceEntrance = { floor: 2009, x: 25, y: 37 } as const;
type Ingredient = { id: number; name: string; index: number; image: number; price: number; shop: "specialty" | "fish" | "meat" };
type Recipe = { entrance: { floor: number; x: number; y: number }; productId: number; ingredients: readonly Ingredient[] };
const shops = {
  specialty: { x: 25, y: 37, title: "地方特产品贩卖员" },
  fish: { x: 25, y: 17, title: "超商的鱼店" },
  meat: { x: 25, y: 15, title: "超商的肉店" },
} as const;
const fish: Ingredient = {id: 12065, name: "高级鱼", index: 4, image: 24088, price: 150, shop: "fish"};
// gamedata/npc/genout/ss_2009_27_{15,17,37} and gamedata/item/itemset6.txt.
export const cookingRecipes = {
  "cucumber-juice": { entrance: cucumberJuiceEntrance, productId: 12871, ingredients: [
    {id: 12141, name: "多多产的小黄瓜", index: 27, image: 24193, price: 100, shop: "specialty"},
    {id: 12209, name: "多多的好喝的水", index: 28, image: 24144, price: 120, shop: "specialty"},
  ] },
  "marinus-sashimi": { entrance: {floor: 2009, x: 25, y: 17}, productId: 12808, ingredients: [
    fish,
    {id: 12069, name: "毛蟹", index: 8, image: 24270, price: 150, shop: "fish"},
    {id: 12073, name: "大王花枝", index: 12, image: 24250, price: 120, shop: "fish"},
    {id: 12077, name: "活跳跳章鱼", index: 16, image: 24272, price: 120, shop: "fish"},
    {id: 12081, name: "高级玛丽娜丝虾", index: 20, image: 24268, price: 150, shop: "fish"},
  ] },
  "marinus-roe": { entrance: {floor: 2009, x: 25, y: 17}, productId: 12914, ingredients: [
    fish,
    {id: 12053, name: "高级的蛋", index: 8, image: 24081, price: 25, shop: "meat"},
  ] },
} as const satisfies Record<string, Recipe>;
const firstPageEnd = EQUIP_SLOTS + 15;
const bagEnd = EQUIP_SLOTS + 45;

export function planCooking(recipe: Recipe, view: QuestView | null) {
  if (!view || !view.inventory || !view.pets || view.moving || view.fighting || view.dialog || view.shop) {
    throw new Error("请在地图上停下并关闭当前窗口后运行料理");
  }
  const { inventory, pets } = view;
  const cooks = (pets.pets ?? []).filter(pet => pet.hp > 0 && pet.state !== "mail" && pet.state !== "ride" && pet.slot !== (pets.ride ?? 0));
  const pet = cooks.find(entry => cookingSkill(entry));
  const skill = pet && cookingSkill(pet);
  if (!pet || !skill) throw new Error("需要会料理的宠物。可在渔村饲育所向饲育员学习料理");

  const bag = (inventory.items ?? []).filter(item => item.slot >= EQUIP_SLOTS && item.slot < bagEnd);
  const page = bag.filter(item => item.slot < firstPageEnd);
  const existing = recipe.ingredients.map(ingredient => page.find(item => item.id === ingredient.id && isCookingMaterial(item)));
  const missing = recipe.ingredients.filter((_, index) => !existing[index]);
  if (missing.some(ingredient => bag.some(item => item.id === ingredient.id))) {
    throw new Error("请先把料理材料移到第一页背包");
  }
  if (15 - page.length < missing.length || 45 - bag.length <= missing.length) {
    throw new Error("第一页需要放材料，背包还需留一个空格放料理结果");
  }
  const cost = missing.reduce((sum, ingredient) => sum + ingredient.price, 0);
  if (cost > (inventory.gold ?? 0)) throw new Error(`需要 ${cost} 石币购买材料`);
  return { petSlot: pet.slot, skillSlot: skill.slot, inventory, existing, missing };
}

export function planCucumberJuice(view: QuestView | null) { return planCooking(cookingRecipes["cucumber-juice"], view); }

function matchesIngredient(row: ShopItem | undefined, ingredient: Ingredient): boolean {
  return !!row && !row.sealed && row.fame === -1 && simplified(row.name) === ingredient.name &&
    row.image === ingredient.image && row.price === ingredient.price;
}

export async function runCooking(recipe: Recipe, port: QuestPort, signal: AbortSignal, progress: (message: string) => void): Promise<InvItem> {
  const plan = planCooking(recipe, port.view());
  if (plan.missing.length) {
    const { floor, x, y } = recipe.entrance;
    const current = port.view();
    if (current?.floor !== floor || current.x !== x || current.y !== y) throw new Error("还未到达料理材料店入口");
    for (const shopKey of [...new Set(plan.missing.map(ingredient => ingredient.shop))]) {
      const shop = shops[shopKey];
      const toBuy = plan.missing.filter(ingredient => ingredient.shop === shopKey);
      // 柜台与角色在同一地图行。游戏的「东北」对应坐标 x+1、y 不变。
      const { steps, lines } = parseQuestProgram([
        `walkpos ${shop.x},${shop.y}`, "W 0,0,东北", "say 买", `waitdlg ${shop.title},1,5`,
        ...toBuy.map(ingredient => `buy ${ingredient.index},1`),
        `walkpos ${shop.x},${shop.y}`,
      ].join("\n"));
      const purchasePort: QuestPort = {
        ...port,
        buy(win, index, quantity) {
          if (toBuy.some(ingredient => !matchesIngredient(win.items[ingredient.index - 1], ingredient))) {
            throw new Error("商店的料理材料或价格已变化");
          }
          return port.buy?.(win, index, quantity) ?? false;
        },
      };
      progress("正在核对并购买缺少的料理材料…");
      await runQuestSteps(steps, purchasePort, signal, undefined, lines);
    }
  }

  const ready = planCooking(recipe, port.view());
  const slots = ready.existing.flatMap(item => item ? [item.slot] : []);
  if (slots.length !== recipe.ingredients.length) throw new Error("未能核对第一页的料理材料");
  progress("正在料理，等待服务器确认背包结果…");
  await runQuestSteps([{kind: "assaMix", petSlot: ready.petSlot, skillSlot: ready.skillSlot, slots}], port, signal);
  const after = port.view()?.inventory;
  const output = after && confirmedMixProduct(ready.inventory, after, slots);
  if (!output) throw new Error("无法核对料理结果");
  return output;
}

export function runCucumberJuice(port: QuestPort, signal: AbortSignal, progress: (message: string) => void): Promise<InvItem> {
  return runCooking(cookingRecipes["cucumber-juice"], port, signal, progress);
}

export function cookingResult(recipe: Recipe, item: InvItem): string {
  const name = simplified(item.name);
  if (item.id === recipe.productId) return `料理完成，获得${name}`;
  if (recipe.ingredients.some(ingredient => item.id === ingredient.id)) return `本次料理返还材料：${name}`;
  return `本次料理产出：${name}`;
}

export function cucumberJuiceResult(item: InvItem): string { return cookingResult(cookingRecipes["cucumber-juice"], item); }
