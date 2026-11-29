import assert from "node:assert/strict";
import { runQuestRoute, type QuestView, type QuestPort } from "../src/quest-runner.ts";
import * as questRunner from "../src/quest-runner.ts";
import type { RouteSegment } from "../src/proto.gen.ts";

const p = (floor:number,x:number,y:number) => ({floor,x,y});
const warp: RouteSegment = {kind:"warp", from:p(1,0,0), enter:p(1,1,0), to:p(1,4,0)};
const walk: RouteSegment = {kind:"walk", from:p(1,4,0), enter:p(1,5,0), to:p(1,5,0)};
function fixture() {
 let v:QuestView = {floor:1,x:0,y:0,moving:false,fighting:false,corrected:0, floorRevision:0,dialog:null};
 let stopped=0;
 const port:QuestPort = {view:()=>v, walk(x,y) { if(x===1) v={...v,x:4,y:0,floorRevision:v.floorRevision+1}; else v={...v,x,y}; return "started"; }, interact:()=>null, reply:()=>false, stop:()=>{stopped++;}};
 return {port, current:()=>v, stopped:()=>stopped, set:(next:QuestView)=>{v=next;}};
}
const ok=fixture();
await runQuestRoute([warp,walk],p(1,0,0),ok.port,new AbortController().signal);
assert.equal(ok.current().x,5);
assert.equal(ok.stopped(),1);
const wrong=fixture();
wrong.set({...wrong.current(), x:2});
await assert.rejects(runQuestRoute([warp],p(1,0,0),wrong.port,new AbortController().signal),/位置/);
const aborted=fixture();
const controller=new AbortController(); controller.abort(new Error("停止"));
await assert.rejects(runQuestRoute([warp],p(1,0,0),aborted.port,controller.signal),/停止/);
assert.equal(aborted.stopped(),1);

const obstacle=fixture();
obstacle.port.walk=()=>"blocked";
await assert.rejects(runQuestRoute([warp],p(1,0,0),obstacle.port,new AbortController().signal),/受阻/);
assert.equal(obstacle.stopped(),1);
const misplaced=fixture();
misplaced.port.walk=()=>{misplaced.set({...misplaced.current(), x:3, floorRevision:1}); return "started";};
await assert.rejects(runQuestRoute([warp,walk],p(1,0,0),misplaced.port,new AbortController().signal),/落点/);
const noFloorEvent=fixture();
noFloorEvent.port.walk=()=>{noFloorEvent.set({...noFloorEvent.current(),x:4});return "started";};
await assert.rejects(runQuestRoute([warp,walk],p(1,0,0),noFloorEvent.port,new AbortController().signal),/位置/);

const conditional = fixture();
conditional.set({...conditional.current(),floor:60337,x:11,y:9});
const gate = p(60337,11,8), landing = p(60336,10,13);
let gateSteps = 0;
conditional.port.walk = (x, y, direct) => {
  gateSteps++;
  assert.deepEqual([x, y, direct],[gate.x, gate.y, true]);
  conditional.set({...conditional.current(),...landing,floorRevision:1});
  return "started";
};
await assert.rejects(questRunner.runQuestWarp(p(60337,11,7), landing, conditional.port, new AbortController().signal), /相邻/);
assert.equal(gateSteps, 0);
await questRunner.runQuestWarp(gate, landing, conditional.port, new AbortController().signal);
assert.equal(gateSteps, 1);
assert.equal(conditional.current().floor, 60336);

const moving=fixture();
moving.port.walk=()=>"loading";
const stop=new AbortController();
setTimeout(()=>stop.abort(new Error("途中停止")),50);
await assert.rejects(runQuestRoute([warp],p(1,0,0),moving.port,stop.signal),/途中停止/);
assert.equal(moving.stopped(),1);

// A battle invalidates the old route. Wait for the player's battle to finish,
// then plan from the new position; no automatic battle choice is made.
const battleFixture = fixture();
let plans = 0, moves = 0, waiting = false;
battleFixture.port.walk = () => {
  moves++;
  if (moves === 1) battleFixture.set({...battleFixture.current(), fighting:true, x:2});
  else battleFixture.set({...battleFixture.current(), x:3});
  return "started";
};
const { retryQuestRouteAfterBattle } = await import("../src/quest-runner.ts");
const battleController = new AbortController();
const recovering = retryQuestRouteAfterBattle(async () => {
  plans++;
  const from = p(1, plans === 1 ? 0 : 2, 0);
  const to = p(1, plans === 1 ? 1 : 3, 0);
  await runQuestRoute([{kind:"walk",from,enter:to,to}], from, battleFixture.port, battleController.signal);
}, battleFixture.port, battleController.signal, () => { waiting = true; });
await new Promise(resolve => setTimeout(resolve, 120));
assert.equal(waiting, true);
assert.equal(plans, 1);
assert.equal(moves, 1);
battleFixture.set({...battleFixture.current(), fighting:false});
await recovering;
assert.equal(plans, 2);
assert.equal(moves, 2);
assert.equal(battleFixture.current().x, 3);

const cancelBattle = fixture();
cancelBattle.port.walk = () => { cancelBattle.set({...cancelBattle.current(), fighting:true}); return "started"; };
let retries = 0;
const cancellation = new AbortController();
const pending = retryQuestRouteAfterBattle(async () => { retries++; await runQuestRoute([{kind:"walk",from:p(1,0,0),enter:p(1,1,0),to:p(1,1,0)}],p(1,0,0),cancelBattle.port,cancellation.signal); }, cancelBattle.port, cancellation.signal);
setTimeout(() => cancellation.abort(new Error("手动停止")), 100);
await assert.rejects(pending, /手动停止/);
assert.equal(retries, 1);

const limited = fixture();
let attempts = 0;
limited.port.walk = () => { limited.set({...limited.current(), fighting:true}); setTimeout(() => limited.set({...limited.current(), fighting:false}), 70); return "started"; };
await assert.rejects(retryQuestRouteAfterBattle(async () => {
  attempts++;
  await runQuestRoute([{kind:"walk",from:p(1,0,0),enter:p(1,1,0),to:p(1,1,0)}],p(1,0,0),limited.port,new AbortController().signal);
}, limited.port, new AbortController().signal), /战斗次数过多/);
assert.equal(attempts,4);

const lost = fixture();
let present = true, lostAttempts = 0;
lost.port.view = () => present ? lost.current() : null;
lost.port.walk = () => { lost.set({...lost.current(), fighting:true}); setTimeout(() => { present = false; }, 70); return "started"; };
await assert.rejects(retryQuestRouteAfterBattle(async () => {
  lostAttempts++;
  await runQuestRoute([{kind:"walk",from:p(1,0,0),enter:p(1,1,0),to:p(1,1,0)}],p(1,0,0),lost.port,new AbortController().signal);
},lost.port,new AbortController().signal), /离开游戏/);
assert.equal(lostAttempts,1);
