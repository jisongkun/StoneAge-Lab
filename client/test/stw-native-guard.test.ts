import test from 'node:test';
import assert from 'node:assert/strict';
import { scanStwScript } from '../tools/stw-script.ts';

const sides = [
  {floor:100, x:472, y:298, direction:'北', target:'472 291'},
  {floor:100, x:472, y:296, direction:'南', target:'470 303'},
  {floor:200, x:479, y:508, direction:'北', target:'479 502'},
  {floor:200, x:479, y:506, direction:'南', target:'481 513'},
] as const;

test('two-step guards require a proven crossing and retain delays and walking', () => {
  for (const c of sides) {
    const text = `地图 ${c.floor}\n坐标 ${c.x} ${c.y}\n延迟 500\n二步 ${c.x} ${c.y} ${c.direction}\n延迟 300\n坐标 ${c.target}\n结束`;
    const r = scanStwScript(text);
    assert.ok(r.candidate, JSON.stringify(r));
    assert.deepEqual(r.candidate.steps.map(s => s.kind), ['waitmap','walk','delay','stwGuard','delay','walk','end']);
    assert.deepEqual(r.candidate.steps[3], {kind:'stwGuard',floor:c.floor,x:c.x,y:c.y});
    assert.deepEqual(r.candidate.lines, [1,2,3,4,5,6,7]);
  }
});

test('guard recognition crosses plain clear-screen while preserving the action and original lines', () => {
  for (const c of sides) {
    const source = [`地图 ${c.floor}`, '清屏', `坐标 ${c.x} ${c.y}`,
      `二步 ${c.x} ${c.y} ${c.direction}`, `坐标 ${c.target}`, '结束'];
    const {candidate} = scanStwScript(source.join('\n'));
    assert.ok(candidate, source.join('\n'));
    assert.deepEqual(candidate.steps.map(step => step.kind), ['waitmap', 'stwClearChat', 'walk', 'stwGuard', 'walk', 'end']);
    assert.deepEqual(candidate.lines, [1, 2, 3, 4, 5, 6]);
    for (const barrier of ['清屏 1', '标记 入口', '对话 让开']) {
      const changed = source.with(1, barrier);
      assert.equal(scanStwScript(changed.join('\n')).lines[3].status, 'blocked', barrier);
    }
  }
});

test('isolated legacy solar prompt and bounded walk-through setting become a guard interaction', () => {
  for (const c of sides) {
    const text = [`地图 ${c.floor}`,`坐标 ${c.x} ${c.y}`,'道具有 104-105,太阳神','正确跳转 移过','对话 你没有戴太阳首饰，请打完NPC再继续脚本','暂停','标记 移过','设定 穿墙走路',`坐标 ${c.target}`,'取消 穿墙走路','结束'].join('\n');
    const r = scanStwScript(text);
    assert.ok(r.candidate, JSON.stringify(r));
    assert.deepEqual(r.candidate.steps.map(s => s.kind), ['waitmap','walk','stwGuard','walk','end']);
    assert.deepEqual(r.candidate.lines, [1,2,8,9,11]);
  }
});

test('isolated legacy solar prompt followed by a two-step guard uses the original action line', () => {
  const r = scanStwScript('地图 200\n坐标 479 506\n道具有 104-105,太阳神\n正确跳转 移过\n对话 你没有戴太阳首饰，请打完NPC再继续脚本\n暂停\n标记 移过\n二步 479 506 南\n延迟 100\n坐标 482 514\n结束');
  assert.ok(r.candidate, JSON.stringify(r));
  assert.deepEqual(r.candidate.steps.map(s => s.kind), ['waitmap','walk','stwGuard','delay','walk','end']);
  assert.deepEqual(r.candidate.lines, [1,2,8,9,10,11]);
});

test('guard conversion rejects wrong floor, approach, direction, destination and externally reachable labels', () => {
  const c=sides[0];
  const two=[`地图 ${c.floor}`,`坐标 ${c.x} ${c.y}`,'延迟 500',`二步 ${c.x} ${c.y} ${c.direction}`,'延迟 300',`坐标 ${c.target}`,'结束'];
  for (const [i, value] of [[0,'地图 200'],[1,'坐标 472 299'],[3,'二步 472 298 南'],[5,'坐标 472 300'],[4,'标记 其他']] as const) {
    const a=[...two];a[i]=value;assert.equal(scanStwScript(a.join('\n')).lines[3].status,'blocked',`${i} ${value}`);
  }
  const toggle=['地图 100','坐标 472 298','道具有 104-105,太阳神','正确跳转 移过','对话 你没有戴太阳首饰，请打完NPC再继续脚本','暂停','标记 移过','设定 穿墙走路','坐标 472 291','取消 穿墙走路','结束'];
  for(const a of [[...toggle,'跳转 移过'],[...toggle,'标记 移过'],toggle.filter(line=>line!=='取消 穿墙走路'),toggle.map(line=>line==='坐标 472 291'?'坐标 472 300':line)]) {
    const r=scanStwScript(a.join('\n'));assert.equal(r.lines[7].status,'blocked',a.join('|'));
  }
});

test('a lost newline after a guard preserves the delay and walk on the original line', () => {
  const source = '地图 100\n坐标 472 298\n延迟 500\n二步 472 298 北\n延迟 300坐标 472 289\n坐标 476 285\n结束';
  const r = scanStwScript(source);
  assert.ok(r.candidate, JSON.stringify(r.lines));
  assert.deepEqual(r.candidate.steps.map(s => s.kind), ['waitmap','walk','delay','stwGuard','delay','walk','walk','end']);
  assert.deepEqual(r.candidate.lines, [1,2,3,4,5,5,6,7]);
  assert.deepEqual(r.candidate.steps.slice(4,6), scanStwScript('延迟 300\n坐标 472 289\n结束').candidate?.steps.slice(0,2));
});

test('lost-newline recovery does not admit unverified guards or ambiguous input', () => {
  for (const joined of ['延迟 300坐标 472 300', '延迟 300坐标 472', '延迟 300坐标 472 289 extra', '延迟 300坐标 472 289坐标 1 2']) {
    const r = scanStwScript(`地图 100\n坐标 472 298\n二步 472 298 北\n${joined}\n坐标 476 285\n结束`);
    assert.equal(r.candidate, undefined, joined);
  }
  for (const source of [
    '地图 100\n坐标 472 298\n延迟 300坐标 472 289\n坐标 476 285\n结束',
    '地图 100\n坐标 472 298\n二步 472 298 北\n延迟 300坐标 472 289\n错误跳转 other\n标记 other\n结束',
  ]) assert.equal(scanStwScript(source).candidate, undefined, source);
});
