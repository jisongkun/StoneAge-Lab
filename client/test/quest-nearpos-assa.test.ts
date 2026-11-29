import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram, validateQuestLineSyntax } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort } from '../src/quest-runner.ts';

test('nearpos is an archive-only marker and rejects parameters', () => {
  assert.throws(() => parseQuestProgram('nearpos\nend'), /第 1 行/);
  assert.throws(() => validateQuestLineSyntax('nearpos'));
  assert.deepEqual(parseQuestProgram("'资料\nnearpos\nwalkpos 2,3\nend", {archiveAssa:true}), {
    steps:[{kind:'assaNearPos'},{kind:'walk',x:2,y:3,timeout:5000},{kind:'end'}], lines:[2,3,4],
  });
  validateQuestLineSyntax('nearpos', {archiveAssa:true});
  for (const source of ['nearpos 2,3','nearpos 0','nearpos()', 'nearpos; end'])
    assert.throws(() => parseQuestProgram(source, {archiveAssa:true}), /第 1 行/);
});

test('an unresolved archive nearpos stops at the source line before movement', async () => {
  let walked = 0;
  const port: QuestPort = {view:()=>({floor:1,x:2,y:3,moving:false,fighting:false,corrected:0,dialog:null}),walk:()=>{walked++;return 'started';},interact:()=>null,reply:()=>false,stop:()=>{}};
  const program = parseQuestProgram("' 入口\nnearpos\nwalkpos 2,3\nend", {archiveAssa:true});
  await assert.rejects(runQuestSteps(program.steps,port,new AbortController().signal,undefined,program.lines),/第 2 行.*nearpos/);
  assert.equal(walked,0);
});

test('resolved nearpos continues within the same task and keeps the escape policy until stop', async () => {
  let point = {x:2,y:3}, enabled = false, stops = 0; const visited: number[] = [];
  const port: QuestPort = {view:()=>({floor:1,...point,moving:false,fighting:false,corrected:0,dialog:null}),
    walk:(x,y)=>{assert.equal(enabled,true);point={x,y};return 'started';},interact:()=>null,reply:()=>false,
    setStwAutoEscape: value=>{enabled=value;return true;}, stop:()=>{enabled=false;stops++;}};
  const program = parseQuestProgram('set 自动逃跑,1\nnearpos\nwalkpos 4,3\nwalkpos 5,3\nend',{archiveAssa:true});
  await runQuestSteps(program.steps,port,new AbortController().signal,i=>visited.push(i),program.lines,undefined,async()=>3);
  assert.deepEqual(visited,[0,1,3,4]); assert.deepEqual(point,{x:5,y:3}); assert.equal(enabled,false); assert.equal(stops,1);
});

test('nearpos rejects invalid, non-walk and backward resolutions without moving', async () => {
  const program = parseQuestProgram('nearpos\nwalkpos 4,3\nend',{archiveAssa:true});
  for(const target of [-1,0,2,3,1.5,NaN]) {
    let moves=0; const port: QuestPort={view:()=>({floor:1,x:2,y:3,moving:false,fighting:false,corrected:0,dialog:null}),walk:()=>{moves++;return 'started';},interact:()=>null,reply:()=>false,stop:()=>{}};
    await assert.rejects(runQuestSteps(program.steps,port,new AbortController().signal,undefined,program.lines,undefined,async()=>target),/第 1 行.*nearpos/);
    assert.equal(moves,0);
  }
});

test('archive-only walkpos separator repair preserves bounded coordinates', () => {
  assert.deepEqual(parseQuestProgram("walkpos17,16 ' 路点\nend", {archiveAssa:true}).steps[0], {kind:'walk',x:17,y:16,timeout:5000});
  assert.throws(() => parseQuestProgram('walkpos17,16\nend'));
  for (const line of ['walkpos1500,16','walkpos17,16,1','chmap17,16','walkpos-1,16','walkpos17,16; end'])
    assert.throws(() => parseQuestProgram(line, {archiveAssa:true}));
});
