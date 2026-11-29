import test from "node:test";
import assert from "node:assert/strict";
import { scanStwScript } from "../tools/stw-script.ts";

const variants = [
  {say:"飞掉你",direction:"南",click:"244 315",restoreFirst:false},
  {say:"飞掉你",direction:"南",click:"249 308",restoreFirst:false},
  {say:"看我飞掉你",direction:undefined,click:"253 312",restoreFirst:true},
] as const;

function lines(c: typeof variants[number]) {
  return ["地图 200", "坐标 479 506", ...(c.direction ? [`人物方向 ${c.direction}`] : []),
    `对话 ${c.say}`, "对话框", "延迟 500", "取消 自动逃跑", "延迟 500", `左按 ${c.click}`,
    "延迟 1000", ...(c.restoreFirst ? ["设定 自动逃跑", "坐标 479 508"] : ["坐标 479 508", "设定 自动逃跑"]), "结束"];
}

test("the three original Ganzo dialogs disable escape before the verified native battle", () => {
  for(const variant of variants) {
    const source=lines(variant), result=scanStwScript(source.join("\n"));
    assert.ok(result.candidate,JSON.stringify(result.lines.filter(line=>line.status==="blocked")));
    const guard=result.candidate.steps.findIndex(step=>step.kind==="stwGuard");
    assert.deepEqual(result.candidate.steps[guard],{kind:"stwGuard",floor:200,x:479,y:506});
    assert.equal(result.candidate.lines[guard],source.indexOf(`左按 ${variant.click}`)+1);
    assert.ok(result.candidate.steps.slice(0,guard).some(step=>step.kind==="stwAutoEscape"&&!step.enabled));
    assert.ok(result.candidate.steps.slice(guard+1).some(step=>step.kind==="walk"&&step.x===479&&step.y===508));
  }
});

test("unrelated dialog, location, escape setting or subsequent movement remain blocked", () => {
  const base=lines(variants[0]);
  for(const [oldLine,newLine] of [["地图 200","地图 201"],["坐标 479 506","坐标 479 507"],
    ["人物方向 南","人物方向 北"],["对话 飞掉你","对话 你好"],["对话框","对话框 拒绝"],
    ["取消 自动逃跑","设定 自动逃跑"],["左按 244 315","左按 245 315"],
    ["坐标 479 508","坐标 479 509"],["延迟 500","错误跳转 失败"]] as const) {
    const modified=[...base];modified[modified.indexOf(oldLine)]=newLine;
    assert.equal(scanStwScript(modified.join("\n")).lines[base.indexOf("左按 244 315")].status,"blocked",newLine);
  }
});
