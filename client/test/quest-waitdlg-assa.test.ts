import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';

const dialog = {t: 'NpcWindow', id: 7, seq: 1, kind: 'message', text: 'hello', buttons: 1} as const;
const shop = {t: 'ShopWindow', id: 7, seq: 2, mode: 'buy', title: '巫女', msg: '', main: '', what: '', level: '', realy: '', full: '', stone: '', sellOnly: false, maxGold: 0, fame: 0, rest: 0, items: []} as const;
const idle: QuestView = {floor: 1, x: 1, y: 1, moving: false, fighting: false, corrected: 0, dialog: null};

test('compiles only evidenced ASSA waitdlg forms with bounded timeout branches', () => {
  assert.deepEqual(parseQuestProgram('say buy\nwaitdlg 巫女,1,5,-1\nwaitdlg ?,0,3,done\nlabel done\nend').steps.slice(1, 3), [
    {kind: 'assaWaitdlg', title: '巫女', timeout: 5000, onTimeout: 0, relative: true},
    {kind: 'assaWaitdlg', timeout: 3000, onTimeout: 3},
  ]);
  for (const text of ['waitdlg text,0,3', 'waitdlg ?,1,3', 'waitdlg 巫女,2,3', 'waitdlg 巫女,1,0', 'waitdlg 巫女,1,181', 'waitdlg 巫女,1,3,+0', 'waitdlg @name,1,3', 'waitdlg 巫女,1,3,missing', 'waitdlg 巫女,1,3,1']) assert.throws(() => parseQuestProgram(text), /第 1 行/, text);
});

function instance(initial: QuestView, onSay?: (current: QuestView) => QuestView, onDir?: (current: QuestView) => QuestView) {
  let current = initial, sent = 0;
  const port: QuestPort = {view: () => current, walk: () => 'blocked', interact: () => { current = onDir?.(current) ?? current; return 7; }, reply: () => false, say: () => { sent++; current = onSay?.(current) ?? current; return true; }, stop: () => {}};
  return {port, sent: () => sent};
}
async function run(source: string, port: QuestPort, progress: number[] = []) {
  const program = parseQuestProgram(source);
  for (const step of program.steps) if (step.kind === 'assaWaitdlg') step.timeout = 20;
  await runQuestSteps(program.steps, port, new AbortController().signal, i => progress.push(i), program.lines);
}

test('matches fresh shop or NPC windows from the current action only', async () => {
  for (const [source, onSay] of [['say buy\nwaitdlg 巫女,1,1\nend', (v: QuestView) => ({...v, shop})], ['say buy\nwaitdlg ?,0,1\nend', (v: QuestView) => ({...v, dialog})], ['say buy\nwaitdlg ?,0,1\nend', (v: QuestView) => ({...v, shop})]] as const) {
    const game = instance(idle, onSay); await run(source, game.port); assert.equal(game.sent(), 1);
  }
  const byDir = instance(idle, undefined, v => ({...v, shop}));
  await run('dir(2,1)\nwaitdlg 巫女,1,1\nend', byDir.port);
  const wrongNpc = instance(idle, undefined, v => ({...v, shop: {...shop, id: 8}}));
  await assert.rejects(run('dir(2,1)\nwaitdlg 巫女,1,1\nend', wrongNpc.port), /未收到/);
});

test('stale or wrong-title windows time out through only the explicit branch', async () => {
  for (const game of [instance(idle), instance(idle, v => ({...v, shop: {...shop, title: '别的'}}))]) {
    const progress: number[] = []; await run('say buy\nwaitdlg 巫女,1,1,+2\nend\nend', game.port, progress);
    assert.deepEqual(progress, [0, 1, 3]); assert.equal(game.sent(), 1);
  }
  await assert.rejects(run('waitdlg ?,0,1\nend', instance({...idle, shop}).port), /先.*say.*dir/);
});

test('open shop blocks movement and repeated interaction', async () => {
  for (const source of ['say buy', 'dir(2,1)', 'walkpos(2,1)']) {
    const game = instance({...idle, shop});
    await assert.rejects(run(source, game.port), /对话|商店|发言/);
    assert.equal(game.sent(), 0);
  }
});

test('does not reuse a prior observation or allow a wildcard wait to authorize a reply', async () => {
  const game = instance(idle, v => ({...v, dialog}));
  await assert.rejects(run('say buy\nwaitdlg ?,0,1\nbutton("OK")', game.port), /waitdlg/);
  const interrupted = instance(idle, v => ({...v, shop}));
  await assert.rejects(run('say buy\nifmap 2,+1\nwaitdlg 巫女,1,1\nend', interrupted.port), /先.*say.*dir/);
});

test('a window present at the action snapshot cannot satisfy a later wait', async () => {
  let reads = 0;
  const game = instance(idle);
  game.port.view = () => (++reads < 3 ? idle : {...idle, shop});
  await assert.rejects(run('dir(2,1)\nwaitdlg 巫女,1,1', game.port), /商店/);
});

test('bare confirmation replies only to the fresh NPC window from dir', async () => {
  for (const [name, mask, expected] of [['确定', 1, 1], ['確定', 4, 4]] as const) {
    let current: QuestView = idle; const replies: unknown[] = [];
    const port: QuestPort = {view: () => current, walk: () => 'blocked', interact: () => { current = {...current, dialog: {...dialog, buttons: mask}}; return 7; }, reply: (win, button, data) => { replies.push([win.id, win.seq, button, data]); current = {...current, dialog: {...dialog, seq: 2, text: '这朵花', buttons: 1}}; return true; }, stop: () => {}};
    await run(`dir(2,1)\nwaitdlg ?,0,1\nbutton ${name}\nwaitdlg("这朵花")\nbutton("OK")`, port);
    assert.deepEqual(replies, [[7, 1, expected, ''], [7, 2, 1, '']]);
  }
});

test('bare confirmation refuses ambiguous, replaced, unbound, and shop windows', async () => {
  for (const mask of [0, 5]) {
    let current: QuestView = idle, replies = 0;
    const port: QuestPort = {view: () => current, walk: () => 'blocked', interact: () => { current = {...current, dialog: {...dialog, buttons: mask}}; return 7; }, reply: () => { replies++; return true; }, stop: () => {}};
    await assert.rejects(run('dir(2,1)\nwaitdlg ?,0,1\nbutton 确定', port), /按钮|确定/); assert.equal(replies, 0);
  }
  const say = instance(idle, v => ({...v, dialog}));
  await assert.rejects(run('say buy\nwaitdlg ?,0,1\nbutton 确定', say.port), /dir|窗口/);
  const shopGame = instance(idle, undefined, v => ({...v, shop}));
  await assert.rejects(run('dir(2,1)\nwaitdlg ?,0,1\nbutton 确定', shopGame.port), /窗口/);
  let current: QuestView = idle, replies = 0;
  const port: QuestPort = {view: () => current, walk: () => 'blocked', interact: () => {current = {...current, dialog}; return 7;}, reply: () => {replies++; return true;}, stop: () => {}};
  const program = parseQuestProgram('dir(2,1)\nwaitdlg ?,0,1\nbutton 确定');
  await assert.rejects(runQuestSteps(program.steps, port, new AbortController().signal, i => {if (i === 2) current = {...current, dialog: {...dialog}};}), /窗口/);
  assert.equal(replies, 0);
  for (const bad of ['button *', 'button 确定,1', 'button YES', 'button 1']) assert.throws(() => parseQuestProgram(bad), /第 1 行/);
});

test('preflight diagnoses missing action prerequisites without claiming control-flow reachability', () => {
  assert.throws(() => parseQuestProgram('waitdlg ?,0,1\nend'), /第 1 行.*say.*dir/);
  assert.throws(() => parseQuestProgram('say hi\nwaitdlg ?,0,1\nbutton 确定'), /第 3 行.*dir/);
});
