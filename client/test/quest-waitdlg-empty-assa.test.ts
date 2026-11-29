import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';

const idle: QuestView = {floor: 1, x: 1, y: 1, moving: false, fighting: false, corrected: 0, dialog: null};
const dialog = {t: 'NpcWindow', id: 7, seq: 1, kind: 'message', text: '第一页', buttons: 32} as const;
const shop = {t: 'ShopWindow', id: 7, seq: 1, mode: 'buy', title: '', msg: '', main: '', what: '', level: '', realy: '', full: '', stone: '', sellOnly: false, maxGold: 0, fame: 0, rest: 0, items: []} as const;

async function run(source: string, port: QuestPort, progress: number[] = []) {
  const program = parseQuestProgram(source);
  for (const step of program.steps) if (step.kind === 'assaWaitdlg') step.timeout = 20;
  await runQuestSteps(program.steps, port, new AbortController().signal, i => progress.push(i), program.lines);
}

test('empty first-line wait accepts the next fresh NPC page and its valid button', async () => {
  let current = idle; const replies: number[] = [];
  const port: QuestPort = {view: () => current, walk: () => 'blocked', stop() {},
    interact: () => {current = {...current, dialog}; return 7;},
    reply: (win, button) => {replies.push(button); current = {...current, dialog: {...win, seq: 2, text: '完全不同的后续内容', buttons: 1}}; return true;}};
  await run('dir(2,1)\nwaitdlg 第一页,1,1\nbutton 下一页\nwaitdlg ,1,1\nbutton OK', port);
  assert.deepEqual(replies, [32, 1]);
});

test('empty first-line wait requires a fresh matching NPC and takes its timeout branch', async () => {
  for (const window of [null, {...dialog, id: 8}]) {
    let current = idle; let replies = 0; const progress: number[] = [];
    const port: QuestPort = {view: () => current, walk: () => 'blocked', stop() {},
      interact: () => {current = {...current, dialog: window}; return 7;},
      reply: () => {replies++; return true;}};
    await run('dir(2,1)\nwaitdlg ,1,1,+2\nbutton OK\nend', port, progress);
    assert.deepEqual(progress, [0, 1, 3]); assert.equal(replies, 0);
  }
});

test('empty first-line wait does not authorize a shop or unbound NPC reply', async () => {
  let current = idle, replies = 0;
  const shopPort: QuestPort = {view: () => current, walk: () => 'blocked', stop() {},
    interact: () => {current = {...current, shop}; return 7;}, reply: () => {replies++; return true;}};
  await assert.rejects(run('dir(2,1)\nwaitdlg ,1,1\nbutton OK', shopPort), /未收到/);
  const sayPort: QuestPort = {view: () => current, walk: () => 'blocked', stop() {}, interact: () => 7,
    say: () => {current = {...idle, dialog}; return true;}, reply: () => {replies++; return true;}};
  current = idle;
  await assert.rejects(run('say hi\nwaitdlg ,1,1\nbutton OK\ndir(2,1)', sayPort), /窗口|dir/);
  assert.equal(replies, 0);
});

test('empty content is restricted to evidenced first-line form', () => {
  for (const text of ['waitdlg ,0,1', 'waitdlg ,2,1', 'waitdlg ,3,1', 'waitdlg ,1,0', 'waitdlg ,1,181'])
    assert.throws(() => parseQuestProgram('dir(2,1)\n' + text), /第 2 行/, text);
});
