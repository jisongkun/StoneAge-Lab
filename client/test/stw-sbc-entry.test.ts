import test from 'node:test';
import assert from 'node:assert/strict';
import { scanStwScript } from '../tools/stw-script.ts';

const source = ['地图 10918', '坐标 9 22', '延迟 1000', '坐标 9 23', '人物方向 东',
  '对话 我要进去教训一下他', '对话框', '左按 237 312', '地图 10919', '坐标 15 10', '结束'];

test('SBC free entry preserves the original speech and binds the native clerk window', () => {
  const result = scanStwScript(source.join('\n'));
  assert.ok(result.candidate, JSON.stringify(result.lines.filter(line => line.status === 'blocked')));
  const steps = result.candidate.steps;
  assert.deepEqual(steps.slice(5, 11), [
    {kind:'waitmap', floor:10918, timeout:5000},
    {kind:'say', text:'我要进去教训一下他'},
    {kind:'dir', x:10, y:23},
    {kind:'waitdlg', match:'欢迎来到萨伊那斯饲育员委员会。', timeout:5000},
    {kind:'button', choice:'YES'},
    {kind:'waitmap', floor:10919, timeout:180000},
  ]);
  assert.deepEqual(result.candidate.lines.slice(5, 11), [6,6,6,8,8,9]);
});

test('SBC entry rejects altered source operands and intervening control flow', () => {
  for (const [index, replacement] of [[0,'地图 10917'],[3,'坐标 9 24'],[4,'人物方向 北'],
    [5,'对话 你好'],[6,'对话框 拒绝'],[7,'左按 238 312'],[8,'地图 10920'],[2,'标记 分支'],[9,'错误跳转 终点']] as const) {
    const variant = [...source]; variant[index] = replacement;
    assert.equal(scanStwScript(variant.join('\n')).lines[7].status, 'blocked', replacement);
  }
});
