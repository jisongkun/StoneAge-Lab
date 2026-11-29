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

test('dual nearpos recognizes the evidenced Dana feather route and excludes warp tiles', () => {
  // 『找机暴』/找机暴—达那.txt, SHA-256 a3338552bdcac0eb9c1e4dc5970c61025b259818b4692a1b100288f10b91ddb4.
  const steps=[{kind:'assaQuickBattle',enabled:true},{kind:'stwAutoEscape',enabled:true},{kind:'assaNearPos'},
    {kind:'assaPrint',text:'脚本支持随意起点!'},{kind:'delay',milliseconds:100},
    {kind:'assaPrint',text:'请带上达那毛！'},{kind:'delay',milliseconds:1000},{kind:'assaUseItem',text:'达那村'},
    {kind:'assaNearPos'},{kind:'waitmap',floor:5106,timeout:5000,onTimeout:8,relative:true},
    {kind:'delay',milliseconds:300},{kind:'walk',x:17,y:16,timeout:5000},
    {kind:'walk',x:17,y:49,timeout:5000},{kind:'waitmap',floor:5100,timeout:5000,onTimeout:11,relative:true},
    {kind:'walk',x:26,y:33,timeout:5000},{kind:'walk',x:50,y:38,timeout:5000},
    {kind:'waitmap',floor:300,timeout:5000,onTimeout:14,relative:true},{kind:'walk',x:514,y:150,timeout:5000},
    {kind:'delay',milliseconds:500},{kind:'walk',x:398,y:183,timeout:5000},{kind:'end'}];
  const warps=[{Floor:5106,X:17,Y:49,ToFloor:5100,ToX:22,ToY:31,Source:'genout/warp_g1_mura.create',Free:''},
    {Floor:5100,X:50,Y:38,ToFloor:300,ToX:511,ToY:152,Source:'genout/warp_g1_mura.create',Free:''}];
  const [entry]=buildCatalog([{files:[file('dana.txt',steps,'assa')]}],warps);
  assert.deepEqual(entry.nearpos,{index:2,afterFeather:{index:8,firstWalk:11,floor:5106},checkpoints:[
    {floor:5106,x:17,y:16,index:11},{floor:5100,x:26,y:33,index:14},{floor:300,x:514,y:150,index:17},
  ]});
  assert.deepEqual(entry.steps,steps);
  assert.match(render([entry]).go,/Floor: 300, X: 514, Y: 150/);
  const [unverified]=buildCatalog([{files:[file('dana.txt',steps,'assa')]}],warps.slice(0,1));
  assert.deepEqual(unverified.nearpos.checkpoints,[{floor:5106,x:17,y:16,index:11},{floor:5100,x:26,y:33,index:14}]);
  for (const unsafe of [[{...warps[0],Free:'quest'}], [warps[0],{...warps[0],ToFloor:5101}]]) {
    const [entry]=buildCatalog([{files:[file('unsafe-warp.txt',steps,'assa')]}],unsafe);
    assert.deepEqual(entry.nearpos.checkpoints,[{floor:5106,x:17,y:16,index:11}]);
  }
  const revisited=[...steps.slice(0,-1),{kind:'waitmap',floor:300,timeout:5000},{kind:'walk',x:267,y:133,timeout:5000},{kind:'end'}];
  const [ambiguous]=buildCatalog([{files:[file('revisited.txt',revisited,'assa')]}],warps);
  assert.deepEqual(ambiguous.nearpos.checkpoints,[{floor:5106,x:17,y:16,index:11},{floor:5100,x:26,y:33,index:14}]);
});

test('dual nearpos excludes unsafe intervening actions, branches and unverified feather destinations', () => {
  const steps=[{kind:'assaNearPos'},{kind:'assaPrint',text:'提示'},{kind:'assaUseItem',text:'达那村'},
    {kind:'assaNearPos'},{kind:'waitmap',floor:5106,timeout:5000,onTimeout:3,relative:true},
    {kind:'delay',milliseconds:300},{kind:'walk',x:17,y:16,timeout:5000},{kind:'end'}];
  const variants=[
    [...steps.slice(0,2),{kind:'say',text:'不可跳过'},...steps.slice(2)],
    steps.map((s,i)=>i===2?{kind:'assaUseItem',text:'其他村'}:s),
    steps.map((s,i)=>i===4?{...s,floor:5100}:s),
    steps.map((s,i)=>i===4?{...s,onTimeout:0}:s),
    steps.map((s,i)=>i===5?{kind:'assaBuy',index:1,quantity:1}:s),
    [...steps.slice(0,-1),{kind:'goto',target:2},{kind:'end'}],
  ];
  for (const [i,variant] of variants.entries()) assert.deepEqual(buildCatalog([{files:[file(`${i}.txt`,variant,'assa')]}]),[]);
});

test('leading nearpos delay retains first-floor checkpoints only with a proven unique exit', () => {
  // 找机暴—多多(加加出发).TXT, SHA-256 a7d05f052b9ae636cf8996cb5e0feda4377a4d7cbbf12dc6b116711af26ba9c4.
  const steps=[{kind:'assaQuickBattle',enabled:true},{kind:'assaNearPos'}, {kind:'delay',milliseconds:1000},
    {kind:'walk',x:94,y:97,timeout:5000},{kind:'walk',x:59,y:117,timeout:5000},
    {kind:'walk',x:56,y:119,timeout:5000},{kind:'waitmap',floor:200,timeout:5000,onTimeout:4,relative:true},
    {kind:'walk',x:570,y:378,timeout:5000},{kind:'end'}];
  const warp={Floor:3000,X:56,Y:119,ToFloor:200,ToX:570,ToY:378,Free:'',Source:'genout/200warp.create'};
  const [entry]=buildCatalog([{files:[file('dodo.txt',steps,'assa')]}],[warp]);
  assert.deepEqual(entry.nearpos,{index:1,afterDelay:true,checkpoints:[
    {floor:3000,x:94,y:97,index:3},{floor:3000,x:59,y:117,index:4},
  ]});
  assert.deepEqual(entry.steps,steps);
  assert.match(render([entry]).go,/Floor: 3000, X: 94, Y: 97/);
  for (const warps of [[],[{...warp,Free:'condition'}],[warp,{...warp,Floor:3001}],[warp,{...warp,ToFloor:201}]]) {
    assert.deepEqual(buildCatalog([{files:[file('dodo.txt',steps,'assa')]}],warps),[]);
  }
});

test('leading nearpos delay rejects interleaved actions and jumps to the setup phase', () => {
  const steps=[{kind:'assaNearPos'},{kind:'delay',milliseconds:1000},
    {kind:'walk',x:94,y:97,timeout:5000},{kind:'walk',x:56,y:119,timeout:5000},
    {kind:'waitmap',floor:200,timeout:5000},{kind:'end'}];
  const warp={Floor:3000,X:56,Y:119,ToFloor:200,ToX:570,ToY:378,Free:'',Source:'test'};
  const variants=[
    [steps[0],steps[1],{kind:'say',text:'do not skip'},...steps.slice(2)],
    [steps[0],steps[1],steps[2],{kind:'delay',milliseconds:50},...steps.slice(3)],
    [...steps.slice(0,-1),{kind:'goto',target:1},{kind:'end'}],
    [...steps.slice(0,-1),{kind:'waitmap',floor:3000,timeout:5000},{kind:'end'}],
    [{kind:'assaBuy',index:1,quantity:1},...steps],
  ];
  for (const [i,variant] of variants.entries()) assert.deepEqual(buildCatalog([{files:[file(`${i}.txt`,variant,'assa')]}],[warp]),[]);
});

test('nearpos anchors the first walking run when a retry delay precedes a unique native exit', () => {
  const steps=[{kind:'say',text:'水城旅馆起动'}, {kind:'assaQuickBattle',enabled:true},
    {kind:'stwAutoEscape',enabled:true},{kind:'assaNearPos'},
    {kind:'walk',x:8,y:11,timeout:5000},{kind:'walk',x:16,y:35,timeout:5000},
    {kind:'walk',x:16,y:37,timeout:5000},{kind:'delay',milliseconds:1000},
    {kind:'waitmap',floor:7200,timeout:5000,onTimeout:5,relative:true},
    {kind:'delay',milliseconds:1500},{kind:'walk',x:21,y:47,timeout:5000},{kind:'end'}];
  const warp={Floor:7203,X:16,Y:37,ToFloor:7200,ToX:21,ToY:47,Free:'',Source:'test'};
  const [entry]=buildCatalog([{files:[file('capture.txt',steps,'assa')]}],[warp]);
  assert.deepEqual(entry.nearpos,{index:3,checkpoints:[
    {floor:7203,x:8,y:11,index:4},{floor:7203,x:16,y:35,index:5},
  ]});
  assert.deepEqual(entry.steps,steps);
  assert.match(render([entry]).go,/Floor: 7203, X: 16, Y: 35/);
  for (const warps of [[],[{...warp,Free:'quest'}],[warp,{...warp,Floor:7204}],[warp,{...warp,ToFloor:7201}],[warp,{...warp,X:8,Y:11}]]) {
    assert.deepEqual(buildCatalog([{files:[file('capture.txt',steps,'assa')]}],warps),[]);
  }
  for (const target of [undefined,3,7,9]) {
    const variant=steps.map((step,i)=>i===8?{...step,onTimeout:target}:step);
    assert.deepEqual(buildCatalog([{files:[file('capture.txt',variant,'assa')]}],[warp]),[]);
  }
  const nonrelative=steps.map((step,i)=>i===8?{kind:'waitmap',floor:7200,timeout:5000,onTimeout:5}:step);
  assert.deepEqual(buildCatalog([{files:[file('capture.txt',nonrelative,'assa')]}],[warp]),[]);
});

test('nearpos permits a preserved inventory guard before the route without skipping it', () => {
  const steps=[{kind:'stwNotice',text:'请准备羽毛'}, {kind:'pause'},
    {kind:'ifitem',text:'飞行至玛',target:5,relative:true},{kind:'say',text:'请带羽毛'}, {kind:'end'},
    {kind:'assaQuickBattle',enabled:true},{kind:'stwAutoEscape',enabled:true},{kind:'assaNearPos'},
    {kind:'walk',x:63,y:48,timeout:5000},{kind:'walk',x:61,y:41,timeout:5000},
    {kind:'walk',x:61,y:40,timeout:5000},{kind:'delay',milliseconds:1000},
    {kind:'waitmap',floor:200,timeout:5000,onTimeout:9,relative:true},{kind:'end'}];
  const warp={Floor:3400,X:61,Y:40,ToFloor:200,ToX:137,ToY:1005,Free:'',Source:'test'};
  const [entry]=buildCatalog([{files:[file('guarded.txt',steps,'assa')]}],[warp]);
  assert.deepEqual(entry.nearpos,{index:7,checkpoints:[
    {floor:3400,x:63,y:48,index:8},{floor:3400,x:61,y:41,index:9},
  ]});
  assert.deepEqual(entry.steps,steps);
  for (const variant of [
    steps.map((s,i)=>i===2?{...s,target:8}:s),
    steps.map((s,i)=>i===2?{...s,target:5,relative:undefined}:s),
    steps.map((s,i)=>i===4?{kind:'walk',x:1,y:1,timeout:5000}:s),
    steps.map((s,i)=>i===3?{kind:'assaBuy',index:1,quantity:1}:s),
  ]) assert.deepEqual(buildCatalog([{files:[file('unsafe.txt',variant,'assa')]}],[warp]),[]);
});
