import assert from "node:assert/strict";
import test from "node:test";
import { runQuestSteps, type QuestPort, type QuestView } from "../src/quest-runner.ts";
import { parseQuestProgram } from "../src/quest-script.ts";

const source = "stwwarp(300,102,228)\nfindpath(108,226)";

function fixture(landing: "valid" | "unacknowledged" | "wrong" | "denied") {
  let position: QuestView = {floor:300,x:102,y:228,moving:false,fighting:false,corrected:0,floorRevision:7,dialog:null};
  const events: string[] = [];
  const port: QuestPort = {
    view: () => position,
    interact(x,y) {
      assert.deepEqual([x,y],[103,228]);
      events.push("talk");
      const denied = landing === "denied";
      position = {...position,dialog:{t:"NpcWindow",id:45,seq:271,buttons:denied ? 1 : 12,kind:"message",
        text:denied ? "没有接受精灵们加护的人不能继续前进。" : "你要继续前进的话，就请进吧。"}};
      return 45;
    },
    reply(window,button) {
      assert.equal(window,position.dialog);
      assert.equal(button,4);
      position = {...position, dialog:null};
      events.push("yes");
      setTimeout(() => {
        if (landing === "unacknowledged") return;
        position = {...position,x:landing === "valid" ? 105 : 106,y:228,floorRevision:8};
        events.push("arrival");
      },30);
      return true;
    },
    walk(x,y) { events.push("walk"); position = {...position,x,y}; return "started"; },
    stop() {},
  };
  return {port,events};
}

async function run(port: QuestPort, signal = new AbortController().signal) {
  const {steps,lines} = parseQuestProgram(source);
  await runQuestSteps(steps,port,signal,undefined,lines);
}

test("STW same-floor WarpMan awaits the native arrival revision and landing before walking", async () => {
  const {port,events} = fixture("valid");
  await run(port);
  assert.deepEqual(events,["talk","yes","arrival","walk"]);
});

test("STW WarpMan neither confirms refusal nor walks after an incorrect or absent arrival", async () => {
  const denied = fixture("denied");
  await assert.rejects(run(denied.port),/第 1 行.*允许通行/);
  assert.deepEqual(denied.events,["talk"]);
  const wrong = fixture("wrong");
  await assert.rejects(run(wrong.port),/第 1 行.*落点/);
  assert.deepEqual(wrong.events,["talk","yes","arrival"]);
  const noArrival = fixture("unacknowledged");
  await assert.rejects(run(noArrival.port, AbortSignal.timeout(100)), /timeout|timed out/i);
  assert.deepEqual(noArrival.events,["talk","yes"]);
  assert.throws(() => parseQuestProgram("stwwarp(300,103,228)"), /第 1 行/);
});

test("archive scripts can retain and run 900 steps while user-entered programs keep their existing cap", async () => {
  const long = Array(900).fill("findpath(102,228)").join("\n");
  const {steps,lines} = parseQuestProgram(long,{archiveStw:true});
  const {port,events} = fixture("valid");
  let lastLine = 0;
  await runQuestSteps(steps,port,new AbortController().signal,index => { lastLine = lines[index]; },lines);
  assert.equal(lastLine,900);
  assert.deepEqual(events,[]);
  assert.throws(() => parseQuestProgram(long), /128/);
});
