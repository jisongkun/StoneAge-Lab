import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';

async function visited(items: unknown[] | undefined) {
  const program = parseQuestProgram('delay 1\nifitem 1,=,空位,+2\nend\nend');
  const view = {floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:'Inventory',gold:0,...(items ? {items} : {})}} as QuestView;
  const port: QuestPort = {view:()=>view,walk:()=> 'blocked',interact:()=>null,reply:()=>false,stop:()=>{}};
  const lines: number[] = [];
  await runQuestSteps(program.steps, port, new AbortController().signal, i => lines.push(program.lines[i]), program.lines);
  return lines;
}

test('ASSA first slot empty branch uses the inventory state, including omitted empty lists', async () => {
  assert.deepEqual(await visited(undefined), [1,2,4]);
  assert.deepEqual(await visited([{slot:9,name:'道具'}]), [1,2,3]);
  assert.deepEqual(await visited([{slot:10,name:'道具'}]), [1,2,4]);
});

test('ASSA slot conditions reject unverified literals and invalid targets', () => {
  for (const source of ['ifitem 1,=,贝壳,+1', 'ifitem 1,=,空位,+0', 'ifitem 1,=,空位,missing']) {
    assert.throws(() => parseQuestProgram(source+'\nend'), /第 1 行/, source);
  }
});

test('stacking pattern waits for slot 1 and moves only after it is filled', async () => {
  const item = {slot:9,id:1,name:'贝壳',image:1,memo:'',level:0,pile:1,type:1,field:0,target:0,usable:false,equip:-1,params:'',damage:'',magic:'',magicMemo:'',magicMp:0,magicField:0,magicTarget:0,magicDead:false,magicFunc:'',magicOption:'',flags:0,alch:'',merged:false,jigsaw:''};
  let current = {floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:'Inventory',gold:0,items:[]}} as unknown as QuestView;
  const p = parseQuestProgram('delay 1\nifitem 1,=,空位,-1\nmoveitem 1,2\nend');
  let checks = 0, moves = 0;
  const port: QuestPort = {view:()=>current,walk:()=> 'blocked',interact:()=>null,reply:()=>false,stop:()=>{},moveItem:(_bag,from,to)=>{
    moves++; assert.deepEqual([from,to],[9,10]);
    current = {...current,inventory:{t:'Inventory',gold:0,items:[{...item,slot:10}]}};
    return true;
  }};
  await runQuestSteps(p.steps,port,new AbortController().signal,i=>{
    if (i === 1 && ++checks === 3) current = {...current,inventory:{t:'Inventory',gold:0,items:[item]}};
    if (checks < 3) assert.equal(moves,0);
  },p.lines);
  assert.equal(checks,3);
  assert.equal(moves,1);
});

test('ASSA empty-slot conditions support all first-page slots and either equality operator', () => {
  for (const n of [1,2,3,14,15]) for (const [operator,expected] of [['=',true],['!=',false]] as const) {
    const p = parseQuestProgram(`ifitem ${n},${operator},空位,done\nend\nlabel done\nend`);
    assert.deepEqual(p.steps[0],{kind:'stwItem',first:n+8,last:n+8,expected,target:2});
  }
  for (const line of ['ifitem 0,=,空位,+1','ifitem 16,=,空位,+1','ifitem 2-1,=,空位,+1','ifitem 1-16,=,空位,+1']) assert.throws(()=>parseQuestProgram(line+'\nend'),/第 1 行/);
});

test('ASSA not-empty branch reads the selected slot at runtime', async () => {
  const program = parseQuestProgram('ifitem 15,!=,空位,+2\nend\nend');
  for (const [items, expected] of [[[],[0,1]],[[{slot:23,name:'贝壳'}],[0,2]],[[{slot:9,name:'贝壳'}],[0,1]]] as const) {
    const view = {floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:'Inventory',gold:0,items}} as unknown as QuestView;
    const port: QuestPort = {view:()=>view,walk:()=> 'blocked',interact:()=>null,reply:()=>false,stop:()=>{}};
    const trace: number[] = [];
    await runQuestSteps(program.steps,port,new AbortController().signal,i=>trace.push(i));
    assert.deepEqual(trace,expected);
  }
});

// Original 南瓜汤 checks that every slot from 1 to 14 is empty before continuing;
// 加忠料理 checks that slots 6 to 15 are all occupied before ending.
test('ASSA slot ranges branch only when every selected slot satisfies the condition', async () => {
  for (const [line, items, expected] of [
    ['ifitem 1-14,=,空位,+2', [], [0,2]],
    ['ifitem 1-14,=,空位,+2', [{slot:9,name:'道具'}], [0,1]],
    ['ifitem 1-14,=,空位,+2', [{slot:22,name:'道具'}], [0,1]],
    ['ifitem 1-14,=,空位,+2', [{slot:23,name:'道具'}], [0,2]],
    ['ifitem 6-15,!=,空位,+2', Array.from({length:10}, (_,i)=>({slot:i+14,name:'道具'})), [0,2]],
    ['ifitem 6-15,!=,空位,+2', Array.from({length:9}, (_,i)=>({slot:i+14,name:'道具'})), [0,1]],
  ] as const) {
    const p = parseQuestProgram(`${line}\nend\nend`);
    const view = {floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:'Inventory',gold:0,items}} as unknown as QuestView;
    const port: QuestPort = {view:()=>view,walk:()=> 'blocked',interact:()=>null,reply:()=>false,stop:()=>{}};
    const trace: number[] = [];
    await runQuestSteps(p.steps,port,new AbortController().signal,i=>trace.push(i));
    assert.deepEqual(trace,expected,`${line}: ${JSON.stringify(items)}`);
  }
});
