import assert from "node:assert/strict";
import test from "node:test";
import { parseQuestScript } from "../src/quest-script.ts";

test("parses SaSH positional calls, default timeouts and quoted dialog markers", () => {
  assert.deepEqual(parseQuestScript(`\uFEFF-- 在村内问路
waitmap(1000);
findpath(92,99) -- 等角色实际抵达
dir(94,99)
waitdlg('凯比特--的肉', 3000); -- 引号内保留短横线
button("ok")
walkpos (20, 13, 9000)
findpath(9, 10, nil, 0, 15000)
waitdlg(-1)
button(2)`.replaceAll("\n", "\r\n")), [
    { kind: "waitmap", floor: 1000, timeout: 5000 },
    { kind: "walk", x: 92, y: 99, timeout: 180000 },
    { kind: "dir", x: 94, y: 99 },
    { kind: "waitdlg", match: "凯比特--的肉", timeout: 3000 },
    { kind: "button", choice: "OK" },
    { kind: "walk", x: 20, y: 13, timeout: 9000 },
    { kind: "walk", x: 9, y: 10, timeout: 15000 },
    { kind: "waitdlg", match: "", timeout: 5000 },
    { kind: "button", choice: 2 },
  ]);
  assert.deepEqual(parseQuestScript(`walkpos(0,1499)\nwaitdlg(230)\nwaitdlg("a\\"b")`), [
    { kind: "walk", x: 0, y: 1499, timeout: 5000 },
    { kind: "waitdlg", match: 230, timeout: 5000 },
    { kind: "waitdlg", match: 'a"b', timeout: 5000 },
  ]);
});

test("rejects unsupported syntax on the original line before executing", () => {
  for (const bad of [
    "while true do", "unknown()", "say('x')", "waitmap(map.floor)", "os.execute('bad')",
    "waitmap(1); button(1)", 'waitdlg("unterminated)', "dir(2,)", "button(0)", "button('AUTO')",
    "findpath(1,2,5000)", "findpath(1,2,3,1)", "findpath(1,2,3,0,180001)",
    "walkpos(1500,0)", "waitmap(1,0)", "waitmap(0)", "button(99999999999999999)",
    "--[[ block comment", "waitmap(1)--[=[ block", 'waitdlg("' + "x".repeat(257) + '")',
  ]) assert.throws(() => parseQuestScript("-- comment\n\n" + bad), /第 3 行/);
  assert.throws(() => parseQuestScript("waitmap(1)\n".repeat(129)), /第 129 行/);
  assert.throws(() => parseQuestScript(" ".repeat(32769)), /32768/);
  assert.throws(() => parseQuestScript("-- empty"), /没有可执行指令/);
});

test("imports ASSA .asc movement and distinguishes seconds from SaSH milliseconds", () => {
  const sample = [
    "' 前往商店",
    "  walkpos 20,26",
    "walkpos 22 , 26  '下一段",
    "chmap 73,104 ",
    "waitmap 2009,3 '玛丽娜丝的便利商店",
    "waitmap(2009,3000) -- SaSH",
  ].join("\r\n");
  assert.deepEqual(parseQuestScript(sample), [
    { kind: "walk", x: 20, y: 26, timeout: 5000 },
    { kind: "walk", x: 22, y: 26, timeout: 5000 },
    { kind: "walk", x: 73, y: 104, timeout: 5000 },
    { kind: "waitmap", floor: 2009, timeout: 3000 },
    { kind: "waitmap", floor: 2009, timeout: 3000 },
  ]);
  for (const bad of [
    "waitmap 2009,3,-4 '瑪麗娜絲的便利商店", "waitmap 2000,5,傳漁村error",
    "call 買魚", "ifpos 25,15,肉店continue", "walkpos 20,26,5",
    "chmap(73,104)", "chmap -1,2", "chmap 1,1500", "waitmap 1,181", "waitmap 1,0",
    "walkpos 1.2,3", "walkpos 1,2; call x",
  ]) assert.throws(() => parseQuestScript("walkpos 20,26\n" + bad), /第 2 行/);
});

test("preserves physical lines for mixed-case ASSA instructions", async () => {
  const { parseQuestProgram } = await import("../src/quest-script.ts");
  const program = parseQuestProgram("' comment\r\n\r\nWALKPOS 20,26\r\nWAITMAP 2009,3");
  assert.deepEqual(program.lines, [3, 4]);
  assert.deepEqual(program.steps, [
    { kind: "walk", x: 20, y: 26, timeout: 5000 },
    { kind: "waitmap", floor: 2009, timeout: 3000 },
  ]);
});

test("reports an unsupported bare command and physical line before execution", () => {
  assert.throws(() => parseQuestScript("' comment\n\nunknown example"), /第 3 行.*unknown/);
});

test("parses only bounded bare ASSA delays and end while validating later lines", async () => {
  const { parseQuestProgram } = await import("../src/quest-script.ts");
  assert.deepEqual(parseQuestProgram("'heading\nDELAY 25 'ms\nend\nwalkpos 2,3"), {
    steps: [{kind: "delay", milliseconds: 25}, {kind: "end"}, {kind: "walk", x: 2, y: 3, timeout: 5000}],
    lines: [2, 3, 4],
  });
  for (const bad of ["delay 0", "delay 180001", "delay -1", "delay 10,1", "delay(10)", "end extra", "end()"])
    assert.throws(() => parseQuestScript(bad));
  assert.throws(() => parseQuestScript("end\ngoto x"), /第 2 行/);
});

test("resolves named jumps and map timeout targets before accepting a program", async () => {
  const { parseQuestProgram } = await import("../src/quest-script.ts");
  const program = parseQuestProgram("goto 出口\nlabel 重试\ndelay 10\nwaitmap 100,1,重试\nlabel 出口\nend");
  assert.deepEqual(program.steps, [
    {kind: "goto", target: 4}, {kind: "label", name: "重试"}, {kind: "delay", milliseconds: 10},
    {kind: "waitmap", floor: 100, timeout: 1000, onTimeout: 1}, {kind: "label", name: "出口"}, {kind: "end"},
  ]);
  assert.deepEqual(program.lines, [1, 2, 3, 4, 5, 6]);
  for (const bad of ["goto missing", "label A\nlabel A", "label A\nlabel AB\ngoto A", "label A\nlabel a\ngoto A", "goto +2", "goto -3", "waitmap 100,1,-2", "goto one,two\nlabel one", "waitmap 100,1,missing"])
    assert.throws(() => parseQuestProgram(bad), /第 \d+ 行/);
});

test("resolves signed ASSA offsets only when physical and instruction rows agree", async () => {
  const { parseQuestProgram } = await import("../src/quest-script.ts");
  const program = parseQuestProgram("' heading\ngoto +2\nend\nwalkpos 41,11\nwalkpos 41,10\ndelay 500\nwaitmap 702,5,-3\nend");
  assert.deepEqual(program.steps[0], {kind: "goto", target: 2, relative: true});
  assert.deepEqual(program.steps[5], {kind: "waitmap", floor: 702, timeout: 5000, onTimeout: 2, relative: true});
  assert.deepEqual(parseQuestProgram("goto +1\nlabel x\nend").steps[0], {kind: "goto", target: 1, relative: true});
  for (const bad of [
    "goto +2\n' comment\nend", "goto +2\n\nend",
    "end\nwaitmap 702,5,-2", "goto +999999999999999999999\nend",
    "goto 2\nend", "waitmap 702,5,2\nend", "waitmap 702,5,-1,1\nend",
    "goto +3\nend\n' comment\nend\nend",
  ]) assert.throws(() => parseQuestProgram(bad), /第 \d+ 行/);
});

test("rejects zero relative offsets without established legacy semantics", () => {
  assert.throws(() => parseQuestScript("goto +0"), /第 1 行/);
  assert.throws(() => parseQuestScript("waitmap 702,5,-0"), /第 1 行/);
});

test("compiles exact map and position conditions with verified branch targets", async () => {
  const { parseQuestProgram } = await import("../src/quest-script.ts");
  const program = parseQuestProgram("ifmap 2009,+2 ' shop\nend\nifpos 25,15,肉店continue\nend\nlabel 肉店continue\nend");
  assert.deepEqual(program.steps[0], {kind: "ifmap", floor: 2009, target: 2, relative: true});
  assert.deepEqual(program.steps[2], {kind: "ifpos", x: 25, y: 15, target: 4});
  assert.deepEqual(parseQuestProgram("label retry\nend\nifpos 25,15,-2").steps[2], {kind: "ifpos", x: 25, y: 15, target: 0, relative: true});
  for (const bad of [
    "ifmap 2009,2\nend", "ifmap 0,+1\nend", "ifpos 1500,15,+1\nend",
    "ifpos 25,15,+0\nend", "ifpos 25,15,missing\nend", "ifmap 2009,+2\n' comment\nend",
    "ifpos 25,15,+1,extra\nend", "ifmap 2009,+99999999999999999999\nend",
    "ifmap 2009,A\nlabel A\nlabel AB\nend",
  ]) assert.throws(() => parseQuestProgram(bad), /第 \d+ 行/);
});

test("keeps whitespace before parentheses for SaSH dialog calls", () => {
  assert.deepEqual(parseQuestScript('waitdlg   \t ("hello")\nbutton   \t ("OK")'), [
    {kind: "waitdlg", match: "hello", timeout: 5000},
    {kind: "button", choice: "OK"},
  ]);
});

test("imports literal ASSA notices without treating display options as text", async () => {
  const { parseQuestProgram } = await import("../src/quest-script.ts");
  assert.deepEqual(parseQuestProgram("' heading\nmsg 请确认起点|然后继续\nprint 脚本起点在【火城】附近\nend"), {
    steps: [{kind:"stwNotice", text:"请确认起点\n然后继续"}, {kind:"assaPrint", text:"脚本起点在【火城】附近"}, {kind:"end"}],
    lines: [2, 3, 4],
  });
  for (const line of ["msg", "msg $name", "msg 文字'注释", "print", "print hello,11", "print $name", "print x;end", "print x\t y"]) {
    assert.throws(() => parseQuestProgram("'heading\n" + line), /第 2 行/);
  }
});
