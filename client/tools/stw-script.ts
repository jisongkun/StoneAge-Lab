import { parseQuestProgram, validateQuestLineSyntax } from "../src/quest-script.ts";
import { isPlainAssaItemText, isPlainAssaSay } from "../src/quest-assa.ts";
import { mayMatchConsumable } from "../src/quest-consumables.ts";
import { mayMatchExactFeather } from "../src/quest-feathers.ts";
import { knownWarpmanReplacements } from "./stw-known-warpman.ts";
import { verifiedConditionalStwWarp, type StwWarpIndex } from "./stw-warp-index.ts";
import { stwUnderseaWarp } from "./stw-undersea-warps.ts";
import { stwMazeExit, stwMazeWarp } from "./stw-maze-warps.ts";

type StwLine = {
  line: number;
  source: string;
  status: "ignored" | "supported" | "blocked";
  command?: string;
  reason?: string;
};
const xy = /^(\d+)\s+(\d+)$/u;

function translate(command: string, args: string, labels: ReadonlyMap<string, string | null>): string {
  const coordinate = xy.exec(args);
  switch (command) {
    case "坐标":
    case "切换地图":
      if (coordinate) return `findpath(${coordinate[1]},${coordinate[2]})`;
      break;
    case "地图":
      if (/^\d+$/.test(args)) return `waitmap(${args},180000)`;
      break;
    case "延迟":
      if (/^\d+$/.test(args)) return `delay ${args}`;
      break;
    case "人物方向":
      return `W 0,0,${args}`;
    case "信息":
      if (args) return `stwnotice(${JSON.stringify(args)})`;
      break;
    case "清屏":
      if (!args) return "stwclearchat";
      break;
    case "设定等待": {
      const map = /^地图[ \t]*,[ \t]*(\d+)$/u.exec(args);
      if (map) return `stwmapwait ${map[1]}`;
      break;
    }
    case "战宠":
      if (args === "0") return "stwrestpet";
      if (/^[1-5]$/u.test(args)) return `chpet ${args}`;
      break;
    case "料理":
    case "合成": {
      const slots = /^(\d+)(?:[ \t]*,[ \t]*|[ \t]+)(\d+)(?:[ \t]*,[ \t]*|[ \t]+)(\d+(?:[ \t]*\|[ \t]*\d+)+)$/u.exec(args);
      if (slots) return `stwmix ${command === "料理" ? 201 : 200},${slots[1]},${slots[2]},${slots[3]}`;
      break;
    }
    case "移动道具":
      if (/^\d+\s*,\s*\d+$/.test(args)) return `moveitem ${args}`;
      break;
    case "使用道具": {
      // The original default is at most one item. Some local water herbs
      // consume an entire stack, so only native one-item effects are safe.
      const match = /^([^,\s]+)(?:\s*,\s*0(?:\s*,\s*1)?)?$/u.exec(args);
      if (!match) break;
      const text = match[1];
      if (mayMatchExactFeather(text) || mayMatchConsumable(text,"one")) return `useitem ${text}`;
      break;
    }
    case "设定":
    case "取消": {
      const settings = args.split("|");
      if (settings.length && new Set(settings).size === settings.length && settings.every(setting => setting === "快速战斗" || setting === "自动逃跑")) {
        const enabled = command === "设定" ? 1 : 0;
        return settings.map(setting => setting === "快速战斗" ? `set 快速战斗,${enabled}` : `stwescape ${enabled}`).join("\n");
      }
      break;
    }
    case "对话":
      // A color is an optional final single digit, not a change to player settings.
      // Do not silently swallow an accidentally concatenated movement command.
      if (/\d(?:坐标|切换地图)\s+\d+\s+\d+/u.test(args)) break;
      const colored = /^(.*?)[ \t]+([0-9])$/u.exec(args);
      if (colored) return `${isPlainAssaSay(colored[1]) ? "say" : "stwsay"}(${JSON.stringify(colored[1])},${colored[2]})`;
      if (args && !/[ \t]+[+-]?\d+$/.test(args)) return isPlainAssaSay(args) ? `say ${args}` : `stwsay(${JSON.stringify(args)})`;
      break;
    case "标记":
    case "跳转":
    case "调用": {
      const label = labels.get(args);
      if (!label) throw new Error("缺少完全匹配的唯一 STW 标记");
      return command === "标记" ? `label ${label}` : `${command === "调用" ? "call" : "goto"} ${label}`;
    }
    case "返回":
      if (!args) return "return";
      break;
    case "暂停":
      if (!args) return "pause";
      break;
    case "结束":
      if (!args) return "end";
      break;
  }
  throw new Error("这个 STW 指令或参数还没有本服等效动作");
}

export function scanStwScript(text: string, warps?: StwWarpIndex): {
  lines: StwLine[];
  candidate?: ReturnType<typeof parseQuestProgram>;
  reason?: string;
} {
  const source = text.replace(/^\uFEFF/u, "").split(/\r\n|[\r\n]/);
  // Keep physical source lines while treating comments and the archive's
  // unmistakable component dividers like blanks for adjacency checks.
  // Titles without both borders or with command arguments remain blocked.
  const normalized = source.map(line => {
    const trimmed = line.trim();
    const divider = /^(?:([-=/+])\1{4,}|={5,}[\p{L}\p{N}_]{1,30}组件={5,}|-{5,}[\p{L}\p{N}_]{1,30}组件-{5,})$/u.test(trimmed);
    return /^\s*[;；]/u.test(line) || divider ? "" : line;
  });
  // Some archives lost a newline between a numeric map check and the first
  // waypoint. Only recover the unambiguous transition/waypoint sequence.
  const joinedMaps = new Map<number, RegExpExecArray>();
  for (const [index, line] of normalized.entries()) {
    const joined = /^地图[ \t]+(\d+)坐标[ \t]+(\d+)[ \t]+(\d+)[ \t]*$/u.exec(line.trim());
    if (!joined) continue;
    let before = index - 1, after = index + 1;
    while (before >= 0 && !normalized[before].trim()) before--;
    while (after < normalized.length && !normalized[after].trim()) after++;
    if (/^切换地图[ \t]+\d+[ \t]+\d+$/u.test(normalized[before]?.trim() ?? "") &&
        /^坐标[ \t]+\d+[ \t]+\d+$/u.test(normalized[after]?.trim() ?? "")) joinedMaps.set(index, joined);
  }
  // One capture-script family also lost the newline between a delay and the
  // first waypoint after a battle guard. Only recognize it in that route
  // shape, and only emit it if the guard itself is verified below.
  const joinedGuardWalks = new Map<number, RegExpExecArray>();
  for (const [index, line] of normalized.entries()) {
    const joined = /^延迟[ \t]+(\d+)坐标[ \t]+(\d+)[ \t]+(\d+)[ \t]*$/u.exec(line.trim());
    if (!joined || /[\p{Cc}\p{Cf}]/u.test(source[index].replaceAll("\t", ""))) continue;
    let before = index - 1, after = index + 1;
    while (before >= 0 && !normalized[before].trim()) before--;
    while (after < normalized.length && !normalized[after].trim()) after++;
    if (/^二步[ \t]+\d+[ \t]+\d+[ \t]+[^\s]+$/u.test(normalized[before]?.trim() ?? "") &&
        /^坐标[ \t]+\d+[ \t]+\d+$/u.test(normalized[after]?.trim() ?? "")) joinedGuardWalks.set(index, joined);
  }
  // Recover a lost newline only within a local run of waypoints. A distant
  // embedded coordinate can be corruption, even when the syntax looks valid.
  const joinedChatWalks = new Map<number, RegExpExecArray>();
  for (const [index, line] of normalized.entries()) {
    const joined = /^对话[ \t]+(.+?)[ \t]+([0-9])坐标[ \t]+(\d+)[ \t]+(\d+)[ \t]*$/u.exec(line.trim());
    if (!joined || /[\p{Cc}\p{Cf}]/u.test(source[index].replaceAll("\t", ""))) continue;
    let before = index - 1, after = index + 1;
    while (before >= 0 && (!normalized[before].trim() || /^对话[ \t]+/u.test(normalized[before].trim()))) before--;
    while (after < normalized.length && !normalized[after].trim()) after++;
    const previous = /^坐标[ \t]+(\d+)[ \t]+(\d+)$/u.exec(normalized[before]?.trim() ?? "");
    const next = /^坐标[ \t]+(\d+)[ \t]+(\d+)$/u.exec(normalized[after]?.trim() ?? "");
    const [x,y] = [Number(joined[3]),Number(joined[4])];
    const nearby = (point: RegExpExecArray | null) => point && [x,y,Number(point[1]),Number(point[2])].every(Number.isSafeInteger) &&
      Math.max(Math.abs(x - Number(point[1])), Math.abs(y - Number(point[2]))) <= 8;
    if (nearby(previous) && nearby(next)) joinedChatWalks.set(index, joined);
  }
  const commands = normalized.map((line, index) => /^([^\s]+)(?:[ \t]+(.*))?$/u.exec(
    joinedMaps.has(index) ? `地图 ${joinedMaps.get(index)![1]}` :
    joinedGuardWalks.has(index) ? `坐标 ${joinedGuardWalks.get(index)![2]} ${joinedGuardWalks.get(index)![3]}` :
    joinedChatWalks.has(index) ? `对话 ${joinedChatWalks.get(index)![1]} ${joinedChatWalks.get(index)![2]}` : line.trim()));
  const labels = new Map<string, string | null>();
  for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "标记" || !match[2]) continue;
    const name = match[2];
    labels.set(name, labels.has(name) ? null : `stw_${String(index).padStart(8, "0")}`);
  }
  const native = source.map(() => "");
  // Only fuse a literal condition with the immediately following flag consumer.
  // Blank and comment lines are harmless, but labels and other commands are not.
  const combinedLines = new Set<number>();
  const fusedBranches = new Map<number, string>();
  const nextNonblank = (index: number) => {
    while (++index < source.length && !normalized[index].trim()) { /* skip blank rows */ }
    return index;
  };
  const prevNonblank = (index: number) => {
    while (--index >= 0 && !normalized[index].trim()) { /* skip blank rows */ }
    return index;
  };
  const gateLines = new Map<number, string>();
  // The dialog timeout has no effect when the entire closed script consists
  // only of actions that never read it. Keep this whitelist narrow: calls,
  // dialog checks, clicks and unknown actions must not lose their setting.
  const noDialogTimeoutConsumers = new Set([
    "开始位置", "地图", "坐标", "切换地图", "延迟", "人物方向", "对话", "信息", "清屏",
    "暂停", "结束", "标记", "跳转", "正确跳转", "错误跳转", "二步", "设定", "取消", "道具有", "设定等待",
  ]);
  const dialogTimeoutUnused = commands.every(match => !match ||
    (noDialogTimeoutConsumers.has(match[1]) && (match[1] !== "设定等待" ||
      /^地图[ \t]*,[ \t]*\d+(?:\|对话框[ \t]*,[ \t]*\d+)?$/u.test(match[2] ?? ""))));
  if (dialogTimeoutUnused) for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "设定等待") continue;
    const both = /^地图[ \t]*,[ \t]*(\d+)\|对话框[ \t]*,[ \t]*(\d+)$/u.exec(match[2] ?? "");
    if (both && Number.isSafeInteger(Number(both[2])) && Number(both[2]) > 0 && Number(both[2]) <= 180000) {
      gateLines.set(index, `stwmapwait ${both[1]}`);
    }
  }
  // Original start headers specify both a machine-readable position and a
  // human-readable copy. Reject disagreements rather than guessing which one
  // the author intended. Only the first effective line can be a start check.
  const starts = commands.flatMap((match, index) => match?.[1] === "开始位置" ? [index] : []);
  if (starts.length === 1 && starts[0] === normalized.findIndex(line => line.trim())) {
    const index = starts[0], args = commands[index]?.[2] ?? "";
    const header = /^(\d+):(\d+),(\d+)\|(起点必须在"[^"\r\n]+"中,地图:(\d+):东:(\d+),南:(\d+)的地点[^\r\n]*)$/u.exec(args);
    if (header && header[1] === header[5] && header[2] === header[6] && header[3] === header[7]) {
      gateLines.set(index, `stwstart(${header[1]},${header[2]},${header[3]},${JSON.stringify(header[4])})`);
    }
  }
  const gates = [
    { source: "40", point: "13,2", direction: "北", click: "237,312", floor: "31301", npc: [13, 1], text: "这里是通往吉鲁岛的海底通路。" },
    { source: "40", point: "1,9", direction: "北", click: "236,313", floor: "31401", npc: [1, 8], text: "这里是通往萨伊那斯岛的海底通路。" },
    { source: "40", point: "11,18", direction: "东", click: "238,313", floor: "31501", npc: [12, 18], text: "这里是通往加鲁卡岛的海底通路。" },
    { source: "100", point: "278,326", direction: "北", click: "232,310", floor: "11201", npc: [278, 325], text: "你进入这个洞窟" },
    { source: "200", point: "73,697", direction: "北", click: "235,310", floor: "21201", npc: [73, 696], text: "看来你进入这个洞窟" },
    { source: "30502", point: "44,41", direction: "东", click: "235,310", floor: "30001", npc: [45, 41], text: "你进入这个洞窟" },
    { source: "704", point: "309,93", direction: "东", click: "235,311", floor: "7402", npc: [310, 93], text: "这里已变成很危险的地方，不过以你的能力，应该可以应付吧。" },
    { source: "100", point: "411,339", direction: "东", click: "237,311", floor: "10601", npc: [412, 339], text: "你是不是也想来这大捞一笔啊？" },
    { source: "100", point: "411,339", direction: "东", click: "234,314", floor: "10601", npc: [412, 339], text: "你是不是也想来这大捞一笔啊？" },
    { source: "1400", point: "99,97", direction: "东", click: "237,310", floor: "10402", npc: [100, 97], text: "这里是迷幻洞窟" },
  ];
  const coordinates = (args: string | undefined) => {
    const match = xy.exec(args ?? "");
    return match ? `${Number(match[1])},${Number(match[2])}` : "";
  };
  const previousAction = (index: number) => {
    let previous = prevNonblank(index);
    while (commands[previous]?.[1] === "延迟") previous = prevNonblank(previous);
    return previous;
  };
  const nextAction = (index: number) => {
    let next = nextNonblank(index);
    while (commands[next]?.[1] === "延迟") next = nextNonblank(next);
    return next;
  };
  const isAction = (index: number, command: string, args: string) =>
    commands[index]?.[1] === command && commands[index]?.[2] === args;
  const priorFloor = (position: number) => {
    let index = prevNonblank(position);
    while (index >= 0 && ["坐标", "延迟", "人物方向"].includes(commands[index]?.[1] ?? "")) index = prevNonblank(index);
    return commands[index]?.[1] === "地图" ? commands[index]?.[2] : undefined;
  };
  const flagBranchAfter = (index: number) => /^(?:正确|错误)(?:跳转|调用)$/u.test(commands[nextAction(index)]?.[1] ?? "");
  // The four elemental gems share the grandmother's ACCEPT/Thanks windows.
  // Only the observed pair at her actual position establishes what these old
  // client clicks mean; bare dialog checks and other pixel clicks stay blocked.
  for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "对话" || !match[2]) continue;
    let direction = previousAction(index);
    if (commands[direction]?.[1] === "清屏" && !commands[direction]?.[2]) direction = previousAction(direction);
    if (!isAction(direction, "人物方向", "北")) continue;
    let position = previousAction(direction);
    if (isAction(position, "延时", "250")) position = previousAction(position);
    if (isAction(position, "设定", "原地锁定")) position = previousAction(position);
    if (!isAction(position, "坐标", "49 48")) continue;
    const floor = priorFloor(position);
    if (floor !== undefined && floor !== "2000") continue;
    const first = nextAction(index), yes = nextAction(first), second = nextAction(yes), ok = nextAction(second);
    if (!isAction(first, "对话框", "哇") || !isAction(second, "对话框", "好啦") ||
        !(isAction(yes, "左按", "238 310") || isAction(yes, "点击按钮", "确定")) ||
        !(isAction(ok, "左按", "311 309") || isAction(ok, "点击按钮", "OK")) ||
        flagBranchAfter(first) || flagBranchAfter(second) || flagBranchAfter(ok)) continue;
    gateLines.set(position, 'waitmap(2000,5000)\nfindpath(49,48)');
    gateLines.set(index, 'dir(49,47)');
    gateLines.set(first, 'waitdlg("你带来了很漂亮的宝石",5000)');
    gateLines.set(yes, 'button("YES")');
    gateLines.set(second, 'waitdlg("灵石镶上去了",5000)');
    gateLines.set(ok, 'button("OK")');
  }
  if (warps) {
    let floor: string | undefined;
    for (const [index, match] of commands.entries()) {
      const command = match?.[1];
      if (command === "地图") floor = match[2];
      else if (command && /^(?:切换地图|标记|(?:正确|错误)?(?:跳转|调用)|返回|登出)$/u.test(command)) floor = undefined;
      if (floor !== "817" || command !== "左按" || flagBranchAfter(index)) continue;
      let from = previousAction(index), following = nextAction(index);
      if (isAction(from,"对话","欢迎使用Twins制作6.0打素材脚本") || isAction(from,"对话","出发！到海底挂机去咯")) from = previousAction(from);
      if (isAction(following,"对话","出发！到海底挂机去咯")) following = nextAction(following);
      if (commands[from]?.[1] !== "坐标" || commands[following]?.[1] !== "坐标") continue;
      const move = stwUnderseaWarp(coordinates(commands[from][2]), coordinates(match[2]), coordinates(commands[following][2]), warps);
      if (move) gateLines.set(index, move);
    }
  }
  if (warps) for (const [mapIndex, map] of commands.entries()) {
    if (map?.[1] !== "地图" || !/^\d+$/u.test(map[2] ?? "")) continue;
    const branchIndex=nextNonblank(mapIndex), branch=commands[branchIndex];
    if (branch?.[1] !== "错误跳转" || !branch[2] || !labels.get(branch[2]) || flagBranchAfter(branchIndex)) continue;
    let switchIndex=prevNonblank(mapIndex);
    if (commands[switchIndex]?.[1] === "设定等待" && /^地图\s*,\s*\d+$/u.test(commands[switchIndex]?.[2] ?? "")) switchIndex=prevNonblank(switchIndex);
    if (!["切换地图", "坐标"].includes(commands[switchIndex]?.[1] ?? "")) continue;
    const point=xy.exec(commands[switchIndex]?.[2] ?? "");
    if (!point) continue;
    let floorIndex=prevNonblank(switchIndex);
    while (floorIndex>=0 && commands[floorIndex]?.[1] !== "地图") floorIndex=prevNonblank(floorIndex);
    const floor=commands[floorIndex]?.[2];
    if (!floor || !/^\d+$/u.test(floor)) continue;
    const x=Number(point[1]), y=Number(point[2]), key=`${Number(floor)},${x},${y}`;
    const conditional=verifiedConditionalStwWarp(warps,key);
    const destination=warps.get(key) ?? conditional;
    if (!destination || destination.floor !== Number(map[2]) || destination.floor === Number(floor)) continue;
    if (conditional) {
      // The retry must return to an approach on this floor. An intervening
      // transition or action makes the inferred source unsafe.
      const retry=commands.findIndex((entry, cursor) => cursor>floorIndex && cursor<switchIndex &&
        entry?.[1]==='标记' && entry[2]===branch[2]);
      if (retry<0) continue;
      let safe=true;
      for (let cursor=nextNonblank(floorIndex); cursor<switchIndex; cursor=nextNonblank(cursor)) {
        const action=commands[cursor]?.[1];
        if (action==='错误跳转' && combinedLines.has(cursor)) continue;
        if (!['坐标','延迟','标记'].includes(action ?? '') || (cursor>retry && action==='标记')) { safe=false; break; }
        if (action==='坐标') {
          const coordinate=coordinates(commands[cursor]?.[2]);
          if (warps.has(`${Number(floor)},${coordinate}`) && !(coordinate===`${x},${y}` && cursor===prevNonblank(switchIndex))) {
            safe=false; break;
          }
        }
      }
      if (!safe) continue;
    }
    const previous=prevNonblank(switchIndex);
    let sameTile=-1,unsafe=false;
    for (let cursor=prevNonblank(switchIndex); cursor>floorIndex; cursor=prevNonblank(cursor)) {
      if (commands[cursor]?.[1] !== "坐标" || coordinates(commands[cursor]?.[2]) !== `${x},${y}`) continue;
      if (cursor===previous && sameTile<0) sameTile=cursor;
      else { unsafe=true;break; }
    }
    if (unsafe) continue;
    combinedLines.add(switchIndex);
    combinedLines.add(branchIndex);
    if (sameTile>=0) combinedLines.add(sameTile);
    gateLines.set(mapIndex, `stwwarpbranch ${floor},${x},${y},${destination.floor},${destination.x},${destination.y},${labels.get(branch[2])}`);
  }
  const nearbyWarpWaypoint = (line: number, x: number, y: number) => {
    const point = commands[line]?.[1] === "坐标" && xy.exec(commands[line]?.[2] ?? "");
    return point && Math.max(Math.abs(Number(point[1]) - x), Math.abs(Number(point[2]) - y)) <= 8;
  };
  if (warps) for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "切换地图" || combinedLines.has(index) || flagBranchAfter(index)) continue;
    const after = nextAction(index);
    if (commands[after]?.[1] !== "坐标") continue;
    const point = xy.exec(match[2] ?? ""), before = previousAction(index);
    if (!point) continue;
    const x = Number(point[1]), y = Number(point[2]);
    if (!nearbyWarpWaypoint(before,x,y) || coordinates(commands[before]?.[2]) === `${x},${y}`) continue;
    // A straight section supplies the source floor. The live warp table and
    // first landing waypoint jointly identify an omitted destination check.
    let floorLine = prevNonblank(before);
    while (floorLine >= 0 && ["坐标", "延迟", "对话", "暂停", "人物方向", "清屏", "信息"].includes(commands[floorLine]?.[1] ?? "")) {
      floorLine = prevNonblank(floorLine);
    }
    const floorText = commands[floorLine]?.[1] === "地图" ? commands[floorLine]?.[2] : undefined;
    if (!floorText || !/^\d+$/u.test(floorText)) continue;
    const floor = Number(floorText), landing = warps.get(`${floor},${x},${y}`);
    if (!landing || landing.floor === floor || !nearbyWarpWaypoint(after,landing.x,landing.y)) continue;
    gateLines.set(index, `waitmap(${floor},180000)\nfindpath(${x},${y})\nwaitmap(${landing.floor},180000)`);
  }
  // Recover only specific old map-click routes that match both waypoints and
  // the current unambiguous native warp. Never interpret a click in isolation.
  if (warps) for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "左按" || flagBranchAfter(index)) continue;
    const from = previousAction(index), following = nextAction(index);
    if (commands[from]?.[1] !== "坐标") continue;
    let cursor = prevNonblank(from);
    const priorWalks: number[] = [];
    while (cursor >= 0 && commands[cursor]?.[1] !== "地图") {
      const command = commands[cursor]?.[1];
      // Only a proven same-floor maze crossing may be crossed. Other fused
      // actions can change floors, including an already translated map warp.
      if (command === "坐标") priorWalks.push(cursor);
      else if (command === "左按" && gateLines.get(cursor)?.startsWith("stwtilewarp ")) { /* same floor */ }
      else if (command === "错误跳转" && combinedLines.has(cursor)) { /* consumed map check */ }
      else if (!["延迟", "对话", "人物方向"].includes(command ?? "")) break;
      cursor = prevNonblank(cursor);
    }
    const floorText = commands[cursor]?.[1] === "地图" ? commands[cursor]?.[2] : undefined;
    if (!floorText || !/^\d+$/u.test(floorText)) continue;
    const floor = Number(floorText), point = coordinates(commands[from][2]), pixel = coordinates(match[2]);
    if (priorWalks.some(line => {
      const key = `${floor},${coordinates(commands[line]?.[2])}`;
      const destination = warps.get(key);
      return warps.has(key) && (!destination || destination.floor !== floor);
    })) continue;
    const move = commands[following]?.[1] === "坐标" ?
      stwMazeWarp(floor, point, pixel, coordinates(commands[following][2]), warps) :
      isAction(following, "对话", "已经到达目的地") ? stwMazeExit(floor, point, pixel, warps) : undefined;
    if (move) gateLines.set(index, move);
  }
  for (const [line, replacement] of knownWarpmanReplacements({normalized, commands, prevNonblank, previousAction, nextAction})) {
    gateLines.set(line, replacement);
  }
  // Another archived route uses the same verified mine guard with an empty
  // dialog check and a different old-client YES-button coordinate.
  for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "对话" || match[2] !== "我要进去") continue;
    const turn = previousAction(index), position = previousAction(turn);
    const dialog = nextAction(index), click = nextAction(dialog), destination = nextAction(click);
    if (!isAction(turn, "人物方向", "东") || !isAction(position, "坐标", "411 339") || priorFloor(position) !== "100" ||
        commands[dialog]?.[1] !== "对话框" || commands[dialog][2] || !isAction(click, "左按", "239 310") ||
        !isAction(destination, "地图", "10601") || flagBranchAfter(destination)) continue;
    gateLines.set(index, 'waitmap(100,5000)\ndir(412,339)');
    combinedLines.add(dialog);
    gateLines.set(click, 'waitdlg("你是不是也想来这大捞一笔啊？",5000)\nbutton("YES")');
  }
  // The two archived wind-city sheep routes explicitly confirm this same
  // verified guard. Keep the original delay and let the NPC enforce level.
  for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "对话" || match[2] !== "没100级进不去的哦") continue;
    const turn = previousAction(index), position = previousAction(turn);
    const dialog = nextAction(index), button = nextAction(dialog), destination = nextAction(button);
    if (!isAction(position, "坐标", "309 93") || priorFloor(position) !== "704" ||
        !isAction(turn, "人物方向", "东") || !isAction(dialog, "对话框", ",1") ||
        !isAction(button, "点击按钮", "确定") || !isAction(destination, "地图", "7402") ||
        flagBranchAfter(dialog) || flagBranchAfter(button) || flagBranchAfter(destination)) continue;
    gateLines.set(index, 'waitmap(704,5000)\ndir(310,93)');
    combinedLines.add(dialog);
    gateLines.set(button, 'waitdlg("这里已变成很危险的地方，不过以你的能力，应该可以应付吧。",5000)\nbutton("YES")');
  }
  // These old dialog/click sequences target fixed local WarpMan guards.
  // Require the whole original interaction and the verified success prompt;
  // the runtime checks a fresh window from the adjacent NPC before replying.
  const dialogWarps = [
    {floor:"31705", point:"25,9", direction:undefined, say:"芝麻番茄西瓜~~~~~开", dialog:"你得到了", click:"259,316", destination:"31706", npc:"25,8", prompt:"你得到了我们的秘宝"},
    {floor:"40", point:"2,8", direction:"西", say:"我要过去 9", dialog:"", click:"237,310", destination:"31401", npc:"1,8", prompt:"这里是通往萨伊那斯岛的海底通路。"},
    {floor:"40", point:"1,9", direction:"北", say:"芝麻番茄西瓜~~~~~开", dialog:"这里是通", click:"237,316", destination:"31401", npc:"1,8", prompt:"这里是通往萨伊那斯岛的海底通路。"},
    {floor:"30606", point:"28,9", direction:"东", say:"我要进去 6", dialog:"", click:"237,311", destination:"30601", npc:"29,9", prompt:"呱呱呱呱呱？"},
  ];
  for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "对话") continue;
    let position = previousAction(index), direction: string | undefined;
    if (commands[position]?.[1] === "人物方向") {
      direction = commands[position]?.[2];
      position = previousAction(position);
    }
    if (commands[position]?.[1] !== "坐标") continue;
    const dialog = nextAction(index), click = nextAction(dialog), destination = nextAction(click);
    let floor = priorFloor(position);
    if (floor === undefined) {
      // A fused retry checks the destination and landing before falling
      // through to these walks. Any intervening label prevents this proof.
      let branch = prevNonblank(position);
      while (["坐标", "延迟", "人物方向"].includes(commands[branch]?.[1] ?? "")) branch = prevNonblank(branch);
      const map = prevNonblank(branch);
      if (commands[branch]?.[1] === "错误跳转" && combinedLines.has(branch) &&
          commands[map]?.[1] === "地图" && gateLines.get(map)?.startsWith("stwwarpbranch ")) floor = commands[map]?.[2];
    }
    const guard = dialogWarps.find(g => g.floor === floor && g.point === coordinates(commands[position]?.[2]) &&
      g.direction === direction && g.say === match[2] && commands[dialog]?.[1] === "对话框" &&
      (commands[dialog]?.[2] ?? "") === g.dialog && commands[click]?.[1] === "左按" &&
      coordinates(commands[click]?.[2]) === g.click && isAction(destination, "地图", g.destination));
    if (!guard || flagBranchAfter(destination)) continue;
    gateLines.set(index, `waitmap(${guard.floor},5000)\ndir(${guard.npc})`);
    combinedLines.add(dialog);
    gateLines.set(click, `waitdlg(${JSON.stringify(guard.prompt)},5000)\nbutton("YES")`);
  }
  const blockedMineEntries = new Set<number>();
  for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "地图" || match[2] !== "31201") continue;
    const entrance = prevNonblank(index), approach = prevNonblank(entrance);
    if (isAction(entrance, "坐标", "444 494") && isAction(approach, "坐标", "444 495") &&
        priorFloor(approach) === "300" && isAction(nextNonblank(index), "坐标", "23 42")) {
      blockedMineEntries.add(index);
    }
  }
  // The archived Ford route buys exactly one known local feather, then leaves.
  const purchases = commands.map((match, index) => ({match, index})).filter(({match}) => match?.[1].startsWith("购买"));
  if (purchases.length === 1) {
    const {match, index} = purchases[0];
    const turn = previousAction(index), position = previousAction(turn), next = nextAction(index);
    if (match?.[1] === "购买道具" && match[2] === "1,1" && isAction(turn, "人物方向", "北") &&
        isAction(position, "坐标", "25 13") && priorFloor(position) === "5001" && isAction(next, "坐标", "25 15")) {
      gateLines.set(index, "stwbuy(5001,25,13,1,1)");
    }
  }
  // The named Ford feather route retries only after checking the local
  // feather description. The native purchase verifies the exact NPC and item.
  for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "购买道具" || match[2] !== "精灵的羽毛") continue;
    const turn = previousAction(index), position = previousAction(turn), approach = previousAction(position);
    const label = previousAction(approach), beforeLabel = previousAction(label);
    const check = nextAction(index), retry = nextAction(check);
    if (isAction(turn,"人物方向","北") && isAction(position,"坐标","25 13") &&
        isAction(approach,"坐标","24 15") && commands[label]?.[1] === "标记" &&
        !!commands[label]?.[2] && !!labels.get(commands[label][2]) &&
        commands[beforeLabel]?.[1] === "坐标" && priorFloor(beforeLabel) === "5001" &&
        isAction(check,"道具有","*,飞行至福尔") && isAction(retry,"错误跳转",commands[label][2])) {
      gateLines.set(index,"stwbuy(5001,25,13,1,1)");
    }
  }
  // Original Ford and Dana routes buy one local feather using verified
  // shop positions and exact old window sequences. Ford also has an explicit
  // 购买 1,1 form. Keep the surrounding movement and delays.
  for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "对话" || !["小姐我想买精灵的羽毛 9", "buy", "买"].includes(match[2] ?? "")) continue;
    const turn = previousAction(index), position = previousAction(turn);
    const ford = isAction(position, "坐标", "25 13") && priorFloor(position) === "5001";
    const dana = isAction(position, "坐标", "16 13") && priorFloor(position) === "5106";
    if (!isAction(turn, "人物方向", "北") || (!ford && !dana)) continue;
    const first = nextAction(index), action = nextAction(first);
    let consumed: number[] = [];
    if (ford && match[2] === "小姐我想买精灵的羽毛 9" && isAction(first, "对话框", ",1") && isAction(action, "购买", "1,1")) {
      consumed = [first, action];
    } else {
      const secondDialog = nextAction(action), secondClick = nextAction(secondDialog);
      const thirdDialog = nextAction(secondClick), thirdClick = nextAction(thirdDialog);
      const sequence = [match[2], commands[first]?.[2] ?? "", commands[action]?.[2] ?? "",
        commands[secondDialog]?.[2] ?? "", commands[secondClick]?.[2] ?? "",
        commands[thirdDialog]?.[2] ?? "", commands[thirdClick]?.[2] ?? ""];
      const known = [
        ["小姐我想买精灵的羽毛 9", "", "312 137", "", "165 266", "", "259 250"],
        ["buy", "巫", "195 139", "要", "170 266", "确定", "265 255"],
        ["买", "巫", "189 140", "要", "178 265", "确定", "245 248"],
      ];
      if (((ford && known.some(pattern => pattern.every((value, i) => value === sequence[i]))) ||
          (dana && ["买", "巫", "184 139", "要", "167 266", "确定", "251 252"].every((value, i) => value === sequence[i]))) &&
          [first,secondDialog,thirdDialog].every(line => commands[line]?.[1] === "对话框") &&
          [action,secondClick,thirdClick].every(line => commands[line]?.[1] === "左按")) {
        consumed = [first, action, secondDialog, secondClick, thirdDialog, thirdClick];
      }
    }
    if (!consumed.length || !isAction(nextAction(consumed.at(-1)!), "坐标", ford ? "25 15" : "19 17") || flagBranchAfter(consumed.at(-1)!)) continue;
    // A later branch must not observe the original dialogue's result flag.
    let safe = true;
    for (let cursor = nextAction(consumed.at(-1)!); cursor < commands.length; cursor = nextAction(cursor)) {
      const command = commands[cursor]?.[1] ?? "";
      if (/^(?:正确|错误)(?:跳转|调用)$/u.test(command) || ["标记", "跳转", "调用", "返回"].includes(command)) { safe = false; break; }
      if (["对话框", "道具有", "道具空", "道具数", "人物状态", "游戏状态", "宠物数", "宠物有", "地图"].includes(command)) break;
    }
    if (!safe) continue;
    gateLines.set(index, ford ? "stwbuy(5001,25,13,1,1)" : "stwbuy(5106,16,13,1,1)");
    for (const line of consumed) combinedLines.add(line);
  }
  for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "对话" || match[2] !== "让开") continue;
    let position = previousAction(index);
    const direction = commands[position]?.[1] === "人物方向" ? commands[position]?.[2] : undefined;
    if (direction !== undefined) position = previousAction(position);
    const floor = priorFloor(position), point = coordinates(commands[position]?.[2]);
    if (commands[position]?.[1] !== "坐标") continue;
    const click = nextAction(index);
    if (floor === "31903" && point === "39,5" && (direction === undefined || direction === "北") &&
        isAction(click, "左按", "311 311")) {
      const map = nextAction(click);
      if (isAction(map, "地图", "31904") && !flagBranchAfter(map)) {
        combinedLines.add(index);
        gateLines.set(click, "stwwarp(31903,39,5)");
      }
    }
    if (floor !== "300" || point !== "102,228" || direction !== "东" || !isAction(click, "左按", "241 311")) continue;
    const walk = nextAction(click), turn = nextAction(walk), say = nextAction(turn), click2 = nextAction(say), map = nextAction(click2);
    if (!isAction(walk, "坐标", "108 226") || !isAction(turn, "人物方向", "北") ||
        !isAction(say, "对话", "让开") || !isAction(click2, "左按", "241 311") ||
        !isAction(map, "地图", "32001") || flagBranchAfter(map)) continue;
    combinedLines.add(index);
    combinedLines.add(say);
    gateLines.set(click, "stwwarp(300,102,228)");
    gateLines.set(click2, "stwwarp(300,108,226)");
  }
  // These are fixed NPCEnemy crossings, not general STW wall walking.
  // Keep the original walks after the guard has been defeated or is absent.
  const battleGuards = [
    { floor: "100", x: 472, y: 298, direction: "北", targets: ["472,291", "472,290", "472,289", "473,289", "474,289", "472,296"] },
    { floor: "100", x: 472, y: 296, direction: "南", targets: ["470,303", "474,303", "469,304"] },
    { floor: "200", x: 479, y: 508, direction: "北", targets: ["479,501", "479,502"] },
    { floor: "200", x: 479, y: 506, direction: "南", targets: ["479,508", "479,512", "481,513", "482,513", "482,514", "484,526"] },
  ];
  const guardAt = (position: number, target: number) => {
    if (commands[position]?.[1] !== "坐标" || commands[target]?.[1] !== "坐标") return undefined;
    let floor = prevNonblank(position);
    while (floor >= 0) {
      const preceding = commands[floor];
      if (preceding?.[1] !== "坐标" && preceding?.[1] !== "延迟" &&
          (preceding?.[1] !== "清屏" || preceding[2])) break;
      floor = prevNonblank(floor);
    }
    let floorText = commands[floor]?.[1] === "地图" ? commands[floor]?.[2] : undefined;
    // A previously verified native exit includes its destination map check.
    // Do not infer through any action or explicit waypoint on another warp.
    if (!floorText && commands[floor]?.[1] === "切换地图" && warps) {
      const exit = /^waitmap\(\d+,180000\)\nfindpath\(\d+,\d+\)\nwaitmap\((\d+),180000\)$/u.exec(gateLines.get(floor) ?? "");
      if (exit && commands.slice(floor + 1, position + 1).every(c =>
        c?.[1] !== "坐标" || !warps.has(`${exit[1]},${coordinates(c[2])}`))) floorText = exit[1];
    }
    return battleGuards.find(g => g.floor === floorText &&
      coordinates(commands[position]?.[2]) === `${g.x},${g.y}` && g.targets.includes(coordinates(commands[target]?.[2])));
  };
  const guardPrompt = (index: number) => {
    const labelIndex = prevNonblank(index), pauseIndex = prevNonblank(labelIndex), promptIndex = prevNonblank(pauseIndex);
    const branchIndex = prevNonblank(promptIndex), itemIndex = prevNonblank(branchIndex), position = previousAction(itemIndex);
    const label = commands[labelIndex]?.[2];
    if (commands[labelIndex]?.[1] !== "标记" || !label || labels.get(label) === null ||
        commands[pauseIndex]?.[1] !== "暂停" || commands[pauseIndex]?.[2] ||
        commands[promptIndex]?.[1] !== "对话" || commands[promptIndex]?.[2] !== "你没有戴太阳首饰，请打完NPC再继续脚本" ||
        commands[branchIndex]?.[1] !== "正确跳转" || commands[branchIndex]?.[2] !== label ||
        commands[itemIndex]?.[1] !== "道具有" || commands[itemIndex]?.[2] !== "104-105,太阳神") return undefined;
    // Removing this label is safe only when the old condition is its sole reference.
    if (commands.some((c, i) => i !== labelIndex && i !== branchIndex && c?.[2]?.includes(label))) return undefined;
    return { position, skipped: [itemIndex, branchIndex, promptIndex, pauseIndex, labelIndex] };
  };
  // These original routes turn off escape before accepting the same Ganzo
  // fight. Keep that setting in order and match the complete old dialog.
  for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "对话" || !["飞掉你", "看我飞掉你"].includes(match[2] ?? "")) continue;
    let position = previousAction(index);
    const direction = commands[position]?.[1] === "人物方向" ? commands[position]?.[2] : undefined;
    if (direction !== undefined) position = previousAction(position);
    const dialog = nextAction(index), cancel = nextAction(dialog), click = nextAction(cancel);
    if (commands[dialog]?.[1] !== "对话框" || commands[dialog][2] || !isAction(cancel, "取消", "自动逃跑")) continue;
    const after = nextAction(click);
    const restoreFirst = isAction(after, "设定", "自动逃跑");
    const walk = restoreFirst ? nextAction(after) : after;
    const restore = restoreFirst ? after : nextAction(walk);
    const south = match[2] === "飞掉你" && direction === "南" &&
      (isAction(click, "左按", "244 315") || isAction(click, "左按", "249 308")) && !restoreFirst ||
      match[2] === "看我飞掉你" && direction === undefined && isAction(click, "左按", "253 312") && restoreFirst;
    const north = match[2] === "看我飞掉你" && direction === "北" &&
      isAction(click, "左按", "237 315") && !restoreFirst;
    const guard = guardAt(position, walk);
    const verified = south && guard?.floor === "200" && guard.x === 479 && guard.y === 506 && isAction(walk, "坐标", "479 508") ||
      north && guard?.floor === "100" && guard.x === 472 && guard.y === 298 && isAction(walk, "坐标", "472 296");
    if (!verified || !guard || !isAction(restore, "设定", "自动逃跑") ||
        flagBranchAfter(walk) || flagBranchAfter(restore)) continue;
    combinedLines.add(index);
    combinedLines.add(dialog);
    gateLines.set(click, `stwguard(${guard.floor},${guard.x},${guard.y})`);
  }
  for (const [index, match] of commands.entries()) {
    if (match?.[1] === "二步") {
      // The two archived Ab cave variants have a walkable native detour to
      // the same 10004 -> 10005 warp. This is not a general two-step command.
      const before = previousAction(index), first = nextAction(index);
      if (isAction(before, "坐标", "25 28") && priorFloor(before) === "10004") {
        const via24 = match[2] === "24 29 西南" && isAction(first, "坐标", "23 33");
        const via25 = match[2] === "25 28 西南" && isAction(first, "坐标", "21 31") &&
          isAction(nextAction(first), "坐标", "22 33");
        const last = via24 ? first : via25 ? nextAction(first) : -1;
        const warp = last < 0 ? -1 : nextAction(last), destination = warp < 0 ? -1 : nextAction(warp);
        if (isAction(warp, "切换地图", "24 33") && isAction(destination, "地图", "10005") && !flagBranchAfter(destination)) {
          gateLines.set(index, via24 ? "findpath(24,29)" : "findpath(25,28)");
          continue;
        }
      }
      const prompt = guardPrompt(index), position = prompt?.position ?? previousAction(index);
      const target = nextAction(index), guard = guardAt(position, target);
      if (guard && match[2] === `${guard.x} ${guard.y} ${guard.direction}`) {
        for (const skipped of prompt?.skipped ?? []) combinedLines.add(skipped);
        gateLines.set(index, `stwguard(${guard.floor},${guard.x},${guard.y})`);
      }
      continue;
    }
    if (match?.[1] !== "设定" || match[2] !== "穿墙走路") continue;
    const prompt = guardPrompt(index);
    if (!prompt) continue;
    const target = nextNonblank(index), guard = guardAt(prompt.position, target);
    if (!guard) continue;
    let cursor = target;
    while (cursor < commands.length && (commands[cursor]?.[1] === "坐标" && coordinates(commands[cursor]?.[2]) ||
      commands[cursor]?.[1] === "延迟" && /^\d+$/u.test(commands[cursor]?.[2] ?? ""))) cursor = nextNonblank(cursor);
    if (commands[cursor]?.[1] !== "取消" || commands[cursor]?.[2] !== "穿墙走路") continue;
    for (const skipped of [...prompt.skipped, cursor]) combinedLines.add(skipped);
    gateLines.set(index, `stwguard(${guard.floor},${guard.x},${guard.y})`);
  }
  // Some original Ruri approaches contain an already-recognized battle
  // guard or a clear-screen notice after the most recent floor check.
  const floorPastVerifiedGuard = (position: number) => {
    let i = prevNonblank(position);
    while (i >= 0) {
      const command = commands[i];
      if (["坐标", "延迟", "人物方向"].includes(command?.[1] ?? "") ||
          command?.[1] === "清屏" && !command[2] ||
          command?.[1] === "二步" && gateLines.get(i) === "stwguard(200,479,506)") {
        i = prevNonblank(i);
      } else break;
    }
    return commands[i]?.[1] === "地图" ? commands[i]?.[2] : undefined;
  };
  for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "对话" || match[2] !== "让开") continue;
    let position = previousAction(index);
    const direction = commands[position]?.[1] === "人物方向" ? commands[position]?.[2] : undefined;
    if (direction !== undefined) position = previousAction(position);
    if (commands[position]?.[1] !== "坐标") continue;
    const floor = floorPastVerifiedGuard(position), point = coordinates(commands[position]?.[2]);
    const click = nextAction(index);
    const ruriEntrance = floor === "200" && (
      point === "359,672" && direction === "北" && isAction(click, "左按", "236 311") ||
      point === "360,671" && direction === "西" && isAction(click, "左按", "235 310"));
    if (ruriEntrance) {
      const destination = nextAction(click);
      if (isAction(destination, "地图", "21001") && !flagBranchAfter(destination)) {
        gateLines.set(index, `stwwarp(200,${point})`);
        combinedLines.add(click);
      }
    }
    if (floor === "21003" && point === "34,11" && direction === undefined && isAction(click, "左按", "238 311")) {
      const walk = nextAction(click), destination = nextAction(walk);
      if (isAction(walk, "切换地图", "34 6") && isAction(destination, "地图", "21004") && !flagBranchAfter(destination)) {
        gateLines.set(index, "stwwarp(21003,34,11)");
        combinedLines.add(click);
      }
    }
    if (floor === "20301" && point === "200,38" && direction === undefined && isAction(click, "左按", "237 312")) {
      const walk = nextAction(click);
      if (isAction(walk, "坐标", "205 41") && !flagBranchAfter(walk)) {
        gateLines.set(index, "stwwarp(20301,200,38)");
        combinedLines.add(click);
      }
    }
  }
  // This entrance also appears after a multi-branch label in the archived
  // route. The native action checks floor 200 and the exact tile at runtime,
  // so a different branch cannot cause an interaction on another map.
  for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "对话" || match[2] !== "我要进去") continue;
    const turn = previousAction(index), position = previousAction(turn);
    const dialog = nextAction(index), click = nextAction(dialog), destination = nextAction(click);
    const floor = floorPastVerifiedGuard(position);
    if (!isAction(position, "坐标", "359 672") || !isAction(turn, "人物方向", "北") ||
        floor !== undefined && floor !== "200" || commands[dialog]?.[1] !== "对话框" || commands[dialog][2] ||
        !isAction(click, "左按", "248 311") || !isAction(destination, "地图", "21001") || flagBranchAfter(destination)) continue;
    gateLines.set(index, "stwwarp(200,359,672)");
    combinedLines.add(dialog);
    combinedLines.add(click);
  }
  // The Katan material route ends immediately after selecting the well
  // keeper's YES. The local keeper at 1400 (100,97) explicitly offers the
  // 10402 warp; bind the old pixel only in that complete local context.
  // Keep the original speech and delays, and check position again at runtime.
  for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "对话" || match[2] !== "让开") continue;
    const turn = previousAction(index), position = previousAction(turn), click = nextAction(index);
    const after = nextAction(click);
    let floor = prevNonblank(position);
    while (floor >= 0 && ["坐标", "延迟", "人物方向", "对话", "设定"].includes(commands[floor]?.[1] ?? "")) floor = prevNonblank(floor);
    if (!isAction(position, "坐标", "99 97") || !isAction(floor, "地图", "1400") ||
        !isAction(turn, "人物方向", "东") || !isAction(click, "左按", "237 313") ||
        !isAction(after, "人物方向", "西南") || flagBranchAfter(click) || flagBranchAfter(after)) continue;
    gateLines.set(click, 'waitmap(1400,5000)\nW 99,97,C\ndir(100,97)\nwaitdlg("这里是迷幻洞窟",5000)\nbutton("YES")\nwaitmap(10402,5000)');
  }
  for (const [index, match] of commands.entries()) {
    if (match?.[1] !== "对话" || match[2] !== "让开") continue;
    const clickIndex = nextAction(index), click = commands[clickIndex];
    const mapIndex = nextAction(clickIndex), map = commands[mapIndex];
    if (click?.[1] !== "左按" || map?.[1] !== "地图") continue;
    let posIndex = previousAction(index), direction: string | undefined;
    if (commands[posIndex]?.[1] === "人物方向") {
      direction = commands[posIndex]?.[2];
      posIndex = previousAction(posIndex);
    }
    const pos = commands[posIndex];
    if (pos?.[1] !== "坐标") continue;
    let floorIndex = prevNonblank(posIndex);
    while (floorIndex >= 0 && ["坐标", "延迟", "人物方向"].includes(commands[floorIndex]?.[1] ?? "")) floorIndex = prevNonblank(floorIndex);
    if (commands[floorIndex]?.[1] !== "地图") continue;
    const following = commands[nextAction(mapIndex)];
    if (following && /^(?:正确|错误)(?:跳转|调用)$/u.test(following[1])) continue;
    const gate = gates.find(g => g.source === commands[floorIndex]?.[2] && g.point === coordinates(pos[2]) && g.click === coordinates(click[2]) &&
      g.floor === map[2] && (direction === undefined || direction === g.direction));
    if (!gate) continue;
    gateLines.set(index, `dir(${gate.npc[0]},${gate.npc[1]})`);
    gateLines.set(clickIndex, `waitdlg(${JSON.stringify(gate.text)},5000)\nbutton("YES")`);
    gateLines.set(mapIndex, `waitmap(${gate.floor},5000)`);
  }
  const inverse: Readonly<Record<string, string>> = {"=": "!=", "!=": "=", "<": ">=", "<=": ">", ">=": "<", ">": "<="};
  for (const [index, match] of commands.entries()) {
    if (match?.[1] === "坐标") {
      const switchIndex = nextNonblank(index);
      const change = commands[switchIndex];
      const destination = commands[nextNonblank(switchIndex)];
      const point = xy.exec(match[2] ?? "");
      const warp = change?.[1] === "切换地图" ? xy.exec(change[2] ?? "") : null;
      // In the browser the walk already enters the warp. Keep the original
      // movement line followed by its map check, with no intervening label.
      if (point && warp && point[1] === warp[1] && point[2] === warp[2] &&
          destination?.[1] === "地图" && /^\d+$/.test(destination[2] ?? "")) combinedLines.add(switchIndex);
    }
    if (!match || /[\p{Cc}\p{Cf}]/u.test(source[index].replaceAll("\t", ""))) continue;
    const condition = match[1] === "人物状态" ? /^(石币|HP|MP|LV|等级)\s*,\s*(==|!=|<=|>=|<|>)\s*,\s*(\d+)$/u.exec(match[2] ?? "") : null;
    const gameState = match[1] === "游戏状态" && /^(平时|战斗)$/u.test(match[2] ?? "") ? match[2] : undefined;
    const item = match[1] === "道具有" ? /^([^,]+),\s*([^,]+)$/u.exec(match[2] ?? "") : null;
    const empty = match[1] === "道具空" ? /^([^,]+)$/u.exec(match[2] ?? "") : null;
    const petCount = match[1] === "宠物数" ? /^(\*|[\p{L}\p{N}_]+)\s*,\s*(==|!=|<=|>=|<|>)\s*,\s*(\d+)$/u.exec(match[2] ?? "") : null;
    const petHas = match[1] === "宠物有" ? /^(?:(\*)|([1-5])(?:\s*-\s*([1-5]))?)\s*,\s*([\p{L}\p{N}_]+)$/u.exec(match[2] ?? "") : null;
    const petStatus = match[1] === "宠物状态" ? /^([1-5])\s*,\s*(LV|忠诚)\s*,\s*(==|!=|<=|>=|<|>)\s*,\s*(\d+)$/u.exec(match[2] ?? "") : null;
    const itemCount = match[1] === "道具数" ? /^(\*|\d+(?:\s*-\s*\d+)?)\s*,\s*(==|!=|<=|>=|<|>)\s*,\s*(\d+)$/u.exec(match[2] ?? "") : null;
    // A named count tested against zero has the same truth value whether the
    // old client counted occupied slots or the items within stacks.
    const namedCount = match[1] === "道具数" ? /^([^,\s]+)\s*,\s*(==|!=|<=|>=|<|>)\s*,\s*([01])$/u.exec(match[2] ?? "") : null;
    const namedComparison = namedCount && isPlainAssaItemText(namedCount[1]) ? namedCount[2] + namedCount[3] : "";
    const namedPresent = ["!=0", ">0", ">=1"].includes(namedComparison);
    const namedAbsent = ["==0", "<=0", "<1"].includes(namedComparison);
    if (!condition && !gameState && !item && !empty && !petCount && !petHas && !petStatus && !itemCount && !namedPresent && !namedAbsent) continue;
    const branchIndex = nextNonblank(index), branch = commands[branchIndex];
    if (!branch || !["正确跳转", "错误跳转", "正确调用", "错误调用"].includes(branch[1]) || /[\p{Cc}\p{Cf}]/u.test(source[branchIndex].replaceAll("\t", ""))) continue;
    const next = commands[nextNonblank(branchIndex)];
    if (next && /^(?:正确|错误)(?:跳转|调用)$/u.test(next[1])) continue;
    const destination = labels.get(branch[2] ?? "");
    if (!destination) continue;
    // The native conditional jumps, while a legacy conditional call must
    // return to its caller. Jump over the call on the opposite condition.
    const isCall = branch[1].endsWith("调用");
    const label = isCall ? `stw_skip_${String(branchIndex).padStart(8, "0")}` : destination;
    const isTrue = branch[1].startsWith("正确") !== isCall;
    const compare = (operator: string) => {
      const symbol = operator === "==" ? "=" : operator;
      return isTrue ? symbol : inverse[symbol];
    };
    let content: string;
    if (gameState) {
      content = `stwgamestate ${(gameState === "战斗") === isTrue ? 1 : 0},${label}`;
    } else if (condition) {
      const field = condition[1] === "等级" || condition[1] === "LV" ? "level" : condition[1].toLowerCase();
      content = condition[1] === "石币"
        ? `ifstone ${compare(condition[2])},${condition[3]},${label}`
        : `stwstatus ${field},${compare(condition[2])},${condition[3]},${label}`;
    } else if (namedCount && (namedPresent || namedAbsent)) {
      content = `stwitem 9,23,${namedPresent === isTrue ? 1 : 0},${JSON.stringify(namedCount[1])},${label}`;
    } else if (itemCount) {
      const [a,b] = itemCount[1] === "*" ? [1,15] : itemCount[1].split("-").map(Number);
      const last = b ?? a;
      if (a < 1 || a > last || last > 15) continue;
      content = `stwcount ${a + 8},${last + 8},${b === undefined ? "stack" : "slots"},${compare(itemCount[2])},${itemCount[3]},${label}`;
    } else if (petCount) {
      content = `stwpets 0,4,${compare(petCount[2])},${petCount[3]},${petCount[1]},${label}`;
    } else if (petStatus) {
      const [, slot, field, operator, amount] = petStatus;
      content = `stwpetstatus ${Number(slot)-1},${field === "LV" ? "level" : "loyalty"},${operator === "==" ? "=" : operator},${amount},${isTrue ? 1 : 0},${label}`;
    } else if (petHas) {
      const first = petHas[1] ? 0 : Number(petHas[2]) - 1;
      const last = petHas[1] ? 4 : Number(petHas[3] ?? petHas[2]) - 1;
      content = `stwpets ${first},${last},${compare(">")},0,${petHas[4]},${label}`;
    } else {
      const scope = (item?.[1] ?? empty![1]).trim();
      const range = /^(\d+)(?:\s*-\s*(\d+))?$/u.exec(scope);
      let first: number, last: number;
      if (scope === "*" || scope === "?") { first = 9; last = 23; }
      else if (range) {
        const a = Number(range[1]), b = Number(range[2] ?? range[1]);
        if (a <= b && a >= 1 && b <= 15) { first = a + 8; last = b + 8; }
        else if (a <= b && a >= 101 && b <= 105) { first = a - 101; last = b - 101; }
        else continue;
      } else continue;
      const expected = isTrue ? 1 : 0;
      content = item ? `stwitem ${first},${last},${expected},${JSON.stringify(item[2].trim())},${label}` : `stwempty ${first},${last},${expected},${label}`;
    }
    if (isCall) content += `\ncall ${destination}\nlabel ${label}`;
    try { for (const line of content.split("\n")) validateQuestLineSyntax(line, {archiveStw:true}); } catch { continue; }
    combinedLines.add(index);
    fusedBranches.set(branchIndex, content);
  }
  const lines = source.map((raw, index): StwLine => {
    const line = index + 1;
    if (!normalized[index].trim()) return { line, source: raw, status: "ignored" };
    const match = commands[index], command = match?.[1];
    try {
      if (!match || /[\p{Cc}\p{Cf}]/u.test(raw.replaceAll("\t", ""))) throw new Error("脚本行含有无效字符");
      if (blockedMineEntries.has(index)) throw new Error("此入口现通往 31205，通向原矿坑楼层的路线被走失的格鲁西斯阻挡");
      const joinedGuardWalk = joinedGuardWalks.get(index);
      if (joinedGuardWalk && !gateLines.get(prevNonblank(index))?.startsWith("stwguard(")) throw new Error("拼接坐标之前没有已验证的守卫动作");
      if (combinedLines.has(index)) return { line, source: raw, status: "supported", command };
      if (command === "切换地图" && !gateLines.has(index)) {
        const next = commands.slice(index + 1).find(candidate => candidate && candidate[1] !== "标记");
        if (next?.[1] !== "地图" || !/^\d+$/.test(next[2] ?? "")) throw new Error("切换地图后需要明确的下一张地图");
      }
      let content = gateLines.get(index) ?? fusedBranches.get(index) ?? translate(match[1], match[2] ?? "", labels);
      if (joinedGuardWalk) content = `delay ${joinedGuardWalk[1]}\n${content}`;
      const joinedMap = joinedMaps.get(index);
      if (joinedMap) content += `\nfindpath(${joinedMap[2]},${joinedMap[3]})`;
      const joinedChatWalk = joinedChatWalks.get(index);
      if (joinedChatWalk) content += `\nfindpath(${joinedChatWalk[3]},${joinedChatWalk[4]})`;
      for (const translatedLine of content.split("\n")) validateQuestLineSyntax(translatedLine, {archiveStw:true});
      native[index] = content;
      return { line, source: raw, status: "supported", command };
    } catch (error) {
      return { line, source: raw, status: "blocked", ...(command ? { command } : {}), reason: String(error) };
    }
  });
  if (lines.some(line => line.status === "blocked")) return { lines };
  const physicalLines = native.flatMap((content, index) => content.split("\n").map(() => index + 1));
  try {
    const candidate = parseQuestProgram(native.join("\n"), { archiveStw: true });
    candidate.lines = candidate.lines.map(line => physicalLines[line - 1]);
    return { lines, candidate };
  } catch (error) {
    return { lines, reason: String(error).replace(/第 (\d+) 行/u, (match, line) => physicalLines[Number(line) - 1] === undefined ? match : `第 ${physicalLines[Number(line) - 1]} 行`) };
  }
}
