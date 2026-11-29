import assert from 'node:assert/strict';
import test from 'node:test';
import { scanStwScript } from '../tools/stw-script.ts';
import { parseQuestProgram } from '../src/quest-script.ts';

test('STW escape settings compile in order with original physical lines', () => {
  const program = scanStwScript('地图 1000\n设定 自动逃跑\n设定 快速战斗|自动逃跑\n取消 自动逃跑|快速战斗\n坐标 1 2\n结束').candidate;
  assert.deepEqual(program?.steps, [
    {kind:'waitmap',floor:1000,timeout:180000},
    {kind:'stwAutoEscape',enabled:true},
    {kind:'assaQuickBattle',enabled:true}, {kind:'stwAutoEscape',enabled:true},
    {kind:'stwAutoEscape',enabled:false}, {kind:'assaQuickBattle',enabled:false},
    {kind:'walk',x:1,y:2,timeout:180000}, {kind:'end'},
  ]);
  assert.deepEqual(program?.lines, [1,2,3,3,4,4,5,6]);
});

test('escape setting rejects unrecognized or malformed options without partial compilation', () => {
  for (const line of ['设定 自动逃跑|快速走路', '设定 自动逃跑|自动逃跑', '设定 自动逃跑 1', '取消 自动逃跑|', '自动逃跑 1']) {
    assert.equal(scanStwScript(`${line}\n结束`).candidate, undefined, line);
  }
  for (const line of ['stwescape 2', 'stwescape 1 extra', 'stwescape -1']) assert.throws(() => parseQuestProgram(line));
});

test('long linear routes permit escape settings but keep other side effects bounded', () => {
  const route = ['地图 1000', '设定 自动逃跑', ...Array(128).fill('坐标 1 2'), '取消 自动逃跑', '结束'].join('\n');
  const candidate = scanStwScript(route).candidate;
  assert.equal(candidate?.steps.length, 132);
  assert.equal(candidate?.steps[1].kind, 'stwAutoEscape');
  assert.ok(scanStwScript(['设定 自动逃跑', '地图 1000', ...Array(128).fill('坐标 1 2'), '结束'].join('\n')).candidate);
  assert.throws(() => parseQuestProgram(['waitmap(1000)', 'stwescape 1', ...Array(128).fill('findpath(1,2)'), 'pause', 'end'].join('\n'), {archiveTravel:true}), /连续交通路线/);
});

test('program errors after a combined setting report the original source line', () => {
  const scan = scanStwScript(['设定 自动逃跑|快速战斗', '地图 1000', ...Array(1022).fill('坐标 1 2'), '结束'].join('\n'));
  assert.match(scan.reason ?? '', /第 1024 行.*1024 步/);
});
