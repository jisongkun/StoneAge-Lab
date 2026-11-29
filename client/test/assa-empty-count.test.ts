import assert from 'node:assert/strict';
import test from 'node:test';
import {parseQuestProgram} from '../src/quest-script.ts';
import {runQuestSteps, type QuestPort, type QuestView} from '../src/quest-runner.ts';

async function branch(condition: string, items: unknown[] | undefined) {
  const program = parseQuestProgram(`${condition}\nend\nend`, {archiveAssa:true});
  const view = {floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null,
    inventory:{t:'Inventory',gold:0,...(items === undefined ? {} : {items})}} as unknown as QuestView;
  const port: QuestPort = {view:()=>view,walk:()=> 'blocked',interact:()=>null,reply:()=>false,stop:()=>{}};
  const visited: number[] = [];
  await runQuestSteps(program.steps, port, new AbortController().signal, index => visited.push(index), program.lines);
  return visited;
}
const item = (slot:number, pile=1) => ({slot,id:1,pile});

test('ASSA empty-count branches use the first 15 bag slots, including stacked slots', async () => {
  assert.deepEqual(await branch('ifitem 空位,=,15,+2', []), [0,2]);
  assert.deepEqual(await branch('ifitem 空位,=,15,+2', [item(9)]), [0,1]);
  assert.deepEqual(await branch('ifitem 空位,>,1,+2', Array.from({length:13},(_,i)=>item(i+9, i===0 ? 20 : 1))), [0,2]);
  assert.deepEqual(await branch('ifitem 空位,>,1,+2', Array.from({length:14},(_,i)=>item(i+9))), [0,1]);
  assert.deepEqual(await branch('ifitem 空位,=,0,+2', Array.from({length:15},(_,i)=>item(i+9))), [0,2]);
  assert.deepEqual(await branch('ifitem 空位,=,15,+2', [item(8),item(24)]), [0,2]);
  assert.deepEqual(await branch('ifitem 空位,>=,1,+2', undefined), [0,2]);
});

test('ASSA empty-count comparisons and jumps retain exact boundaries and physical lines', async () => {
  for (const [operator, number, takes] of [['=',14,true],['!=',14,false],['<',15,true],['<=',14,true],['>',14,false],['>=',14,true]] as const)
    assert.deepEqual(await branch(`ifitem 空位,${operator},${number},+2`, [item(9)]), takes ? [0,2] : [0,1]);
  const program = parseQuestProgram("' note\nifitem 空位,=,15,done\nend\nlabel done\nend", {archiveAssa:true});
  assert.deepEqual(program.lines, [2,3,4,5]);
  assert.equal('target' in program.steps[0] && program.steps[0].target, 2);
});

test('ASSA empty-count rejects malformed bounds, jumps, and duplicate bag slots', async () => {
  for (const line of ['ifitem 空位,=,16,+1','ifitem 空位,=,-1,+1','ifitem 空位,=,1.5,+1','ifitem 空位,=,1,+0','ifitem 空位,=,1,$x','ifitem 空位,=,1,+1,extra'])
    assert.throws(()=>parseQuestProgram(`${line}\nend`, {archiveAssa:true}), /第 1 行/, line);
  await assert.rejects(branch('ifitem 空位,=,15,+2', [item(9),item(9)]), /背包/);
});

test('original adult quest fragment preserves empty-bag and occupied-bag physical jumps', async () => {
  const source = 'ifitem 空位,=,15,+3\nprint 请清空15格道具！\nend\ndelay 1000\nend';
  const program = parseQuestProgram(source, {archiveAssa:true});
  for (const [items, expectedLines, expectedNotices] of [
    [[],[1,4,5],[]], [[{slot:9,id:2415,pile:1}],[1,2,3],['请清空15格道具！']],
  ] as const) {
    const view = {floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:'Inventory',gold:0,items}} as unknown as QuestView;
    const notices: string[] = [], lines: number[] = [];
    const port: QuestPort = {view:()=>view,walk:()=> 'blocked',interact:()=>null,reply:()=>false,stop:()=>{},printNotice: text => {notices.push(text); return true;}};
    await runQuestSteps(program.steps, port, new AbortController().signal, index => lines.push(program.lines[index]), program.lines);
    assert.deepEqual(lines, expectedLines);
    assert.deepEqual(notices, expectedNotices);
  }
});

test('archived cooking empty-count branch reaches the same label across a blank line', async () => {
  // 杰哥南瓜汤料理.txt lines 10–14: +3 lands on the blank physical line;
  // counting parsed rows lands on the following label, with the same effect.
  const source = 'ifitem 空位,>=,12,+3\nprint 清空道具栏1-12格,4\nend\n\nlabel 做南瓜汤\nprint 已进入料理\nend';
  const program = parseQuestProgram(source, {archiveAssa:true});
  assert.deepEqual(program.lines, [1,2,3,5,6,7]);
  for (const [items, expectedLines, expectedNotices] of [
    [[],[1,5,6,7],['已进入料理']],
    [Array.from({length:4},(_,i)=>item(i+9)),[1,2,3],['清空道具栏1-12格']],
  ] as const) {
    const view = {floor:2009,x:25,y:32,moving:false,fighting:false,corrected:0,dialog:null,inventory:{t:'Inventory',gold:0,items}} as unknown as QuestView;
    const notices: string[] = [], lines: number[] = [];
    const port: QuestPort = {view:()=>view,walk:()=> 'blocked',interact:()=>null,reply:()=>false,stop:()=>{},printNotice:text=>{notices.push(text); return true;}};
    await runQuestSteps(program.steps, port, new AbortController().signal, i=>lines.push(program.lines[i]), program.lines);
    assert.deepEqual(lines, expectedLines);
    assert.deepEqual(notices, expectedNotices);
  }
  assert.throws(()=>parseQuestProgram(source), /第 1 行/);
  for (const unsafe of [
    'ifitem 空位,>=,12,+3\nend\nend\n\nend',
    'ifitem 空位,>=,12,+3\nend\nend\n\' comment\nlabel 做南瓜汤\nend',
    'ifitem 空位,>=,12,+3\nend\nend\n\n\nlabel 做南瓜汤\nend',
    'ifitem 空位,>=,12,+3\nend\n\nend\nlabel 做南瓜汤\nend',
  ]) assert.throws(()=>parseQuestProgram(unsafe,{archiveAssa:true}), /第 1 行/, unsafe);
});
