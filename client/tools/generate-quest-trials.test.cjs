const {test} = require('node:test');
const assert = require('node:assert/strict');
const {buildCatalog, render} = require('./generate-quest-trials.cjs');

const route = [{kind:'waitmap',floor:1000,timeout:10000},{kind:'walk',x:90,y:99,timeout:5000},{kind:'end'}];
function file(path, steps=route, group='stw', lines=steps.map((_,i)=>i+1)) {
  return {group,path,sha256:'a'.repeat(64),status:'candidate',candidate:{steps,lines}};
}
test('deduplicates identical executable programs with stable IDs and source lines', () => {
  const a=file('z.sec'), b=file('a.sec', route, 'stw', [3,4,7]);
  const c=file('blocked.sec'); c.status='blocked';
  const reordered = file('reordered.sec', route.map(s => Object.fromEntries(Object.entries(s).reverse())));
  const one=buildCatalog([{files:[a,b,c,reordered]}]);
  const two=buildCatalog([{files:[reordered,b,a]}]);
  assert.deepEqual(one,two);
  assert.equal(one.length,1);
  assert.deepEqual(one[0].sourcePaths,['a.sec','reordered.sec','z.sec']);
  assert.deepEqual(one[0].lines,[3,4,7]);
  assert.match(one[0].id,/^trial-[0-9a-f]{24}$/);
  assert.deepEqual(one[0].start,{floor:1000,x:90,y:99});
  assert.equal(one[0].floor,1000);
  const output=render(one);
  assert.match(output.ts,/export const trialScripts: readonly QuestTrial\[\]/);
  assert.match(output.go,new RegExp(one[0].id));
});
test('preserves branch indexes without mistaking a later map for the starting floor', () => {
  const steps=[{kind:'say',text:'欢迎使用广四人王制作的Assa外挂脚本'},{kind:'waitmap',floor:42,timeout:5000},{kind:'ifmap',floor:42,target:0},{kind:'end'}];
  const [entry]=buildCatalog([{files:[file('a.txt',steps,'assa')]}]);
  assert.equal(entry.floor,null);
  assert.equal(entry.start,null);
  assert.deepEqual(entry.steps[0],{kind:'label',name:'trial_publicity_0'});
  assert.equal(entry.steps[2].target,0);
  assert.deepEqual(entry.lines,[1,2,3,4]);
});
test('plans an explicit opening walk even when a later action prevents a travel probe', () => {
  const steps = [
    {kind:'stwMapWait',milliseconds:5000}, {kind:'waitmap',floor:42,timeout:10000},
    {kind:'stwClearChat'}, {kind:'walk',x:10,y:12,timeout:5000}, {kind:'stwRestBattlePet'}, {kind:'end'},
  ];
  const [entry] = buildCatalog([{files:[file('a.sec',steps)]}]);
  assert.deepEqual(entry.start,{floor:42,x:10,y:12});
  const [conditionFirst] = buildCatalog([{files:[file('b.sec', [steps[1],{kind:'ifmap',floor:42,target:3},...steps.slice(3)])]}]);
  assert.equal(conditionFirst.floor,42);
  assert.equal(conditionFirst.start,null);
});
test('does not move the player before a legacy notice or pause', () => {
  const notice = {kind:'stwNotice',text:'请先准备'};
  const [beforeMap, beforeWalk] = buildCatalog([{files:[
    file('a.sec',[notice,...route]), file('b.sec',[route[0],{kind:'pause'},...route.slice(1)]),
  ]}]);
  assert.equal(beforeMap.floor,null);
  assert.equal(beforeMap.start,null);
  assert.equal(beforeWalk.floor,1000);
  assert.equal(beforeWalk.start,null);
});
test('rejects missing identity and mismatched line provenance', () => {
  const a=file('a'); a.sha256='x';
  assert.throws(()=>buildCatalog([{files:[a]}]),/identity/);
  const b=file('b'); b.candidate.lines.pop();
  assert.throws(()=>buildCatalog([{files:[b]}]),/program/);
});

test('nearpos checkpoints require explicit map anchors and do not skip actions', () => {
  const steps=[{kind:'assaQuickBattle',enabled:true},{kind:'assaNearPos'},
    {kind:'walk',x:90,y:90,timeout:5000}, {kind:'waitmap',floor:200,timeout:5000,onTimeout:2},
    {kind:'walk',x:10,y:11,timeout:5000},{kind:'walk',x:12,y:13,timeout:5000},
    {kind:'say',text:'与 NPC 对话'}, {kind:'walk',x:15,y:16,timeout:5000},{kind:'end'}];
  const [entry]=buildCatalog([{files:[file('near.txt',steps,'assa')]}]);
  assert.equal(entry.start,null);
  assert.deepEqual(entry.nearpos,{index:1,checkpoints:[
    {floor:200,x:10,y:11,index:4},{floor:200,x:12,y:13,index:5},
  ]});
  const output=render([entry]);
  assert.match(output.go,/generatedTrialCheckpoints/);
  assert.match(output.go,/Floor: 200, X: 10, Y: 11/);
});

test('nearpos without provable checkpoints, or with unsafe prefix control flow, is excluded', () => {
  const unanchored=[{kind:'assaNearPos'},{kind:'walk',x:2,y:3,timeout:5000},{kind:'end'}];
  const unsafe=[{kind:'goto',target:1},{kind:'assaNearPos'},{kind:'waitmap',floor:200,timeout:5000},{kind:'walk',x:1,y:2,timeout:5000},{kind:'end'}];
  assert.deepEqual(buildCatalog([{files:[file('a',unanchored,'assa'),file('b',unsafe,'assa')]}]),[]);
});
