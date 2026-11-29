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
  for (const text of ['waitdlg text,0,3', 'waitdlg ?,1,3', 'waitdlg 巫女,4,3', 'waitdlg 巫女,1,0', 'waitdlg 巫女,1,181', 'waitdlg 巫女,1,3,+0', 'waitdlg @name,1,3', 'waitdlg 巫女,1,3,missing', 'waitdlg 巫女,1,3,1']) assert.throws(() => parseQuestProgram(text), /第 1 行/, text);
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

test('stock line-two and line-three waits inspect only the requested NPC line', async () => {
  const source = 'dir(2,1)\ndelay 1\ndelay 1\ndelay 1\nwaitdlg 就是在这个加鲁卡全岛上,2,5,-4\nbutton 确定\nwaitdlg 巡回活动。,3,5\nbutton OK';
  let current: QuestView = idle, replies = 0;
  const port: QuestPort = {view: () => current, walk: () => 'blocked', stop() {},
    interact: () => { current = {...current, dialog: {...dialog, text: '\n加鲁卡巡回全岛活动，略称JOT\n就是在这个加鲁卡全岛上\n所举行的巡回活动。', buttons: 1}}; return 7; },
    reply: win => { replies++; current = {...current, dialog: {...win, seq: 2, text: '\n…根据公正审查的结果\n你参加的是“Ａ方案”的\n巡回活动。'}}; return true; }};
  await run(source, port);
  assert.equal(replies, 2);

  for (const text of ['就是在这个加鲁卡全岛上\n第二行', '第一行\n第二行\n就是在这个加鲁卡全岛上', '第一行', '\n第一行\n\n就是在这个加鲁卡全岛上']) {
    const game = instance(idle, undefined, v => ({...v, dialog: {...dialog, text}}));
    await assert.rejects(run('dir(2,1)\nwaitdlg 就是在这个加鲁卡全岛上,2,1', game.port), /未收到/);
  }
  const shopGame = instance(idle, v => ({...v, shop: {...shop, title: '就是在这个加鲁卡全岛上'}}));
  await assert.rejects(run('say buy\nwaitdlg 就是在这个加鲁卡全岛上,2,1', shopGame.port), /未收到/);
});

test('later-line waits take only the timeout branch and stop on cancellation', async () => {
  const progress: number[] = [];
  const game = instance(idle, undefined, v => ({...v, dialog: {...dialog, text: '第一行\n错误内容'}}));
  await run('dir(2,1)\nwaitdlg 目标,2,1,+2\nbutton OK\nend', game.port, progress);
  assert.deepEqual(progress, [0, 1, 3]);

  const controller = new AbortController(); let stops = 0, replies = 0;
  const program = parseQuestProgram('dir(2,1)\nwaitdlg 目标,3,5\nbutton OK');
  const fresh = instance(idle, undefined, v => ({...v, dialog: {...dialog, text: '第一行\n错误内容'}}));
  fresh.port.stop = () => { stops++; }; fresh.port.reply = () => { replies++; return true; };
  const running = runQuestSteps(program.steps, fresh.port, controller.signal);
  setTimeout(() => controller.abort(new Error('测试停止')), 5);
  await assert.rejects(running, /测试停止/);
  assert.equal(replies, 0); assert.equal(stops, 1);
});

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

test('runs consecutive same-NPC text windows with exact button masks', async () => {
  let current: QuestView = idle; const replies: number[] = [];
  const port: QuestPort = {view: () => current, walk: () => 'blocked', stop() {},
    interact: () => { current = {...current, dialog: {...dialog, text: '这是第一页\n其他文字', buttons: 32}}; return 7; },
    reply: (win, button) => {
      replies.push(button);
      const next = replies.length === 1 ? {seq: 2, text: '回到前页', buttons: 16} : replies.length === 2 ? {seq: 3, text: '请选择', buttons: 2} : {seq: 4, text: '谢谢', buttons: 1};
      current = {...current, dialog: {...win, ...next}}; return true;
    }};
  await run('dir(2,1)\nwaitdlg 第一頁,1,1\nbutton 下一页\nwaitdlg 回到前页,1,1\nbutton 上一页\nwaitdlg 请选择,1,1\nbutton 取消\nwaitdlg 谢谢,1,1\nbutton OK', port);
  assert.deepEqual(replies,[32,16,2,1]);
});

test('literal line one is not a whole-window substring and shop titles remain exact', async () => {
  const byDir = instance(idle, undefined, v => ({...v, dialog: {...dialog, text: 'first\nsecret', buttons: 1}}));
  await assert.rejects(run('dir(2,1)\nwaitdlg secret,1,1\nbutton OK',byDir.port),/未收到/);
  const wrongShop = instance(idle, v => ({...v, shop: {...shop, title: '巫女商店'}}));
  await assert.rejects(run('say buy\nwaitdlg 巫女,1,1',wrongShop.port),/未收到/);
});

test('bare buttons require the requested bit and a fresh matching window', async () => {
  for (const name of ['OK','下一页','上一页','取消']) {
    let current: QuestView = idle, replies = 0;
    const port: QuestPort = {view: () => current, walk: () => 'blocked', stop() {}, interact: () => {current = {...current, dialog: {...dialog,buttons: 4}}; return 7;}, reply: () => {replies++; return true;}};
    await assert.rejects(run(`dir(2,1)\nwaitdlg ?,0,1\nbutton ${name}`,port),/按钮/);
    assert.equal(replies,0);
  }
});

test('reply observation rejects stale duplicate, another NPC, movement and battle', async () => {
  for (const kind of ['same', 'duplicate', 'other', 'move', 'fight'] as const) {
    let current: QuestView = idle, replies = 0;
    const port: QuestPort = {view: () => current, walk: () => 'blocked', stop() {},
      interact: () => {current = {...current, dialog: {...dialog, text: '第一页', buttons: 32}}; return 7;},
      reply: win => {replies++; current = {...current,
        dialog: kind === 'same' ? win : kind === 'duplicate' ? {...win} : {...win, seq: 2, text: '第二页', id: kind === 'other' ? 8 : 7},
        x: kind === 'move' ? 2 : current.x, fighting: kind === 'fight'}; return true;}};
    await assert.rejects(run('dir(2,1)\nwaitdlg 第一页,1,1\nbutton 下一页\nwaitdlg 第二页,1,1\nbutton OK',port));
    assert.equal(replies,1,kind);
  }
});

test('does not recover authorization after an unrelated window replaces the reply', async () => {
  let current: QuestView = idle, replies = 0, reads = 0;
  const port: QuestPort = {walk: () => 'blocked', stop() {},
    view: () => { if (replies === 1 && ++reads === 2) current = {...current, dialog: {...dialog, seq: 3, text: '第二页', buttons: 1}}; return current; },
    interact: () => {current = {...current, dialog: {...dialog,text: '第一页',buttons: 32}}; return 7;},
    reply: () => {replies++; current = {...current, dialog: {...dialog,id: 8,seq: 2,text: '无关',buttons: 1}}; return true;}};
  await assert.rejects(run('dir(2,1)\nwaitdlg 第一页,1,1\nbutton 下一页\nwaitdlg 第二页,1,1\nbutton OK',port));
  assert.equal(replies,1);
});

test('English CANCEL alias uses the cancel button case insensitively', async () => {
  for (const alias of ['CANCEL','cancel']) {
    let current: QuestView = idle; const replies: number[] = [];
    const port: QuestPort = {view: () => current, walk: () => 'blocked', stop() {},
      interact: () => {current = {...current, dialog: {...dialog, buttons: 2}}; return 7;},
      reply: (_win, button) => {replies.push(button); return true;}};
    await run(`dir(2,1)\nwaitdlg ?,0,1\nbutton ${alias}`,port);
    assert.deepEqual(replies,[2]);
  }
});

test('print preserves the current NPC interaction before and after matching the window', async () => {
  for (const source of [
    'dir(2,1)\nprint 正在对话\nwaitdlg ?,0,1\nbutton 确定',
    'dir(2,1)\nwaitdlg ?,0,1\nprint 已收到对话\nbutton 确定',
  ]) {
    let current: QuestView = idle, replies = 0;
    const messages: string[] = [];
    const port: QuestPort = {view: () => current, walk: () => 'blocked', stop() {},
      interact: () => { current = {...current, dialog}; return 7; },
      printNotice: text => { messages.push(text); return true; },
      reply: () => { replies++; current = {...current, dialog:null}; return true; }};
    await run(source, port);
    assert.equal(replies, 1); assert.equal(messages.length, 1);
  }
});

test('clear screen preserves the current NPC observation and matched window', async () => {
  for (const source of ['dir(2,1)\ncls\nwaitdlg ?,0,1\nbutton 确定', 'dir(2,1)\nwaitdlg ?,0,1\ncls\nbutton 确定']) {
    let current: QuestView=idle, replies=0, cleared=0;
    const port: QuestPort={view:()=>current,walk:()=> 'blocked',stop(){},interact:()=>{current={...current,dialog};return 7;},
      clearChat:()=>{cleared++;return true;},reply:()=>{replies++;return true;}};
    await run(source,port); assert.equal(cleared,1);assert.equal(replies,1);
  }
});
