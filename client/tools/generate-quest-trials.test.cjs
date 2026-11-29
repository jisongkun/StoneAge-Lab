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
test('uses the explicit STW start as its route anchor and preserves the original check', () => {
  const start = {kind:'stwStart',floor:30619,x:19,y:21,message:'请到封印之间'};
  const steps = [start,{kind:'stwNotice',text:'阅读准备提示'},{kind:'end'}];
  const [entry] = buildCatalog([{files:[file('旧版说明.sec',steps,'stw',[3,4,5])]}]);
  assert.deepEqual(entry.start,{floor:30619,x:19,y:21});
  assert.equal(entry.floor,30619);
  assert.deepEqual(entry.steps,steps);
  assert.deepEqual(entry.lines,[3,4,5]);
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

test('keeps purchase and mixing programs without a shop-closing walk out of the one-click index', () => {
  const buy = {kind:'assaBuy',index:1,quantity:1};
  const delay = {kind:'delay',milliseconds:500};
  const mix = {kind:'assaMix',petSlot:0,skillSlot:0,slots:[9,10]};
  const index = buildCatalog([{files:[file('open.txt',[buy,delay,mix,{kind:'end'}],'assa'),
    file('jump.txt',[buy,{kind:'goto',target:2},{kind:'label',name:'startMix'},mix,{kind:'end'}],'assa'),
    file('walk.txt',[buy,delay,{kind:'walk',x:10,y:11,timeout:1000},mix,{kind:'end'}],'assa')]}]);
  assert.deepEqual(index.map(entry=>entry.title),['walk']);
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

test('native unique warp anchors the first floor without making the warp tile a checkpoint', () => {
  const steps=[{kind:'assaNearPos'}, {kind:'walk',x:5,y:5,timeout:5000},
    {kind:'walk',x:6,y:5,timeout:5000},{kind:'waitmap',floor:200,timeout:5000},
    {kind:'walk',x:7,y:7,timeout:5000},{kind:'end'}];
  const warp={Floor:1000,X:6,Y:5,ToFloor:200,ToX:8,ToY:8,Free:'',Source:'a'};
  const [entry]=buildCatalog([{files:[file('a.txt',steps,'assa')]}],[warp,{...warp,Source:'b'}]);
  assert.deepEqual(entry.nearpos.checkpoints,[{floor:200,x:7,y:7,index:4},{floor:1000,x:5,y:5,index:1}]);
  assert.deepEqual(entry.steps,steps);
});

test('first-floor inference rejects ambiguous, shadowed, conditional and earlier warps', () => {
  const steps=[{kind:'assaNearPos'},{kind:'walk',x:5,y:5,timeout:5000},{kind:'walk',x:6,y:5,timeout:5000},
    {kind:'waitmap',floor:200,timeout:5000},{kind:'walk',x:7,y:7,timeout:5000},{kind:'end'}];
  const w={Floor:1000,X:6,Y:5,ToFloor:200,ToX:8,ToY:8,Free:'',Source:'a'};
  for (const warps of [[w,{...w,Floor:1001}], [w,{...w,ToFloor:201}], [w,{...w,Free:'quest'}], [w,{...w,X:5}]]) {
    const [entry]=buildCatalog([{files:[file('a.txt',steps,'assa')]}],warps);
    assert.deepEqual(entry.nearpos.checkpoints,[{floor:200,x:7,y:7,index:4}]);
  }
});

test('first-floor inference never jumps past a delay or print', () => {
  const steps=[{kind:'assaNearPos'},{kind:'walk',x:5,y:5,timeout:5000},
    {kind:'assaPrint',text:'read this'}, {kind:'walk',x:6,y:5,timeout:5000},
    {kind:'walk',x:7,y:5,timeout:5000},{kind:'waitmap',floor:200,timeout:5000},
    {kind:'walk',x:7,y:7,timeout:5000},{kind:'end'}];
  const w={Floor:1000,X:7,Y:5,ToFloor:200,ToX:8,ToY:8,Free:'',Source:'a'};
  const [entry]=buildCatalog([{files:[file('a.txt',steps,'assa')]}],[w]);
  assert.deepEqual(entry.nearpos.checkpoints,[{floor:1000,x:5,y:5,index:1}]);
  assert.deepEqual(entry.steps,steps);
});

test('a repeated inferred floor does not gain ambiguous first-segment checkpoints', () => {
  const steps=[{kind:'assaNearPos'}, {kind:'walk',x:5,y:5,timeout:5000},
    {kind:'walk',x:6,y:5,timeout:5000}, {kind:'waitmap',floor:200,timeout:5000},
    {kind:'walk',x:7,y:7,timeout:5000},{kind:'waitmap',floor:1000,timeout:5000},
    {kind:'walk',x:8,y:8,timeout:5000},{kind:'end'}];
  const warp={Floor:1000,X:6,Y:5,ToFloor:200,ToX:8,ToY:8,Free:'',Source:'a'};
  const [entry]=buildCatalog([{files:[file('a.txt',steps,'assa')]}],[warp]);
  assert.deepEqual(entry.nearpos.checkpoints,[{floor:200,x:7,y:7,index:4},{floor:1000,x:8,y:8,index:6}]);
});

test('generation requires the native warp export rather than silently changing the catalog', () => {
  const {spawnSync}=require('node:child_process');
  const path=require('node:path');
  const r=spawnSync(process.execPath,[path.join(__dirname,'generate-quest-trials.cjs'),'--stw-report','stw.json','--assa-report','assa.json'],{encoding:'utf8'});
  assert.notEqual(r.status,0);
  assert.match(r.stderr,/native warp export/);
});

test('warp definition order does not affect inferred catalog and malformed exports fail closed', () => {
  const steps=[{kind:'assaNearPos'},{kind:'walk',x:5,y:5,timeout:5000},{kind:'walk',x:6,y:5,timeout:5000},
    {kind:'waitmap',floor:200,timeout:5000},{kind:'walk',x:7,y:7,timeout:5000},{kind:'end'}];
  const w={Floor:1000,X:6,Y:5,ToFloor:200,ToX:8,ToY:8,Free:'',Source:'a'};
  const reports=[{files:[file('a.txt',steps,'assa')]}];
  assert.deepEqual(buildCatalog(reports,[w,{...w,Source:'b'}]),buildCatalog(reports,[{...w,Source:'b'},w]));
  assert.throws(()=>buildCatalog(reports,[{...w,Free:null}]),/Invalid native warp row/);
});
