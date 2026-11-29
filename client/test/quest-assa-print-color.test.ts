import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAssaNoticeLine, scanAssaScript } from '../src/quest-assa.ts';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort } from '../src/quest-runner.ts';

test('colored ASSA print sends literal text and its color to the display port', async () => {
  const source = 'print 请带上不可思议的贝壳,4\nprint 你已经过这任务了,10\nprint 普通提示\nend';
  const program = parseQuestProgram(source, {archiveAssa: true});
  const notices: unknown[] = [];
  const port: QuestPort = {view: () => ({floor: 1, x: 1, y: 1, moving: false, fighting: false, corrected: 0, dialog: null}),
    walk: () => 'blocked', interact: () => null, reply: () => false, stop: () => {},
    printNotice: (text, color) => {notices.push([text, color]); return true;}};
  await runQuestSteps(program.steps, port, new AbortController().signal);
  assert.deepEqual(notices, [['请带上不可思议的贝壳', 4], ['你已经过这任务了', 10], ['普通提示', undefined]]);
  assert.deepEqual(scanAssaScript('print 坐标(94,97),4').instructions[0].args, ['坐标(94,97)', '4']);
});

test('print color accepts only one valid literal color without coordinates or variables', () => {
  assert.deepEqual(parseAssaNoticeLine('print 偶伍轉了，Let\'go！,0'), {kind: 'print', text: "偶伍轉了，Let'go！", color: 0});
  for (const line of ['print 文字,11', 'print 文字,-1', 'print 文字,01', 'print 文字,4,1,2', 'print 文字,$color', 'print $x,4', 'print 文字,4\'注释', 'print ,4']) {
    assert.equal(parseAssaNoticeLine(line), null, line);
    assert.throws(() => parseQuestProgram(`${line}\nend`, {archiveAssa: true}), /第 1 行/, line);
  }
});
