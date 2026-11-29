import { cookingRecipes } from "./quest-cucumber-juice.ts";
import type { QuestPreset } from "./quest-panel.ts";
import type { QuestTrial } from "./quest-trial.ts";

const verifiedGuides = {
  yam: "quest-mission-v182-001",
  friendship: "quest-mission-v182-003",
  adult: "quest-mission-v182-009",
  fishing: "quest-mission-v182-011",
  bandit: "quest-mission-v182-014",
  lumber: "quest-mission-v182-018",
  herb: "quest-mission-v182-024",
  "five-brothers": "guide-five-brothers-answers-rewards",
  "dream-cave": "quest-mission-v182-031",
  "dragon-cave": "quest-mission-v182-021",
  marju: "quest-mission-v182-004",
  "fire-festival": "quest-mission-v40-001",
  john: "quest-mission-v182-023",
  "fire-warrior": "quest-mission-v40-002",
  "salt-mine": "quest-mission-v30-008",
} as const satisfies Partial<Record<QuestPreset, string>>;
const verifiedPresets = new Map<string, QuestPreset>(
  Object.entries(verifiedGuides).map(([preset, guide]) => [guide, preset as keyof typeof verifiedGuides]),
);
const otherGuides: Partial<Record<QuestPreset, string>> = {
  geya: "quest-mission-v182-019",
  "geya-collect-shells": "quest-mission-v182-019",
  "marinus-sashimi": "guide-cooking-luxury-sashimi",
  "marinus-roe": "guide-cooking-roe",
};
const archiveGuidesByFilename = new Map([
  ["蓝龟-水城.txt", "guide-blue-turtle-water-dragon-cave"],
  ["(6.0)抓蓝飞（达那）.sec", "guide-blue-fly-dana-cave"],
  ["Δ黑乌力→避难洞窟Δ.sec", "quest-mission-v20-001"],
  ["４(散).千里寻猪@风城→伊塔工作室.sec", "quest-mission-v40-005"],
  ["６(散).贪婪林务局长@风城→林务局.sec", "quest-mission-v40-006"],
  ["§焰红装备１§(加加／多多).sec", "guide-coral-equipment-refining"],
  ["§苍绿装备２§(加加).sec", "guide-coral-equipment-refining"],
  ["神秘老人の找奇特石头（幻影之界1F）.sec", "quest-mission-v30-004"],
  ["§金飞航空—PC团老大§.sec", "quest-mission-v30-003"],
  ["抓贝洛宝利（萨村）.sec", "quest-mission-v182-013"],
  ["2级血材料（卡坦）.sec", "quest-mission-v182-013"],
  ["(6.0)抓白猩猩（福村）.sec", "guide-feather-shops-jilu"],
  ["(6.0)抓黄鲨鱼（福村）.sec", "guide-feather-shops-jilu"],
  ["黑乌力→找泰坦文件.sec", "quest-mission-v20-002"],
  ["封印1F-封印之间【修正】.sec", "quest-mission-v25-003"],
  ["封印回程【修正】.sec", "quest-mission-v25-003"],
  ["封印迷宫8F-1F.sec", "quest-mission-v25-003"],
]);

export function verifiedKnowledgePreset(id: string): QuestPreset | null {
  return verifiedPresets.get(id) ?? null;
}

export function presetGuide(preset: QuestPreset): string | undefined {
  return (verifiedGuides as Partial<Record<QuestPreset, string>>)[preset] ?? otherGuides[preset]
    ?? (Object.hasOwn(cookingRecipes, preset) ? "guide-cooking-first-meal" : undefined);
}

export function archiveGuide(trial: QuestTrial): string | undefined {
  if (trial.sourcePaths.some(path => path.split("/").includes("『找机暴』"))) return "guide-mechanical-tyrannosaur-licence";
  if (trial.sourcePaths.some(path => path.split("/").includes("动物园任务"))) return "quest-mission-v30-001";
  for (const path of trial.sourcePaths) {
    const guide = archiveGuidesByFilename.get(path.split("/").at(-1) ?? "");
    if (guide) return guide;
  }
  if (trial.steps.some(step => step.kind === "stwTileWarp" && step.floor === 817)) return "guide-tear-sea-underwater";
  const floors = new Set(trial.steps.flatMap(step => step.kind === "waitmap" ? [step.floor] : []));
  if (floors.has(31705) && floors.has(31706)) return "guide-five-brothers-answers-rewards";
  if ([...floors].some(floor => floor >= 10001 && floor <= 10007)) return "quest-mission-v182-008";
  if (floors.has(40) && [31301, 31401, 31501].some(floor => floors.has(floor))) return "guide-chinuyi-sea-passage";
  if (trial.steps.some(step => step.kind === "stwWarp" && step.floor === 31903)) return "guide-quarry-permission-gate";
  if (trial.steps.some(step => step.kind === "stwWarp" && step.floor === 300)) return "guide-dark-cave-warp-guards";
  const guard = trial.steps.find(step => step.kind === "stwGuard");
  if (guard?.floor === 100) return "guide-road-guard-ganzo";
  if (guard?.floor === 200) return "guide-road-guard-kinzo";
}
