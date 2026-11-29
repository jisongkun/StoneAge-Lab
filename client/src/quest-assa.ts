/**
 * Static ASSA text scanner. It does not validate game state, resolve labels or
 * offsets, or produce executable instructions. A recognized name means only
 * that it was observed in the sampled dialect, not that its semantics are
 * implemented. Every recognized instruction receives an unsupported-semantics
 * diagnostic; control-flow and wait columns additionally remain ambiguous.
 *
 * Lines are physical lines (CRLF, CR, or LF), numbered from one. The source
 * field preserves the line without its terminator. Arguments are comma columns
 * trimmed of surrounding whitespace; empty columns and jump tokens are kept.
 * Quoted columns may contain commas, with the surrounding quotes removed. A
 * single quote outside a quoted column starts a comment. No code is evaluated.
 * Unknown names, malformed lexical syntax, and missing required operands are
 * reported on their source line. Apart from the conservative literal `say`
 * subset, column counts and values are not validated; accepted syntax is not
 * evidence that a line will work in a legacy client.
 */
import { mayMatchConsumable } from "./quest-consumables.ts";
import { mayMatchExactFeather } from "./quest-feathers.ts";
import { simplifyCharacters } from "./localization.ts";

export interface AssaInstruction {
  line: number;
  source: string;
  command: string;
  args: string[];
  recognized: boolean;
}

export interface AssaDiagnostic {
  line: number;
  code: "malformed-syntax" | "unknown-command" | "unsupported-semantics" | "ambiguous-semantics";
  message: string;
}

export interface AssaScanResult {
  instructions: AssaInstruction[];
  diagnostics: AssaDiagnostic[];
  /** This scanner has no executable subset. */
  executableCount: number;
}

const knownCommands = new Set([
  "ifitem", "ifstone", "iffight", "ifpet", "ifpos", "ifmap", "print", "msg", "end", "set", "say", "nearpos",
  "walkpos", "delay", "waitmap", "w", "waitdlg", "button", "pause", "goto",
  "label", "cls", "call", "return", "useitem", "buy", "doffitem", "sellitem", "lclick",
  "moveitem", "chname", "chmap", "chpet", "ll", "check",
]);
const noOperands = new Set(["end", "pause", "cls", "nearpos", "return"]);
const ambiguousCommands = new Set(["ifitem", "ifstone", "iffight", "ifpet", "ifpos", "ifmap", "waitmap", "waitdlg", "w", "goto", "call", "label", "check"]);

function isPlainSpeech(text: string): boolean {
  return !!text && text === text.trim() && text.length <= 120 &&
    !/[\p{Cc}\p{Cf}\p{Cs};'"\\@$%{}\[\]#]/u.test(text) && !text.startsWith("/");
}

/** ASSA uses commas and question marks in its argument syntax. */
export function isPlainAssaSay(text: string): boolean {
  return isPlainSpeech(text) && !/[,?]/u.test(text);
}

/** STW 的对话使用空白分隔，逗号与问号属于正文。 */
export function isPlainStwSay(text: string): boolean {
  return isPlainSpeech(text);
}

/** Unquoted item text includes archived progress fractions and enhancement text. */
export function isPlainAssaItemText(text: string): boolean {
  return text.length > 0 && text.length <= 256 &&
    (/^[\p{L}\p{N}_]+$/u.test(text) && !/^\d+$/u.test(text) || /^\d+\/\d+$/u.test(text) || /^[\p{L}\p{N}_]+\+\d+$/u.test(text));
}

/** Bare literals are limited to complete known item names or feather descriptions. */
export function isSupportedBareAssaUseItem(text: string): boolean {
  if (!isPlainAssaItemText(text)) return false;
  return isAssaSolarText(text) || mayMatchConsumable(text) || mayMatchExactFeather(text);
}

/** Original scripts use this exact literal to select the solar accessory. */
export function isAssaSolarText(text: string): boolean {
  return simplifyCharacters(text) === "不遇到敌人";
}

/** Literal displayed names can exceed the server's limit for user-assigned names. */
export function isPlainAssaPetText(text: string): boolean {
  return text.length <= 256 && /^[\p{L}\p{N}_]+$/u.test(text);
}

export type AssaCaptureTarget = {name: string} | {level: number};

export function isAssaCaptureName(name: string): boolean {
  return typeof name === "string" && name.length <= 40 && /^\p{Script=Han}+$/u.test(name);
}

export function isAssaCaptureLevel(level: number): boolean {
  return Number.isSafeInteger(level) && level > 0;
}

/** Literal names or four dotted numeric stats, bounded by the server's 16-byte GBK limit. */
export function isPlainAssaPetName(text: string): boolean {
  return (/^[\p{L}\p{N}_]+$/u.test(text) || /^\d+\.\d+\.\d+\.\d+$/.test(text)) &&
    [...text].reduce((n, ch) => n + (ch.codePointAt(0)! < 128 ? 1 : 2), 0) <= 16;
}

export function parseAssaSayLine(line: string): string | null {
  const match = /^say[ \t]+(.*?)[ \t]*$/iu.exec(line);
  return match && isPlainAssaSay(match[1]) ? match[1] : null;
}

/** Same-package D2: literal text followed by one native chat color, without coordinates. */
export function parseAssaColoredSayLine(line: string): {text: string; color: number} | null {
  const match = /^say[ \t]+(.+?),[ \t]*([0-9])[ \t]*$/iu.exec(line);
  if (!match) return null;
  const text = match[1].trimEnd();
  return isPlainAssaSay(text) ? {text, color: Number(match[2])} : null;
}

/** Same-package D3 defines print's optional color 0–10; coordinates remain unsupported. */
export function parseAssaNoticeLine(line: string): { kind: "msg"; text: string } | { kind: "print"; text: string; color?: number } | null {
  const match = /^(msg|print)[ \t]+(.+?)[ \t]*$/iu.exec(line);
  if (!match) return null;
  const kind = match[1].toLowerCase() as "msg" | "print";
  const colored = kind === "print" ? /^(.*?)[ \t]*,[ \t]*(10|[0-9])$/.exec(match[2]) : null;
  const text = colored ? colored[1] : match[2];
  // Archived print forms and bracketed Chinese names in msg are literal text.
  // Keep the original for display and check all other punctuation as before.
  const checked = kind === "print" ? text.replace(/(?<=[A-Za-z])'(?=[A-Za-z])/g, "").replace(/\(\d+,\d+\)/g, "")
    : text.replace(/\[[\p{Script=Han}|]+\]/gu, "");
  if (!text.trim() || (colored && /^\d+$/.test(text)) || text.length > 2000 || /[\p{Cc}\p{Cf}\p{Cs};'"\\@$%{}\[\]?#]/u.test(checked) ||
      (kind === "print" && /[,|]/u.test(checked))) return null;
  if (kind === "msg") return { kind, text: text.replaceAll("|", "\n") };
  return {kind, text, ...(colored ? {color: Number(colored[2])} : {})};
}

/** Decode using the selected browser TextDecoder encoding. UTF-8 is the default;
 * no encoding detection is attempted. GB18030 and Big5 cannot reliably be
 * inferred from arbitrary bytes: let the user choose and inspect the result.
 * TextDecoder's default replacement behavior applies to invalid byte sequences.
 */
export function decodeAssaText(bytes: Uint8Array, encoding: "utf-8" | "gb18030" | "big5" = "utf-8", options?: { fatal?: boolean }): string {
  return new TextDecoder(encoding, options).decode(bytes);
}

// The archived strings below are a verified Big5 → GB18030 misdecode of the
// same bytes (including a Big5 round trip). Restrict repair to known settings
// with an existing runtime mapping, never arbitrary text or unsupported flags.
// WHATWG GB18030 maps A6DB to U+FE11; the legacy codec mapped it to U+E78F.
const reversibleAssaSettings = (() => {
  const table = new Map<string, string>();
  try {
    const gb = new TextDecoder("gb18030", {fatal: true}), big5 = new TextDecoder("big5", {fatal: true});
    for (const [bytes, broken, decodedGb, original] of [
      [[166, 219, 176, 202, 176, 107, 182, 93], "笆発禲", "︑笆発禲", "自動逃跑"],
      [[167, 214, 179, 116, 190, 212, 164, 230], "е硉驹ゆ", "е硉驹ゆ", "快速戰斗"],
    ] as const) {
      const source = new Uint8Array(bytes);
      if (gb.decode(source) === decodedGb && big5.decode(source) === original) table.set(broken, original);
    }
  } catch { /* Unsupported decoders leave the archive blocked. */ }
  return table;
})();

export function normalizeAssaSettingLine(line: string): string {
  const match = /^(\s*set[ \t]+)([^,\s]+)([ \t]*,[ \t]*[01][ \t]*(?:'.*)?)$/iu.exec(line);
  if (!match) return line;
  const original = reversibleAssaSettings.get(match[2]);
  return original ? match[1] + original + match[3] : line;
}

/** Split columns without treating commas or comment markers inside quotes as syntax. */
function columns(text: string): string[] | null {
  if (!text.trim() || /^\s*'[^']*$/.test(text)) return [];
  const result: string[] = [];
  let value = "";
  let quote = "";
  let closedQuote = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      if (char === quote) { quote = ""; closedQuote = true; }
      else if (char === "\\" && text[i + 1] === quote) { value += quote; i++; }
      else value += char;
      continue;
    }
    if (char === ",") {
      result.push(value.trim()); value = ""; closedQuote = false;
    } else if (char === "'") {
      // A leading single quote is a quoted column only when it closes;
      // elsewhere it is the legacy comment marker.
      if (!value.trim() && !closedQuote && text.indexOf("'", i + 1) !== -1) quote = char;
      else break;
    } else if (char === '"') {
      if (value.trim() || closedQuote) return null;
      quote = char;
    } else if (char === ";" || (closedQuote && !/\s/.test(char))) {
      return null;
    } else value += char;
  }
  if (quote) return null;
  result.push(value.trim());
  return result;
}

export function scanAssaScript(text: string): AssaScanResult {
  const instructions: AssaInstruction[] = [];
  const diagnostics: AssaDiagnostic[] = [];
  const lines = text.split(/\r\n|\r|\n/);
  for (let index = 0; index < lines.length; index++) {
    const source = lines[index];
    const content = (index === 0 ? source.replace(/^\uFEFF/, "") : source).trim();
    if (!content || content.startsWith("'")) continue;
    const line = index + 1;
    // The archive contains walkpos immediately followed by its numeric X.
    // Repair only a complete two-coordinate line; retain the physical source.
    const compactWalk = /^(walkpos)(\d+[ \t]*,[ \t]*\d+[ \t]*(?:'.*)?)$/i.exec(content);
    const match = /^([\p{L}_][\p{L}\p{N}_]*)(?:\s+(.*))?$/u.exec(compactWalk ? `${compactWalk[1]} ${compactWalk[2]}` : content);
    if (!match) {
      diagnostics.push({ line, code: "malformed-syntax", message: "Expected a command followed by whitespace-separated columns." });
      continue;
    }
    const notice = parseAssaNoticeLine(content);
    const args = notice?.kind === "print" ? [notice.text, ...(notice.color === undefined ? [] : [String(notice.color)])] : columns(match[2] ?? "");
    if (!args) {
      diagnostics.push({ line, code: "malformed-syntax", message: "Malformed quoted column or unexpected syntax." });
      continue;
    }
    const command = match[1].toLowerCase();
    const recognized = knownCommands.has(command);
    if (command === "say" && parseAssaSayLine(content) === null && parseAssaColoredSayLine(content) === null) {
      instructions.push({ line, source, command, args, recognized });
      diagnostics.push({ line, code: "malformed-syntax", message: "say requires one unambiguous plain text column." });
      continue;
    }
    if (recognized && !noOperands.has(command) && (!args.length || (args.length === 1 && !args[0]))) {
      diagnostics.push({ line, code: "malformed-syntax", message: "Command requires at least one column." });
      continue;
    }
    instructions.push({ line, source, command, args, recognized });
    if (!recognized) {
      diagnostics.push({ line, code: "unknown-command", message: `Unknown ASSA command: ${command}.` });
      continue;
    }
    diagnostics.push({ line, code: "unsupported-semantics", message: "Recognized command; execution semantics are not implemented." });
    if (ambiguousCommands.has(command)) diagnostics.push({ line, code: "ambiguous-semantics", message: "Column or control-flow semantics are not established." });
  }
  return { instructions, diagnostics, executableCount: 0 };
}
