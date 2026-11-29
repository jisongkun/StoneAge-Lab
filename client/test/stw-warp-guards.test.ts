import test from 'node:test';
import assert from 'node:assert/strict';
import { scanStwScript } from '../tools/stw-script.ts';

const cases = [
  {floor:100, point:'278 326', direction:'北', click:'232 310', destination:11201, npc:[278,325], text:'你进入这个洞窟'},
  {floor:200, point:'73 697', direction:'北', click:'235 310', destination:21201, npc:[73,696], text:'看来你进入这个洞窟'},
  {floor:30502, point:'44 41', direction:'东', click:'235 310', destination:30001, npc:[45,41], text:'你进入这个洞窟'},
  {floor:704, point:'309 93', direction:'东', click:'235 311', destination:7402, npc:[310,93], text:'这里已变成很危险的地方，不过以你的能力，应该可以应付吧。'},
  {floor:100, point:'411 339', direction:'东', click:'237 311', destination:10601, npc:[412,339], text:'你是不是也想来这大捞一笔啊？'},
  {floor:100, point:'411 339', direction:'东', click:'234 314', destination:10601, npc:[412,339], text:'你是不是也想来这大捞一笔啊？'},
] as const;

function source(c: typeof cases[number]) {
  return [`地图 ${c.floor}`, `坐标 ${c.point}`, '延迟 1000', `人物方向 ${c.direction}`, '对话 让开', '延迟 500', `左按 ${c.click}`, '延迟 500', `地图 ${c.destination}`, '结束'];
}

test('fixed guards bind their native success window and preserve click source line and delays', () => {
  for (const c of cases) {
    const result = scanStwScript(source(c).join('\n'));
    assert.ok(result.candidate, JSON.stringify(result));
    assert.deepEqual(result.candidate.steps.map(s => s.kind), ['waitmap','walk','delay','assaTurn','dir','delay','waitdlg','button','delay','waitmap','end']);
    assert.deepEqual(result.candidate.steps[4], {kind:'dir', x:c.npc[0], y:c.npc[1]});
    assert.deepEqual(result.candidate.steps[6], {kind:'waitdlg', match:c.text, timeout:5000});
    assert.deepEqual(result.candidate.steps[7], {kind:'button', choice:'YES'});
    assert.deepEqual(result.candidate.lines, [1,2,3,4,5,6,7,7,8,9,10]);
  }
});

test('guard mapping rejects unrelated contexts and branch consumers', () => {
  const lines = source(cases[0]);
  for (const [index, replacement] of [[0,'地图 200'],[1,'坐标 278 327'],[3,'人物方向 南'],[4,'对话 你好'],[6,'左按 233 310'],[8,'地图 21201'],[5,'标记 分支'],[7,'跳转 终点'],[9,'错误跳转 终点']] as const) {
    const modified = [...lines]; modified[index] = replacement;
    const result = scanStwScript(modified.join('\n'));
    assert.equal(result.candidate, undefined, `${index} ${replacement}`);
    assert.equal(result.lines[6].status, 'blocked', `${index} ${replacement}`);
  }
});
