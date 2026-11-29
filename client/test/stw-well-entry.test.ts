import test from 'node:test';
import assert from 'node:assert/strict';
import { scanStwScript } from '../tools/stw-script.ts';

// 2级血材料（卡坦）.sec lines 1, 14–24; native NPC is configured at
// 1400 (100,97), gamedata/npc/genout/1400npc_m.create:164–170 and
// gamedata/npc/genout/wpm_1400_100_97:1–4.
const source = ['地图 1400', '坐标 99 97', '延迟 1000', '人物方向 东', '对话 让开',
  '延迟 500', '左按 237 313', '延迟 500', '人物方向 西南',
  '对话 感谢使用广4丫丫为你制作的脚本 2', '结束'];

test('the historical Katan well click keeps speech and enters the verified NPC gate', () => {
  const result = scanStwScript(source.join('\n'));
  assert.ok(result.candidate, JSON.stringify(result.lines.filter(line => line.status === 'blocked')));
  const steps = result.candidate.steps;
  assert.deepEqual(steps.slice(4, 12), [
    {kind:'say', text:'让开'}, {kind:'delay', milliseconds:500},
    {kind:'waitmap', floor:1400, timeout:5000}, {kind:'assaTurn', direction:6, x:99, y:97},
    {kind:'dir', x:100, y:97}, {kind:'waitdlg', match:'这里是迷幻洞窟', timeout:5000},
    {kind:'button', choice:'YES'}, {kind:'waitmap', floor:10402, timeout:5000},
  ]);
  assert.deepEqual(result.candidate.lines.slice(6,12), [7,7,7,7,7,7]);
});

test('the well mapping refuses unrelated positions, clicks, speech, and branch consumers', () => {
  for (const [index, replacement] of [[0,'地图 1401'],[1,'坐标 99 98'],[3,'人物方向 北'],
    [4,'对话 你好'],[6,'左按 238 313'],[5,'标记 other'],[7,'错误跳转 other']] as const) {
    const modified=[...source]; modified[index]=replacement;
    const result=scanStwScript(modified.join('\n'));
    assert.equal(result.candidate, undefined, replacement);
    assert.equal(result.lines[6].status, 'blocked', replacement);
  }
});

test('the complete original approach retains its notices, setting, and waypoints', () => {
  const approach = ['地图 1400', '对话 欢迎使用广4丫丫为你制作的脚本 2',
    '对话 石器就是我的家，大家都要爱护她 6', '设定 自动逃跑',
    '坐标 72 100', '坐标 74 97', '坐标 77 94', '坐标 82 91', '坐标 88 90',
    '坐标 92 87', '坐标 97 87', '坐标 102 89', '坐标 100 94', ...source.slice(1)];
  const result = scanStwScript(approach.join('\n'));
  assert.ok(result.candidate, JSON.stringify(result.lines.filter(line => line.status === 'blocked')));
  assert.deepEqual(result.candidate.steps.slice(1,4), [
    {kind:'say',text:'欢迎使用广4丫丫为你制作的脚本',color:2},
    {kind:'say',text:'石器就是我的家，大家都要爱护她',color:6},
    {kind:'stwAutoEscape',enabled:true},
  ]);
  const branched = [...approach]; branched[3] = '标记 other';
  assert.equal(scanStwScript(branched.join('\n')).candidate, undefined);
});
