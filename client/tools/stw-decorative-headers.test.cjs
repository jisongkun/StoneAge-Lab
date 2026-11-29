const test = require('node:test');
const assert = require('node:assert/strict');
const {scanStwScript} = require('./stw-script.ts');
const {planStwProbes} = require('./stw-native-cases.cjs');

test('native component dividers preserve source lines without creating actions', () => {
  // 莉儿糖果无限循环版(萨村记录点).sec, lines 447–449.
  const source = ['================================', '============扔皮组件============',
    '================================', '地图 1000', '坐标 1 2', '结束'].join('\n');
  const result = scanStwScript(source);
  assert.deepEqual(result.lines.slice(0, 3).map(({line,source,status}) => ({line,source,status})),
    source.split('\n').slice(0,3).map((source,index) => ({line:index+1,source,status:'ignored'})));
  assert.deepEqual(result.candidate.lines, [4,5,6]);
  const [probe] = planStwProbes({files:[{group:'stw',status:'candidate',path:'route.sec',sha256:'a'.repeat(64),candidate:result.candidate}]});
  assert.equal(probe.reason, undefined);
  assert.deepEqual(probe.visitedLines, [4,5,6]);
  assert.deepEqual(probe.start, {floor:1000,x:1,y:2});
});

test('pure repeated dividers are ignored but commands or malformed headings remain blocked', () => {
  for (const divider of ['--------------------', '///////////////////////////////////////////', '++++++++++++++++++++++']) {
    assert.equal(scanStwScript(`${divider}\n结束`).lines[0].status, 'ignored', divider);
  }
  for (const unknown of ['-----坐标 1 2-----', '=====结束=====', '=====扔皮组件', '-----组件----- 延迟 1000', '/////坐标 1 2', '====扔皮组件====', '=====扔皮组件=====\u0000']) {
    assert.equal(scanStwScript(`${unknown}\n结束`).lines[0].status, 'blocked', JSON.stringify(unknown));
  }
});

test('dividers do not break a verified start-position check', () => {
  const result = scanStwScript('==========\n开始位置 1000:92,99|起点必须在"萨姆吉尔村"中,地图:1000:东:92,南:99的地点\n结束');
  assert.equal(result.lines[0].status, 'ignored');
  assert.equal(result.candidate.steps[0].kind, 'stwStart');
  assert.deepEqual(result.candidate.lines, [2,3]);
});
