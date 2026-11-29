import assert from "node:assert/strict";
import test from "node:test";
import { scanStwScript } from "../tools/stw-script.ts";
import { runQuestSteps, type QuestPort, type QuestView } from "../src/quest-runner.ts";

const view: QuestView = {floor:1,x:1,y:1,moving:false,fighting:false,corrected:0,dialog:null};
const port: QuestPort = {view:() => view,walk:() => "blocked",interact:() => null,reply:() => false,stop() {}};

async function execute(source: string) {
  const result = scanStwScript(source);
  assert.ok(result.candidate, JSON.stringify(result));
  const visited: number[] = [];
  await runQuestSteps(result.candidate.steps,port,new AbortController().signal,index => visited.push(result.candidate!.lines[index]),result.candidate.lines);
  return visited;
}

test("STW subroutines return to each call site, including nested calls", async () => {
  const source = "调用 外\n调用 外\n结束\n标记 外\n调用 内\n返回\n标记 内\n延迟 1\n返回";
  assert.deepEqual(await execute(source),[1,4,5,7,8,9,6,2,4,5,7,8,9,6,3]);
});

test("STW calls require unique exact labels and returns require an active call", async () => {
  for (const source of ["调用 缺少\n结束", "调用 foo,bar\n结束", "返回 extra\n结束", "调用 相同\n结束\n标记 相同\n返回\n标记 相同\n返回"]) {
    assert.equal(scanStwScript(source).candidate,undefined,source);
  }
  await assert.rejects(execute("返回\n结束"),/第 1 行.*返回/);
  await assert.rejects(execute("调用 循环\n结束\n标记 循环\n调用 循环\n返回"),/超过.*指令/);
});
