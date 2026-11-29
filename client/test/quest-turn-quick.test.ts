import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';

function fixture() {
  let state: QuestView = {floor: 1, x: 2, y: 3, corrected: 0, moving: false, fighting: false, dialog: null, direction: 0, quickBattle: false};
  const calls: unknown[] = [];
  const port: QuestPort = {
    view: () => state, walk: () => 'blocked', interact: () => { calls.push('talk'); return null; }, reply: () => false, stop: () => {},
    turn: direction => {calls.push(['turn', direction]); state = {...state, direction}; return true;},
    setQuickBattle: enabled => {calls.push(['quick', enabled]); state = {...state, quickBattle: enabled}; return true;},
  };
  return {port, calls, set: (change: Partial<QuestView>) => {state = {...state, ...change};}};
}
async function run(source: string, port: QuestPort) {
  const p = parseQuestProgram(source);
  await runQuestSteps(p.steps, port, new AbortController().signal, undefined, p.lines);
}

test('compiles only evidenced zero-coordinate Chinese turns and explicit quick-battle values', () => {
  for (const [word, direction] of [['北',4],['东北',5],['東北',5],['东',6],['東',6],['东南',7],['東南',7],['南',0],['西南',1],['西',2],['西北',3]] as const)
    assert.deepEqual(parseQuestProgram(`W 0,0,${word}`).steps, [{kind:'assaTurn', direction}]);
  assert.deepEqual(parseQuestProgram('set 快速戰鬥,1\nset 快速战斗,0').steps, [{kind:'assaQuickBattle', enabled:true},{kind:'assaQuickBattle', enabled:false}]);
  for (const line of ['W 1,0,北','W 0,1,北','W 0,0,*北','W 0,0,北北','W 0,0,北,1','W2 0,0,北','set 快速战斗','set 快速战斗,2','set 快速战斗,-1','set 快速战斗,1,0','set 穿墙行走,1','nearpos'])
    assert.throws(() => parseQuestProgram(line), /第 1 行/, line);
});

test('turn sends only native turn and quick battle is set idempotently', async () => {
  const f = fixture();
  await run('W 0,0,北\nset 快速战斗,1\nset 快速战斗,1\nset 快速战斗,0', f.port);
  assert.deepEqual(f.calls, [['turn',4],['quick',true],['quick',false]]);
});

test('rejects busy or unavailable state before either native operation', async () => {
  for (const source of ['W 0,0,北','set 快速战斗,1']) {
    for (const change of [{moving:true},{fighting:true},{dialog:{} as any},{shop:{} as any},{direction:undefined},{quickBattle:undefined}]) {
      if (source.startsWith('W') && 'quickBattle' in change || source.startsWith('set') && 'direction' in change) continue;
      const f = fixture(); f.set(change); await assert.rejects(run(source, f.port)); assert.deepEqual(f.calls, []);
    }
  }
});

test('rejects unconfirmed native state and character or window changes after a call', async () => {
  for (const source of ['W 0,0,北','set 快速战斗,1']) {
    for (const change of [{}, {x:4}, {floor:2}, {corrected:1}, {moving:true}, {fighting:true}, {dialog:{} as any}, {shop:{} as any}]) {
      const f = fixture();
      if (source.startsWith('W')) f.port.turn = direction => {f.set({direction, ...change}); return true;};
      else f.port.setQuickBattle = enabled => {f.set({quickBattle:enabled, ...change}); return true;};
      if (!Object.keys(change).length) {
        if (source.startsWith('W')) f.port.turn = () => true; else f.port.setQuickBattle = () => true;
      }
      await assert.rejects(run(source, f.port));
    }
  }
});

test('rejects forged direction and setting values at runtime', async () => {
  const f = fixture();
  for (const step of [{kind:'assaTurn', direction:8},{kind:'assaTurn', direction:-1},{kind:'assaTurn', direction:1.5},{kind:'assaQuickBattle', enabled:2}])
    await assert.rejects(runQuestSteps([step as any], f.port, new AbortController().signal));
  assert.deepEqual(f.calls, []);
});


test('uppercase ASSA directions turn only at the requested coordinates', async () => {
  for (const [letter,direction] of [['A',4],['B',5],['C',6],['D',7],['E',0],['F',1],['G',2],['H',3]] as const) {
    assert.deepEqual(parseQuestProgram(`W 2,3,${letter}`).steps, [{kind:'assaTurn', direction,x:2,y:3}]);
    assert.deepEqual(parseQuestProgram(`W 0,0,${letter}`).steps, [{kind:'assaTurn', direction}]);
    const f = fixture(); await run(`W 2,3,${letter}`, f.port); assert.deepEqual(f.calls, [['turn',direction]]);
  }
  for (const source of ['W 2,3,a','W 2,3,*A','W 2,3,AA','W 2,3,I','W 1500,3,A','W 2,1500,A'])
    assert.throws(() => parseQuestProgram(source), /第 1 行/, source);
  for (const change of [{x:1}, {y:4}, {moving:true}, {fighting:true}, {dialog:{} as any}]) {
    const f=fixture(); f.set(change); await assert.rejects(run('W 2,3,E',f.port)); assert.deepEqual(f.calls,[]);
  }
  for (const step of [{kind:'assaTurn',direction:0,x:2},{kind:'assaTurn',direction:0,x:-1,y:3},{kind:'assaTurn',direction:0,x:2,y:1500}]) {
    const f=fixture(); await assert.rejects(runQuestSteps([step as any],f.port,new AbortController().signal)); assert.deepEqual(f.calls,[]);
  }
});

test('ASSA auto escape uses the task-local ordinary-encounter policy', async () => {
  assert.deepEqual(parseQuestProgram('set 自动逃跑,1\nset 自動逃跑,0').steps, [
    {kind:'stwAutoEscape',enabled:true},{kind:'stwAutoEscape',enabled:false},
  ]);
  for (const source of ['set 自动逃跑,2','set 自动逃跑','set 自动逃跑,1,0','set 自动逃跑,$x']) assert.throws(() => parseQuestProgram(source), /第 1 行/);
  const f = fixture(); const states: boolean[] = [];
  f.port.setStwAutoEscape = (enabled, signal) => {assert.equal(signal.aborted,false); states.push(enabled); return true;};
  await run('set 自动逃跑,1\nset 自动逃跑,0',f.port);
  assert.deepEqual(states,[true,false]);
});
