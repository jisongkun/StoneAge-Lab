const test = require('node:test');
const assert = require('node:assert/strict');
const {scanStwScript} = require('./stw-script.ts');

const examples = [
  ['地图 31705\n坐标 25 9\n延迟 500\n对话 芝麻番茄西瓜~~~~~开\n延迟 500\n对话框 你得到了\n延迟 500\n左按 259 316\n地图 31706\n结束', 31705, 25, 8, '你得到了我们的秘宝'],
  ['地图 40\n坐标 2 8\n人物方向 西\n对话 我要过去 9\n延迟 300\n对话框\n延迟 300\n左按 237 310\n延迟 300\n地图 31401\n结束', 40, 1, 8, '这里是通往萨伊那斯岛的海底通路。'],
  ['地图 40\n坐标 1 9\n人物方向 北\n对话 芝麻番茄西瓜~~~~~开\n对话框 这里是通\n左按 237 316\n地图 31401\n结束', 40, 1, 8, '这里是通往萨伊那斯岛的海底通路。'],
  ['地图 30606\n坐标 28 9\n人物方向 东\n对话 我要进去 6\n对话框\n左按 237 311\n地图 30601\n结束', 30606, 29, 9, '呱呱呱呱呱？'],
];

test('fixed map guards compile to a fresh targeted NPC dialog and affirmative reply', () => {
  for (const [source, floor, x, y, text] of examples) {
    const result = scanStwScript(source);
    assert.ok(result.candidate, JSON.stringify(result.lines.filter(l => l.status === 'blocked')));
    const steps = result.candidate.steps;
    const dir = steps.findIndex(s => s.kind === 'dir');
    assert.deepEqual(steps[dir], {kind:'dir',x,y});
    assert.deepEqual(steps[dir-1], {kind:'waitmap',floor,timeout:5000});
    const wait = steps.find(s => s.kind === 'waitdlg');
    assert.equal(wait.match, text);
    assert.ok(steps.some(s => s.kind === 'button' && s.choice === 'YES'));
  }
});

test('native 卡坦 well entrance keeps the matching guard and destination', () => {
  // 抓贝洛宝利（萨村）.sec lines 123 and 134–140.
  const source = '地图 1400\n坐标 99 97\n延迟 1000\n对话 让开\n延迟 1000\n左按 237 310\n延迟 1000\n地图 10402\n结束';
  const candidate = scanStwScript(source).candidate;
  assert.ok(candidate);
  assert.ok(candidate.steps.some(s => s.kind === 'dir' && s.x === 100 && s.y === 97));
  assert.ok(candidate.steps.some(s => s.kind === 'waitdlg' && s.match === '这里是迷幻洞窟'));
  assert.ok(candidate.steps.some(s => s.kind === 'button' && s.choice === 'YES'));
  assert.ok(candidate.steps.some(s => s.kind === 'waitmap' && s.floor === 10402));
  assert.ok(scanStwScript(source.replace('对话 让开', '人物方向 东\n对话 让开')).candidate);
  for (const changed of [source.replace('地图 1400','地图 1401'), source.replace('坐标 99 97','坐标 98 97'),
    source.replace('对话 让开', '人物方向 北\n对话 让开'),
    source.replace('对话 让开','对话 你好'), source.replace('左按 237 310','左按 238 310'),
    source.replace('地图 10402','地图 10403'), source.replace('地图 10402','地图 10402\n错误跳转 目标\n标记 目标')]) {
    assert.equal(scanStwScript(changed).candidate, undefined, changed);
  }
});

test('guard dialogs remain blocked when the map, trigger, dialog or answer differs', () => {
  const source = examples[0][0];
  for (const changed of [
    source.replace('地图 31705','地图 31704'),
    source.replace('坐标 25 9','坐标 26 9'),
    source.replace('芝麻番茄西瓜~~~~~开','你好'),
    source.replace('对话框 你得到了','对话框 其他'),
    source.replace('左按 259 316','左按 260 316'),
    source.replace('地图 31706','地图 31707'),
    source.replace('地图 31706','地图 31706\n错误跳转 目标\n标记 目标'),
  ]) assert.equal(scanStwScript(changed).candidate, undefined, changed);
});

test('undersea dialog variant requires its exact position, trigger, and unconsumed result', () => {
  const source = examples[2][0];
  for (const changed of [
    source.replace('地图 40', '地图 41'),
    source.replace('坐标 1 9', '坐标 2 9'),
    source.replace('人物方向 北', '人物方向 东'),
    source.replace('对话框 这里是通', '对话框 其他'),
    source.replace('左按 237 316', '左按 238 316'),
    source.replace('地图 31401', '地图 31402'),
    source.replace('地图 31401', '地图 31401\n错误跳转 目标\n标记 目标'),
  ]) assert.equal(scanStwScript(changed).candidate, undefined, changed);
});

test('an unknown floor at a labeled approach remains blocked before any walk', () => {
  const source = examples[1][0].replace('地图 40\n', '地图 40\n标记 门口\n');
  assert.equal(scanStwScript(source).candidate, undefined);
});

test('verified warp branch establishes the guard floor before the approach walks', () => {
  const source = '地图 31301\n标记 重试\n切换地图 10 103\n地图 40\n错误跳转 重试\n坐标 11 3\n坐标 8 5\n' +
    examples[1][0].split('\n').slice(1).join('\n');
  const warps = new Map([['31301,10,103',{floor:40,x:12,y:1}]]);
  const result = scanStwScript(source, warps);
  assert.ok(result.candidate, JSON.stringify(result.lines.filter(l => l.status === 'blocked')));
  const steps = result.candidate.steps;
  const firstWalk = steps.findIndex(s => s.kind === 'walk');
  assert.equal(steps[firstWalk-1].kind, 'stwWarpBranch');
  assert.equal(steps[firstWalk-1].destination, 40);
});

test('the original paid undersea dialog has an opt-in browser case', () => {
  const {parseArgs} = require('./quest-e2e.cjs');
  assert.deepEqual(parseArgs(['--cases','stw-guard-hotel-dialog']).cases, ['stw-guard-hotel-dialog']);
});
