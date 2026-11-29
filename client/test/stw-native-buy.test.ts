import test from 'node:test';
import assert from 'node:assert/strict';
import { scanStwScript } from '../tools/stw-script.ts';

const source = [
  '地图 5000', '道具有 ?,福尔德村', '正确跳转 有毛', '地图 5001', '坐标 17 15', '坐标 23 15', '坐标 25 15', '坐标 25 13',
  '人物方向 北', '购买道具 1,1', '坐标 25 15', '坐标 17 15', '地图 5000', '标记 有毛', '结束',
];

test('verified one-feather purchase keeps the source row and earlier inventory branch', () => {
  const result=scanStwScript(source.join('\n'));
  assert.ok(result.candidate,JSON.stringify(result));
  const i=result.candidate.steps.findIndex(s=>s.kind==='stwBuy');
  assert.ok(i>=0);assert.deepEqual(result.candidate.steps[i],{kind:'stwBuy',floor:5001,x:25,y:13,index:1,quantity:1});
  assert.equal(result.candidate.lines[i],10);
  assert.ok(result.candidate.steps.some(s=>s.kind==='stwItem'));
  assert.deepEqual(result.candidate.steps[i+1],{kind:'walk',x:25,y:15,timeout:180000});
});

test('purchase rejects changed location, direction, operands, exit, branches, or another purchase', () => {
  for(const [index,value] of [[3,'地图 5002'],[7,'坐标 25 14'],[8,'人物方向 东'],[9,'购买道具 1,2'],[10,'坐标 24 15'],[8,'标记 分支'],[10,'错误跳转 有毛']] as const){
    const changed=[...source];changed[index]=value;
    assert.equal(scanStwScript(changed.join('\n')).lines[9].status,'blocked',value);
  }
  for(const extra of ['购买道具 1,1','购买 1,1','购买道具 羽毛']) {
    assert.equal(scanStwScript([...source,extra].join('\n')).lines[9].status,'blocked',extra);
  }
});

test('Ford named feather purchase preserves the original inventory retry branch', () => {
  const source = ['地图 5001','坐标 20 15','标记 NOKF','坐标 24 15','坐标 25 13','人物方向 北',
    '购买道具 精灵的羽毛','延迟 1000','道具有 *,飞行至福尔','错误跳转 NOKF','坐标 25 15','结束'];
  const {candidate, lines} = scanStwScript(source.join('\n'));
  assert.ok(candidate,JSON.stringify(lines.filter(line=>line.status==='blocked')));
  const index=candidate.steps.findIndex(step=>step.kind==='stwBuy');
  assert.deepEqual(candidate.steps[index],{kind:'stwBuy',floor:5001,x:25,y:13,index:1,quantity:1});
  assert.equal(candidate.lines[index],7);
  assert.ok(candidate.steps.slice(index+1).some(step=>step.kind==='stwItem'));
  for (const [at,replacement] of [[0,'地图 4000'],[4,'坐标 25 14'],[5,'人物方向 东'],[6,'购买道具 别的羽毛'],[8,'道具有 *,飞行至卡鲁'],[9,'正确跳转 NOKF']] as const) {
    const changed=source.with(at,replacement);
    assert.equal(scanStwScript(changed.join('\n')).lines[6].status,'blocked',replacement);
  }
});
