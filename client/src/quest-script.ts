// SaSH 的逐行 Lua 调用，以及 ASSA .asc 的移动、命名跳转、等待和结束指令。
import { isAssaCaptureLevel, isAssaCaptureName, isPlainAssaItemText, isPlainAssaSay, isPlainAssaPetName, isPlainAssaPetText, isPlainStwSay, isSupportedBareAssaUseItem, parseAssaSayLine, parseAssaColoredSayLine, parseAssaNoticeLine, normalizeAssaSettingLine, type AssaCaptureTarget } from "./quest-assa.ts";
import { stwBattleGuard } from "./quest-stw-guard.ts";
import { stwWarp } from "./quest-stw-warp.ts";
import { stwShopPurchase } from "./quest-stw-shop.ts";
// .asc 换图通过本服原生移动走进传送点，等待单位为秒；Lua 等待单位为毫秒。
type ButtonName = "OK" | "CANCEL" | "YES" | "NO" | "NEXT" | "PREVIOUS";
type StoneOperator = "=" | "!=" | "<" | "<=" | ">=" | ">";
export type QuestStep =
  | { kind: "waitmap"; floor: number; timeout: number; onTimeout?: number; relative?: true }
  | { kind: "walk"; x: number; y: number; timeout: number }
  | { kind: "dir"; x: number; y: number; npcName?: string }
  | { kind: "assaTurn"; direction: number; x?: number; y?: number }
  | { kind: "assaNearPos" }
  | { kind: "assaQuickBattle"; enabled: boolean }
  | { kind: "assaAutoCapture"; enabled: boolean }
  | ({ kind: "assaCaptureTarget" } & AssaCaptureTarget)
  | { kind: "stwAutoEscape"; enabled: boolean }
  | { kind: "stwGuard"; floor: number; x: number; y: number }
  | { kind: "stwWarp"; floor: number; x: number; y: number }
  | { kind: "stwTileWarp"; floor: number; x: number; y: number; enterX: number; enterY: number; landingX: number; landingY: number }
  | { kind: "stwWarpBranch"; floor: number; x: number; y: number; destination: number; landingX: number; landingY: number; target: number }
  | { kind: "stwBuy"; floor: number; x: number; y: number; index: number; quantity: number }
  | { kind: "stwNotice"; text: string }
  | { kind: "stwStart"; floor: number; x: number; y: number; message: string }
  | { kind: "assaPrint"; text: string; color?: number }
  | { kind: "stwClearChat" }
  | { kind: "stwMapWait"; milliseconds: number }
  | { kind: "stwRestBattlePet" }
  | { kind: "waitdlg"; match: string | number; timeout: number }
  | { kind: "assaWaitdlg"; title?: string; line?: 2 | 3; timeout: number; onTimeout?: number; relative?: true }
  | { kind: "button"; choice: number | ButtonName }
  | { kind: "assaButton"; choice: "confirm" | "OK" | "CANCEL" | "NEXT" | "PREVIOUS" }
  | { kind: "assaBuy"; index: number; quantity: number }
  | { kind: "assaUseItem"; text: string; exact?: true }
  | { kind: "assaRenamePet"; slot: number; name: string }
  | { kind: "assaBattlePet"; slot: number }
  | { kind: "assaMix"; petSlot: number; skillSlot: number; slots: number[]; expectedSkill?: 200 | 201 }
  | { kind: "assaMoveItem"; from: number; to: number }
  | { kind: "delay"; milliseconds: number }
  | { kind: "pause" }
  | { kind: "say"; text: string; color?: number; dialect?: "stw" }
  | { kind: "end" }
  | { kind: "label"; name: string }
  | { kind: "goto"; target: number; relative?: true }
  | { kind: "assaCall"; target: number }
  | { kind: "assaReturn" }
  | { kind: "ifmap"; floor: number; target: number; relative?: true }
  | { kind: "ifpos"; x: number; y: number; target: number; relative?: true }
  | { kind: "ifitem"; text: string; target: number; relative?: true }
  | { kind: "assaItemRange"; first: number; last: number; text: string; target: number; relative?: true }
  | { kind: "assaEmptyCount"; operator: StoneOperator; amount: number; target: number; relative?: true }
  | { kind: "stwItem"; first: number; last: number; expected: boolean; text?: string; all?: true; target: number; relative?: true }
  | { kind: "stwPetCount"; first: number; last: number; operator: StoneOperator; amount: number; text?: string; target: number; relative?: true }
  | { kind: "stwCount"; first: number; last: number; stack: boolean; operator: StoneOperator; amount: number; target: number; relative?: true }
  | { kind: "ifstone" | "iffight"; operator: StoneOperator; amount: number; target: number; relative?: true }
  | { kind: "stwStatus"; field: "hp" | "mp" | "level"; operator: StoneOperator; amount: number; target: number }
  | { kind: "stwGameState"; fighting: boolean; target: number }
  | { kind: "stwPetStatus"; slot: number; field: "level" | "loyalty"; operator: StoneOperator; amount: number; expected: boolean; target: number }
  | { kind: "assaCheckPetSkill"; petSlot: number; skillSlot: number; skillId: 200 | 201; target: number; relative?: true }
  | { kind: "ifpet"; slot: number; operator: "=" | "!="; text: string; target: number; relative?: true };

type ConditionalStep = Extract<QuestStep, { kind: "ifmap" | "ifpos" | "ifitem" | "assaItemRange" | "assaEmptyCount" | "stwItem" | "stwPetCount" | "stwCount" | "stwWarpBranch" | "ifstone" | "iffight" | "stwStatus" | "stwGameState" | "stwPetStatus" | "ifpet" | "assaCheckPetSkill" }>;
type WithoutTarget<T> = T extends ConditionalStep ? Omit<T, "target" | "relative"> : never;
type ParsedStep = Exclude<QuestStep, ConditionalStep | { kind: "goto" | "assaCall" | "waitmap" | "assaWaitdlg" }>
  | { kind: "goto"; label: string }
  | { kind: "goto"; offset: number }
  | { kind: "assaCall"; label: string }
  | WithoutTarget<ConditionalStep> & ({ label: string } | { offset: number })
  | { kind: "waitmap"; floor: number; timeout: number; failureLabel?: string; offset?: number }
  | { kind: "assaWaitdlg"; title?: string; line?: 2 | 3; timeout: number; failureLabel?: string; offset?: number };

type Literal = string | number | null;
const buttons: readonly ButtonName[] = ["OK", "CANCEL", "YES", "NO", "NEXT", "PREVIOUS"];
const maxSteps = 128;
export const maxArchiveTravelSteps = 1024;
const maxSource = 32768;

function parseLine(line: string, lineNo: number, {archiveAssa = false, archiveStw = false} = {}): ParsedStep | undefined {
  if (archiveAssa) {
    line = normalizeAssaSettingLine(line);
    // The archive repeats this exact waitmap with ASCII separators elsewhere.
    // Repair only numeric operands with an explicit relative timeout branch.
    if (/^[ \t]*waitmap[ \t]+\d+[ \t]*[,，][ \t]*\d+[ \t]*[,，][ \t]*[+-]\d+[ \t]*(?:'.*)?$/i.test(line)) {
      const comment = line.indexOf("'");
      line = comment < 0 ? line.replaceAll("，", ",") : line.slice(0, comment).replaceAll("，", ",") + line.slice(comment);
    }
    // Some archived action lines end in ideographic padding. Only strip it
    // for commands with non-text operands; speech and notices retain text.
    if (/^[ \t]*(?:walkpos(?=[ \t\d])|w(?=[ \t])|button(?=[ \t]))/i.test(line))
      line = line.replace(/[ \t\u3000]+$/u, "");
  }
  let pos = 0;
  function fail(message: string): never { throw new Error(`第 ${lineNo} 行：${message}`); }
  function space() { while (line[pos] === " " || line[pos] === "\t") pos++; }
  function comment() {
    if (!line.startsWith("--", pos)) return false;
    if (/^--\[=*\[/.test(line.slice(pos))) fail("仅支持 Lua 单行注释");
    return true;
  }
  function take(token: string) {
    space();
    if (!line.startsWith(token, pos)) return false;
    pos += token.length;
    return true;
  }
  function literal(): Literal {
    space();
    const quote = line[pos];
    if (quote === '"' || quote === "'") {
      pos++;
      let value = "";
      while (pos < line.length) {
        let ch = line[pos++];
        if (ch === quote) return value;
        if (ch === "\\") {
          ch = line[pos++];
          if (ch !== "\\" && ch !== "'" && ch !== '"') fail("字符串仅支持引号和反斜杠转义");
        }
        if (ch.charCodeAt(0) < 32) fail("字符串不能包含控制字符");
        value += ch;
      }
      fail("字符串缺少结束引号");
    }
    if (take("nil")) return null;
    const digits = /^-?\d+/.exec(line.slice(pos))?.[0];
    if (!digits) fail("参数须为整数或带引号的文字");
    pos += digits.length;
    const n = Number(digits);
    if (!Number.isSafeInteger(n)) fail("整数超出范围");
    return n;
  }
  space();
  if (pos === line.length || comment() || line[pos] === "'") return;
  if (archiveAssa && /^nearpos[ \t]*(?:'.*)?$/i.test(line.slice(pos))) return {kind: "assaNearPos"};
  if (/^pause[ \t]*(?:'.*)?$/i.test(line.slice(pos))) return { kind: "pause" };
  if (/^cls[ \t]*(?:'.*)?$/i.test(line.slice(pos))) return { kind: "stwClearChat" };
  if (/^stwclearchat[ \t]*$/i.test(line.slice(pos))) return { kind: "stwClearChat" };
  if (/^stwrestpet[ \t]*$/i.test(line.slice(pos))) return { kind: "stwRestBattlePet" };
  if (/^(?:msg|print)(?:[ \t]|$)/i.test(line.slice(pos))) {
    const notice = parseAssaNoticeLine(line.slice(pos));
    if (!notice) fail("msg 或 print 需要无变量的普通文字；print 仅支持 0 至 10 的颜色，暂不支持坐标");
    return notice.kind === "msg" ? {kind: "stwNotice", text: notice.text}
      : {kind: "assaPrint", text: notice.text, ...(notice.color === undefined ? {} : {color: notice.color})};
  }
  const mapWait = /^stwmapwait[ \t]+(\d+)[ \t]*$/i.exec(line.slice(pos));
  if (mapWait) {
    const milliseconds = Number(mapWait[1]);
    if (!Number.isSafeInteger(milliseconds) || milliseconds < 1 || milliseconds > 180000) fail("地图等待需要 1 至 180000 毫秒");
    return { kind: "stwMapWait", milliseconds };
  }
  const tileWarp = /^stwtilewarp[ \t]+(\d+),(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)[ \t]*$/i.exec(line.slice(pos));
  if (archiveStw && tileWarp) {
    const [floor, x, y, enterX, enterY, landingX, landingY] = tileWarp.slice(1).map(Number);
    if (floor < 1 || floor > 65535 || [x,y,enterX,enterY,landingX,landingY].some(value => value > 1499) ||
        Math.max(Math.abs(x-enterX),Math.abs(y-enterY)) !== 1) fail("STW 同图传送格参数无效");
    return {kind:"stwTileWarp",floor,x,y,enterX,enterY,landingX,landingY};
  }
  const warpBranch = /^stwwarpbranch[ \t]+(\d+),(\d+),(\d+),(\d+),(\d+),(\d+),([\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*$/iu.exec(line.slice(pos));
  if (archiveStw && warpBranch) {
    const [floor, x, y, destination, landingX, landingY] = warpBranch.slice(1, 7).map(Number);
    if (![floor, destination].every(map => Number.isInteger(map) && map >= 1 && map <= 65535) || floor === destination ||
        ![x, y, landingX, landingY].every(point => Number.isInteger(point) && point >= 0 && point <= 1499)) fail("STW 换图参数无效");
    return {kind:"stwWarpBranch", floor, x, y, destination, landingX, landingY, label:warpBranch[7]};
  }
  const turn = /^w[ \t]+0[ \t]*,[ \t]*0[ \t]*,[ \t]*(北|東北|东北|東|东|東南|东南|南|西南|西|西北)[ \t]*(?:'.*)?$/iu.exec(line.slice(pos));
  if (turn) {
    // Native direction labels are 南、西南、西、西北、北、东北、东、东南.
    const directions: Record<string, number> = {北: 4, 東北: 5, 东北: 5, 東: 6, 东: 6, 東南: 7, 东南: 7, 南: 0, 西南: 1, 西: 2, 西北: 3};
    return { kind: "assaTurn", direction: directions[turn[1]] };
  }
  // Compatibility subset: uppercase A–H turn only when already at x,y.
  // A zero pair denotes a plain turn; lowercase and starred forms stay blocked.
  const turnAt = /^[Ww][ \t]+(\d+)[ \t]*,[ \t]*(\d+)[ \t]*,[ \t]*([A-H])[ \t]*(?:'.*)?$/u.exec(line.slice(pos));
  if (turnAt) {
    const x = Number(turnAt[1]), y = Number(turnAt[2]);
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || x > 1499 || y > 1499) fail("转向坐标需要 0 至 1499 的整数");
    const direction = (turnAt[3].charCodeAt(0) - 65 + 4) % 8;
    return { kind: "assaTurn", direction, ...(x === 0 && y === 0 ? {} : {x, y}) };
  }
  const quickBattle = /^set[ \t]+快速[战戰][斗鬥][ \t]*,[ \t]*([01])[ \t]*(?:'.*)?$/iu.exec(line.slice(pos));
  if (quickBattle) return { kind: "assaQuickBattle", enabled: quickBattle[1] === "1" };
  const autoCapture = archiveAssa && /^set[ \t]+自动捉宠[ \t]*,[ \t]*([01])[ \t]*(?:'.*)?$/iu.exec(line.slice(pos));
  if (autoCapture) return { kind: "assaAutoCapture", enabled: autoCapture[1] === "1" };
  const captureTarget = archiveAssa && /^set[ \t]+捉宠(名称|等级)[ \t]*,[ \t]*([^ \t,']+)[ \t]*(?:'.*)?$/iu.exec(line.slice(pos));
  if (captureTarget) {
    const [,filter,value] = captureTarget;
    if (filter === "名称") {
      if (!isAssaCaptureName(value)) fail("捉宠名称需要单个宠物名称");
      return {kind: "assaCaptureTarget", name:value};
    }
    const level = Number(value);
    if (!/^[1-9]\d*$/u.test(value) || !isAssaCaptureLevel(level)) fail("捉宠等级需要正整数");
    return {kind: "assaCaptureTarget", level};
  }
  const autoEscape = /^stwescape[ \t]+([01])[ \t]*$/i.exec(line.slice(pos));
  if (autoEscape) return { kind: "stwAutoEscape", enabled: autoEscape[1] === "1" };
  // Compatibility policy: task-local ordinary-encounter escape, not a saved AI preference.
  const assaEscape = /^set[ \t]+自[动動]逃跑[ \t]*,[ \t]*([01])[ \t]*(?:'.*)?$/iu.exec(line.slice(pos));
  if (assaEscape) return {kind: "stwAutoEscape", enabled: assaEscape[1] === "1"};
  if (/^say(?:[ \t]|$)/i.test(line.slice(pos))) {
    const colored = archiveAssa && parseAssaColoredSayLine(line.slice(pos));
    if (colored) return {kind: "say", ...colored};
    const text = parseAssaSayLine(line.slice(pos));
    if (text === null) fail("say 需要单列普通文字，不能包含变量、控制字符或超出聊天长度");
    return { kind: "say", text };
  }
  const named = /^(label|goto)[ \t]+([\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*(?:'.*)?$/iu.exec(line.slice(pos));
  if (named) return named[1].toLowerCase() === "label" ? { kind: "label", name: named[2] } : { kind: "goto", label: named[2] };
  const call = (archiveAssa || archiveStw) && /^call[ \t]+([\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*(?:'.*)?$/iu.exec(line.slice(pos));
  if (call) return {kind: "assaCall", label: call[1]};
  if ((archiveAssa || archiveStw) && /^return[ \t]*(?:'.*)?$/iu.test(line.slice(pos))) return {kind: "assaReturn"};
  const relativeGoto = /^goto[ \t]+([+-]\d+)[ \t]*(?:'.*)?$/i.exec(line.slice(pos));
  if (relativeGoto) {
    const offset = Number(relativeGoto[1]);
    if (!Number.isSafeInteger(offset) || offset === 0) fail("相对跳转需要非零且有效的偏移量");
    return { kind: "goto", offset };
  }
  const checkPetSkill = /^check[ \t]+宠物([1-5])[ \t]*,[ \t]*技能([1-7])[ \t]*,[ \t]*=[ \t]*,[ \t]*(料理|加工)[ \t]*,[ \t]*([+-]\d+|[\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*$/iu.exec(line.slice(pos));
  if (checkPetSkill) {
    const target = checkPetSkill[4];
    const branch = /^[+-]/.test(target) ? { offset: Number(target) } : { label: target };
    if ("offset" in branch && (!Number.isSafeInteger(branch.offset) || branch.offset === 0)) fail("相对跳转需要非零且有效的偏移量");
    return { kind: "assaCheckPetSkill", petSlot: Number(checkPetSkill[1]) - 1, skillSlot: Number(checkPetSkill[2]) - 1, skillId: checkPetSkill[3] === "料理" ? 201 : 200, ...branch };
  }
  const ifpet = /^ifpet[ \t]+([1-5])[ \t]*,[ \t]*(!=|=)[ \t]*,[ \t]*([^,\s]+)[ \t]*,[ \t]*([+-]\d+|[\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*$/iu.exec(line.slice(pos));
  if (ifpet && isPlainAssaPetText(ifpet[3])) {
    const target = ifpet[4];
    const branch = /^[+-]/.test(target) ? { offset: Number(target) } : { label: target };
    if ("offset" in branch && (!Number.isSafeInteger(branch.offset) || branch.offset === 0)) fail("相对跳转需要非零且有效的偏移量");
    return { kind: "ifpet", slot: Number(ifpet[1]) - 1, operator: ifpet[2] as "=" | "!=", text: ifpet[3], ...branch };
  }
  const renamePet = /^chname[ \t]+[宠寵]物([1-5])[ \t]*,[ \t]*([^,\s]+)[ \t]*$/iu.exec(line.slice(pos));
  if (renamePet && isPlainAssaPetName(renamePet[2])) return { kind: "assaRenamePet", slot: Number(renamePet[1]) - 1, name: renamePet[2] };
  const battlePet = /^chpet[ \t]+([1-5])[ \t]*$/iu.exec(line.slice(pos));
  if (battlePet) return { kind: "assaBattlePet", slot: Number(battlePet[1]) - 1 };
  const moveItem = /^moveitem[ \t]+(\d+)[ \t]*,[ \t]*(\d+)[ \t]*(?:'.*)?$/iu.exec(line.slice(pos));
  if (moveItem) {
    const from = Number(moveItem[1]), to = Number(moveItem[2]);
    if (!Number.isSafeInteger(from) || from < 1 || from > 15 || !Number.isSafeInteger(to) || to < 1 || to > 15) fail("moveitem 需要 1 至 15 的背包格");
    return { kind: "assaMoveItem", from: from + 8, to: to + 8 };
  }
  const mix = /^(?:ll[ \t]+|stwmix[ \t]+(200|201)[ \t]*,[ \t]*)([1-5])[ \t]*,[ \t]*([1-7])[ \t]*,[ \t]*(\d+(?:[ \t]*\|[ \t]*\d+)+)[ \t]*(?:'.*)?$/iu.exec(line.slice(pos));
  if (mix) {
    const slots = mix[4].split("|").map(value => Number(value.trim()));
    if (slots.some(slot => !Number.isInteger(slot) || slot < 1 || slot > 15) || new Set(slots).size !== slots.length) fail("LL 需要至少两个不重复的 1 至 15 背包格");
    return { kind: "assaMix", petSlot: Number(mix[2]) - 1, skillSlot: Number(mix[3]) - 1, slots: slots.map(slot => slot + 8).sort((a, b) => a - b),
      ...(mix[1] ? {expectedSkill: mix[1] === "201" ? 201 as const : 200 as const} : {}) };
  }
  const numberCondition = /^(ifstone|iffight)[ \t]+(!=|<=|>=|=|<|>)[ \t]*,[ \t]*(\d+)[ \t]*,[ \t]*([+-]\d+|[\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*$/iu.exec(line.slice(pos));
  if (numberCondition) {
    const kind = numberCondition[1].toLowerCase() as "ifstone" | "iffight";
    const amount = Number(numberCondition[3]), target = numberCondition[4];
    if (!Number.isSafeInteger(amount)) fail(kind === "ifstone" ? "石币数值超出范围" : "战斗回合数值超出范围");
    const branch = /^[+-]/.test(target) ? { offset: Number(target) } : { label: target };
    if ("offset" in branch && (!Number.isSafeInteger(branch.offset) || branch.offset === 0)) fail("相对跳转需要非零且有效的偏移量");
    return { kind, operator: numberCondition[2] as StoneOperator, amount, ...branch };
  }
  const stwGameState = archiveStw && /^stwgamestate[ \t]+([01]),([\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*$/u.exec(line.slice(pos));
  if (stwGameState) return {kind: "stwGameState", fighting: stwGameState[1] === "1", label: stwGameState[2]};
  const stwStatus = archiveStw && /^stwstatus[ \t]+(hp|mp|level),(!=|<=|>=|=|<|>),(\d+),([\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*$/iu.exec(line.slice(pos));
  if (stwStatus) {
    const amount = Number(stwStatus[3]);
    if (!Number.isSafeInteger(amount)) fail("STW 人物状态数值超出范围");
    return {kind: "stwStatus", field: stwStatus[1].toLowerCase() as "hp" | "mp" | "level", operator: stwStatus[2] as StoneOperator, amount, label: stwStatus[4]};
  }
  const stwPetStatus = archiveStw && /^stwpetstatus[ \t]+([0-4]),(level|loyalty),(!=|<=|>=|=|<|>),(\d+),([01]),([\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*$/u.exec(line.slice(pos));
  if (stwPetStatus) {
    const [, slot, field, operator, number, expected, label] = stwPetStatus;
    const amount = Number(number);
    if (!Number.isSafeInteger(amount)) fail("STW 宠物状态数值超出范围");
    return {kind:"stwPetStatus", slot:Number(slot), field:field as "level" | "loyalty", operator:operator as StoneOperator, amount, expected:expected === "1", label};
  }
  const stwPetCount = /^stwpets[ \t]+([0-4]),([0-4]),(!=|<=|>=|=|<|>),(\d+),(\*|[\p{L}\p{N}_]+),([\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*$/iu.exec(line.slice(pos));
  if (stwPetCount) {
    const [, start, end, operator, count, text, label] = stwPetCount;
    const first = Number(start), last = Number(end), amount = Number(count);
    if (first > last || !Number.isSafeInteger(amount) || (text !== "*" && !isPlainAssaPetText(text))) fail("STW 宠物条件无效");
    return {kind: "stwPetCount", first, last, operator: operator as StoneOperator, amount, ...(text === "*" ? {} : {text}), label};
  }
  const stwCount = /^stwcount[ \t]+(\d+),(\d+),(stack|slots),(!=|<=|>=|=|<|>),(\d+),([\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*$/iu.exec(line.slice(pos));
  if (stwCount) {
    const [, start, end, mode, operator, count, label] = stwCount;
    const first = Number(start), last = Number(end), stack = mode.toLowerCase() === "stack", amount = Number(count);
    if (first < 9 || first > last || last > 23 || (stack && first !== last) || !Number.isSafeInteger(amount)) fail("STW 道具数量条件无效");
    return {kind:"stwCount",first,last,stack,operator:operator as StoneOperator,amount,label};
  }
  const stwItem = /^(stwitem|stwempty)[ \t]+(\d+),(\d+),([01]),(?:("(?:[^"\\]|\\.)*"),)?([+-]\d+|[\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*$/iu.exec(line.slice(pos));
  if (stwItem) {
    const first = Number(stwItem[2]), last = Number(stwItem[3]);
    if (!(first <= last && ((first >= 0 && last <= 4) || (first >= 9 && last <= 23)))) fail("STW 道具位置无效");
    let text: string | undefined;
    if (stwItem[1].toLowerCase() === "stwitem") {
      try { text = JSON.parse(stwItem[5]); } catch { fail("STW 道具文字无效"); }
      if (typeof text !== "string" || !text || text.length > 256 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(text)) fail("STW 道具文字无效");
    } else if (stwItem[5] !== undefined) fail("STW 空位条件无效");
    const target = stwItem[6];
    const branch = /^[+-]/.test(target) ? { offset: Number(target) } : { label: target };
    if ("offset" in branch && (!Number.isSafeInteger(branch.offset) || branch.offset === 0)) fail("相对跳转需要非零且有效的偏移量");
    return { kind: "stwItem", first, last, expected: stwItem[4] === "1", ...(text === undefined ? {} : {text}), ...branch };
  }
  // The archive uses 空位,=,15 before "请清空15格道具" and 空位,=,0 for a full bag.
  const emptyCount = archiveAssa && /^ifitem[ \t]+空位[ \t]*,[ \t]*(!=|<=|>=|=|<|>)[ \t]*,[ \t]*(\d+)[ \t]*,[ \t]*([+-]\d+|[\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*(?:'.*)?$/iu.exec(line.slice(pos));
  if (emptyCount) {
    const amount = Number(emptyCount[2]), target = emptyCount[3];
    if (!Number.isSafeInteger(amount) || amount > 15) fail("ifitem 空位数量需要 0 至 15");
    const branch = /^[+-]/.test(target) ? {offset: Number(target)} : {label: target};
    if ("offset" in branch && (!Number.isSafeInteger(branch.offset) || branch.offset === 0)) fail("相对跳转需要非零且有效的偏移量");
    return {kind: "assaEmptyCount", operator: emptyCount[1] as StoneOperator, amount, ...branch};
  }
  const emptySlot = /^ifitem[ \t]+(\d+)(?:[ \t]*-[ \t]*(\d+))?[ \t]*,[ \t]*(=|!=)[ \t]*,[ \t]*空位[ \t]*,[ \t]*([+-]\d+|[\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*$/iu.exec(line.slice(pos));
  const ifitem = /^ifitem[ \t]+\?[ \t]*,[ \t]*=[ \t]*,[ \t]*([^,\s]+)[ \t]*,[ \t]*([+-]\d+|[\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*$/iu.exec(line.slice(pos));
  if (emptySlot || ifitem && isPlainAssaItemText(ifitem[1])) {
    const slot = emptySlot ? Number(emptySlot[1]) : 0;
    const lastSlot = emptySlot?.[2] === undefined ? slot : Number(emptySlot[2]);
    if (emptySlot && (slot < 1 || lastSlot > 15 || slot > lastSlot)) fail("ifitem 空位需要 1 至 15 的背包格");
    const target = emptySlot ? emptySlot[4] : ifitem![2];
    const branch = /^[+-]/.test(target) ? { offset: Number(target) } : { label: target };
    if ("offset" in branch && (!Number.isSafeInteger(branch.offset) || branch.offset === 0)) fail("相对跳转需要非零且有效的偏移量");
    return emptySlot ? {kind: "stwItem", first: slot + 8, last: lastSlot + 8, expected: emptySlot[3] === "=", ...(emptySlot[2] === undefined ? {} : {all: true as const}), ...branch}
      : { kind: "ifitem", text: ifitem![1], ...branch };
  }
  // Cooking archives verify each purchased ingredient or finished dish in a range.
  const itemRange = /^ifitem[ \t]+(\d+)[ \t]*-[ \t]*(\d+)[ \t]*,[ \t]*=[ \t]*,[ \t]*([^,\s]+)[ \t]*,[ \t]*([+-]\d+|[\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*$/iu.exec(line.slice(pos));
  if (itemRange && isPlainAssaItemText(itemRange[3])) {
    const first = Number(itemRange[1]), last = Number(itemRange[2]), target = itemRange[4];
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 1 || last > 15 || first > last) fail("ifitem 需要 1 至 15 的背包格范围");
    const branch = /^[+-]/.test(target) ? {offset: Number(target)} : {label: target};
    if ("offset" in branch && (!Number.isSafeInteger(branch.offset) || branch.offset === 0)) fail("相对跳转需要非零且有效的偏移量");
    return {kind: "assaItemRange", first: first + 8, last: last + 8, text: itemRange[3], ...branch};
  }
  const itemSlot = /^ifitem[ \t]+(\d+)[ \t]*,[ \t]*(=|!=)[ \t]*,[ \t]*([^,\s]+)[ \t]*,[ \t]*([+-]\d+|[\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*$/iu.exec(line.slice(pos));
  if (itemSlot && isPlainAssaItemText(itemSlot[3])) {
    const slot = Number(itemSlot[1]), target = itemSlot[4];
    if (!Number.isSafeInteger(slot) || slot < 1 || slot > 15) fail("ifitem 需要 1 至 15 的背包格");
    const branch = /^[+-]/.test(target) ? {offset: Number(target)} : {label: target};
    if ("offset" in branch && (!Number.isSafeInteger(branch.offset) || branch.offset === 0)) fail("相对跳转需要非零且有效的偏移量");
    return {kind: "stwItem", first: slot + 8, last: slot + 8, expected: itemSlot[2] === "=", text: itemSlot[3], ...branch};
  }
  const condition = /^(ifmap|ifpos)[ \t]+(\d+)[ \t]*,[ \t]*(?:(\d+)[ \t]*,[ \t]*)?([+-]\d+|[\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*(?:'.*)?$/iu.exec(line.slice(pos));
  if (condition) {
    const kind = condition[1].toLowerCase(), first = Number(condition[2]), second = condition[3] === undefined ? undefined : Number(condition[3]);
    if (kind === "ifmap" ? second !== undefined || first < 1 || first > 65535 : second === undefined || first > 1499 || second > 1499) fail("条件需要有效的地图或坐标");
    const target = condition[4];
    const branch = /^[+-]/.test(target) ? { offset: Number(target) } : { label: target };
    if ("offset" in branch && (!Number.isSafeInteger(branch.offset) || branch.offset === 0)) fail("相对跳转需要非零且有效的偏移量");
    return kind === "ifmap" ? { kind: "ifmap", floor: first, ...branch } : { kind: "ifpos", x: first, y: second!, ...branch };
  }
  const assaButton = /^button[ \t]+(确定|確定|OK|CANCEL|取消|下一页|下一頁|上一页|上一頁)[ \t]*(?:'.*)?$/iu.exec(line.slice(pos));
  if (assaButton) {
    const choices: Record<string, "confirm" | "OK" | "CANCEL" | "NEXT" | "PREVIOUS"> = {确定: "confirm", 確定: "confirm", OK: "OK", CANCEL: "CANCEL", 取消: "CANCEL", 下一页: "NEXT", 下一頁: "NEXT", 上一页: "PREVIOUS", 上一頁: "PREVIOUS"};
    return { kind: "assaButton", choice: choices[assaButton[1].toUpperCase()] };
  }
  const useItem = /^useitem[ \t]+\?([^\s,]+)[ \t]*$/iu.exec(line.slice(pos));
  if (useItem && isPlainAssaItemText(useItem[1])) return { kind: "assaUseItem", text: useItem[1] };
  const bareUseItem = /^useitem[ \t]+([^\s,]+)[ \t]*$/iu.exec(line.slice(pos));
  if (bareUseItem && isSupportedBareAssaUseItem(bareUseItem[1])) return {kind:"assaUseItem", text:bareUseItem[1], exact:true};
  const buy = /^buy[ \t]+(\d+)[ \t]*,[ \t]*(\d+)[ \t]*(?:'.*)?$/i.exec(line.slice(pos));
  if (buy) {
    const index = Number(buy[1]), quantity = Number(buy[2]);
    if (!Number.isSafeInteger(index) || index < 1 || index > 65535 || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 45) fail("buy 需要有效的商品序号和 1 至 45 的数量");
    return { kind: "assaBuy", index, quantity };
  }
  // Line 1 also matches the exact title of a shop window; later lines are NPC-only.
  if (/^waitdlg[ \t]+(?![ \t]*\()/i.test(line.slice(pos))) {
    const match = /^waitdlg[ \t]+([^,]*?)[ \t]*,[ \t]*([0-3])[ \t]*,[ \t]*(\d+)(?:[ \t]*,[ \t]*([+-]\d+|[\p{L}_][\p{L}\p{N}_]{0,63}))?[ \t]*(?:'.*)?$/iu.exec(line.slice(pos));
    if (!match) fail("waitdlg 仅支持 ?,0、空内容,1 或文字,1-3、秒数及可选跳转目标");
    const title = match[1].trim(), seconds = Number(match[3]), target = match[4];
    if ((match[2] === "0" && title !== "?") || (match[2] !== "0" && ((!title && match[2] !== "1") || title === "?" || title.length > 256 || /[\p{Cc}\p{Cf}\p{Cs},;"'\\@$%{}\[\]?#]/u.test(title)))) fail("waitdlg 仅支持通配符、空内容首行或无变量的文字");
    if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > 180) fail("waitdlg 超时需要 1 至 180 秒");
    const offset = target && /^[+-]/.test(target) ? Number(target) : undefined;
    if (offset !== undefined && (!Number.isSafeInteger(offset) || offset === 0)) fail("相对跳转需要非零且有效的偏移量");
    return { kind: "assaWaitdlg", ...(match[2] !== "0" ? { title } : {}), ...(match[2] === "2" ? { line: 2 as const } : match[2] === "3" ? { line: 3 as const } : {}), timeout: seconds * 1000,
      ...(offset !== undefined ? { offset } : target ? { failureLabel: target } : {}) };
  }
  const relativeWait = /^waitmap[ \t]+(\d+)[ \t]*,[ \t]*(\d+)[ \t]*,[ \t]*([+-]\d+)[ \t]*(?:'.*)?$/i.exec(line.slice(pos));
  if (relativeWait) {
    const floor = Number(relativeWait[1]), seconds = Number(relativeWait[2]), offset = Number(relativeWait[3]);
    if (floor < 1 || floor > 65535 || seconds < 1 || seconds > 180) fail("waitmap 需要有效楼层和 1 至 180 秒的超时");
    if (!Number.isSafeInteger(offset) || offset === 0) fail("相对跳转需要非零且有效的偏移量");
    return { kind: "waitmap", floor, timeout: seconds * 1000, offset };
  }
  const waitWithLabel = /^waitmap[ \t]+(\d+)[ \t]*,[ \t]*(\d+)[ \t]*,[ \t]*([\p{L}_][\p{L}\p{N}_]{0,63})[ \t]*(?:'.*)?$/iu.exec(line.slice(pos));
  if (waitWithLabel) {
    const floor = Number(waitWithLabel[1]), seconds = Number(waitWithLabel[2]);
    if (floor < 1 || floor > 65535 || seconds < 1 || seconds > 180) fail("waitmap 需要有效楼层和 1 至 180 秒的超时");
    return { kind: "waitmap", floor, timeout: seconds * 1000, failureLabel: waitWithLabel[3] };
  }
  if (/^end[ \t]*(?:'.*)?$/i.test(line.slice(pos))) return { kind: "end" };
  const delay = /^delay[ \t]+(\d+)[ \t]*(?:'.*)?$/i.exec(line.slice(pos));
  if (delay) {
    const milliseconds = Number(delay[1]);
    if (!Number.isSafeInteger(milliseconds) || milliseconds < 1 || milliseconds > 180000) fail("delay 需要 1 至 180000 毫秒");
    return { kind: "delay", milliseconds };
  }
  // SABotSupport 的料理路线使用裸坐标调用；整行匹配可避免误忽略分支标签或额外参数。
  const asc = /^(walkpos|chmap|waitmap)[ \t]+(\d+)[ \t]*,[ \t]*(\d+)[ \t]*(?:'.*)?$/i.exec(line.slice(pos)) ??
    (archiveAssa ? /^(walkpos)(\d+)[ \t]*,[ \t]*(\d+)[ \t]*(?:'.*)?$/i.exec(line.slice(pos)) : null);
  if (asc) {
    const first = Number(asc[2]), second = Number(asc[3]);
    if (asc[1].toLowerCase() === "waitmap") {
      if (first < 1 || first > 65535 || second < 1 || second > 180) fail("waitmap 需要有效楼层和 1 至 180 秒的超时");
      return { kind: "waitmap", floor: first, timeout: second * 1000 };
    }
    if (first > 1499 || second > 1499) fail("坐标需要 0 至 1499 的整数");
    return { kind: "walk", x: first, y: second, timeout: 5000 };
  }
  const name = /^[a-zA-Z_][a-zA-Z_0-9]*/.exec(line.slice(pos))?.[0];
  if (!name) fail("应以指令名开头");
  pos += name.length;
  if (!take("(")) fail(`不支持的指令或参数格式：${name}`);
  const args: Literal[] = [];
  if (!take(")")) {
    do {
      if (args.length === 5) fail("参数过多");
      args.push(literal());
    } while (take(","));
    if (!take(")")) fail("参数后需要右括号");
  }
  take(";");
  space();
  if (pos < line.length && !comment()) fail("每行只允许一条指令");
  function count(min: number, max = min) {
    if (args.length < min || args.length > max) fail(`${name} 的参数个数不正确`);
  }
  function integer(i: number, min: number, max: number): number {
    const value = args[i];
    if (typeof value !== "number" || value < min || value > max) fail(`参数 ${i + 1} 需要 ${min} 至 ${max} 的整数`);
    return value;
  }
  function timeout(i: number, fallback: number) {
    return args[i] == null ? fallback : integer(i, 1, 180000);
  }
  switch (name) {
    case "stwstart": {
      if (!archiveStw) fail("STW 起点仅用于原档转换");
      count(4);
      const floor = integer(0, 1, 65535), x = integer(1, 0, 1499), y = integer(2, 0, 1499);
      const message = args[3];
      if (typeof message !== "string" || !message.trim() || message.length > 2000 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(message)) fail("STW 起点提示无效");
      return {kind:"stwStart",floor,x,y,message};
    }
    case "stwnotice":
      count(1);
      if (typeof args[0] !== "string" || !args[0].trim() || args[0].length > 2000 || /[\p{Cc}\p{Cf}]/u.test(args[0])) fail("脚本提示需要文字");
      return { kind: "stwNotice", text: args[0] };
    case "say": {
      count(2);
      if (typeof args[0] !== "string" || !isPlainAssaSay(args[0])) fail("say 需要普通文字");
      return { kind: "say", text: args[0], color: integer(1, 0, 9) };
    }
    case "stwsay": {
      count(1, 2);
      if (typeof args[0] !== "string" || !isPlainStwSay(args[0])) fail("对话需要普通文字");
      const color = args.length === 2 ? integer(1, 0, 9) : undefined;
      return { kind: "say", text: args[0], ...(color === undefined ? {} : { color }), dialect: "stw" };
    }
    case "waitmap":
      count(1, 2);
      return { kind: "waitmap", floor: integer(0, 1, 65535), timeout: timeout(1, 5000) };
    case "dir":
      count(2);
      return { kind: "dir", x: integer(0, 0, 1499), y: integer(1, 0, 1499) };
    case "stwguard": {
      count(3);
      const floor = integer(0, 1, 65535), x = integer(1, 0, 1499), y = integer(2, 0, 1499);
      if (!stwBattleGuard(floor, x, y)) fail("STW 战斗守卫站位无效");
      return {kind:"stwGuard", floor, x, y};
    }
    case "stwwarp": {
      count(3);
      const floor = integer(0, 1, 65535), x = integer(1, 0, 1499), y = integer(2, 0, 1499);
      if (!stwWarp(floor,x,y)) fail("STW 传送守卫站位无效");
      return {kind:"stwWarp",floor,x,y};
    }
    case "stwbuy": {
      count(5);
      const floor = integer(0,1,65535), x = integer(1,0,1499), y = integer(2,0,1499);
      const index = integer(3,1,32), quantity = integer(4,1,45);
      if (!stwShopPurchase(floor,x,y,index,quantity)) fail("STW 购买商品或站位未核对");
      return {kind:"stwBuy",floor,x,y,index,quantity};
    }
    case "walkpos":
    case "findpath": {
      const find = name === "findpath";
      count(2, find ? 5 : 3);
      // SaSH findpath 的第三、四个参数是步长与步间隔；本服按原生移动速度行走。
      if (find && ((args[2] != null && args[2] !== 3) || (args[3] != null && args[3] !== 0))) {
        fail("findpath 仅支持默认步长 3 和步间隔 0");
      }
      return { kind: "walk", x: integer(0, 0, 1499), y: integer(1, 0, 1499), timeout: find ? timeout(4, 180000) : timeout(2, 5000) };
    }
    case "waitdlg": {
      count(1, 2);
      const value = args[0];
      if (typeof value === "string" && value.length > 256) fail("对话匹配文字最多 256 个字符");
      const match = typeof value === "string" ? value : integer(0, -1, 2147483647);
      return { kind: "waitdlg", match: match === -1 ? "" : match, timeout: timeout(1, 5000) };
    }
    case "button": {
      count(1);
      if (typeof args[0] === "number") return { kind: "button", choice: integer(0, 1, 255) };
      const choice = buttons.find(button => typeof args[0] === "string" && button === args[0].toUpperCase());
      if (!choice) fail("按钮需要正整数行号或 OK、CANCEL、YES、NO、NEXT、PREVIOUS");
      return { kind: "button", choice };
    }
    default: return fail(`不支持的指令 ${name}`);
  }
}

export function parseQuestScript(source: string): QuestStep[] {
  return parseQuestProgram(source).steps;
}

/** Check one physical line's syntax without resolving cross-line targets. */
export function validateQuestLineSyntax(source: string, options?: {archiveAssa?: boolean; archiveStw?: boolean}): void { parseLine(source, 1, options); }

/** Retain physical source lines for progress and runtime errors. */
export function parseQuestProgram(source: string, { archiveTravel = false, archiveStw = false, archiveAssa = false } = {}): { steps: QuestStep[]; lines: number[] } {
  const archive = archiveTravel || archiveStw || archiveAssa;
  const sourceLimit = archive ? 2 * maxSource : maxSource;
  if (source.length > sourceLimit) throw new Error(`脚本最多 ${sourceLimit} 个字符`);
  const limit = archive ? maxArchiveTravelSteps : maxSteps;
  const parsed: ParsedStep[] = [];
  const lines: number[] = [];
  for (const [index, line] of source.replace(/^\uFEFF/, "").split(/\r\n|[\r\n]/).entries()) {
    const step = parseLine(line, index + 1, {archiveAssa, archiveStw});
    if (!step) continue;
    if (parsed.length === limit) throw new Error(`第 ${index + 1} 行：脚本最多 ${limit} 步`);
    parsed.push(step);
    lines.push(index + 1);
  }
  if (!archiveStw && !archiveAssa && parsed.length > maxSteps) {
    const route = parsed.slice(0, -1);
    const firstTravel = route.find(step => step.kind !== "stwAutoEscape");
    const linearTravel = firstTravel?.kind === "waitmap" && parsed.at(-1)?.kind === "end" &&
      route.some(step => step.kind === "walk") && route.every(step =>
        step.kind === "walk" || step.kind === "delay" || step.kind === "say" || step.kind === "assaTurn" || step.kind === "stwAutoEscape" ||
        (step.kind === "waitmap" && step.failureLabel === undefined && step.offset === undefined));
    if (!linearTravel) throw new Error(`第 ${lines[maxSteps]} 行：只有从地图开始且明确结束的连续交通路线可超过 ${maxSteps} 步`);
  }
  // Necessary prerequisites only: control flow and window freshness remain runtime checks.
  for (const [index, step] of parsed.entries()) {
    if (step.kind === "assaWaitdlg" && !parsed.some(candidate => candidate.kind === "say" || candidate.kind === "dir"))
      throw new Error(`第 ${lines[index]} 行：请先用 say 或 dir 发起本次对话`);
    if (step.kind === "assaButton" && !parsed.some(candidate => candidate.kind === "dir"))
      throw new Error(`第 ${lines[index]} 行：确定按钮需要 dir 发起的 NPC 对话`);
  }
  const labels = new Map<string, number>();
  for (const [index, step] of parsed.entries()) {
    if (step.kind !== "label") continue;
    const name = step.name.toLowerCase();
    // Some legacy clients support fuzzy label lookup. Reject potentially ambiguous names.
    if ([...labels.keys()].some(other => other.includes(name) || name.includes(other))) throw new Error(`第 ${lines[index]} 行：标签重复或可能产生模糊匹配：${step.name}`);
    labels.set(name, index);
  }
  if (!parsed.some(step => step.kind !== "label")) throw new Error("脚本中没有可执行指令");
  const resolveLabel = (name: string, index: number) => {
    const target = labels.get(name.toLowerCase());
    if (target === undefined || (parsed[target] as Extract<ParsedStep, {kind: "label"}>).name !== name) throw new Error(`第 ${lines[index]} 行：找不到完全匹配的标签：${name}`);
    return target;
  };
  const resolveOffset = (offset: number, index: number) => {
    const target = index + offset;
    if (!Number.isSafeInteger(target) || target < 0 || target >= parsed.length) {
      throw new Error(`第 ${lines[index]} 行：相对跳转目标无效或行号含糊`);
    }
    if (lines[target] !== lines[index] + offset) {
      // Archived cooking scripts branch to a blank line immediately before a
      // label. Both physical-line and parsed-row counting reach that label;
      // require every preceding row in the branch span to be contiguous.
      const physical = lines[index] + offset;
      const blankBeforeLabel = archiveAssa && offset > 0 && parsed[target].kind === "label" &&
        lines[target] === physical + 1 && lines[target - 1] === physical - 1 &&
        !source.replace(/^\uFEFF/, "").split(/\r\n|[\r\n]/)[physical - 1].trim();
      if (!blankBeforeLabel) throw new Error(`第 ${lines[index]} 行：相对跳转目标无效或行号含糊`);
    }
    return target;
  };
  const steps: QuestStep[] = parsed.map((step, index) => {
    if (step.kind === "assaCall") return {kind: "assaCall", target: resolveLabel(step.label, index)};
    if (step.kind === "goto") return "offset" in step
      ? { kind: "goto", target: resolveOffset(step.offset, index), relative: true }
      : { kind: "goto", target: resolveLabel(step.label, index) };
    if (step.kind !== "waitmap" && step.kind !== "assaWaitdlg") {
      if ("offset" in step) {
        const {offset, ...condition} = step;
        return {...condition, target: resolveOffset(offset, index), relative: true};
      }
      if ("label" in step) {
        const {label, ...condition} = step;
        return {...condition, target: resolveLabel(label, index)};
      }
    }
    if (step.kind === "assaWaitdlg") {
      const base = { kind: step.kind, ...(step.title !== undefined ? { title: step.title } : {}), ...(step.line !== undefined ? { line: step.line } : {}), timeout: step.timeout };
      if (step.offset !== undefined) return { ...base, onTimeout: resolveOffset(step.offset, index), relative: true };
      if (step.failureLabel !== undefined) return { ...base, onTimeout: resolveLabel(step.failureLabel, index) };
      return base;
    }
    if (step.kind === "waitmap" && step.offset !== undefined) return { kind: "waitmap", floor: step.floor, timeout: step.timeout, onTimeout: resolveOffset(step.offset, index), relative: true };
    if (step.kind === "waitmap" && step.failureLabel !== undefined) return { kind: "waitmap", floor: step.floor, timeout: step.timeout, onTimeout: resolveLabel(step.failureLabel, index) };
    return step;
  });
  return { steps, lines };
}
