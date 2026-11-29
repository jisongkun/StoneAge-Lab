import assert from "node:assert/strict";
import test from "node:test";
import {scanStwScript} from "../tools/stw-script.ts";
import {indexStwWarps} from "../tools/stw-warp-index.ts";

const rows = [
  {Floor:30621,X:7,Y:23,ToFloor:30621,ToX:8,ToY:4,Free:""},
  {Floor:30622,X:16,Y:25,ToFloor:30622,ToX:7,ToY:13,Free:""},
  {Floor:30618,X:7,Y:42,ToFloor:30618,ToX:43,ToY:20,Free:""},
  {Floor:30618,X:7,Y:23,ToFloor:30618,ToX:10,ToY:11,Free:""},
  {Floor:30694,X:69,Y:56,ToFloor:30694,ToX:38,ToY:49,Free:""},
  {Floor:30628,X:43,Y:40,ToFloor:30620,ToX:34,ToY:20,Free:""},
];
const cases = [
  {source:["地图 30621","坐标 8 23","左按 89 405","坐标 16 4","结束"], step:{kind:"stwTileWarp",floor:30621,x:8,y:23,enterX:7,enterY:23,landingX:8,landingY:4}},
  {source:["地图 30622","坐标 17 25","左按 37 348","坐标 7 14","结束"], step:{kind:"stwTileWarp",floor:30622,x:17,y:25,enterX:16,enterY:25,landingX:7,landingY:13}},
  {source:["地图 30618","坐标 8 42","左按 53 289","坐标 40 23","坐标 8 23","左按 65 247","坐标 14 13","结束"], step:{kind:"stwTileWarp",floor:30618,x:8,y:42,enterX:7,enterY:42,landingX:43,landingY:20}},
  {source:["地图 30694","坐标 69 57","左按 284 213","坐标 38 49","结束"], step:{kind:"stwTileWarp",floor:30694,x:69,y:57,enterX:69,enterY:56,landingX:38,landingY:49}},
] as const;

test("archived maze and wind clicks traverse verified native portals",()=>{
  for (const {source,step} of cases) {
    const result=scanStwScript(source.join("\n"),indexStwWarps(rows));
    assert.ok(result.candidate,JSON.stringify(result.lines.filter(x=>x.status==="blocked")));
    assert.deepEqual(result.candidate.steps.find(x=>x.kind==="stwTileWarp"),step);
  }
});

test("unmatched, ambiguous, conditional and interrupted clicks stay blocked",()=>{
  const base=cases[0].source.join("\n");
  for(const source of [base.replace("30621","30620"),base.replace("89 405","90 405"),base.replace("8 23","8 24"),base.replace("16 4","16 5"),base.replace("左按 89 405","标记 中断\n左按 89 405"),base.replace("坐标 16 4","错误跳转 未知\n坐标 16 4")])
    assert.equal(scanStwScript(source,indexStwWarps(rows)).lines.find(x=>x.command==="左按")?.status,"blocked");
  for(const data of [[],[{...rows[0],Free:"ITEM=1"}],[rows[0],{...rows[0],ToX:9}]])
    assert.equal(scanStwScript(base,indexStwWarps(data)).lines[2].status,"blocked");
  assert.equal(scanStwScript(base).lines[2].status,"blocked");
});

test("terminal seal chamber click verifies the cross-floor warp",()=>{
  const source=["地图 30628","坐标 43 41","延迟 300","左按 161 39","对话 已经到达目的地","结束"].join("\n");
  const result=scanStwScript(source,indexStwWarps(rows));
  assert.ok(result.candidate);
  assert.deepEqual(result.candidate.steps.slice(3,6),[{kind:"waitmap",floor:30628,timeout:5000},{kind:"walk",x:43,y:40,timeout:180000},{kind:"waitmap",floor:30620,timeout:180000}]);
  for (const changed of [source.replace("43 41","43 42"),source.replace("161 39","161 40"),source.replace("已经到达目的地","其他"),source.replace("对话 已经到达目的地","错误跳转 失败\n对话 已经到达目的地")])
    assert.equal(scanStwScript(changed,indexStwWarps(rows)).lines.find(x=>x.command==="左按")?.status,"blocked");
});

test("the alternate seal floors use their own verified portal destinations",()=>{
  const alternates = [
    {Floor:30611,X:7,Y:23,ToFloor:30611,ToX:8,ToY:4,Free:"",from:"8 23",click:"89 405",next:"16 4"},
    {Floor:30612,X:16,Y:25,ToFloor:30612,ToX:7,ToY:13,Free:"",from:"17 25",click:"37 348",next:"7 14"},
    {Floor:30613,X:26,Y:29,ToFloor:30613,ToX:34,ToY:8,Free:"",from:"26 28",click:"619 290",next:"33 9"},
    {Floor:30614,X:43,Y:20,ToFloor:30614,ToX:7,ToY:42,Free:"",from:"42 21",click:"177 36",next:"7 43"},
    {Floor:30615,X:7,Y:23,ToFloor:30615,ToX:8,ToY:4,Free:"",from:"8 23",click:"89 405",next:"16 4"},
    {Floor:30616,X:16,Y:25,ToFloor:30616,ToX:7,ToY:13,Free:"",from:"17 25",click:"37 348",next:"7 14"},
    {Floor:30617,X:26,Y:29,ToFloor:30617,ToX:34,ToY:8,Free:"",from:"26 28",click:"619 290",next:"33 9"},
    {Floor:30618,X:43,Y:20,ToFloor:30618,ToX:7,ToY:42,Free:"",from:"42 21",click:"177 36",next:"7 43"},
  ];
  for(const row of alternates){
    const source=[`地图 ${row.Floor}`,`坐标 ${row.from}`,`左按 ${row.click}`,`坐标 ${row.next}`,"结束"].join("\n");
    assert.equal(scanStwScript(source,indexStwWarps([row])).lines[2].status,"supported",String(row.Floor));
  }
  const exit={Floor:30618,X:43,Y:40,ToFloor:30619,ToX:34,ToY:20,Free:""};
  const source=["地图 30618","坐标 43 41","左按 161 39","对话 已经到达目的地","结束"].join("\n");
  const result=scanStwScript(source,indexStwWarps([exit]));
  assert.ok(result.candidate);
  assert.ok(result.candidate.steps.some(step=>step.kind==="waitmap"&&step.floor===30619));
});

test("a previous native cross-floor warp cannot establish the old floor for a later maze click",()=>{
  const data=[...rows,{Floor:30621,X:1,Y:1,ToFloor:30622,ToX:8,ToY:23,Free:""}];
  const source=["地图 30621","坐标 0 1","切换地图 1 1","坐标 8 23","左按 89 405","坐标 16 4","结束"].join("\n");
  assert.equal(scanStwScript(source,indexStwWarps(data)).lines[4].status,"blocked");
});

test("coordinate walks onto known cross-floor or ambiguous portals break floor inference",()=>{
  const source=["地图 30621","坐标 1 1","坐标 8 23","左按 89 405","坐标 16 4","结束"].join("\n");
  const cross={Floor:30621,X:1,Y:1,ToFloor:30622,ToX:8,ToY:23,Free:""};
  for(const data of [[...rows,cross],[...rows,{...cross,Free:"ITEM=1"}],[...rows,cross,{...cross,ToFloor:30623}]])
    assert.equal(scanStwScript(source,indexStwWarps(data)).lines[3].status,"blocked");
});
