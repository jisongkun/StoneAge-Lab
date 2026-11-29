import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

const cli = resolve("client/tools/quest-batch.ts");

function secEnvelope(payload: Buffer, headerByte = 0, declaredLength = payload.length) {
  const header = Buffer.alloc(24);
  Buffer.from([0xcc, 0xdd, 0xee, 0xff]).copy(header);
  header[4] = headerByte;
  header.writeUInt32LE(declaredLength, 20);
  return Buffer.concat([header, payload]);
}

test('batch admits only compilable useitem destinations', () => {
  const root = mkdtempSync(join(tmpdir(), 'quest-batch-useitem-'));
  try {
    const assa = join(root, 'assa'), out = join(root, 'out'); mkdirSync(assa);
    writeFileSync(join(assa, 'a.txt'), 'useitem ?薩姆吉爾村\nwaitmap 1000,5\n');
    writeFileSync(join(assa, 'b.txt'), 'useitem ?村,0\nend\n');
    writeFileSync(join(assa, 'c.txt'), 'useitem ?氧气草\nend\n');
    writeFileSync(join(assa, 'd.txt'), 'useitem ?活鳃草\nend\n');
    execFileSync(process.execPath, [cli, '--assa', assa, '--out', out]);
    const [valid, invalid, supportedConsumable, otherItem] = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).files;
    assert.equal(valid.status, 'candidate');
    assert.deepEqual(valid.candidate.steps[0], {kind: 'assaUseItem', text: '薩姆吉爾村'});
    assert.equal(invalid.status, 'blocked');
    assert.equal(invalid.blockers[0].command, 'useitem');
    assert.equal(invalid.candidate, undefined);
    assert.equal(supportedConsumable.status, 'candidate');
    assert.equal(otherItem.status, 'blocked');
    assert.equal(otherItem.blockers[0].command, 'useitem');
    assert.equal(otherItem.candidate, undefined);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test("batch translates the verified STW dialect and preserves physical source lines", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-batch-stw-text-"));
  try {
    const stw = join(root, "stw"), out = join(root, "out");
    mkdirSync(stw);
    writeFileSync(join(stw, "route.txt"), "地图 1000\n\n标记 路口\n坐标 86 100\n人物方向 西\n对话 这里就是爱情树了\n移动道具 1,15\n结束\n");
    writeFileSync(join(stw, "wrong.txt"), "标记 路口\n跳转 出口\n左按 90 30\n");
    writeFileSync(join(stw, "warp.txt"), "切换地图 74 33\n延迟 200\n地图 100\n结束\n");
    execFileSync(process.execPath, [cli, "--stw", stw, "--out", out]);
    const {files: [route, warp, wrong]} = JSON.parse(readFileSync(join(out, "report.json"), "utf8"));
    assert.equal(route.status, "candidate");
    assert.deepEqual(route.candidate.lines, [1,3,4,5,6,7,8]);
    assert.deepEqual(route.candidate.steps.map(step => step.kind), ["waitmap","label","walk","assaTurn","say","assaMoveItem","end"]);
    assert.deepEqual(route.candidate.steps[5], {kind:"assaMoveItem",from:9,to:23});
    assert.equal(warp.status, "blocked");
    assert.deepEqual(warp.blockers.map(line => line.line), [1]);
    assert.equal(wrong.status, "blocked");
    assert.deepEqual(wrong.blockers.map(line => line.line), [2,3]);
    assert.equal(wrong.candidate, undefined);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test("reports complete candidates and blocks unsupported lines without partial candidates", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-batch-test-"));
  try {
    const assa = join(root, "assa"), stw = join(root, "stw"), out = join(root, "out");
    mkdirSync(assa); mkdirSync(stw);
    writeFileSync(join(assa, "a.txt"), "' heading\r\nwalkpos 1,2\r\nwaitmap 100,5\r\n");
    writeFileSync(join(assa, "b.txt"), "walkpos 1,2\ngoto +2\nwaitmap 100,5,-3\n");
    writeFileSync(join(stw, "a.sec"), secEnvelope(Buffer.from([0, 255])));
    execFileSync(process.execPath, [cli, "--assa", assa, "--stw", stw, "--out", out]);
    const report = JSON.parse(readFileSync(join(out, "report.json"), "utf8"));
    assert.equal(report.files.length, 3);
    const [candidate, blocked, binary] = report.files;
    assert.equal(candidate.status, "candidate");
    assert.deepEqual(candidate.candidate, {steps: [{kind: "walk", x: 1, y: 2, timeout: 5000}, {kind: "waitmap", floor: 100, timeout: 5000}], lines: [2, 3]});
    assert.equal(blocked.status, "blocked");
    assert.equal(blocked.candidate, undefined);
    assert.deepEqual(blocked.blockers, []);
    assert.match(blocked.reason, /第 2 行/);
    assert.equal(binary.status, "decode-error");
    assert.equal(binary.format, "stw-sec-ccddeeff");
    assert.equal(report.summary.groups.assa.total, 2);
    assert.equal(report.summary.groups.stw.total, 1);
    assert.deepEqual(report.summary.groups.assa.blockingFiles, {
      program: 1, byCommand: [], byCombination: [],
    });
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test("counts files by command combination so repeated instructions do not inflate the impact", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-batch-command-"));
  try {
    const stw = join(root, "stw"), out = join(root, "out");
    mkdirSync(stw);
    writeFileSync(join(stw, "a.txt"), "左按 11,12\n左按 31,32\n");
    writeFileSync(join(stw, "b.txt"), "左按 11,12\n开始位置 1,2\n");
    execFileSync(process.execPath, [cli, "--stw", stw, "--out", out]);
    const { summary } = JSON.parse(readFileSync(join(out, "report.json"), "utf8"));
    assert.deepEqual(summary.groups.stw.blockingFiles, {
      program: 0,
      byCommand: [{ command: "左按", files: 2 }, { command: "开始位置", files: 1 }],
      byCombination: [{ commands: ["左按"], files: 1 }, { commands: ["左按", "开始位置"], files: 1 }],
    });
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test("retains envelope identity, exports decoded text and reports corrupt payloads", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-batch-stw-"));
  try {
    const stw = join(root, "stw"), out = join(root, "out");
    mkdirSync(stw);
    writeFileSync(join(stw, "a.sec"), secEnvelope(Buffer.from("abc"), 1));
    writeFileSync(join(stw, "b.sec"), secEnvelope(Buffer.from("abc"), 2));
    writeFileSync(join(stw, "c.sec"), secEnvelope(Buffer.from("xyz")));
    writeFileSync(join(stw, "d.sec"), secEnvelope(Buffer.from("abc"), 0, 4));
    writeFileSync(join(stw, "e.sec"), Buffer.from([0xcc, 0xdd, 0xee, 0xff]));
    const payload = Buffer.from("58686e785a0f0d5c0f586a45596b556d796f0d5e0f6d", "hex");
    writeFileSync(join(stw, "f.sec"), secEnvelope(payload));
    execFileSync(process.execPath, [cli, "--stw", stw, "--out", out]);
    const { files: [first, second, third, truncated, short, decoded], summary } = JSON.parse(readFileSync(join(out, "report.json"), "utf8"));
    assert.equal(first.payloadBytes, 3);
    assert.equal(first.payloadSha256, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert.equal(first.payloadSha256, second.payloadSha256);
    assert.notEqual(first.sha256, second.sha256);
    assert.notEqual(third.payloadSha256, first.payloadSha256);
    assert.equal(first.status, "decode-error");
    assert.equal(first.candidate, undefined);
    assert.equal(truncated.status, "decode-error");
    assert.match(truncated.reason, /payload length/i);
    assert.equal(short.status, "decode-error");
    assert.match(short.reason, /header/i);
    assert.equal(decoded.status, "candidate");
    assert.equal(decoded.encodingBasis, "sec-xor-radix64");
    assert.equal(readFileSync(join(out, decoded.decodedPath), "utf8"), "地图 1\n坐标 2 3\n");
    assert.deepEqual(summary.groups.stw.secPayloads, { valid: 4, distinct: 3, duplicates: 1 });
    assert.equal(summary.groups.stw.decodedSec, 1);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test("requires strict decoding and supports explicitly selected legacy encodings", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-batch-test-"));
  try {
    const assa = join(root, "assa"), out = join(root, "out"), out2 = join(root, "out2");
    mkdirSync(assa);
    writeFileSync(join(assa, "a.txt"), Buffer.concat([Buffer.from("' "), Buffer.from([0xd6, 0xd0]), Buffer.from("\nwalkpos 1,2\n")]));
    execFileSync(process.execPath, [cli, "--assa", assa, "--out", out]);
    assert.equal(JSON.parse(readFileSync(join(out, "report.json"), "utf8")).files[0].status, "decode-error");
    execFileSync(process.execPath, [cli, "--assa", assa, "--out", out2, "--assa-encoding", "gb18030"]);
    assert.equal(JSON.parse(readFileSync(join(out2, "report.json"), "utf8")).files[0].status, "candidate");
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test("rejects output inside input and leaves source untouched", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-batch-test-"));
  try {
    const assa = join(root, "assa"); mkdirSync(assa);
    writeFileSync(join(assa, "a.txt"), "walkpos 1,2\n");
    const result = spawnSync(process.execPath, [cli, "--assa", assa, "--out", join(assa, "out")]);
    assert.notEqual(result.status, 0);
    assert.equal(readFileSync(join(assa, "a.txt"), "utf8"), "walkpos 1,2\n");
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test("never promotes an oversized script or unverified STW text to a candidate", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-batch-test-"));
  try {
    const assa = join(root, "assa"), stw = join(root, "stw"), out = join(root, "out");
    mkdirSync(assa); mkdirSync(stw);
    writeFileSync(join(assa, "long.txt"), "walkpos 1,2\n".repeat(1025));
    writeFileSync(join(stw, "plain.sec"), "walkpos 1,2\n");
    execFileSync(process.execPath, [cli, "--assa", assa, "--stw", stw, "--out", out]);
    const report = JSON.parse(readFileSync(join(out, "report.json"), "utf8"));
    assert.equal(report.files[0].status, "blocked");
    assert.match(report.files[0].reason, /1024/);
    assert.equal(report.files[0].candidate, undefined);
    assert.equal(report.files[1].status, "blocked");
    assert.equal(report.files[1].candidate, undefined);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test("admits completely converted longer STW programs and keeps the archive limit", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-batch-test-"));
  try {
    const stw = join(root, "stw"), out = join(root, "out");
    mkdirSync(stw);
    const movements = "坐标 1 2\n".repeat(140);
    writeFileSync(join(stw, "a.txt"), `地图 1000\n${movements}结束\n`);
    writeFileSync(join(stw, "b.txt"), `地图 1000\n标记 起点\n${movements}跳转 起点\n结束\n`);
    writeFileSync(join(stw, "c.txt"), `地图 1000\n${"坐标 1 2\n".repeat(1023)}结束\n`);
    const before = "地图 1000\n" + "延迟 1\n".repeat(140);
    writeFileSync(join(stw, "d.txt"), before + "结束\n");

    execFileSync(process.execPath, [cli, "--stw", stw, "--out", out]);
    const [valid, branch, huge, stationary] = JSON.parse(readFileSync(join(out, "report.json"), "utf8")).files;
    assert.equal(valid.status, "candidate");
    assert.equal(valid.candidate.steps.length, 142);
    assert.equal(valid.candidate.lines.at(-1), 142);
    assert.equal(branch.status, "candidate");
    assert.equal(branch.candidate.steps.at(-2).kind,"goto");
    assert.equal(huge.status, "blocked");
    assert.match(huge.reason, /1024/);
    assert.equal(stationary.status, "candidate");
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test("records the decoding basis and produces byte-identical reports on repeated runs", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-batch-test-"));
  try {
    const assa = join(root, "assa"), out = join(root, "out"), out2 = join(root, "out2");
    mkdirSync(assa);
    writeFileSync(join(assa, "b.txt"), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("walkpos 1,2\n")]));
    writeFileSync(join(assa, "a.txt"), "walkpos 2,3\n");
    execFileSync(process.execPath, [cli, "--assa", assa, "--out", out]);
    execFileSync(process.execPath, [cli, "--assa", assa, "--out", out2]);
    const first = readFileSync(join(out, "report.json"), "utf8");
    assert.equal(first, readFileSync(join(out2, "report.json"), "utf8"));
    const files = JSON.parse(first).files;
    assert.deepEqual(files.map((file: any) => [file.path, file.encodingBasis]), [["a.txt", "strict-utf8"], ["b.txt", "bom"]]);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test("batch candidates include supported delays and explicit termination", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-batch-test-"));
  try {
    const assa = join(root, "assa"), out = join(root, "out");
    mkdirSync(assa);
    writeFileSync(join(assa, "a.txt"), "delay 100\nend\nwalkpos 1,2\n");
    writeFileSync(join(assa, "b.txt"), "end\ngoto x\n");
    execFileSync(process.execPath, [cli, "--assa", assa, "--out", out]);
    const report = JSON.parse(readFileSync(join(out, "report.json"), "utf8"));
    assert.equal(report.files[0].status, "candidate");
    assert.deepEqual(report.files[0].candidate.steps.map((step: any) => step.kind), ["delay", "end", "walk"]);
    assert.equal(report.files[1].status, "blocked");
    assert.equal(report.files[1].candidate, undefined);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test("batch requires all named targets to resolve even when each line has valid syntax", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-batch-test-"));
  try {
    const assa = join(root, "assa"), out = join(root, "out"); mkdirSync(assa);
    writeFileSync(join(assa, "a.txt"), "goto 出口\nlabel 出口\nend\n");
    writeFileSync(join(assa, "b.txt"), "goto 缺失\nend\n");
    execFileSync(process.execPath, [cli, "--assa", assa, "--out", out]);
    const [valid, missing] = JSON.parse(readFileSync(join(out, "report.json"), "utf8")).files;
    assert.equal(valid.status, "candidate");
    assert.equal(valid.candidate.steps[0].target, 1);
    assert.equal(missing.status, "blocked");
    assert.equal(missing.candidate, undefined);
    assert.match(missing.reason, /第 1 行/);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test("batch admits signed branches only after validating the entire program and targets", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-batch-test-"));
  try {
    const assa = join(root, "assa"), out = join(root, "out"); mkdirSync(assa);
    writeFileSync(join(assa, "a.txt"), "walkpos 41,11\nwalkpos 41,10\ndelay 500\nwaitmap 702,5,-3\ngoto +2\nend\nend\n");
    writeFileSync(join(assa, "b.txt"), "goto +2\n' comment\nend\n");
    execFileSync(process.execPath, [cli, "--assa", assa, "--out", out]);
    const [valid, ambiguous] = JSON.parse(readFileSync(join(out, "report.json"), "utf8")).files;
    assert.equal(valid.status, "candidate");
    assert.equal(valid.candidate.steps[3].onTimeout, 0);
    assert.equal(valid.candidate.steps[4].target, 6);
    assert.equal(ambiguous.status, "blocked");
    assert.equal(ambiguous.candidate, undefined);
    assert.match(ambiguous.reason, /第 1 行/);
    assert.equal(ambiguous.blockers.length, 0);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test("batch recognizes condition syntax but requires unambiguous resolved branches", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-batch-test-"));
  try {
    const assa = join(root, "assa"), out = join(root, "out"); mkdirSync(assa);
    writeFileSync(join(assa, "a.txt"), "ifmap 2009,+2\nend\nifpos 25,15,肉店continue\nend\nlabel 肉店continue\nend\n");
    writeFileSync(join(assa, "b.txt"), "ifmap 2009,+2\n' comment\nend\n");
    execFileSync(process.execPath, [cli, "--assa", assa, "--out", out]);
    const [valid, ambiguous] = JSON.parse(readFileSync(join(out, "report.json"), "utf8")).files;
    assert.equal(valid.status, "candidate");
    assert.equal(valid.supportedLines, 6);
    assert.equal(ambiguous.status, "blocked");
    assert.equal(ambiguous.blockers.length, 0);
    assert.match(ambiguous.reason, /第 1 行/);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('batch accepts literal buy commands and rejects variable operands', () => {
  const root = mkdtempSync(join(tmpdir(), 'quest-batch-buy-'));
  try {
    const assa = join(root, 'assa'), out = join(root, 'out'); mkdirSync(assa);
    writeFileSync(join(assa, 'a.txt'), 'say buy\nwaitdlg 巫女,1,5\nbuy 1,1\nend\n');
    writeFileSync(join(assa, 'b.txt'), 'say buy\nwaitdlg 巫女,1,5\nbuy 1,$n\nend\n');
    execFileSync(process.execPath, [cli, '--assa', assa, '--out', out]);
    const [valid, invalid] = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).files;
    assert.equal(valid.status, 'candidate');
    assert.deepEqual(valid.candidate.steps[2], {kind: 'assaBuy', index: 1, quantity: 1});
    assert.equal(invalid.status, 'blocked');
    assert.equal(invalid.blockers[0].line, 3);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('batch admits evidenced ifitem literals but blocks unsupported forms and unresolved branches', () => {
  const root = mkdtempSync(join(tmpdir(), 'quest-batch-ifitem-'));
  try {
    const assa = join(root, 'assa'), out = join(root, 'out'); mkdirSync(assa);
    writeFileSync(join(assa, 'a.txt'), 'ifitem ?,=,不可思议的贝壳,+2\nend\nend\n');
    writeFileSync(join(assa, 'b.txt'), 'ifitem ?,!=,贝壳,+1\nend\n');
    writeFileSync(join(assa, 'c.txt'), 'ifitem ?,=,贝壳,missing\nend\n');
    execFileSync(process.execPath, [cli, '--assa', assa, '--out', out]);
    const [valid, unsupported, missing] = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).files;
    assert.equal(valid.status, 'candidate');
    assert.deepEqual(valid.candidate.steps[0], {kind: 'ifitem', text: '不可思议的贝壳', target: 2, relative: true});
    assert.equal(unsupported.blockers[0].command, 'ifitem');
    assert.equal(missing.status, 'blocked');
    assert.equal(missing.blockers.length, 0);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('batch accepts supported pet instructions and blocks malformed operands', () => {
  const root = mkdtempSync(join(tmpdir(), 'quest-batch-pet-'));
  try {
    const assa = join(root, 'assa'), out = join(root, 'out'); mkdirSync(assa);
    writeFileSync(join(assa, 'a.txt'), 'ifpet 1,=,玛蕾菲雅,+2\nend\nchname 宠物1,二转MM\nchpet 1\nend\n');
    writeFileSync(join(assa, 'b.txt'), 'chpet 1,2\nend\n');
    execFileSync(process.execPath, [cli, '--assa', assa, '--out', out]);
    const [valid, invalid] = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).files;
    assert.equal(valid.status, 'candidate');
    assert.deepEqual(valid.lines.map((line: {status: string}) => line.status), ['supported', 'supported', 'supported', 'supported', 'supported', 'ignored']);
    assert.equal(invalid.status, 'blocked'); assert.equal(invalid.blockers[0].command, 'chpet');
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('batch promotes evidenced turns and quick battle only, and retains unsupported forms as blockers', () => {
 const root = mkdtempSync(join(tmpdir(), 'quest-batch-turn-'));
 try {
  const assa = join(root, 'assa'), out = join(root, 'out'); mkdirSync(assa);
  writeFileSync(join(assa, 'a.txt'), 'W 0,0,东北\nset 快速战斗,1\nchname 宠物1,34.10.9.7\nend\n');
  writeFileSync(join(assa, 'b.txt'), 'W 1,2,北\nset W2,1\n');
  execFileSync(process.execPath, [cli, '--assa', assa, '--out', out]);
  const [valid, invalid] = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).files;
  assert.equal(valid.status, 'candidate');
  assert.deepEqual(valid.candidate.steps.slice(0, 2), [{kind:'assaTurn', direction:5}, {kind:'assaQuickBattle', enabled:true}]);
  assert.equal(invalid.status, 'blocked'); assert.deepEqual(invalid.blockers.map((x: any) => x.command), ['w', 'set']);
 } finally { rmSync(root, {recursive:true, force:true}); }
});

test('batch recognizes only evidenced LL numeric forms', () => {
 const root = mkdtempSync(join(tmpdir(), 'quest-batch-ll-'));
 try {
  const assa = join(root,'assa'), out = join(root,'out'); mkdirSync(assa);
  writeFileSync(join(assa,'a.txt'), 'LL 1,2,1|5|9\nend\n');
  writeFileSync(join(assa,'b.txt'), 'LL 0,料理,肉|水\nend\n');
  writeFileSync(join(assa,'c.txt'), 'LL 1,2,1|11-14\nend\n');
  execFileSync(process.execPath, ['client/tools/quest-batch.ts','--assa',assa,'--out',out], {stdio:'pipe'});
  const [valid, names, range] = JSON.parse(readFileSync(join(out,'report.json'),'utf8')).files;
  assert.equal(valid.status,'candidate'); assert.equal(valid.candidate.steps[0].kind,'assaMix');
  assert.equal(names.blockers[0].command,'ll'); assert.equal(range.blockers[0].command,'ll');
 } finally { rmSync(root,{recursive:true,force:true}); }
});

test('batch counts verified pet skill checks while blocking unverified forms and ambiguous targets', () => {
 const root = mkdtempSync(join(tmpdir(), 'quest-batch-check-'));
 try {
  const assa = join(root, 'assa'), out = join(root, 'out'); mkdirSync(assa);
  writeFileSync(join(assa, 'a.txt'), 'check 宠物1,技能2,=,料理,+2\nend\nend\n');
  writeFileSync(join(assa, 'b.txt'), 'check 人物,LV,>=,20,+2\nend\nend\n');
  writeFileSync(join(assa, 'c.txt'), 'check 宠物2,技能3,=,加工,+2\n\' comment\nend\n');
  execFileSync(process.execPath, [cli, '--assa', assa, '--out', out]);
  const [valid, unsupported, ambiguous] = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).files;
  assert.equal(valid.status, 'candidate');
  assert.equal(valid.supportedLines, 3);
  assert.deepEqual(valid.candidate.steps[0], {kind:'assaCheckPetSkill', petSlot:0, skillSlot:1, skillId:201, target:2, relative:true});
  assert.equal(unsupported.status, 'blocked'); assert.equal(unsupported.blockers[0].command, 'check');
  assert.equal(ambiguous.status, 'blocked'); assert.equal(ambiguous.blockers.length, 0); assert.match(ambiguous.reason, /第 1 行/);
 } finally { rmSync(root, {recursive:true, force:true}); }
});

test("batch accepts literal ASSA notices while blocking variables and command prefixes", () => {
  const root = mkdtempSync(join(tmpdir(), "quest-batch-notices-"));
  try {
    const assa = join(root, "assa"), out = join(root, "out"); mkdirSync(assa);
    writeFileSync(join(assa, "a.txt"), "msg 先带羽毛|然后继续\nprint 脚本起点在火城\nend\n");
    writeFileSync(join(assa, "b.txt"), "msg $name\nprint 当前$map\nprintx 提示\nmessage 提示\nprint 文字,11\n");
    execFileSync(process.execPath, [cli, "--assa", assa, "--out", out]);
    const [ok, blocked] = JSON.parse(readFileSync(join(out, "report.json"), "utf8")).files;
    assert.equal(ok.status, "candidate");
    assert.deepEqual(ok.candidate.steps, [{kind:"stwNotice",text:"先带羽毛\n然后继续"},{kind:"assaPrint",text:"脚本起点在火城"},{kind:"end"}]);
    assert.deepEqual(blocked.blockers.map((line: {line:number}) => line.line), [1,2,3,4,5]);
    assert.equal(blocked.candidate, undefined);
  } finally { rmSync(root, {recursive:true, force:true}); }
});

test('batch compiles guarded transport compatibility and blocks unresolved parameter forms', () => {
 const root=mkdtempSync(join(tmpdir(),'assa-transport-batch-'));
 try {
  const input=join(root,'input'),out=join(root,'out'); mkdirSync(input);
  writeFileSync(join(input,'a.txt'),"set 自动逃跑,1\nnearpos\nwalkpos 2,3\nW 2,3,E\nset 自动逃跑,0\nend\n");
  writeFileSync(join(input,'b.txt'),"nearpos 2,3\nW 2,3,*E\nW 2,3,e\nset 自动逃跑,2\nend\n");
  execFileSync(process.execPath,[cli,'--assa',input,'--out',out]);
  const [supported,blocked]=JSON.parse(readFileSync(join(out,'report.json'),'utf8')).files;
  assert.equal(supported.status,'candidate');
  assert.deepEqual(supported.candidate.steps, [{kind:'stwAutoEscape',enabled:true},{kind:'assaNearPos'}, {kind:'walk',x:2,y:3,timeout:5000}, {kind:'assaTurn',direction:0,x:2,y:3},{kind:'stwAutoEscape',enabled:false},{kind:'end'}]);
  assert.equal(blocked.status,'blocked'); assert.deepEqual(blocked.blockers.map((line: {line:number})=>line.line),[1,2,3,4]);
 } finally {rmSync(root,{recursive:true,force:true});}
});

test('batch admits only bare ASSA pause and clear while preserving source lines', () => {
  const root=mkdtempSync(join(tmpdir(),'assa-clear-batch-'));
  try {
    const input=join(root,'input'),out=join(root,'out'); mkdirSync(input);
    writeFileSync(join(input,'a.txt'),"' start\nprint 旧提示\nCLS\nPAUSE\nend\n");
    writeFileSync(join(input,'b.txt'),"cls 300\npause 1\nclss\nend\n");
    execFileSync(process.execPath,[cli,'--assa',input,'--out',out]);
    const [valid,invalid]=JSON.parse(readFileSync(join(out,'report.json'),'utf8')).files;
    assert.equal(valid.status,'candidate');
    assert.deepEqual(valid.candidate.steps,[{kind:'assaPrint',text:'旧提示'},{kind:'stwClearChat'},{kind:'pause'},{kind:'end'}]);
    assert.deepEqual(valid.candidate.lines,[2,3,4,5]);
    assert.equal(invalid.status,'blocked'); assert.deepEqual(invalid.blockers.map((x:{line:number})=>x.line),[1,2,3]);
  } finally {rmSync(root,{recursive:true,force:true});}
});

test('batch treats bare item names as exact and blocks unknown abbreviations', () => {
  const root=mkdtempSync(join(tmpdir(),'assa-bare-useitem-'));
  try {
    const input=join(root,'input'),out=join(root,'out');mkdirSync(input);
    writeFileSync(join(input,'a.txt'),'useitem 智慧之果2\nuseitem 鱼鳃草\nuseitem 福尔德村\nend\n');
    writeFileSync(join(input,'b.txt'),'useitem 飞行至福\nuseitem 智慧之果\nuseitem 3,1\nend\n');
    writeFileSync(join(input,'c.txt'),'useitem ?福尔德村\nend\n');
    execFileSync(process.execPath,[cli,'--assa',input,'--out',out]);
    const [bare,unknown,question]=JSON.parse(readFileSync(join(out,'report.json'),'utf8')).files;
    assert.equal(bare.status,'candidate'); assert.deepEqual(bare.candidate.steps.slice(0,3),[
      {kind:'assaUseItem',text:'智慧之果2',exact:true},{kind:'assaUseItem',text:'鱼鳃草',exact:true},{kind:'assaUseItem',text:'福尔德村',exact:true}]);
    assert.equal(unknown.status,'blocked'); assert.deepEqual(unknown.blockers.map((line:{line:number})=>line.line),[1,2,3]);
    assert.deepEqual(question.candidate.steps[0],{kind:'assaUseItem',text:'福尔德村'});
  } finally {rmSync(root,{recursive:true,force:true});}
});

test('batch admits only the established solar accessory description', () => {
 const root=mkdtempSync(join(tmpdir(),'assa-solar-batch-'));
 try {
  const input=join(root,'input'),out=join(root,'out');mkdirSync(input);
  writeFileSync(join(input,'a.txt'),'useitem ?不遇到敌人\nuseitem 不遇到敌人\nend\n');
  writeFileSync(join(input,'b.txt'),'useitem ?遇到敌人\nuseitem 不遇到\nuseitem 不遇到敌人,1\nend\n');
  execFileSync(process.execPath,[cli,'--assa',input,'--out',out]);
  const [valid,invalid]=JSON.parse(readFileSync(join(out,'report.json'),'utf8')).files;
  assert.equal(valid.status,'candidate');assert.deepEqual(valid.candidate.steps.slice(0,2),[{kind:'assaUseItem',text:'不遇到敌人'},{kind:'assaUseItem',text:'不遇到敌人',exact:true}]);
  assert.equal(invalid.status,'blocked');assert.deepEqual(invalid.blockers.map((line:{line:number})=>line.line),[1,2,3]);
 } finally {rmSync(root,{recursive:true,force:true});}
});

test('batch recognizes an archive walkpos with the missing separator', () => {
  const root = mkdtempSync(join(tmpdir(), 'quest-batch-walkpos-'));
  try {
    const assa = join(root, 'assa'), out = join(root, 'out'); mkdirSync(assa);
    writeFileSync(join(assa, 'route.txt'), "walkpos17,16\nend\n");
    execFileSync(process.execPath, [cli, '--assa', assa, '--out', out]);
    const [entry] = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).files;
    assert.equal(entry.status, 'candidate');
    assert.deepEqual(entry.candidate.steps[0], {kind:'walk',x:17,y:16,timeout:5000});
    assert.deepEqual(entry.candidate.lines, [1,2]);
  } finally { rmSync(root, {recursive:true, force:true}); }
});

test('ASSA numeric and button instructions accept trailing fullwidth spaces without changing actions', () => {
  const root = mkdtempSync(join(tmpdir(), 'quest-batch-fullwidth-space-'));
  try {
    const assa = join(root, 'assa'), out = join(root, 'out'); mkdirSync(assa);
    const original = 'walkpos 220,251　　　　　　　　　\nW 0,0,东北　\nend\n';
    writeFileSync(join(assa, 'a.txt'), original);
    writeFileSync(join(assa, 'b.txt'), 'walkpos 220,251　extra\nW 0,0,*C　\nbutton *确定　\n');
    writeFileSync(join(assa, 'c.txt'), 'say 我IQ200　　\n');
    writeFileSync(join(assa, 'd.txt'), 'button 确定　　\n');
    execFileSync(process.execPath, [cli, '--assa', assa, '--out', out]);
    const [valid, malformed, text, button] = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).files;
    assert.equal(valid.status, 'candidate');
    assert.deepEqual(valid.candidate.steps, [
      {kind:'walk', x:220, y:251, timeout:5000}, {kind:'assaTurn', direction:5},
      {kind:'end'},
    ]);
    assert.deepEqual(valid.candidate.lines, [1,2,3]);
    assert.equal(valid.lines[0].source, original.split('\n')[0]);
    assert.deepEqual(malformed.blockers.map((line: {command:string}) => line.command), ['walkpos','w','button']);
    assert.equal(text.status, 'blocked');
    assert.equal(text.blockers[0].source, 'say 我IQ200　　');
    assert.equal(button.lines[0].status, 'supported');
    assert.equal(button.lines[0].source, 'button 确定　　');
  } finally { rmSync(root, {recursive:true, force:true}); }
});
