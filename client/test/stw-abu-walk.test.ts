import assert from 'node:assert/strict';
import test from 'node:test';
import {scanStwScript} from '../tools/stw-script.ts';

test('Ab cave archive crossings use ordinary walking and retain the original map change', () => {
  const variants = [
    {
      source: ['地图 10004', '；啊布洞3楼到啊布洞4楼', '坐标 26 27', '坐标 25 28', '延迟 500', '二步 24 29 西南', '延迟 300', '坐标 23 33', '切换地图 24 33', '地图 10005', '坐标 45 25', '结束'],
      kinds: ['waitmap','walk','walk','delay','walk','delay','walk','walk','waitmap','walk','end'],
      lines: [1,3,4,5,6,7,8,9,10,11,12],
      crossing: {kind:'walk', x:24, y:29, timeout:180000},
    },
    {
      source: ['地图 10004', '坐标 25 28', '二步 25 28 西南', '坐标 21 31', '坐标 22 33', '切换地图 24 33', '地图 10005', '坐标 44 26', '结束'],
      kinds: ['waitmap','walk','walk','walk','walk','walk','waitmap','walk','end'],
      lines: [1,2,3,4,5,6,7,8,9],
      crossing: {kind:'walk', x:25, y:28, timeout:180000},
    },
  ] as const;
  for (const c of variants) {
    const result = scanStwScript(c.source.join('\n'));
    assert.ok(result.candidate,JSON.stringify(result.lines.filter(line=>line.status==='blocked')));
    assert.deepEqual(result.candidate.steps.map(step=>step.kind),c.kinds);
    assert.deepEqual(result.candidate.lines,c.lines);
    const index=result.candidate.lines.indexOf(c.source.findIndex(line=>line.startsWith('二步'))+1);
    assert.deepEqual(result.candidate.steps[index],c.crossing);
    const mapIndex=result.candidate.steps.findIndex(step=>step.kind==='waitmap' && step.floor===10005);
    assert.ok(mapIndex>0);
    assert.deepEqual(result.candidate.steps[mapIndex-1],{kind:'walk',x:24,y:33,timeout:180000});
  }
});

test('Ab cave crossing rejects modified anchors and control flow between route steps', () => {
  const source=['地图 10004','坐标 26 27','坐标 25 28','延迟 500','二步 24 29 西南','延迟 300','坐标 23 33','切换地图 24 33','地图 10005','结束'];
  for (const [index,replacement] of [[0,'地图 10003'],[2,'坐标 25 27'],[4,'二步 24 29 西'],[4,'二步 24 30 西南'],[6,'坐标 22 33'],[7,'切换地图 24 32'],[8,'地图 10006'],[5,'标记 中途']] as const) {
    const altered=[...source]; altered[index]=replacement;
    const result=scanStwScript(altered.join('\n'));
    assert.equal(result.candidate,undefined,`${index}: ${replacement}`);
    assert.equal(result.lines[4].status,'blocked',`${index}: ${replacement}`);
  }
  for (const sourceText of ['二步 24 29 西南', '地图 10004\n坐标 25 28\n二步 24 29 西南\n坐标 23 33\n结束']) {
    assert.equal(scanStwScript(sourceText).candidate,undefined,sourceText);
  }
  const conditional=[...source];
  conditional.splice(9,1,'错误跳转 目标','标记 目标','结束');
  const result=scanStwScript(conditional.join('\n'));
  assert.equal(result.candidate,undefined);
  assert.equal(result.lines[4].status,'blocked');
});
