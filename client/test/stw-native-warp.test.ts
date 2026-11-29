import test from 'node:test';
import assert from 'node:assert/strict';
import { scanStwScript } from '../tools/stw-script.ts';

const quarry = ['地图 31903','坐标 39 5','延迟 1000','对话 让开','延迟 1000','左按 311 311','延迟 1000','地图 31904','坐标 9 5','结束'];
const dark = ['地图 300','坐标 102 228','延迟 1000','人物方向 东','对话 让开','延迟 500','左按 241 311','延迟 500','坐标 108 226','延迟 1000','人物方向 北','对话 让开','延迟 500','左按 241 311','地图 32001','坐标 32 5','结束'];

test('quarry guard maps the click line to its native warp and keeps delays and map', () => {
  const r=scanStwScript(quarry.join('\n'));assert.ok(r.candidate,JSON.stringify(r));
  assert.deepEqual(r.candidate.steps.map(s=>s.kind),['waitmap','walk','delay','delay','stwWarp','delay','waitmap','walk','end']);
  assert.deepEqual(r.candidate.steps[4],{kind:'stwWarp',floor:31903,x:39,y:5});
  assert.deepEqual(r.candidate.lines,[1,2,3,5,6,7,8,9,10]);
});

test('both dark-cave guards are fused only as one verified sequence and keep the intermediate walk', () => {
  const r=scanStwScript(dark.join('\n'));assert.ok(r.candidate,JSON.stringify(r));
  assert.deepEqual(r.candidate.steps.filter(s=>s.kind==='stwWarp'),[{kind:'stwWarp',floor:300,x:102,y:228},{kind:'stwWarp',floor:300,x:108,y:226}]);
  assert.deepEqual(r.candidate.lines,[1,2,3,4,6,7,8,9,10,11,13,14,15,16,17]);
});

test('rejects unrelated click, goal, position, direction, labels and branches', () => {
  for(const [i,v] of [[0,'地图 31902'],[1,'坐标 39 6'],[3,'对话 你好'],[5,'左按 311 310'],[7,'地图 31905'],[4,'标记 分支'],[8,'错误跳转 失败']] as const) {
    const a=[...quarry];a[i]=v;assert.equal(scanStwScript(a.join('\n')).lines[5].status,'blocked',v);
  }
  for(const [i,v] of [[0,'地图 301'],[1,'坐标 102 229'],[3,'人物方向 北'],[6,'左按 241 310'],[8,'坐标 108 225'],[10,'人物方向 东'],[11,'对话 你好'],[13,'左按 240 311'],[14,'地图 32002'],[7,'标记 分支'],[15,'错误跳转 失败']] as const) {
    const a=[...dark];a[i]=v;const r=scanStwScript(a.join('\n'));assert.equal(r.lines[6].status,'blocked',v);assert.equal(r.lines[13].status,'blocked',v);
  }
});
