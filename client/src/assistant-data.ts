import type { BattleFighter, PetInfo, S2CBattleStart } from "./proto.gen.ts";

export const petLevelCap = 140;

export function levelOneEnemies(battle: S2CBattleStart): (BattleFighter & { minHp: number })[] {
  if (battle.pvp || battle.event || battle.watch) return [];
  const enemies = new Map<string, BattleFighter & { minHp: number }>();
  for (const fighter of battle.fighters) {
    if (fighter.level !== 1 || Math.floor(fighter.slot / 10) === Math.floor(battle.mySlot / 10)) continue;
    const key = fighter.sprite + ":" + fighter.name;
    const previous = enemies.get(key);
    if (previous) {
      previous.minHp = Math.min(previous.minHp, fighter.maxHp);
      previous.maxHp = Math.max(previous.maxHp, fighter.maxHp);
    } else {
      enemies.set(key, { ...fighter, minHp: fighter.maxHp });
    }
  }
  return [...enemies.values()];
}

export function petNickname(initial: readonly number[]): string {
  if (initial.length !== 4 || !initial.every(stat => Number.isSafeInteger(stat) && stat >= 0)) return "";
  const [atk, def, agi, hp] = initial;
  const nickname = [hp, atk, def, agi].join(".");
  return nickname.length <= 16 ? nickname : "";
}

export function batchPetNicknames(pets: readonly PetInfo[]): { slot: number; name: string }[] {
  return pets.flatMap(pet => {
    const name = petNickname(pet.ext?.init ?? []);
    return pet.canRename && !pet.guard && pet.state !== "mail" && name && name !== pet.freeName ? [{ slot: pet.slot, name }] : [];
  });
}

export function projectPet(initial: readonly number[], growth: readonly number[], level: number): number[] {
  if (initial.length !== 4 || growth.length !== 4 || !Number.isSafeInteger(level) || level < 1 || level > petLevelCap) return [];
  return initial.map((stat, index) => Math.round(stat + growth[index] * (level - 1) / 100));
}

export function csvCell(value: string | number): string {
  let text = String(value);
  if (typeof value === "string" && /^\s*[=+@\-]/.test(text)) text = "'" + text;
  return /[,"\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}
