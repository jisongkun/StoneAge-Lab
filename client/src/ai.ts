// 自动战斗的设定（额外新功能）。原版 ai_setting.cpp 的 AI 模式（固定顺序：首次精灵 → 补血 → 复活 → 补气 → 攻击）已经拿掉，
// 战斗一律由 aismart.ts 的智能战斗决定；这里只有设定的资料结构、预设值、读写（localStorage `sa.ai.<角色名>`）与旧格式的转换。
//
// 设定分两类：
//   · 开关与数值：补血时机（HP 低于几 % 就补）、打不过就逃跑、用精灵进攻、自动抓宠、自动丢肉；
//   · 人物与宠物的行动计划：第一回合、之后每回合各一个 AiAction——"智能判断"交给 smartChoose，或固定普通攻击 / 防御 /
//     某个精灵（人物，按名字找装备上的咒术）/ 某个技能（宠物，按名字找出战宠物的技能），加上对象（自己、宠物、主人、敌人、我方全体……，
//     "自动"按精灵 / 技能的范围选）。补血、复活、解状态、逃跑这些紧急的事永远先做，固定的行动是"没事时做什么"。
// 设定窗口在 aisetting.ts。

export type AiTarget = "auto" | "self" | "pet" | "owner" | "enemy" | "allies" | "enemies" | "all";
export const TARGET_LABEL: Record<AiTarget, string> = {
  auto: "自动", self: "自己", pet: "宠物", owner: "主人", enemy: "敌人", allies: "我方全体", enemies: "敌方全体", all: "全体",
};

/** 一个回合的行动：kind 是 auto（智能判断）、attack（普通攻击）、guard（防御）、magic（人物的精灵，name 是咒术名）、skill（宠物的技能，name 是技能名） */
export interface AiAction { kind: "auto" | "attack" | "guard" | "magic" | "skill"; name: string; target: AiTarget }

export interface AiSettings {
  v: 2;
  encounterDir: number; // -1 沿用自动选相邻格，0..7 为指定方向
  encounterDistance: number;
  encounterIntervalMs: number;
  presentation: "normal" | "server"; // 演出速度；快速战斗仍是独立开关
  autoDelayMs: number | null; // null 沿用现有自动出手等待
  resultHoldMs: number; // 0 为手动关闭
  healAt: number;      // 补血时机：HP 低于这个百分比就补（0..100，5 一格）
  escape: boolean;     // 打不过就逃跑
  magic: boolean;      // 智能判断时攻击精灵也算进候选
  capture: boolean;    // 自动抓符合条件的宠物
  captureName: string;
  captureMinHp: number | null;
  captureMaxHp: number | null;
  captureMinLevel: number;
  captureMaxLevel: number;
  meat: boolean;       // 战斗结束时把肉丢掉
  first: AiAction;     // 人物：第一回合
  then: AiAction;      // 人物：之后每回合
  petFirst: AiAction;  // 宠物：第一回合
  petThen: AiAction;   // 宠物：之后每回合
}

export const AUTO: AiAction = { kind: "auto", name: "", target: "auto" };

type CaptureFilters = Pick<AiSettings, "captureName" | "captureMinHp" | "captureMaxHp" | "captureMinLevel" | "captureMaxLevel">;

export function parseCaptureFilters(name: string, min: string, max: string, minLevel = "1", maxLevel = "1"): CaptureFilters | string {
  const bounds = [min.trim(), max.trim()];
  for (const value of bounds) {
    if (value && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1)) {
      return "耐久请输入正整数或留空";
    }
  }
  const [captureMinHp, captureMaxHp] = bounds.map(value => value ? Number(value) : null);
  if (captureMinHp !== null && captureMaxHp !== null && captureMinHp > captureMaxHp) return "下限不能大于上限";
  const levels = [minLevel.trim(), maxLevel.trim()];
  if (levels.some(value => !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1)) return "等级请输入正整数";
  const [captureMinLevel, captureMaxLevel] = levels.map(Number);
  if (captureMinLevel > captureMaxLevel) return "等级下限不能大于上限";
  return { captureName: name.trim(), captureMinHp, captureMaxHp, captureMinLevel, captureMaxLevel };
}

export function defaultAi(): AiSettings {
  return { v: 2, encounterDir: -1, encounterDistance: 1, encounterIntervalMs: 0, presentation: "server", autoDelayMs: null, resultHoldMs: 3000, healAt: 30, escape: true, magic: true, capture: false, meat: false,
    captureName: "", captureMinHp: null, captureMaxHp: null, captureMinLevel: 1, captureMaxLevel: 1,
    first: { ...AUTO }, then: { ...AUTO }, petFirst: { ...AUTO }, petThen: { ...AUTO } };
}

function action(x: unknown): AiAction {
  const a = x as Partial<AiAction> | undefined;
  const kinds = ["auto", "attack", "guard", "magic", "skill"], targets = Object.keys(TARGET_LABEL);
  if (!a || typeof a !== "object" || !kinds.includes(a.kind as string)) return { ...AUTO };
  return { kind: a.kind as AiAction["kind"], name: typeof a.name === "string" ? a.name : "", target: targets.includes(a.target as string) ? a.target as AiTarget : "auto" };
}

export function loadAi(name: string): AiSettings {
  const d = defaultAi();
  try {
    const s = JSON.parse(localStorage.getItem(`sa.ai.${name}`) ?? "null");
    if (!s || typeof s !== "object") return d;
    if (s.v === 2) {
      const n = (v: unknown, def: number) => typeof v === "number" && v >= 0 && v <= 100 ? Math.round(v / 5) * 5 : def;
      const b = (v: unknown, def: boolean) => typeof v === "boolean" ? v : def;
      const hp = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null;
      const captureMinHp = hp(s.captureMinHp), captureMaxHp = hp(s.captureMaxHp);
      const validRange = captureMinHp === null || captureMaxHp === null || captureMinHp <= captureMaxHp;
      const minLevel = hp(s.captureMinLevel), maxLevel = hp(s.captureMaxLevel);
      const validLevels = minLevel !== null && maxLevel !== null && minLevel <= maxLevel;
      return { v: 2, encounterDir: Number.isInteger(s.encounterDir) && s.encounterDir >= -1 && s.encounterDir <= 7 ? s.encounterDir : -1,
        encounterDistance: [1, 2, 3, 4, 5].includes(s.encounterDistance) ? s.encounterDistance : 1,
        encounterIntervalMs: [0, 500, 1000, 2000, 5000].includes(s.encounterIntervalMs) ? s.encounterIntervalMs : 0,
        presentation: s.presentation === "normal" ? "normal" : "server",
        autoDelayMs: [0, 500, 1000, 2000, 5000].includes(s.autoDelayMs) ? s.autoDelayMs : null,
        resultHoldMs: [0, 3000, 5000, 10000].includes(s.resultHoldMs) ? s.resultHoldMs : 3000,
        healAt: n(s.healAt, d.healAt), escape: b(s.escape, d.escape), magic: b(s.magic, d.magic), capture: b(s.capture, d.capture),
        captureName: typeof s.captureName === "string" ? s.captureName.trim().slice(0, 40) : d.captureName,
        captureMinHp: validRange ? captureMinHp : d.captureMinHp, captureMaxHp: validRange ? captureMaxHp : d.captureMaxHp,
        captureMinLevel: validLevels ? minLevel : 1, captureMaxLevel: validLevels ? maxLevel : 1,
        meat: b(s.meat, d.meat), first: action(s.first), then: action(s.then), petFirst: action(s.petFirst), petThen: action(s.petThen) };
    }
    // 旧格式（原版的 method / target / limit / other）：留下数值与开关，行动计划用预设
    if (Array.isArray(s.limit) && Array.isArray(s.other)) {
      const lim = Number(s.limit[0]);
      if (lim >= 0 && lim <= 100) d.healAt = Math.round(lim / 5) * 5;
      d.meat = !!s.other[0]; d.capture = !!s.other[1];
      if (s.other.length > 3) d.escape = !!s.other[3];
      if (s.other.length > 4) d.magic = !!s.other[4];
    }
  } catch { /* 存不了或坏掉就用预设 */ }
  return d;
}

export function saveAi(name: string, s: AiSettings) {
  try { localStorage.setItem(`sa.ai.${name}`, JSON.stringify(s)); } catch { /* 无痕模式等存不了就算了 */ }
}

/** 送出的指令（battle.ts 换成 BattleCommand / BattlePetCommand） */
export interface AiCommand {
  kind: "magic" | "item" | "attack" | "guard" | "capture" | "escape" | "none" | "skip";
  target: number;
  item: number;
  label: string;         // 播放时右下角显示的字
  chat: string[];        // 聊天栏的提示
  pet: [number, number]; // "W|技能|目标"，-1 是 FF
  key?: string;          // 学习用：这次行动的种类（aismart.ts AiMemory）
  petKey?: string;
}
