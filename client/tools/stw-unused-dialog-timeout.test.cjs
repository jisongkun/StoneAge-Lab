const test = require('node:test');
const assert = require('node:assert/strict');
const {scanStwScript} = require('./stw-script.ts');

const route = `地图 3000
设定等待 地图,3000|对话框,3000
坐标 87 99
对话 到达目的地
结束`;

test('combined map and unused dialog timeout retains the map setting', () => {
  const result = scanStwScript(route);
  assert.ok(result.candidate, JSON.stringify(result.lines.filter(line => line.status === 'blocked')));
  assert.deepEqual(result.candidate.steps.find(step => step.kind === 'stwMapWait'), {kind:'stwMapWait',milliseconds:3000});
});

test('combined setting remains blocked if any path can consume the dialog timeout', () => {
  for (const extra of ['对话框 欢迎', '点击按钮 确定', '左按 237 310', '调用 子程序\n标记 子程序\n返回', '未知动作', '设定等待 听见,3000']) {
    const result = scanStwScript(route.replace('结束', `${extra}\n结束`));
    assert.equal(result.lines.find(line => line.command === '设定等待').status, 'blocked', extra);
  }
});

test('combined setting rejects malformed and duplicate fields', () => {
  for (const setting of ['设定等待 地图,3000|对话框,3000|地图,4000', '设定等待 地图,3000|对话框,abc']) {
    const result = scanStwScript(route.replace('设定等待 地图,3000|对话框,3000', setting));
    assert.equal(result.candidate, undefined, setting);
  }
});
