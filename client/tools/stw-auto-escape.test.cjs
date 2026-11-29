const test = require('node:test');
const assert = require('node:assert/strict');
const {scanStwScript} = require('./stw-script.ts');
const {planStwProbes} = require('./stw-native-cases.cjs');

test('probe accepts bounded escape and quick battle settings from one source line', () => {
  const candidate = scanStwScript('设定 快速战斗|自动逃跑\n地图 1000\n坐标 1 2\n取消 自动逃跑\n结束').candidate;
  const [probe] = planStwProbes({files:[{group:'stw',status:'candidate',path:'route.sec',sha256:'a'.repeat(64),candidate}]});
  assert.equal(probe.reason, undefined);
  assert.deepEqual(probe.visitedLines, [1,1,2,3,4,5]);
  assert.deepEqual(probe.start, {floor:1000,x:1,y:2});
});

test('probe rejects invalid setting values and unrelated operations', () => {
  for (const step of [{kind:'stwAutoEscape',enabled:1}, {kind:'assaQuickBattle',enabled:'yes'}, {kind:'unknown'}]) {
    const candidate = {steps:[{kind:'waitmap',floor:1000,timeout:1000},step,{kind:'walk',x:1,y:2,timeout:1000},{kind:'end'}],lines:[1,2,3,4]};
    const [probe] = planStwProbes({files:[{group:'stw',status:'candidate',path:'route.sec',sha256:'a'.repeat(64),candidate}]});
    assert.ok(probe.reason, step.kind);
  }
});

test('duplicate source lines only represent a matching two-setting command', () => {
  const steps = [{kind:'waitmap',floor:1000,timeout:1000},{kind:'assaQuickBattle',enabled:true},
    {kind:'stwAutoEscape',enabled:false},{kind:'walk',x:1,y:2,timeout:1000},{kind:'end'}];
  const candidate = {steps,lines:[1,2,2,3,4]};
  const [probe] = planStwProbes({files:[{group:'stw',status:'candidate',path:'route.sec',sha256:'a'.repeat(64),candidate}]});
  assert.match(probe.reason, /Invalid compiled archive/);
});
