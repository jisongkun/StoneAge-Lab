import type { RoutePoint, RouteSegment, S2CNpcWindow, S2CShopWindow, S2CInventory, InvItem, S2CPets, PetInfo, S2CPetSkillResult, S2CStatus } from "./proto.gen.ts";
import type { QuestStep } from "./quest-script.ts";
import { simplified, simplifyCharacters } from "./localization.ts";
import { isAssaCaptureLevel, isAssaCaptureName, isAssaSolarText, isPlainAssaItemText, isPlainAssaPetName, isPlainAssaPetText, isPlainAssaSay, isPlainStwSay, isSupportedBareAssaUseItem, type AssaCaptureTarget } from "./quest-assa.ts";
import { EQUIP_SLOTS } from "./items.ts";
import { featherDestinations, isFeatherPlaceText } from "./quest-feathers.ts";
import { consumableMode, mayMatchConsumable } from "./quest-consumables.ts";
import { stwBattleGuard, type StwBattleGuard } from "./quest-stw-guard.ts";
import { stwWarp } from "./quest-stw-warp.ts";
import { stwShopPurchase } from "./quest-stw-shop.ts";

export interface QuestView {
  floor: number;
  x: number;
  y: number;
  moving: boolean;
  fighting: boolean;
  battleRound?: number;
  corrected: number;
  floorRevision?: number;
  direction?: number;
  quickBattle?: boolean;
  dialog: S2CNpcWindow | null;
  shop?: S2CShopWindow | null;
  inventory?: S2CInventory | null;
  status?: S2CStatus | null;
  pets?: S2CPets | null;
}

export interface QuestPort {
  view(): QuestView | null;
  walk(x: number, y: number, direct?: boolean): "loading" | "started" | "blocked";
  interact(x: number, y: number, npcName?: string): number | null;
  turn?(direction: number): boolean;
  setQuickBattle?(enabled: boolean): boolean;
  setAutoCapture?(enabled: boolean): boolean;
  setCaptureTarget?(target: AssaCaptureTarget): boolean;
  setStwAutoEscape?(enabled: boolean, signal: AbortSignal): boolean;
  stwGuardActor?(target: StwBattleGuard): number | null | undefined;
  fightStwGuard?(target: StwBattleGuard, start: () => Promise<void>, signal: AbortSignal): Promise<void>;
  clearChat?(): boolean;
  printNotice?(text: string, color?: number): boolean;
  reply(window: S2CNpcWindow, button: number, data: string): boolean;
  say?(text: string, color?: number): boolean;
  openStwShop?(x: number, y: number, title: string): number | null;
  buy?(window: S2CShopWindow, index: number, quantity: number): boolean;
  useWarpItem?(inventory: S2CInventory, item: InvItem): boolean;
  useConsumableItem?(inventory: S2CInventory, item: InvItem): boolean;
  closeShop?(window: S2CShopWindow): boolean;
  renamePet?(pets: S2CPets, slot: number, name: string): boolean;
  setBattlePet?(pets: S2CPets, slot: number, state?: "battle" | "rest"): boolean;
  moveItem?(inventory: S2CInventory, from: number, to: number): boolean;
  mix?(inventory: S2CInventory, pets: S2CPets, petSlot: number, skillSlot: number, slots: readonly number[], signal: AbortSignal,
    inventoryRevision?: number): Promise<{ result: S2CPetSkillResult; inventory: S2CInventory }>;
  stop(): void;
}

// Protocol zero values and empty lists are omitted by the Go JSON encoder.
function petRoster(pets: S2CPets | null | undefined): PetInfo[] {
  if (!pets || !Array.isArray(pets.pets ?? [])) throw new Error("宠物数据不可用");
  const all = pets.pets ?? [], slots = all.map(p => p.slot ?? 0);
  if (slots.some(n => !Number.isInteger(n) || n < 0 || n > 4) || new Set(slots).size !== slots.length) throw new Error("宠物栏数据无效");
  return all;
}
function petAt(pets: S2CPets | null | undefined, slot: number): PetInfo | undefined {
  if (!Number.isInteger(slot) || slot < 0 || slot > 4) throw new Error("宠物数据不可用");
  return petRoster(pets).find(p => (p.slot ?? 0) === slot);
}
function checkedPetSkill(pets: S2CPets | null | undefined, petSlot: number, skillSlot: number, skillId: number): boolean {
  if (!pets || pets.t !== "Pets" || !Number.isInteger(petSlot) || petSlot < 0 || petSlot > 4 ||
      !Number.isInteger(skillSlot) || skillSlot < 0 || skillSlot > 6 || (skillId !== 200 && skillId !== 201) ||
      (pets.pets !== undefined && !Array.isArray(pets.pets))) throw new Error("宠物数据不可用");
  const entries = pets.pets ?? [];
  const slots = entries.map(p => p && typeof p === "object" && !Array.isArray(p) && p.slot !== null ? (p.slot ?? 0) : NaN);
  if (slots.some(slot => !Number.isInteger(slot) || slot < 0 || slot > 4) || new Set(slots).size !== slots.length) throw new Error("宠物栏数据无效");
  const pet = entries[slots.indexOf(petSlot)];
  if (!pet) return false;
  if (pet.skills !== undefined && !Array.isArray(pet.skills)) throw new Error("宠物技能数据无效");
  const skills = pet.skills ?? [];
  const skillSlots = skills.map(s => s && typeof s === "object" && !Array.isArray(s) && s.slot !== null ? (s.slot ?? 0) : NaN);
  if (skillSlots.some(slot => !Number.isInteger(slot) || slot < 0 || slot > 6) || new Set(skillSlots).size !== skillSlots.length ||
      skills.some(s => s.id === null || !Number.isSafeInteger(s.id ?? 0) || (s.id ?? 0) < 0)) throw new Error("宠物技能数据无效");
  const skill = skills[skillSlots.indexOf(skillSlot)];
  return !!skill && (skill.id ?? 0) === skillId;
}
function idleForPet(view: QuestView): boolean { return !view.moving && !view.fighting && !view.dialog && !view.shop; }

const canonicalItem = (item: InvItem) => JSON.stringify(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)));
const inventoryItemList = (items: InvItem[]) => JSON.stringify(items.map(canonicalItem).sort());

// A single newly marked item must explain the entire inventory delta after
// consuming one from every selected slot. An unmarked stack is ambiguous.
export function confirmedMixProduct(before: S2CInventory, after: S2CInventory, slots: readonly number[]): InvItem | undefined {
  if ((after.gold ?? 0) !== (before.gold ?? 0) || !validInventory(after)) return;
  const selected = new Set(slots);
  const expected = before.items.flatMap(item => selected.has(item.slot)
    ? item.pile === 1 ? [] : [{...item, pile: item.pile - 1}]
    : [item]);
  const expectedText = inventoryItemList(expected);
  return after.items.find((item, index) => {
    const old = before.items.find(entry => entry.slot === item.slot);
    return item.slot >= EQUIP_SLOTS && item.slot < EQUIP_SLOTS + 45 && item.merged === true && item.pile === 1 &&
      (!old || canonicalItem(old) !== canonicalItem(item)) && inventoryItemList(after.items.filter((_, i) => i !== index)) === expectedText;
  });
}

function validInventory(inventory: S2CInventory): boolean {
  if (!Array.isArray(inventory.items) || !Number.isSafeInteger(inventory.gold ?? 0)) return false;
  const slots = inventory.items.map(item => item.slot ?? 0);
  return new Set(slots).size === slots.length && inventory.items.every(item => Number.isInteger(item.slot ?? 0) && (item.slot ?? 0) >= 0 && (item.slot ?? 0) < EQUIP_SLOTS + 45 &&
    Number.isSafeInteger(item.id) && item.id > 0 && Number.isSafeInteger(item.pile) && item.pile >= 1);
}

// The server swaps slots, or transfers a positive number between matching IDs.
// Check the entire inventory so unrelated updates cannot masquerade as a reply.
function confirmedItemMove(before: S2CInventory, after: S2CInventory, from: number, to: number): boolean {
  if (after.t !== "Inventory" || !validInventory(after) || (after.gold ?? 0) !== (before.gold ?? 0)) return false;
  const source = before.items.find(item => item.slot === from), target = before.items.find(item => item.slot === to);
  if (!source) return false;
  const same = (a: InvItem | undefined, b: InvItem | undefined) => !a || !b ? a === b : canonicalItem(a) === canonicalItem(b);
  const elsewhere = (inventory: S2CInventory) => inventoryItemList(inventory.items.filter(item => item.slot !== from && item.slot !== to));
  if (elsewhere(before) !== elsewhere(after)) return false;
  const resultFrom = after.items.find(item => item.slot === from), resultTo = after.items.find(item => item.slot === to);
  if (same(resultFrom, target && {...target, slot: from}) && same(resultTo, {...source, slot: to})) return true;
  if (!target || source.id !== target.id || !resultTo) return false;
  const transferred = resultTo.pile - target.pile;
  return Number.isSafeInteger(transferred) && transferred > 0 && transferred <= source.pile &&
    same(resultTo, {...target, pile: target.pile + transferred}) &&
    same(resultFrom, transferred === source.pile ? undefined : {...source, pile: source.pile - transferred});
}

const buttons = { OK: 1, CANCEL: 2, YES: 4, NO: 8, PREVIOUS: 16, NEXT: 32 };
const maxInstructions = 10000;
class QuestTimeout extends Error {}

function compareAmount(value: number, operator: string, expected: number): boolean | undefined {
  const results: Record<string, boolean> = {
    "=": value === expected, "!=": value !== expected,
    "<": value < expected, "<=": value <= expected,
    ">": value > expected, ">=": value >= expected,
  };
  return Object.hasOwn(results, operator) ? results[operator] : undefined;
}

function sleep(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    signal.addEventListener("abort", abort, { once: true });
  });
}

function nextTick(signal: AbortSignal): Promise<void> { return sleep(40, signal); }

async function wait<T>(
  check: () => T | undefined,
  timeout: number,
  error: string,
  signal: AbortSignal,
): Promise<T> {
  const end = performance.now() + timeout;
  while (true) {
    signal.throwIfAborted();
    const result = check();
    if (result !== undefined) return result;
    if (performance.now() >= end) throw new QuestTimeout(error);
    await nextTick(signal);
  }
}

function matchesDialog(dialog: S2CNpcWindow, match: string | number): boolean {
  if (typeof match === "number") return dialog.seq === match;
  const text = simplified(dialog.text).toLowerCase();
  return match.split("|").some(part => text.includes(simplified(part).toLowerCase()));
}

function dialogReply(dialog: S2CNpcWindow, choice: Extract<QuestStep, { kind: "button" }>["choice"]) {
  if (typeof choice === "number") {
    const lines = dialog.text.split("\n");
    const start = /^[0-7]$/.test(lines[0] ?? "") ? Number(lines[0]) + 1 : 1;
    if (dialog.kind !== "select" || start + choice - 1 >= lines.length || !lines[start + choice - 1]?.trim()) {
      throw new Error("当前对话没有这个选项");
    }
    return [0, String(choice)] as const;
  }
  const button = buttons[choice];
  if (!(dialog.buttons & button)) throw new Error("当前对话没有 " + choice + " 按钮");
  return [button, ""] as const;
}

export type QuestResume = (signal: AbortSignal, message?: string) => Promise<void>;

export async function runQuestSteps(
  steps: readonly QuestStep[],
  port: QuestPort,
  signal: AbortSignal,
  progress?: (index: number, step: QuestStep) => void,
  lines?: readonly number[],
  requestResume?: QuestResume,
  resolveNearpos?: (signal: AbortSignal, phase?: "afterPrelude") => Promise<number | null>,
  deferredNearpos?: {index: number; firstWalk: number},
): Promise<void> {
  let npc: number | null = null;
  let matched: S2CNpcWindow | null = null;
  let assaMatched: S2CNpcWindow | null = null;
  let buyShop: S2CShopWindow | null = null;
  let purchasedShop: S2CShopWindow | null = null;
  type Anchor = Pick<QuestView, "floor" | "x" | "y" | "corrected" | "floorRevision">;
  const anchor = (v: QuestView): Anchor => ({floor: v.floor, x: v.x, y: v.y, corrected: v.corrected, floorRevision: v.floorRevision});
  const stable = (v: QuestView, a: Anchor) => !v.moving && !v.fighting && v.floor === a.floor && v.x === a.x && v.y === a.y && v.corrected === a.corrected && v.floorRevision === a.floorRevision;
  let observation: { dialog: S2CNpcWindow | null; shop: S2CShopWindow | null; npc: number | null; anchor: Anchor } | null = null;
  let npcAnchor: Anchor | null = null;
  let assaAnchor: Anchor | null = null;
  let mapWaitTimeout: number | undefined;
  function view() {
    const current = port.view();
    if (!current) throw new Error("当前角色已离开游戏");
    return current;
  }
  function checkJump(target: number, relative?: true) {
    if (!Number.isInteger(target) || target < 0 || target >= steps.length || (!relative && steps[target].kind !== "label")) {
      throw new Error("跳转目标无效");
    }
  }

  let currentLine: number | undefined;
  try {
    let executed = 0;
    let pendingNearpos: number | undefined;
    const returns: number[] = [];
    const hasJumps = steps.some(step => "target" in step || ((step.kind === "waitmap" || step.kind === "assaWaitdlg") && step.onTimeout !== undefined));
    for (let index = 0; index < steps.length; index++) {
      signal.throwIfAborted();
      if (pendingNearpos !== undefined) {
        if (index !== pendingNearpos) pendingNearpos = undefined;
        else if (index === deferredNearpos?.firstWalk) {
          if (!resolveNearpos) throw new Error("nearpos 尚未解析路线起点");
          currentLine = lines?.[index];
          const target = await resolveNearpos(signal, "afterPrelude");
          signal.throwIfAborted();
          if (target === null || !Number.isInteger(target) || target < index || target >= steps.length || steps[target].kind !== "walk") throw new Error("nearpos 路线起点无效");
          index = target;
          pendingNearpos = undefined;
        } else pendingNearpos++;
      }
      currentLine = lines?.[index];
      if (++executed > maxInstructions) throw new Error(`任务超过 ${maxInstructions} 条指令，已停止`);
      // Yield so even a tight label/goto loop can be stopped by the player.
      if (hasJumps && executed % 64 === 0) await sleep(0, signal);
      const step = steps[index];
      progress?.(index, step);
      signal.throwIfAborted();
      if (!["label", "delay", "say", "dir", "assaWaitdlg", "assaButton", "assaPrint", "stwClearChat"].includes(step.kind)) observation = null;
      if (!["label", "delay", "assaButton", "assaPrint", "stwClearChat"].includes(step.kind)) assaMatched = null;
      if (!["label", "delay", "assaBuy", "walk", "assaPrint", "stwClearChat"].includes(step.kind)) { buyShop = null; purchasedShop = null; }
      switch (step.kind) {
        case "stwStart": {
          if (!Number.isSafeInteger(step.floor) || step.floor < 1 || step.floor > 65535 ||
              ![step.x, step.y].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 1499) ||
              typeof step.message !== "string" || !step.message.trim() || step.message.length > 2000 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(step.message)) {
            throw new Error("STW 起点无效");
          }
          const current = view();
          if (current.moving || current.fighting || current.floor !== step.floor || current.x !== step.x || current.y !== step.y) throw new Error(step.message);
          break;
        }
        case "assaNearPos": {
          if (!resolveNearpos) throw new Error("nearpos 尚未解析路线起点");
          if (index === deferredNearpos?.index) {
            pendingNearpos = index + 1;
            break;
          }
          const target = await resolveNearpos(signal);
          signal.throwIfAborted();
          if (target === null) break;
          if (!Number.isInteger(target) || target <= index || target >= steps.length || steps[target].kind !== "walk") throw new Error("nearpos 路线起点无效");
          index = target - 1;
          break;
        }
        case "assaAutoCapture":
          await wait(() => idleForPet(view()) ? true : undefined, 5000, "角色还不能设置自动抓宠", signal);
          signal.throwIfAborted();
          if (typeof step.enabled !== "boolean" || !port.setAutoCapture?.(step.enabled)) throw new Error("当前角色无法设置自动抓宠");
          break;
        case "assaCaptureTarget": {
          const target = "name" in step ? { name:step.name } : { level:step.level };
          if ("name" in target ? !isAssaCaptureName(target.name) : !isAssaCaptureLevel(target.level)) throw new Error("捕捉目标无效");
          await wait(() => idleForPet(view()) ? true : undefined, 5000, "角色还不能设置捕捉目标", signal);
          signal.throwIfAborted();
          if (!port.setCaptureTarget?.(target)) throw new Error("无法保存捕捉目标。请关闭抓宠设置并检查网页存储");
          break;
        }
        case "stwAutoEscape":
          await wait(() => !view().moving && !view().fighting ? true : undefined, 5000, "角色还不能设置自动逃跑", signal);
          if (!port.setStwAutoEscape?.(step.enabled, signal)) throw new Error("当前角色无法设置自动逃跑");
          break;
        case "stwWarp": {
          const warp = stwWarp(step.floor,step.x,step.y), current = view();
          if (!warp || current.floor !== step.floor || current.x !== step.x || current.y !== step.y ||
              current.moving || current.fighting || current.dialog || current.shop || !Number.isSafeInteger(current.floorRevision)) {
            throw new Error("尚未到达传送守卫面前");
          }
          const from = anchor(current), npc = port.interact(warp.npc.x,warp.npc.y);
          if (npc === null) throw new Error("无法确认传送守卫");
          const window = await wait(() => {
            const next = view(), dialog = next.dialog;
            if (!stable(next,from) || next.shop) throw new Error("守卫对话期间角色状态已变化");
            if (!dialog) return undefined;
            if (dialog.id !== npc || dialog.kind !== "message" || dialog.seq !== 271 || dialog.buttons !== (buttons.YES | buttons.NO) ||
                !simplified(dialog.text).includes(warp.prompt)) throw new Error("守卫未允许通行");
            return dialog;
          },5000,"未收到传送守卫对话",signal);
          signal.throwIfAborted();
          const before = view();
          if (!stable(before,from) || before.dialog !== window || !port.reply(window,buttons.YES,"")) throw new Error("传送守卫对话已变化");
          await wait(() => {
            const next = view();
            if (next.dialog || next.shop || next.moving || next.fighting || !Number.isSafeInteger(next.floorRevision)) {
              throw new Error("传送期间角色或窗口已变化");
            }
            if (next.floorRevision === from.floorRevision) {
              if (!stable(next,from)) throw new Error("传送回执前角色状态已变化");
              return undefined;
            }
            if (next.floor !== warp.to.floor || next.x !== warp.to.x || next.y !== warp.to.y) throw new Error("守卫传送落点不符");
            return true;
          },5000,"等待守卫传送回执超时",signal);
          break;
        }
        case "stwGuard": {
          const guard = stwBattleGuard(step.floor, step.x, step.y);
          const current = view();
          if (!guard || current.floor !== step.floor || current.x !== step.x || current.y !== step.y ||
              current.moving || current.fighting || current.dialog || current.shop) throw new Error("尚未到达战斗守卫面前");
          const actor = port.stwGuardActor?.(guard);
          if (actor === null) break;
          if (actor === undefined || !port.fightStwGuard || port.interact(guard.at.x, guard.at.y) !== actor) throw new Error("无法确认战斗守卫");
          const from = anchor(current);
          const window = await wait(() => {
            const next = view();
            if (!stable(next, from) || next.shop) throw new Error("守卫对话期间角色状态已变化");
            const dialog = next.dialog;
            if (!dialog) return undefined;
            if (dialog.id !== actor || dialog.seq !== 281 || dialog.kind !== "message" || dialog.buttons !== (buttons.YES | buttons.NO) ||
                simplified(dialog.text).trim() !== guard.prompt) throw new Error("守卫未打开预期的挑战对话");
            return dialog;
          }, 5000, "未收到守卫挑战对话", signal);
          await port.fightStwGuard(guard, async () => {
            signal.throwIfAborted();
            const latest = view();
            if (!stable(latest, from) || latest.dialog !== window || !port.reply(window, buttons.YES, "")) throw new Error("守卫挑战对话已变化");
          }, signal);
          await wait(() => {
            if (!stable(view(), from)) throw new Error("确认守卫让路时角色状态已变化");
            return port.stwGuardActor?.(guard) === null ? true : undefined;
          }, 5000, "未确认守卫让路", signal);
          break;
        }
        case "stwMapWait":
          mapWaitTimeout = step.milliseconds;
          break;
        case "stwClearChat":
          if (!port.clearChat?.()) throw new Error("当前角色无法清屏");
          break;
        case "assaPrint":
          if (step.color !== undefined && (!Number.isInteger(step.color) || step.color < 0 || step.color > 10)) throw new Error("脚本提示颜色无效");
          if (!port.printNotice?.(step.text, step.color)) throw new Error("当前角色无法显示脚本提示");
          break;
        case "pause":
        case "stwNotice": {
          if (!requestResume) throw new Error("脚本暂停功能不可用");
          const message = step.kind === "stwNotice" ? step.text : undefined;
          await new Promise<void>((resolve, reject) => {
            const abort = () => { signal.removeEventListener("abort", abort); reject(signal.reason); };
            signal.addEventListener("abort", abort, {once: true});
            Promise.resolve().then(() => { signal.throwIfAborted(); return requestResume(signal, message); }).then(
              () => { signal.removeEventListener("abort", abort); resolve(); },
              error => { signal.removeEventListener("abort", abort); reject(error); },
            );
          });
          signal.throwIfAborted();
          break;
        }
        case "label":
          break;
        case "goto":
          checkJump(step.target, step.relative);
          index = step.target - 1;
          break;
        case "assaCall":
          checkJump(step.target);
          returns.push(index + 1);
          index = step.target - 1;
          break;
        case "assaReturn": {
          const next = returns.pop();
          if (next === undefined) throw new Error("没有可返回的调用");
          index = next - 1;
          break;
        }
        case "ifmap":
        case "ifpos": {
          const current = view();
          if (step.kind === "ifmap" ? current.floor === step.floor : current.x === step.x && current.y === step.y) {
            checkJump(step.target, step.relative);
            index = step.target - 1;
          }
          break;
        }
        case "ifstone": {
          if (!Number.isSafeInteger(step.amount) || step.amount < 0) throw new Error("ifstone 条件无效");
          const inventory = view().inventory;
          if (!inventory) throw new Error("背包数据不可用");
          // The server omits zero-valued gold from JSON.
          const gold = inventory.gold === undefined ? 0 : inventory.gold;
          if (!Number.isSafeInteger(gold) || gold < 0) throw new Error("石币数据无效");
          const matches = compareAmount(gold, step.operator, step.amount);
          if (matches === undefined) throw new Error("ifstone 条件无效");
          if (matches) { checkJump(step.target, step.relative); index = step.target - 1; }
          break;
        }
        case "stwGameState": {
          const fighting = view().fighting;
          if (typeof fighting !== "boolean" || typeof step.fighting !== "boolean") throw new Error("游戏状态数据不可用");
          if (fighting === step.fighting) { checkJump(step.target); index = step.target - 1; }
          break;
        }
        case "stwStatus": {
          if (!Number.isSafeInteger(step.amount) || step.amount < 0 || !["hp", "mp", "level"].includes(step.field)) throw new Error("人物状态条件无效");
          const status = view().status;
          if (!status || status.t !== "Status") throw new Error("人物状态数据不可用");
          // The server omits zero-valued fields, but null and invalid values are not protocol zeros.
          const raw = status[step.field];
          const value = raw === undefined ? 0 : raw;
          if (!Number.isSafeInteger(value) || value < 0) throw new Error("人物状态数据无效");
          const matches = compareAmount(value, step.operator, step.amount);
          if (matches === undefined) throw new Error("人物状态条件无效");
          if (matches) { checkJump(step.target); index = step.target - 1; }
          break;
        }
        case "iffight": {
          const {fighting, battleRound} = view();
          if (battleRound === undefined || !Number.isSafeInteger(battleRound) || battleRound < 0 || fighting !== (battleRound > 0)) {
            throw new Error("战斗回合数据不可用");
          }
          if (!Number.isSafeInteger(step.amount) || step.amount < 0) throw new Error("iffight 条件无效");
          const matches = compareAmount(battleRound, step.operator, step.amount);
          if (matches === undefined) throw new Error("iffight 条件无效");
          if (matches) { checkJump(step.target, step.relative); index = step.target - 1; }
          break;
        }
        case "stwItem": {
          if (!Number.isInteger(step.first) || !Number.isInteger(step.last) || step.first > step.last ||
              !((step.first >= 0 && step.last <= 4) || (step.first >= 9 && step.last <= 23)) || typeof step.expected !== "boolean" ||
              (step.all !== undefined && (step.all !== true || step.text !== undefined)) ||
              (step.text !== undefined && (typeof step.text !== "string" || !step.text || step.text.length > 256 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(step.text)))) throw new Error("STW 道具条件无效");
          const inventory = view().inventory;
          if (!inventory || (inventory.items !== undefined && !Array.isArray(inventory.items))) throw new Error("背包数据不可用");
          // Protocol JSON omits a zero-valued slot (the head equipment slot).
          const items = (inventory.items ?? []).filter(item => (item.slot ?? 0) >= step.first && (item.slot ?? 0) <= step.last);
          if (items.some(item => !Number.isInteger(item.slot ?? 0)) || new Set(items.map(item => item.slot ?? 0)).size !== items.length) throw new Error("背包数据无效");
          const text = step.text === undefined ? undefined : simplifyCharacters(step.text);
          const result = text === undefined ? items.length < step.last - step.first + 1 : items.some(item =>
            simplifyCharacters(item.name ?? "").includes(text) || simplifyCharacters(item.memo ?? "").includes(text));
          // ASSA range equality requires every slot to be empty or every slot occupied.
          const matches = step.all ? (step.expected ? items.length === 0 : items.length === step.last - step.first + 1) : result === step.expected;
          if (matches) { checkJump(step.target, step.relative); index = step.target - 1; }
          break;
        }
        case "stwCount": {
          const inventory = view().inventory;
          if (!Number.isInteger(step.first) || !Number.isInteger(step.last) || step.first < 9 || step.last > 23 || step.first > step.last ||
              typeof step.stack !== "boolean" || (step.stack && step.first !== step.last) ||
              !Number.isSafeInteger(step.amount) || step.amount < 0 || !inventory) throw new Error("STW 道具数量条件无效");
          const items = inventory.items ?? [];
          if (!validInventory({...inventory,items})) throw new Error("背包数据无效");
          const scoped = items.filter(item => item.slot >= step.first && item.slot <= step.last);
          if (!step.stack && scoped.some(item => item.pile > 1)) throw new Error("范围内有堆叠道具，无法确定原脚本计数方式");
          const total = step.stack ? scoped[0]?.pile ?? 0 : scoped.length;
          const matches = compareAmount(total,step.operator,step.amount);
          if (matches === undefined) throw new Error("STW 道具数量条件无效");
          if (matches) { checkJump(step.target,step.relative); index = step.target - 1; }
          break;
        }
        case "assaEmptyCount": {
          const inventory = view().inventory;
          if (!inventory || !Number.isSafeInteger(step.amount) || step.amount < 0 || step.amount > 15 ||
              (inventory.items !== undefined && !Array.isArray(inventory.items))) throw new Error("背包数据不可用");
          const items = inventory.items ?? [];
          if (!validInventory({...inventory, items})) throw new Error("背包数据无效");
          const occupied = items.filter(item => item.slot >= EQUIP_SLOTS && item.slot < EQUIP_SLOTS + 15).length;
          const matches = compareAmount(15 - occupied, step.operator, step.amount);
          if (matches === undefined) throw new Error("ifitem 空位数量条件无效");
          if (matches) { checkJump(step.target, step.relative); index = step.target - 1; }
          break;
        }
        case "assaItemRange": {
          if (!Number.isInteger(step.first) || !Number.isInteger(step.last) || step.first < 9 || step.last > 23 || step.first > step.last || !isPlainAssaItemText(step.text)) throw new Error("ifitem 条件无效");
          const inventory = view().inventory;
          if (!inventory || (inventory.items !== undefined && !Array.isArray(inventory.items))) throw new Error("背包数据不可用");
          const items = inventory.items ?? [];
          if (!validInventory({...inventory, items})) throw new Error("背包数据无效");
          const text = simplifyCharacters(step.text);
          const scoped = items.filter(item => item.slot >= step.first && item.slot <= step.last);
          if (scoped.length === step.last - step.first + 1 && scoped.every(item =>
            simplifyCharacters(item.name ?? "").includes(text) || simplifyCharacters(item.memo ?? "").includes(text))) {
            checkJump(step.target, step.relative); index = step.target - 1;
          }
          break;
        }
        case "ifitem": {
          if (!isPlainAssaItemText(step.text)) throw new Error("ifitem 文字无效");
          const inventory = view().inventory;
          if (!inventory) throw new Error("背包数据不可用");
          const text = simplifyCharacters(step.text);
          if (inventory.items.some(item => item.slot >= EQUIP_SLOTS && item.slot < EQUIP_SLOTS + 15 &&
              (simplifyCharacters(item.name ?? "").includes(text) || simplifyCharacters(item.memo ?? "").includes(text)))) {
            checkJump(step.target, step.relative);
            index = step.target - 1;
          }
          break;
        }
        case "assaCheckPetSkill": {
          if (checkedPetSkill(view().pets, step.petSlot, step.skillSlot, step.skillId)) { checkJump(step.target, step.relative); index = step.target - 1; }
          break;
        }
        case "ifpet": {
          if (!isPlainAssaPetText(step.text) || (step.operator !== "=" && step.operator !== "!=")) throw new Error("ifpet 条件无效");
          const pet = petAt(view().pets, step.slot);
          const checksEmpty = step.text === "空位" || step.text === "0";
          const equal = checksEmpty ? !pet : !!pet && simplifyCharacters(pet.freeName || pet.name || "") === simplifyCharacters(step.text);
          if (step.operator === "=" ? equal : !equal) { checkJump(step.target, step.relative); index = step.target - 1; }
          break;
        }
        case "stwPetCount": {
          if (!Number.isInteger(step.first) || !Number.isInteger(step.last) || step.first < 0 || step.first > step.last || step.last > 4 ||
              !Number.isSafeInteger(step.amount) || step.amount < 0 || (step.text !== undefined && !isPlainAssaPetText(step.text))) throw new Error("STW 宠物条件无效");
          const name = step.text === undefined ? undefined : simplifyCharacters(step.text);
          const count = petRoster(view().pets).filter(pet => {
            const slot = pet.slot ?? 0;
            return slot >= step.first && slot <= step.last && (name === undefined ||
              simplifyCharacters(pet.name ?? "").includes(name) || simplifyCharacters(pet.freeName ?? "").includes(name));
          }).length;
          const matches = compareAmount(count, step.operator, step.amount);
          if (matches === undefined) throw new Error("STW 宠物条件无效");
          if (matches) { checkJump(step.target, step.relative); index = step.target - 1; }
          break;
        }
        case "stwPetStatus": {
          if (!Number.isSafeInteger(step.amount) || step.amount < 0 || (step.field !== "level" && step.field !== "loyalty") || typeof step.expected !== "boolean") {
            throw new Error("宠物状态条件无效");
          }
          const pets = view().pets;
          if (pets?.t !== "Pets") throw new Error("宠物数据不可用");
          const pet = petAt(pets,step.slot), raw = pet?.[step.field];
          const value = raw === undefined ? 0 : raw;
          if (!Number.isSafeInteger(value) || value < 0) throw new Error("宠物状态数据无效");
          const passes = compareAmount(value,step.operator,step.amount);
          if (passes === undefined) throw new Error("宠物状态条件无效");
          if ((!!pet && passes) === step.expected) { checkJump(step.target); index = step.target - 1; }
          break;
        }
        case "assaRenamePet": {
          if (!isPlainAssaPetName(step.name)) throw new Error("宠物名字无效");
          const current = view(), before = current.pets, pet = petAt(before, step.slot);
          if (!idleForPet(current) || !before || !pet || !pet.canRename || pet.guard) throw new Error("宠物不可改名或角色未空闲");
          if ((pet.freeName ?? "") === step.name) break;
          if (!port.renamePet || !port.renamePet(before, step.slot, step.name)) throw new Error("宠物改名不可用或数据已变化");
          await wait(() => {
            const next = view();
            if (!idleForPet(next)) throw new Error("改名期间角色状态已变化");
            if (!next.pets || next.pets === before) return undefined;
            const result = petAt(next.pets, step.slot);
            if (!result || result.name !== pet.name || result.sprite !== pet.sprite || (result.freeName ?? "") !== step.name) throw new Error("宠物改名结果不符");
            return true;
          }, 5000, "等待宠物改名结果超时", signal);
          break;
        }
        case "assaBattlePet": {
          const current = view(), before = current.pets, pet = petAt(before, step.slot);
          if (!idleForPet(current) || !before || !pet || pet.state === "mail" || pet.state === "ride" || (before.ride ?? 0) === step.slot || !(pet.hp > 0)) throw new Error("宠物不可出战或角色未空闲");
          if ((before.battle ?? 0) === step.slot) {
            if (pet.state !== "battle") throw new Error("宠物战宠状态不一致");
            break;
          }
          if (pet.state === "battle") throw new Error("宠物战宠状态不一致");
          if (!port.setBattlePet || !port.setBattlePet(before, step.slot)) throw new Error("切换战宠不可用或数据已变化");
          await wait(() => {
            const next = view();
            if (!idleForPet(next)) throw new Error("切换战宠期间角色状态已变化");
            if (!next.pets || next.pets === before) return undefined;
            const result = petAt(next.pets, step.slot);
            if (!result || result.name !== pet.name || result.sprite !== pet.sprite || (next.pets.battle ?? 0) !== step.slot || result.state !== "battle") throw new Error("切换战宠结果不符");
            return true;
          }, 5000, "等待战宠切换结果超时", signal);
          break;
        }
        case "stwRestBattlePet": {
          const current = view(), before = current.pets;
          if (!idleForPet(current) || !before) throw new Error("收回战宠需要宠物资料和空闲角色");
          const slot = before.battle ?? 0;
          if (slot === -1) break;
          const pet = petAt(before, slot);
          if (!pet || pet.state !== "battle" || (before.ride ?? 0) === slot || !port.setBattlePet?.(before, slot, "rest")) {
            throw new Error("当前战宠无法收回");
          }
          await wait(() => {
            const next = view();
            if (!idleForPet(next)) throw new Error("收回战宠期间角色状态已变化");
            if (!next.pets || next.pets === before) return undefined;
            const result = petAt(next.pets, slot);
            if (!result || result.name !== pet.name || result.sprite !== pet.sprite || next.pets.battle !== -1 || result.state !== "rest") {
              throw new Error("收回战宠结果不符");
            }
            return true;
          }, 5000, "等待收回战宠结果超时", signal);
          break;
        }
        case "assaMoveItem": {
          if (!Number.isInteger(step.from) || step.from < 9 || step.from > 23 || !Number.isInteger(step.to) || step.to < 9 || step.to > 23) throw new Error("moveitem 槽位无效");
          const current = view(), before = current.inventory;
          if (!idleForPet(current) || !before || before.t !== "Inventory" ||
              !validInventory({...before, items: before.items ?? []})) throw new Error("移动道具需要有效背包和空闲角色");
          if (step.from === step.to || !before.items?.some(item => item.slot === step.from)) break;
          if (!port.moveItem || !port.moveItem(before, step.from, step.to)) throw new Error("移动道具不可用或数据已变化");
          const start = anchor(current);
          await wait(() => {
            const next = view();
            if (!stable(next, start) || !idleForPet(next)) throw new Error("移动道具期间角色状态已变化");
            if (!next.inventory || next.inventory === before) return undefined;
            if (!confirmedItemMove(before, next.inventory, step.from, step.to)) throw new Error("移动道具结果不符");
            return true;
          }, 5000, "等待移动道具结果超时", signal);
          break;
        }
        case "assaMix": {
          const current = view(), before = current.inventory, pets = current.pets;
          const slots = step.slots;
          if (!Number.isInteger(step.petSlot) || step.petSlot < 0 || step.petSlot > 4 || !Number.isInteger(step.skillSlot) || step.skillSlot < 0 || step.skillSlot > 6 ||
              !Array.isArray(slots) || slots.length < 2 || slots.length > 15 || slots.some(slot => !Number.isInteger(slot) || slot < 9 || slot > 23) || new Set(slots).size !== slots.length) throw new Error("LL 槽位无效");
          if (!idleForPet(current) || !before || !pets || !validInventory(before)) throw new Error("加工需要背包、宠物和空闲角色");
          const pet = petAt(pets, step.petSlot);
          if (!pet || !(pet.hp > 0) || pet.state === "mail" || pet.state === "ride" || (pets.ride ?? 0) === step.petSlot || !Array.isArray(pet.skills)) throw new Error("加工宠物不可用");
          const skills = pet.skills.filter(skill => (skill.slot ?? 0) === step.skillSlot);
          if (skills.length !== 1 || (skills[0].id !== 200 && skills[0].id !== 201) ||
              (step.expectedSkill !== undefined && step.expectedSkill !== skills[0].id)) throw new Error("指定技能不是脚本要求的加工或料理");
          const cooking = skills[0].id === 201;
          if (before.items.filter(item => item.slot >= 9 && item.slot < 54).length >= 45) throw new Error("加工需要空背包格");
          for (const slot of slots) {
            const item = before.items.find(entry => entry.slot === slot);
            if (!item || !Number.isInteger(item.flags) || !(item.flags & 2) || !!(item.flags & 4) !== cooking) throw new Error("加工材料无效或类型不符");
          }
          if (!port.mix) throw new Error("加工不可用");
          const ordered = [...slots].sort((a, b) => a - b);
          const response = await port.mix(before, pets, step.petSlot, step.skillSlot, ordered, signal);
          signal.throwIfAborted();
          const after = view();
          if (!idleForPet(after) || after.floor !== current.floor || after.floorRevision !== current.floorRevision ||
              after.x !== current.x || after.y !== current.y || after.corrected !== current.corrected ||
              after.pets !== pets || response.inventory === before || after.inventory !== response.inventory ||
              !response.result || response.result.t !== "PetSkillResult" || !response.result.ok || (response.result.pet ?? 0) !== step.petSlot || (response.result.skill ?? 0) !== step.skillSlot ||
              !confirmedMixProduct(before, response.inventory, ordered)) throw new Error("加工结果失败或无法确认，已停止");
          break;
        }
        case "delay":
          await sleep(step.milliseconds, signal);
          break;
        case "say": {
          const acceptsText = step.dialect === "stw" ? isPlainStwSay : isPlainAssaSay;
          if (!acceptsText(step.text) || (step.color !== undefined && (!Number.isInteger(step.color) || step.color < 0 || step.color > 9))) throw new Error("say 文字或颜色无效");
          const current = view();
          if (current.moving || current.fighting || current.dialog || current.shop) throw new Error("角色当前不能发言");
          observation = { dialog: current.dialog, shop: current.shop ?? null, npc: null, anchor: anchor(current) };
          npc = null; matched = null;
          if (!port.say || !port.say(step.text, step.color)) throw new Error("发言不可用或已被拒绝");
          break;
        }
        case "assaTurn":
        case "assaQuickBattle": {
          if (step.kind === "assaTurn" && (!Number.isInteger(step.direction) || step.direction < 0 || step.direction > 7)) throw new Error("转向方向无效");
          if (step.kind === "assaTurn" && (step.x !== undefined || step.y !== undefined) &&
              (!Number.isInteger(step.x) || !Number.isInteger(step.y) || step.x! < 0 || step.x! > 1499 || step.y! < 0 || step.y! > 1499)) throw new Error("转向坐标无效");
          if (step.kind === "assaQuickBattle" && typeof step.enabled !== "boolean") throw new Error("快速战斗设置无效");
          const before = view();
          if (!idleForPet(before)) throw new Error("角色未空闲或窗口未关闭");
          if (step.kind === "assaTurn") {
            if (step.x !== undefined && (before.x !== step.x || before.y !== step.y)) throw new Error("角色不在指定转向坐标");
            if (!Number.isInteger(before.direction) || before.direction! < 0 || before.direction! > 7) throw new Error("角色方向不可用");
            if (!port.turn || !port.turn(step.direction)) throw new Error("转向不可用或角色状态已变化");
          } else {
            if (typeof before.quickBattle !== "boolean") throw new Error("快速战斗设置不可用");
            if (before.quickBattle !== step.enabled && (!port.setQuickBattle || !port.setQuickBattle(step.enabled))) throw new Error("快速战斗设置不可用或角色状态已变化");
          }
          signal.throwIfAborted();
          const after = view();
          if (!idleForPet(after) || after.floor !== before.floor || after.x !== before.x || after.y !== before.y || after.corrected !== before.corrected || after.floorRevision !== before.floorRevision) throw new Error("角色或窗口状态已变化");
          if (step.kind === "assaTurn" ? after.direction !== step.direction : after.quickBattle !== step.enabled) throw new Error("原生状态未确认");
          break;
        }
        case "end":
          return;
        case "waitmap":
          try {
            await wait(() => view().floor === step.floor && !view().fighting ? true : undefined,
              mapWaitTimeout ?? step.timeout, "未到达地图 " + step.floor, signal);
          } catch (error) {
            if (!(error instanceof QuestTimeout) || step.onTimeout === undefined) throw error;
            checkJump(step.onTimeout, step.relative);
            index = step.onTimeout - 1;
          }
          break;
        case "stwWarpBranch": {
          checkJump(step.target);
          const start = view();
          const from = anchor(start), revision = from.floorRevision;
          if (from.floor !== step.floor || revision === undefined || !Number.isSafeInteger(revision) || start.moving || start.dialog || start.shop) {
            throw new Error("角色未在指定的换图楼层停下");
          }
          let attempted = false;
          let walking = false;
          try {
            await wait(() => {
              const current = view();
              if (current.corrected !== from.corrected) throw new Error("服务器修正了角色位置，任务已暂停");
              if (current.dialog || current.shop) throw new Error("换图时角色窗口已变化");
              if (current.floor !== from.floor || current.floorRevision !== revision) {
                if (!walking || current.floorRevision === undefined || current.floorRevision <= revision) {
                  throw new Error("无法确认本次走路触发的换图");
                }
                if (current.floor !== step.destination || current.x !== step.landingX || current.y !== step.landingY) {
                  throw new Error(`实际到达地图 ${current.floor}（${current.x},${current.y}），原脚本需要到达地图 ${step.destination}（${step.landingX},${step.landingY}）`);
                }
                return true;
              }
              if (current.fighting) {
                attempted = false;
                return undefined;
              }
              if (current.moving || attempted || (current.x === step.x && current.y === step.y)) return undefined;
              const result = port.walk(step.x, step.y);
              attempted = result !== "loading";
              walking ||= result === "started";
              return undefined;
            }, mapWaitTimeout ?? 180000, "等待换图超时", signal);
          } catch (error) {
            if (!(error instanceof QuestTimeout)) throw error;
            signal.throwIfAborted();
            const current = view();
            if (current.moving || current.fighting || current.dialog || current.shop || current.corrected !== from.corrected ||
                current.floor !== from.floor || current.floorRevision !== revision) throw error;
            index = step.target - 1;
          }
          break;
        }
        case "stwTileWarp": {
          const from = {floor:step.floor,x:step.x,y:step.y};
          const enter = {floor:step.floor,x:step.enterX,y:step.enterY};
          const to = {floor:step.floor,x:step.landingX,y:step.landingY};
          const crossingPort = {...port, view() {
            const current = view();
            if (current.dialog || current.shop) throw new Error("请先关闭当前对话或商店");
            return current;
          }, stop() {}};
          await retryQuestRouteAfterBattle(() => runQuestRoute([{kind:"warp",from,enter,to}],from,crossingPort,signal),crossingPort,signal);
          break;
        }
        case "walk": {
          const activeShop = view().shop;
          if (activeShop && activeShop === purchasedShop && !view().dialog) {
            if (!port.closeShop || !port.closeShop(activeShop)) throw new Error("商店已变化，无法关闭");
            buyShop = null; purchasedShop = null;
          }
          if (view().dialog || view().shop) throw new Error("请先关闭当前对话或商店");
          const { floor, corrected } = view();
          // Only follow control flow whose next instruction is unconditional.
          // A loop, invalid target, condition or action gives no known destination.
          let lookahead = index + 1;
          const visited = new Set<number>();
          while (lookahead < steps.length && !visited.has(lookahead)) {
            visited.add(lookahead);
            const candidate = steps[lookahead];
            if (candidate.kind === "label") { lookahead++; continue; }
            if (candidate.kind === "goto" && Number.isInteger(candidate.target) && candidate.target >= 0 && candidate.target < steps.length &&
                (candidate.relative || steps[candidate.target].kind === "label")) { lookahead = candidate.target; continue; }
            break;
          }
          const next = visited.has(lookahead) && steps[lookahead]?.kind === "waitmap" ? steps[lookahead] : undefined;
          // The archive retry explicitly ties a delayed map check to this walk
          // sequence. Keep its delay and retry in the original instruction order.
          const delayedMap = steps[index + 1]?.kind === "delay" ? steps[index + 2] : undefined;
          const retry = delayedMap?.kind === "waitmap" && delayedMap.relative && delayedMap.onTimeout;
          const delayedDestination = delayedMap?.kind === "waitmap" && typeof retry === "number" &&
            Number.isInteger(retry) && retry >= 0 && retry <= index &&
            steps.slice(retry, index + 1).every(step => step.kind === "walk") ? delayedMap.floor : floor;
          const destination = next?.kind === "waitmap" ? next.floor : delayedDestination;
          let requested = false;
          await wait(() => {
            const current = view();
            if (current.fighting) { requested = false; return undefined; }
            if (current.floor !== floor) {
              if (current.floor === destination) return true;
              throw new Error("走到了意外地图 " + current.floor);
            }
            if (current.corrected !== corrected) throw new Error("服务器修正了角色位置，任务已暂停");
            if (current.moving) return undefined;
            if (current.x === step.x && current.y === step.y) return true;
            if (requested) throw new Error("角色在目标坐标前停止");
            const result = port.walk(step.x, step.y);
            if (result === "blocked") throw new Error("找不到到达目标的道路");
            requested = result === "started";
            return undefined;
          }, step.timeout, "走路超时", signal);
          break;
        }
        case "dir":
          await wait(() => !view().moving && !view().fighting ? true : undefined, 5000, "角色还不能对话", signal);
          const before = view();
          if (before.dialog || before.shop) throw new Error("请先关闭当前对话或商店");
          npcAnchor = anchor(before);
          observation = { dialog: before.dialog, shop: before.shop ?? null, npc: null, anchor: npcAnchor };
          npc = port.interact(step.x, step.y, step.npcName);
          observation.npc = npc;
          matched = null;
          if (npc === null) throw new Error("指定坐标没有唯一可对话的相邻 NPC");
          break;
        case "assaWaitdlg": {
          if (step.line !== undefined && (step.line !== 2 && step.line !== 3 || step.title === undefined)) throw new Error("对话行号无效");
          if (!observation) throw new Error("请先用 say 或 dir 发起本次对话");
          const prior = observation;
          observation = null;
          matched = null;
          let seenReply: S2CNpcWindow | null = null;
          try {
            const result = await wait(() => {
              const current = view();
              if (!stable(current, prior.anchor)) throw new Error("对话期间角色状态或位置已变化");
              const dialog = current.dialog;
              if (prior.dialog && (current.shop || (dialog && dialog !== prior.dialog && dialog.id !== prior.npc))) throw new Error("对话窗口已被替换");
              if (prior.dialog && dialog && dialog !== prior.dialog) {
                if (seenReply && seenReply !== dialog) throw new Error("对话窗口已被替换");
                seenReply = dialog;
              }
              const different = !prior.dialog || !!dialog && (dialog.seq !== prior.dialog.seq || dialog.text !== prior.dialog.text || dialog.kind !== prior.dialog.kind || dialog.buttons !== prior.dialog.buttons);
              const validNpc = dialog && dialog !== prior.dialog && different && (prior.npc === null || dialog.id === prior.npc) ? dialog : null;
              const validShop = current.shop && current.shop !== prior.shop && (prior.npc === null || current.shop.id === prior.npc) ? current.shop : null;
              if (step.title !== undefined) {
                if (step.title !== "" && step.line === undefined && validShop?.title === step.title) return validShop;
                // The original JOT script counts after its single opening framing newline.
                const text = step.line === undefined ? validNpc?.text : validNpc?.text.replace(/^(?:\r\n|[\r\n])/, "");
                const line = text?.split(/\r\n|[\r\n]/)[(step.line ?? 1) - 1];
                if (line !== undefined && simplifyCharacters(line).toLowerCase().includes(simplifyCharacters(step.title).toLowerCase())) return validNpc!;
                return undefined;
              }
              return validNpc || validShop || undefined;
            }, step.timeout, "未收到匹配的新窗口", signal);
            if (prior.npc !== null && result.t === "NpcWindow") { assaMatched = result; assaAnchor = prior.anchor; }
            if (step.title !== undefined && result.t === "ShopWindow" && result.mode === "buy") buyShop = result;
          } catch (error) {
            if (!(error instanceof QuestTimeout) || step.onTimeout === undefined) throw error;
            checkJump(step.onTimeout, step.relative);
            index = step.onTimeout - 1;
          }
          break;
        }
        case "stwBuy":
        case "assaBuy": {
          if (!Number.isSafeInteger(step.index) || step.index < 1 || step.index > 65535 || !Number.isSafeInteger(step.quantity) || step.quantity < 1 || step.quantity > 45) throw new Error("购买序号或数量无效");
          const purchase = step.kind === "stwBuy" ? stwShopPurchase(step.floor,step.x,step.y,step.index,step.quantity) : undefined;
          let window = buyShop, purchaseAnchor: Anchor | undefined;
          if (step.kind === "stwBuy") {
            const from = view();
            if (!purchase || from.floor !== step.floor || from.x !== step.x || from.y !== step.y ||
                from.moving || from.fighting || from.dialog || from.shop) throw new Error("尚未到达已核对的商店位置");
            const position = anchor(from);
            const actor = port.openStwShop?.(purchase.npc.x,purchase.npc.y,purchase.npc.title);
            if (actor == null) throw new Error("无法打开指定商店");
            window = await wait(() => {
              const next = view();
              if (!stable(next,position) || next.dialog) throw new Error("打开商店期间角色或窗口已变化");
              if (!next.shop) return undefined;
              if (next.shop.id !== actor || next.shop.mode !== "buy" || simplified(next.shop.title) !== purchase.npc.title) throw new Error("当前商店与原脚本不符");
              return next.shop;
            },5000,"未收到匹配的购买窗口",signal);
            purchaseAnchor = position;
          }
          const current = view(), before = current.inventory;
          if (!window || current.shop !== window || current.dialog || current.moving || current.fighting) throw new Error("购买需要匹配的当前商店及空闲角色");
          const item = window.items?.[step.index - 1];
          if (!before || !item || window.mode !== "buy" || item.sealed || item.fame !== -1 || !item.name || !Number.isSafeInteger(item.image) || item.image <= 0 || !Number.isSafeInteger(item.price) || item.price < 0) throw new Error("商品或背包不支持安全购买");
          const expected = purchase?.item;
          if (expected && (simplified(item.name) !== expected.name || simplified(item.info ?? "") !== expected.info || item.image !== expected.image || item.price !== expected.price)) throw new Error("商店商品与原脚本不符");
          const cost = item.price * step.quantity;
          const free = 45 - (before.items ?? []).filter(entry => entry.slot >= 9 && entry.slot < 54).length;
          const priorGold = before.gold ?? 0;
          if (!Number.isSafeInteger(cost) || !Number.isSafeInteger(priorGold) || priorGold < cost || free < step.quantity) throw new Error("金钱或背包空间不足");
          const count = (inventory: S2CInventory) => (inventory.items ?? []).filter(entry => expected
            ? entry.id === expected.id && entry.slot >= EQUIP_SLOTS
            : entry.name === item.name && entry.image === item.image).reduce((sum, entry) => sum + Math.max(1, entry.pile), 0);
          const priorCount = count(before);
          buyShop = null; purchasedShop = null;
          signal.throwIfAborted();
          if (!port.buy || !port.buy(window, step.index, step.quantity)) throw new Error("购买不可用或商店已变化");
          const sentFor = window;
          const refreshed = await wait(() => {
            const next = view();
            if (next.moving || next.fighting || next.dialog || (purchaseAnchor && !stable(next,purchaseAnchor))) throw new Error("购买期间角色或窗口已变化");
            if (next.inventory && next.inventory !== before) {
              if ((next.inventory.gold ?? 0) !== priorGold - cost || count(next.inventory) !== priorCount + step.quantity) throw new Error("购买结果与预期不符");
            }
            if (next.shop && next.shop !== sentFor && (next.shop.id !== sentFor.id || next.shop.mode !== "buy")) throw new Error("购买后商店已变化");
            return next.inventory && next.inventory !== before && next.shop && next.shop !== sentFor ? next.shop : undefined;
          }, 5000, "等待购买结果超时", signal);
          if (purchase) {
            if (!port.closeShop?.(refreshed)) throw new Error("购买已完成，商店窗口已变化");
          } else {
            buyShop = refreshed; purchasedShop = refreshed;
          }
          break;
        }
        case "assaUseItem": {
          if (!isPlainAssaItemText(step.text) || (step.exact !== undefined && step.exact !== true) ||
              (step.exact && !isSupportedBareAssaUseItem(step.text))) throw new Error("useitem 文字无效");
          const current = view(), before = current.inventory;
          if (!before || current.moving || current.fighting || current.dialog || current.shop || !Number.isSafeInteger(current.floorRevision)) throw new Error("使用道具需要背包和空闲角色");
          const text = simplifyCharacters(step.text);
          if (isAssaSolarText(text)) {
            if (before.t !== "Inventory" || !validInventory({...before,items:before.items ?? []})) throw new Error("背包数据无效");
            const items = before.items ?? [];
            const matched = items.filter(item => (item.slot === 3 || item.slot === 4 ||
              (item.slot >= EQUIP_SLOTS && item.slot < EQUIP_SLOTS + 15)) &&
              (simplifyCharacters(item.name ?? "").includes(text) || simplifyCharacters(item.memo ?? "").includes(text)));
            if (matched.length !== 1) throw new Error("没有唯一匹配的太阳神首饰");
            const item = matched[0], rank = item.id - 18545;
            if (!Number.isInteger(rank) || rank < 1 || rank > 3 || simplifyCharacters(item.name ?? "") !== `太阳神的首饰 Lv ${rank}` ||
                simplifyCharacters(item.memo ?? "").trim() !== "在特定的地点可以隐藏行踪，  不遇到敌人" ||
                item.type !== 10 || item.equip !== 3 || item.field !== 2 || (item.target ?? 0) !== 0 || item.usable || item.pile !== 1 || item.level !== rank * 40) {
              throw new Error("匹配的道具不是受支持的太阳神首饰");
            }
            if (item.slot === 3 || item.slot === 4) break;
            const destination = !items.some(entry => entry.slot === 3) ? 3 : !items.some(entry => entry.slot === 4) ? 4 : -1;
            if (destination < 0) throw new Error("饰品栏已满，无法安全装备");
            const position = anchor(current);
            if (!port.useConsumableItem || !port.useConsumableItem(before,item)) throw new Error("装备首饰不可用或背包已变化");
            await wait(() => {
              const next = view();
              if (!stable(next,position) || next.dialog || next.shop) throw new Error("装备首饰期间角色或窗口已变化");
              if (!next.inventory || next.inventory === before) return undefined;
              const updated = {...next.inventory,items:next.inventory.items ?? []};
              if (!confirmedItemMove(before,updated,item.slot,destination)) throw new Error("首饰装备结果不符");
              return true;
            },5000,"等待首饰装备结果超时",signal);
            break;
          }
          const consumable = mayMatchConsumable(step.text, undefined, !step.exact);
          const matches = (before.items ?? []).filter(item => {
            if (!Number.isInteger(item.slot) || item.slot < EQUIP_SLOTS || item.slot >= EQUIP_SLOTS + 15) return false;
            if (!step.exact) return simplifyCharacters(item.name ?? "").includes(text) || simplifyCharacters(item.memo ?? "").includes(text) ||
              (consumable && !!consumableMode(item.id, item.name ?? "", step.text));
            if (consumable || text === "精灵的羽毛") return simplifyCharacters(item.name ?? "") === text;
            const place = featherDestinations[item.id]?.[3];
            return !!place && isFeatherPlaceText(text, place);
          });
          if (matches.length !== 1) throw new Error("背包中没有唯一匹配的道具");
          const item = matches[0];
          if (consumable) {
            const mode = consumableMode(item.id, item.name ?? "", step.text);
            if (before.t !== "Inventory" || !validInventory(before) || !mode || !item.usable || item.type !== (mode === "one" ? 20 : 16) || (item.field ?? 0) !== 0 || (item.target ?? 0) !== 0 || item.equip !== -1) throw new Error("匹配的道具不是受支持的消耗品");
            const position = anchor(current);
            const expected = inventoryItemList(before.items.flatMap(entry => {
              if (entry.slot !== item.slot) return [entry];
              if (mode === "stack" || item.pile === 1) return [];
              return [{...item, pile: item.pile - 1}];
            }));
            if (!port.useConsumableItem || !port.useConsumableItem(before, item)) throw new Error("使用消耗品不可用或背包已变化");
            await wait(() => {
              const next = view();
              if (!stable(next, position) || next.dialog || next.shop) throw new Error("使用道具期间角色或窗口已变化");
              if (!next.inventory || next.inventory === before) return undefined;
              const updated = {...next.inventory, items: next.inventory.items ?? []};
              if (updated.t !== "Inventory" || !validInventory(updated) || (updated.gold ?? 0) !== (before.gold ?? 0) || inventoryItemList(updated.items) !== expected) throw new Error("道具消耗结果不符");
              return true;
            }, 5000, "等待道具消耗结果超时", signal);
            break;
          }
          const destination = featherDestinations[item.id];
          if (!destination || !item.usable || item.type !== 16 || item.field !== 2 || (item.target ?? 0) !== 0 || item.equip !== -1 ||
              !Number.isSafeInteger(item.pile) || item.pile < 1 || before.items.filter(other => other.slot === item.slot).length !== 1) throw new Error("匹配的道具不是可用的单人传送羽毛");
          const [floor, x, y] = destination, revision = current.floorRevision!, pile = item.pile, slot = item.slot, id = item.id;
          if (!port.useWarpItem || !port.useWarpItem(before, item)) throw new Error("使用羽毛不可用或背包已变化");
          await wait(() => {
            const next = view();
            if (next.moving || next.fighting || next.dialog || next.shop) throw new Error("传送期间角色或窗口已变化");
            if (!Number.isSafeInteger(next.floorRevision)) throw new Error("传送期间地图回执不可用");
            const arrived = next.floorRevision !== revision;
            if (arrived && (next.floor !== floor || next.x !== x || next.y !== y)) throw new Error("羽毛传送落点不符");
            const updated = next.inventory && next.inventory !== before;
            if (updated) {
              const remaining = next.inventory!.items.filter(entry => entry.slot === slot);
              if (pile === 1 ? remaining.length !== 0 : remaining.length !== 1 || remaining[0].id !== id || remaining[0].pile !== pile - 1) throw new Error("羽毛消耗结果不符");
            }
            return arrived && updated ? true : undefined;
          }, 5000, "等待羽毛传送和消耗结果超时", signal);
          break;
        }
        case "waitdlg": {
          const origin = npcAnchor;
          if (npc === null || !origin) throw new Error("请先用 dir 与 NPC 对话");
          matched = await wait(() => {
            const current = view();
            if (!stable(current, origin)) throw new Error("对话期间角色状态或位置已变化");
            const dialog = current.dialog;
            return dialog && dialog.id === npc && matchesDialog(dialog, step.match) ? dialog : undefined;
          }, step.timeout, "未收到匹配的 NPC 对话", signal);
          break;
        }
        case "assaButton": {
          const current = view();
          if (!assaMatched || !assaAnchor || !stable(current, assaAnchor) || current.dialog !== assaMatched || current.shop) throw new Error("按钮需要本次 dir 后匹配且未变化的 NPC 窗口");
          const bit = step.choice === "confirm" ? assaMatched.buttons & (buttons.OK | buttons.YES) : buttons[step.choice];
          if (step.choice === "confirm" ? bit !== buttons.OK && bit !== buttons.YES : !(assaMatched.buttons & bit)) throw new Error("按钮不可用或存在歧义");
          const window = assaMatched;
          observation = {dialog: window, shop: null, npc: window.id, anchor: assaAnchor};
          if (!port.reply(window, bit, "")) throw new Error("对话已变化，停止发送");
          assaMatched = null; assaAnchor = null;
          break;
        }
        case "button": {
          const current = view();
          if (!matched || current.dialog !== matched) throw new Error("button 前必须有匹配当前窗口的 waitdlg");
          if (!npcAnchor || !stable(current, npcAnchor)) throw new Error("对话期间角色状态或位置已变化");
          const [button, data] = dialogReply(matched, step.choice);
          if (!port.reply(matched, button, data)) throw new Error("对话已变化，停止发送");
          matched = null;
          break;
        }
      }
    }
  } catch (error) {
    if (!signal.aborted && currentLine !== undefined && error instanceof Error) {
      throw new Error(`第 ${currentLine} 行：${error.message}`, { cause: error });
    }
    throw error;
  } finally {
    port.stop();
  }
}

// Each segment is checked against the actual position. Warps require a fresh
// EnterFloor even when the destination is on the same floor.
class RouteBattle extends Error {}

/** Retry only after a witnessed battle; a player's manual battle has no timeout. */
export async function retryQuestRouteAfterBattle(
  planAndRun: () => Promise<void>, port: QuestPort, signal: AbortSignal, onBattle?: () => void, maxInterruptions = 3,
): Promise<void> {
  let interruptions = 0;
  while (true) {
    signal.throwIfAborted();
    try { await planAndRun(); return; }
    catch (error) {
      signal.throwIfAborted();
      const current = port.view();
      if (!current) throw new Error("角色已离开游戏");
      if (!(error instanceof RouteBattle) && !current.fighting) throw error;
      if (++interruptions > maxInterruptions) throw new Error("途中战斗次数过多，任务停止");
      onBattle?.();
      while (true) {
        signal.throwIfAborted();
        const state = port.view();
        if (!state) throw new Error("角色已离开游戏");
        if (!state.fighting && !state.moving && !state.dialog) break;
        await nextTick(signal);
      }
    }
  }
}

export async function runQuestRoute(segments: readonly RouteSegment[], origin: RoutePoint, port: QuestPort, signal: AbortSignal): Promise<void> {
  const same = (v: RoutePoint, p: RoutePoint) => v.floor === p.floor && v.x === p.x && v.y === p.y;
  const view = () => { const v = port.view(); if (!v) throw new Error("角色已离开游戏"); return v; };
  try {
    signal.throwIfAborted();
    if (view().fighting) throw new RouteBattle();
    if (!same(view(), origin) || view().moving || view().fighting) throw new Error("角色位置或状态已变化");
    for (const seg of segments) {
      signal.throwIfAborted();
      const initial = view();
      if (initial.fighting) throw new RouteBattle();
      if (!same(initial, seg.from) || initial.moving || initial.fighting) throw new Error("角色位置或状态已变化");
      const revision = initial.floorRevision ?? 0, corrected = initial.corrected;
      let requested = false;
      await wait(() => {
        const current = view();
        if (current.fighting) throw new RouteBattle();
        if (current.corrected !== corrected) throw new Error("角色位置或状态已变化，路线停止");
        if ((current.floorRevision ?? 0) !== revision) {
          if (seg.kind === "warp" && same(current, seg.to) && !current.moving) return true;
          throw new Error("传送落点不符，路线停止");
        }
        if (seg.kind === "walk" && same(current, seg.to) && !current.moving) return true;
        if (current.moving) return undefined;
        if (!same(current, seg.from)) throw new Error("角色位置已变化，路线停止");
        if (requested) throw new Error("路线受阻，任务停止");
        const result = port.walk(seg.enter.x, seg.enter.y, true);
        if (result === "blocked") throw new Error("路线受阻，任务停止");
        requested = result === "started";
        return undefined;
      }, 12000, "等待路线到达超时", signal);
    }
  } finally { port.stop(); }
}

/** Step onto a native conditional gate after the quest has reached its approach. */
export async function runQuestWarp(enter: RoutePoint, to: RoutePoint, port: QuestPort, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const current = port.view();
  if (!current || current.dialog || current.shop || current.moving || current.fighting) throw new Error("请等待角色停下并关闭窗口");
  const { floor, x, y } = current;
  if (enter.floor !== floor || Math.max(Math.abs(enter.x - x), Math.abs(enter.y - y)) !== 1) throw new Error("请先到达传送点相邻位置");
  const from = { floor, x, y };
  await runQuestRoute([{ kind: "warp", from, enter, to }], from, port, signal);
}
