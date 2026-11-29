import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram } from '../src/quest-script.ts';
import { parseAssaNoticeLine } from '../src/quest-assa.ts';

test('archived Chinese bracketed names survive in confirmation messages', () => {
  assert.deepEqual(parseQuestProgram('msg 和[汉斯]说话接任务并拿到启动石,然后请继续脚本\nend').steps, [
    {kind: 'stwNotice', text: '和[汉斯]说话接任务并拿到启动石,然后请继续脚本'}, {kind: 'end'},
  ]);
  assert.deepEqual(parseQuestProgram('msg 设置自动丢弃[海水|草]||继续\nend').steps[0],
    {kind: 'stwNotice', text: '设置自动丢弃[海水\n草]\n\n继续'});
});

test('unknown bracket syntax and print options remain blocked', () => {
  for (const line of ['msg [name]', 'msg [汉斯', 'msg 汉斯]', 'msg [[汉斯]]', 'msg [$name]', 'print [汉斯]']) {
    assert.equal(parseAssaNoticeLine(line), null, line);
  }
});
