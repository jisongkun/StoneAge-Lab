import { simplifyCharacters } from "./localization.ts";

// itemset6.txt: single-person, consumable ITEM_useWarp feathers (argument 0).
// Descriptions are used only for conservative offline candidate classification;
// runtime matching always inspects the actual inventory.
export const featherDestinations: Record<number, readonly [number, number, number, string]> = {
  13061: [1000, 92, 99, "萨姆吉尔村"], 13062: [2000, 65, 58, "玛丽娜丝渔村"],
  13063: [3000, 94, 97, "加加村"], 13064: [4000, 66, 55, "卡鲁它那村"],
  13065: [5000, 45, 53, "福尔德村"], 13066: [3400, 63, 48, "奇喀喀村"],
  13067: [5106, 20, 36, "达那村"], 13068: [1100, 48, 91, "柯奥村"],
  13069: [3100, 81, 70, "塔姆塔姆村"], 13070: [1400, 74, 104, "卡坦村"],
  13071: [3300, 69, 51, "乌鲁力村"], 13072: [1300, 27, 23, "霍特尔村"],
  13073: [3200, 47, 60, "多多村"],
};

export function mayMatchFeather(text: string): boolean {
  const literal = simplifyCharacters(text);
  return Object.values(featherDestinations).some(([, , , place]) =>
    "精灵的羽毛".includes(literal) || (`可单人瞬间飞行至${place}`).includes(literal));
}

/** Complete registered destination phrases only; no truncated place names. */
export function isFeatherPlaceText(text: string, place: string): boolean {
  const literal = simplifyCharacters(text), destination = simplifyCharacters(place);
  return literal === destination || literal === `飞行至${destination}` || literal === `可单人瞬间飞行至${destination}`;
}

export function mayMatchExactFeather(text: string): boolean {
  return simplifyCharacters(text) === "精灵的羽毛" ||
    Object.values(featherDestinations).some(([, , , place]) => isFeatherPlaceText(text, place));
}
