const test = require('node:test');
const assert = require('node:assert/strict');
const {scanStwScript} = require('./stw-script.ts');

const source = [
  '地图 2000', '坐标 49 48', '人物方向 北', '清屏',
  '对话 解决剩余灵石中，请稍侯', '延迟 200',
  '对话框 哇', '延迟 200', '左按 238 310', '延迟 200',
  '对话框 好啦', '延迟 200', '左按 311 309', '结束',
].join('\n');

test('grandmother gem exchange uses the actual NPC and both verified windows', () => {
  for (const script of [source, source.replace('左按 238 310', '点击按钮 确定').replace('左按 311 309', '点击按钮 OK')]) {
    const result = scanStwScript(script);
    assert.ok(result.candidate, JSON.stringify(result.lines.filter(l => l.status === 'blocked')));
    const actions = result.candidate.steps.filter(s => ['waitmap','walk','dir','waitdlg','button'].includes(s.kind));
    assert.deepEqual(actions.map(s => [s.kind, s.floor ?? s.match ?? s.choice ?? [s.x,s.y]]), [
      ['waitmap',2000], ['waitmap',2000], ['walk',[49,48]], ['dir',[49,47]],
      ['waitdlg','你带来了很漂亮的宝石'], ['button','YES'],
      ['waitdlg','灵石镶上去了'], ['button','OK'],
    ]);
  }
});

test('gem exchange refuses ambiguous text, positions, answers and flag consumers', () => {
  for (const changed of [
    source.replace('地图 2000','地图 2001'),
    source.replace('坐标 49 48','坐标 49 49'),
    source.replace('人物方向 北','人物方向 东'),
    source.replace('对话框 哇','对话框 哇,1'),
    source.replace('对话框 哇','对话框 好啦'),
    source.replace('对话框 哇','对话框 哇\n错误跳转 失败').replace('结束','结束\n标记 失败\n结束'),
    source.replace('左按 238 310','左按 239 310'),
    source.replace('左按 311 309','左按 312 309'),
    source.replace('对话框 好啦','对话框 好啦\n错误跳转 失败').replace('结束','结束\n标记 失败\n结束'),
  ]) assert.equal(scanStwScript(changed).candidate, undefined, changed);
});
