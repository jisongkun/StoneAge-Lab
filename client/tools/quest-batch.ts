/** Offline syntax inventory only. Never evaluates imported files. */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseQuestProgram, validateQuestLineSyntax } from "../src/quest-script.ts";
import { isAssaSolarText, scanAssaScript } from "../src/quest-assa.ts";
import { mayMatchFeather } from "../src/quest-feathers.ts";
import { mayMatchConsumable } from "../src/quest-consumables.ts";
import { decodeStwSecPayload } from "./stw-sec.ts";
import { scanStwScript } from "./stw-script.ts";
import { indexStwWarps, type StwWarpIndex } from "./stw-warp-index.ts";

type Group = "assa" | "stw";
type LineReport = { line: number; source: string; status: string; command?: string; reason?: string };
type FileReport = { group: Group; path: string; bytes: number; sha256: string; status: string; format: string; encoding?: string; encodingBasis?: string; lines?: LineReport[]; blockers?: LineReport[]; candidate?: ReturnType<typeof parseQuestProgram>; reason?: string; supportedLines?: number; instructionLines?: number; payloadBytes?: number; payloadSha256?: string; decodedPath?: string };

const secMagic = Buffer.from([0xcc, 0xdd, 0xee, 0xff]);
const secHeaderBytes = 24;

function argumentsForCli(args: string[]) {
  const options: Record<string, string> = {};
  const allowed = new Set(["--assa", "--stw", "--out", "--assa-encoding", "--stw-encoding", "--warps"]);
  for (let i = 0; i < args.length; i += 2) {
    if (!allowed.has(args[i]) || !args[i + 1] || args[i + 1].startsWith("--") || options[args[i]]) throw new Error("Usage: node client/tools/quest-batch.ts [--assa DIR] [--stw DIR] --out DIR [--assa-encoding ENCODING] [--stw-encoding ENCODING] [--warps WARP_EXPORT]");
    options[args[i]] = args[i + 1];
  }
  if ((!options["--assa"] && !options["--stw"]) || !options["--out"]) throw new Error("Provide at least one input group and --out.");
  for (const key of ["--assa-encoding", "--stw-encoding"]) if (options[key]) new TextDecoder(options[key], { fatal: true });
  return options;
}

function filesUnder(root: string, group: Group): string[] {
  const found: string[] = [];
  function visit(dir: string) {
    for (const item of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const path = join(dir, item.name);
      if (item.isDirectory()) visit(path);
      else if (item.isFile() && (group === "assa" ? [".txt", ".asc"] : [".sec", ".txt", ".asc"]).includes(extname(item.name).toLowerCase())) found.push(path);
    }
  }
  visit(root);
  return found;
}

function decode(bytes: Buffer, selected?: string): { text: string; encoding: string; encodingBasis: string } {
  let bom: string | undefined;
  if (bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))) bom = "utf-8";
  else if (bytes.subarray(0, 2).equals(Buffer.from([0xff, 0xfe]))) bom = "utf-16le";
  else if (bytes.subarray(0, 2).equals(Buffer.from([0xfe, 0xff]))) bom = "utf-16be";
  const chosen = new TextDecoder(selected || bom || "utf-8", { fatal: true });
  if (bom && chosen.encoding !== bom) throw new Error(`BOM indicates ${bom}, conflicting with selected ${chosen.encoding}.`);
  const text = chosen.decode(bytes);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) throw new Error("Text contains binary control characters.");
  return { text, encoding: chosen.encoding, encodingBasis: selected ? "explicit" : bom ? "bom" : "strict-utf8" };
}

function inspect(group: Group, root: string, path: string, out: string, encoding?: string, warps?: StwWarpIndex): FileReport {
  const bytes = readFileSync(path);
  const result: FileReport = { group, path: relative(root, path).split(sep).join("/"), bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), status: "blocked", format: group };
  let decoded: ReturnType<typeof decode>;
  if (group === "stw" && bytes.subarray(0, secMagic.length).equals(secMagic)) {
    result.format = "stw-sec-ccddeeff";
    if (bytes.length < secHeaderBytes) {
      result.status = "decode-error";
      result.reason = "Truncated SEC header.";
      return result;
    }
    const payload = bytes.subarray(secHeaderBytes);
    if (bytes.readUInt32LE(20) !== payload.length) {
      result.status = "decode-error";
      result.reason = "SEC payload length does not match the header.";
      return result;
    }
    result.payloadBytes = payload.length;
    result.payloadSha256 = createHash("sha256").update(payload).digest("hex");
    try {
      const sec = decodeStwSecPayload(payload, encoding);
      decoded = { text: sec.text, encoding: sec.encoding, encodingBasis: "sec-xor-radix64" };
    } catch (error) { result.status = "decode-error"; result.reason = String(error); return result; }
    const decodedPath = `decoded/stw/${result.path}.txt`;
    const target = join(out, decodedPath);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, decoded.text, { flag: "wx" });
    result.decodedPath = decodedPath;
  } else {
    try { decoded = decode(bytes, encoding); }
    catch (error) { result.status = "decode-error"; result.reason = String(error); return result; }
  }
  result.encoding = decoded.encoding;
  result.encodingBasis = decoded.encodingBasis;
  if (group === "stw") {
    if (!result.decodedPath) result.format = "stw-text";
    const scanned = scanStwScript(decoded.text, warps);
    result.lines = scanned.lines;
    result.blockers = scanned.lines.filter(line => line.status === "blocked");
    result.instructionLines = scanned.lines.filter(line => line.status !== "ignored").length;
    result.supportedLines = scanned.lines.filter(line => line.status === "supported").length;
    if (scanned.candidate) { result.candidate = scanned.candidate; result.status = "candidate"; }
    if (scanned.reason) result.reason = scanned.reason;
    return result;
  }
  const scanned = scanAssaScript(decoded.text);
  const instructionByLine = new Map(scanned.instructions.map(item => [item.line, item]));
  const errorsByLine = new Map(scanned.diagnostics.filter(item => item.code === "malformed-syntax" || item.code === "unknown-command").map(item => [item.line, item.message]));
  const lines: LineReport[] = decoded.text.split(/\r\n|\r|\n/).map((source, i) => {
    const line = i + 1, instruction = instructionByLine.get(line), content = source.trim();
    if (!content || content.startsWith("'")) return { line, source, status: "ignored" };
    let reason = errorsByLine.get(line);
    if (!reason && instruction && /^(walkpos|chmap|waitmap|waitdlg|button|delay|pause|cls|say|msg|print|buy|useitem|end|label|goto|call|return|ifmap|ifpos|ifitem|ifstone|iffight|ifpet|chname|chpet|w|set|ll|check|moveitem|nearpos)$/.test(instruction.command)) {
      try {
        validateQuestLineSyntax(source, {archiveAssa:true});
        if (instruction.command === "useitem") {
          const name = instruction.args[0];
          const useItemText = name.replace(/^\?/, "");
          if (!isAssaSolarText(useItemText) && !mayMatchFeather(useItemText) && !mayMatchConsumable(useItemText, undefined, name.startsWith("?"))) throw new Error("No supported item matches this literal.");
        }
        return { line, source, status: "supported", command: instruction.command };
      }
      catch (error) { reason = String(error); }
    }
    return { line, source, status: "blocked", ...(instruction ? { command: instruction.command } : {}), reason: reason || "Command semantics are not supported for conversion." };
  });
  result.lines = lines;
  result.blockers = lines.filter(line => line.status === "blocked");
  result.instructionLines = lines.filter(line => line.status !== "ignored").length;
  result.supportedLines = lines.filter(line => line.status === "supported").length;
  if (result.blockers.length === 0) {
    try { result.candidate = parseQuestProgram(decoded.text, { archiveAssa: true }); result.status = "candidate"; }
    catch (error) { result.reason = String(error); }
  }
  return result;
}

function summarizeBlockingFiles(files: FileReport[]) {
  const commandCounts = new Map<string, number>();
  const combinationCounts = new Map<string, number>();
  const increment = (counts: Map<string, number>, key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);
  let program = 0;
  for (const file of files.filter(file => file.status === "blocked")) {
    const commands = [...new Set((file.blockers ?? []).map(blocker => blocker.command ?? "<malformed>"))].sort();
    if (commands.length === 0) { program++; continue; }
    for (const command of commands) increment(commandCounts, command);
    increment(combinationCounts, JSON.stringify(commands));
  }
  return {
    program,
    byCommand: [...commandCounts].map(([command, files]) => ({ command, files })).sort((a, b) => b.files - a.files),
    byCombination: [...combinationCounts].map(([commands, files]) => ({ commands: JSON.parse(commands) as string[], files }))
      .sort((a, b) => b.files - a.files || a.commands.length - b.commands.length),
  };
}

function main() {
  const options = argumentsForCli(process.argv.slice(2));
  const warps = options["--warps"] ? indexStwWarps(JSON.parse(readFileSync(options["--warps"], "utf8"))) : undefined;
  const groups = (["assa", "stw"] as Group[]).filter(group => options[`--${group}`]);
  const roots = new Map(groups.map(group => [group, realpathSync(options[`--${group}`])]));
  for (const root of roots.values()) if (!statSync(root).isDirectory()) throw new Error(`Input is not a directory: ${root}`);
  // Resolve an existing ancestor to detect a symlinked output under an input.
  let ancestor = resolve(options["--out"]), suffix = "";
  while (true) {
    try { ancestor = realpathSync(ancestor); break; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; const parent = dirname(ancestor); if (parent === ancestor) throw error; suffix = join(ancestor.slice(parent.length + 1), suffix); ancestor = parent; }
  }
  const out = resolve(ancestor, suffix);
  for (const root of roots.values()) { const rel = relative(root, out); if (!rel || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel))) throw new Error("Output must be outside input directories."); }
  // A fresh output directory prevents stale reports from being mistaken for this run.
  mkdirSync(out, { recursive: true });
  if (readdirSync(out).length) throw new Error("Output directory must be empty.");
  const files = groups.flatMap(group => filesUnder(roots.get(group)!, group).map(path => inspect(group, roots.get(group)!, path, out, options[`--${group}-encoding`], warps)));
  const summary: Record<string, any> = { groups: {}, blockingCommands: {} };
  for (const group of groups) {
    const subset = files.filter(file => file.group === group);
    const statuses: Record<string, number> = {};
    for (const file of subset) statuses[file.status] = (statuses[file.status] || 0) + 1;
    summary.groups[group] = { total: subset.length, statuses, instructionLines: subset.reduce((n, file) => n + (file.instructionLines || 0), 0), supportedLines: subset.reduce((n, file) => n + (file.supportedLines || 0), 0), blockingFiles: summarizeBlockingFiles(subset) };
    if (group === "stw") {
      const payloads = subset.flatMap(file => file.payloadSha256 ? [file.payloadSha256] : []);
      const distinct = new Set(payloads).size;
      summary.groups[group].secPayloads = { valid: payloads.length, distinct, duplicates: payloads.length - distinct };
      summary.groups[group].decodedSec = subset.filter(file => file.decodedPath).length;
    }
  }
  for (const file of files) for (const blocker of file.blockers || []) { const key = blocker.command || "<malformed>"; summary.blockingCommands[key] = (summary.blockingCommands[key] || 0) + 1; }
  const report = { version: 1, notice: "Line coverage checks syntax only; labels and program limits are checked for complete candidates. Candidates do not verify map, quest or runtime correctness. SEC decoding checks format and text validity, not script integrity.", summary, files };
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
}

try { main(); } catch (error) { console.error(String(error)); process.exitCode = 1; }
