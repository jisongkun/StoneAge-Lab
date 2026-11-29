import test from 'node:test';
import assert from 'node:assert/strict';
import { scanStwScript } from '../tools/stw-script.ts';

// 捉土羊(风城).sec, lines 94–102; two archived copies share this sequence.
const original = [
  '地图 704', '坐标 309 93', '人物方向 东', '对话 没100级进不去的哦',
  '对话框 ,1', '延迟 500', '点击按钮 确定', '地图 7402', '坐标 19 92', '结束',
].join('\n');

test('wind gate named confirmation uses the verified guard and preserves delay and destination', () => {
  const { candidate, lines } = scanStwScript(original);
  assert.ok(candidate, JSON.stringify(lines.filter(l => l.status === 'blocked')));
  assert.deepEqual(candidate.steps.map(s => s.kind), ['waitmap','walk','assaTurn','waitmap','dir','delay','waitdlg','button','waitmap','walk','end']);
  assert.deepEqual(candidate.steps.slice(3,5), [{kind:'waitmap',floor:704,timeout:5000},{kind:'dir',x:310,y:93}]);
  assert.deepEqual(candidate.steps.slice(6,9), [
    {kind:'waitdlg',match:'这里已变成很危险的地方，不过以你的能力，应该可以应付吧。',timeout:5000},
    {kind:'button',choice:'YES'}, {kind:'waitmap',floor:7402,timeout:180000},
  ]);
  assert.deepEqual(candidate.lines, [1,2,3,4,4,6,7,7,8,9,10]);
});

test('wind gate conversion refuses changed context and observed result branches', () => {
  for (const changed of [
    original.replace('地图 704', '地图 705'), original.replace('坐标 309 93','坐标 308 93'),
    original.replace('人物方向 东','人物方向 西'), original.replace('对话 没100级进不去的哦','对话 其他'),
    original.replace('对话框 ,1','对话框 其他'), original.replace('点击按钮 确定','点击按钮 OK'),
    original.replace('地图 7402','地图 7403'),
    original.replace('点击按钮 确定','错误跳转 重试\n点击按钮 确定\n标记 重试'),
    original.replace('地图 7402','地图 7402\n错误跳转 重试\n标记 重试'),
  ]) assert.equal(scanStwScript(changed).candidate, undefined, changed);
});
