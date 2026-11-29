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
test('keeps floor even without an eligible initial start and preserves branch indexes', () => {
  const steps=[{kind:'say',text:'欢迎使用广四人王制作的Assa外挂脚本'},{kind:'waitmap',floor:42,timeout:5000},{kind:'ifmap',floor:42,target:0},{kind:'end'}];
  const [entry]=buildCatalog([{files:[file('a.txt',steps,'assa')]}]);
  assert.equal(entry.floor,42);
  assert.equal(entry.start,null);
  assert.deepEqual(entry.steps[0],{kind:'label',name:'trial_publicity_0'});
  assert.equal(entry.steps[2].target,0);
  assert.deepEqual(entry.lines,[1,2,3,4]);
});
test('rejects missing identity and mismatched line provenance', () => {
  const a=file('a'); a.sha256='x';
  assert.throws(()=>buildCatalog([{files:[a]}]),/identity/);
  const b=file('b'); b.candidate.lines.pop();
  assert.throws(()=>buildCatalog([{files:[b]}]),/program/);
});
