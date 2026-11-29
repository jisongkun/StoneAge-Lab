import assert from "node:assert/strict";
import test from "node:test";
import { runQuestSteps, type QuestPort, type QuestView } from "../src/quest-runner.ts";
import { parseQuestProgram } from "../src/quest-script.ts";

const code = 'stwguard(100,472,298)\nfindpath(472,291)';
function scene(open = false, outcome = "win") {
  let visible = !open;
  let player: QuestView = {floor:100, x:472, y:298, moving:false, fighting:false, corrected:0, floorRevision:1, dialog:null};
  const events: string[] = [];
  const port: QuestPort = {
    view: () => player,
    stwGuardActor: () => visible ? 15 : null,
    interact() {
      events.push("talk");
      player = {...player, dialog:{t:"NpcWindow", id:15, seq:281, kind:"message", buttons:12, text:"如果能赢过我的话就让你通过。要决胜负吗？"}};
      return 15;
    },
    reply(window, button) {
      assert.equal(window, player.dialog);
      assert.equal(button, 4);
      events.push("yes");
      player = {...player, dialog:null};
      return true;
    },
    async fightStwGuard(_target, start) {
      await start();
      if (outcome !== "win") throw Error("未打赢守卫");
      events.push("win");
      visible = false;
    },
    walk(x,y) {
      assert.equal(visible,false);
      events.push("walk");
      player = {...player,x,y};
      return "started";
    },
    stop() {},
  };
  return {port,events};
}

async function run(port: QuestPort) {
  const {steps, lines} = parseQuestProgram(code);
  await runQuestSteps(steps, port, new AbortController().signal, undefined, lines);
}

test("STW crossing starts a native challenge once and leaves subsequent walking to the game", async () => {
  const closed = scene();
  await run(closed.port);
  assert.deepEqual(closed.events, ["talk","yes","win","walk"]);
  const open = scene(true);
  await run(open.port);
  assert.deepEqual(open.events, ["walk"]);
});

test("STW crossing stops on an unsuccessful fight or unknown guard", async () => {
  const failed = scene(false, "escape");
  await assert.rejects(run(failed.port), /第 1 行.*未打赢守卫/);
  assert.deepEqual(failed.events, ["talk","yes"]);
  const unknown = scene();
  unknown.port.stwGuardActor = () => undefined;
  await assert.rejects(run(unknown.port), /第 1 行.*守卫/);
  assert.deepEqual(unknown.events, []);
  assert.throws(() => parseQuestProgram('stwguard(100,472,299)'), /第 1 行/);
});
