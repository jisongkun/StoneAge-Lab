import assert from 'node:assert/strict';
import test from 'node:test';
import {runQuestSteps, type QuestPort, type QuestView} from '../src/quest-runner.ts';
import {parseQuestProgram} from '../src/quest-script.ts';

const step = 'stwwarpbranch 10004,24,33,10005,47,23,retry';
const source = (branch = step) => `stwmapwait 30\n${branch}\nend\nlabel retry\nend`;

function fixture(result: (view: QuestView) => ReturnType<QuestPort['walk']>) {
  const view: QuestView = {floor:10004, x:23, y:33, moving:false, fighting:false, corrected:0, floorRevision:7, dialog:null};
  const visits: number[] = [];
  let walks = 0;
  const port: QuestPort = {
    view: () => view,
    walk(x, y) {
      assert.deepEqual([x, y], [24, 33]);
      walks++;
      return result(view);
    },
    interact: () => null,
    reply: () => false,
    stop() {},
  };
  async function run(signal = new AbortController().signal) {
    const program = parseQuestProgram(source(), {archiveStw:true});
    await runQuestSteps(program.steps, port, signal, index => visits.push(program.lines[index]), program.lines);
  }
  return {run, visits, walks: () => walks, view};
}

test('STW warp branch requires archive parsing, different floors and an exact target label', () => {
  const {steps, lines} = parseQuestProgram(source(), {archiveStw:true});
  assert.deepEqual(steps[1], {kind:'stwWarpBranch', floor:10004, x:24, y:33, destination:10005, landingX:47, landingY:23, target:3});
  assert.equal(lines[1], 2);
  assert.throws(() => parseQuestProgram(source()), /第 2 行/);
  for (const changed of [step.replace('10005', '10004'), step.replace(',47,', ',1500,'), step.replace(',retry', ',missing')]) {
    assert.throws(() => parseQuestProgram(source(changed), {archiveStw:true}), /第 2 行/);
  }
});

test('a fresh native landing succeeds without taking the failure branch', async () => {
  const testCase = fixture(view => {
    Object.assign(view, {x:47,y:23,floor:10005,floorRevision:8});
    return 'started';
  });
  await testCase.run();
  assert.deepEqual(testCase.visits, [1, 2, 3]);
  assert.equal(testCase.walks(), 1);
});

test('a native still-idle timeout takes the original failure label exactly once', async () => {
  const testCase = fixture(view => {
    Object.assign(view, {x:24,y:33});
    return 'started';
  });
  await testCase.run();
  assert.deepEqual(testCase.visits, [1, 2, 4, 5]);
  assert.equal(testCase.walks(), 1);
});

test('a native alternate landing reports both locations and never runs the old-floor retry', async () => {
  const testCase = fixture(view => {
    Object.assign(view, {x:14,y:19,floor:7015,floorRevision:8});
    return 'started';
  });
  await assert.rejects(testCase.run(), /第 2 行.*地图 7015（14,19）.*地图 10005（47,23）/);
  assert.deepEqual(testCase.visits, [1, 2]);
  assert.equal(testCase.walks(), 1);
});

test('wrong floors, landings, corrections and pending movement stop on the original map line', async () => {
  const unsafe = [
    {floor:10003, floorRevision:8, x:47, y:23}, {floor:10005, floorRevision:8, x:46, y:23},
    {floor:10005, x:47, y:23}, {floorRevision:8}, {corrected:1}, {moving:true},
  ];
  for (const update of unsafe) {
    const testCase = fixture(view => { Object.assign(view, update); return 'started'; });
    await assert.rejects(testCase.run(), /第 2 行/);
    assert.deepEqual(testCase.visits, [1, 2], JSON.stringify(update));
  }
  const controller = new AbortController();
  const cancelled = fixture(() => { controller.abort(new Error('玩家停止')); return 'loading'; });
  await assert.rejects(cancelled.run(controller.signal), /玩家停止/);
  assert.deepEqual(cancelled.visits, [1, 2]);
});
