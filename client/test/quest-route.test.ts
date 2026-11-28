import assert from "node:assert/strict";
import { runQuestRoute, type QuestView, type QuestPort } from "../src/quest-runner.ts";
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
const moving=fixture();
moving.port.walk=()=>"loading";
const stop=new AbortController();
setTimeout(()=>stop.abort(new Error("途中停止")),50);
await assert.rejects(runQuestRoute([warp],p(1,0,0),moving.port,stop.signal),/途中停止/);
assert.equal(moving.stopped(),1);
