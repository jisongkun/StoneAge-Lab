import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram } from '../src/quest-script.ts';
import { scanAssaScript } from '../src/quest-assa.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';

const view: QuestView = {floor: 1, x: 1, y: 1, moving: false, fighting: false, corrected: 0, dialog: null};
const port: QuestPort = {view: () => view, walk: () => 'blocked', interact: () => null, reply: () => false, stop() {}};

test('offline ASSA scanning recognizes return as a no-argument instruction', () => {
  const scan = scanAssaScript('call 买\nreturn');
  assert.deepEqual(scan.instructions.map(i => [i.command, i.recognized]), [['call',true],['return',true]]);
  assert.equal(scan.diagnostics.some(d => d.code === 'unknown-command' || d.code === 'malformed-syntax'),false);
});

async function run(source: string) {
  const program = parseQuestProgram(source, {archiveAssa: true});
  const visited: number[] = [];
  await runQuestSteps(program.steps, port, new AbortController().signal, i => visited.push(program.lines[i]), program.lines);
  return visited;
}

test('ASSA call returns to the instruction after each nested invocation', async () => {
  const source = 'call 外\ncall 外\nend\nlabel 外\ncall 内\nreturn\nlabel 内\ndelay 1\nreturn';
  assert.deepEqual(await run(source), [1,4,5,7,8,9,6,2,4,5,7,8,9,6,3]);
});

test('ASSA call validates exact labels and rejects unsafe returns and recursion', async () => {
  assert.throws(() => parseQuestProgram('call 缺少\nend', {archiveAssa:true}), /第 1 行/);
  assert.throws(() => parseQuestProgram('call 买\nend\nlabel 买卖\nreturn', {archiveAssa:true}), /第 1 行/);
  await assert.rejects(run('return\nend'), /第 1 行.*返回/);
  await assert.rejects(run('call 循环\nend\nlabel 循环\ncall 循环\nreturn'), /超过.*指令/);
  assert.throws(() => parseQuestProgram('call 外\nend\nlabel 外\nreturn'), /第 1 行/);
  for (const line of ['call +2', 'call foo,bar', 'return extra']) assert.throws(() => parseQuestProgram(line, {archiveAssa:true}), /第 1 行/);
});
