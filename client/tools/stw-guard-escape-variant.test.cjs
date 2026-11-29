const test = require('node:test');
const assert = require('node:assert/strict');
const {scanStwScript} = require('./stw-script.ts');

const route = `地图 100
坐标 472 298
人物方向 北
延迟 500
对话 看我飞掉你
对话框
延迟 500
取消 自动逃跑
延迟 500
左按 237 315
延迟 3000
坐标 472 296
设定 自动逃跑
结束`;

test('known north Ganzo dialog preserves escape settings around the native guard', () => {
  const result = scanStwScript(route);
  assert.ok(result.candidate, JSON.stringify(result.lines.filter(x => x.status === 'blocked')));
  const steps = result.candidate.steps;
  const guard = steps.findIndex(s => s.kind === 'stwGuard');
  assert.ok(guard >= 0, JSON.stringify(steps));
  assert.deepEqual(steps[guard], {kind:'stwGuard',floor:100,x:472,y:298});
  assert.ok(steps.slice(0,guard).some(s => s.kind === 'stwAutoEscape' && s.enabled === false));
  assert.ok(steps.slice(guard+1).some(s => s.kind === 'stwAutoEscape' && s.enabled === true));
});

test('nearby variants stay blocked when guard identity or sequence changes', () => {
  for (const altered of [route.replace('地图 100','地图 200'), route.replace('人物方向 北','人物方向 南'),
    route.replace('左按 237 315','左按 238 315'), route.replace('坐标 472 296','坐标 472 295'),
    route.replace('取消 自动逃跑','取消 快速战斗'), route.replace('设定 自动逃跑','设定 快速战斗')]) {
    assert.equal(scanStwScript(altered).candidate, undefined);
  }
});

test('north guard recognizes the archive route after its verified village exit', () => {
  const {indexStwWarps} = require('./stw-warp-index.ts');
  const warps = indexStwWarps([{Floor:1000,X:49,Y:117,ToFloor:100,ToX:637,ToY:492,Free:''}]);
  const archive = route.replace('地图 100\n坐标 472 298', '地图 1000\n坐标 50 117\n切换地图 49 117\n坐标 637 492\n坐标 472 298');
  assert.ok(scanStwScript(archive, warps).candidate);
  assert.equal(scanStwScript(archive).candidate, undefined);
  const conditional = indexStwWarps([{Floor:1000,X:49,Y:117,ToFloor:100,ToX:637,ToY:492,Free:'FREEMORE'}]);
  assert.equal(scanStwScript(archive, conditional).candidate, undefined);
});
