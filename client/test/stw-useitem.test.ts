import assert from "node:assert/strict";
import { test } from "node:test";
import { scanStwScript } from "../tools/stw-script.ts";

test("STW use item translates verified self-targeted single uses and feather descriptions", () => {
  const scan=scanStwScript("使用道具 智慧之果2\n使用道具 聪明的豆子3,0\n使用道具 飞行至玛丽娜丝渔村, 0, 1\n结束");
  assert.ok(scan.candidate,JSON.stringify(scan.lines));
  assert.deepEqual(scan.candidate.steps,[
    {kind:"assaUseItem",text:"智慧之果2",exact:true},
    {kind:"assaUseItem",text:"聪明的豆子3",exact:true},
    {kind:"assaUseItem",text:"飞行至玛丽娜丝渔村",exact:true},
    {kind:"end"},
  ]);
  assert.deepEqual(scan.candidate.lines,[1,2,3,4]);
});

test("STW maximum one use blocks stack-consuming herbs and unverified forms", () => {
  for(const line of ["使用道具 鱼鳃草","使用道具 水肺草,0,1","使用道具 氧气草",
    "使用道具 未知道具","使用道具 1","使用道具 精灵的羽毛,1", "使用道具 精灵的羽毛,0,2",
    "使用道具 精灵的羽毛,0,1,1", "使用道具 智慧之果2,,1", "使用道具 $羽毛",
    "使用道具 羽毛", "使用道具 飞行", "使用道具 飞行至福尔德村,=0,=1"]){
    assert.equal(scanStwScript(`${line}\n结束`).candidate,undefined,line);
  }
});

test("consumable classification exposes single-use versus stack-use without changing default matching", async () => {
  const {mayMatchConsumable}=await import("../src/quest-consumables.ts");
  assert.equal(mayMatchConsumable("智慧之果2","one"),true);
  assert.equal(mayMatchConsumable("鱼鳃草"),true);
  assert.equal(mayMatchConsumable("鱼鳃草","one"),false);
  assert.equal(mayMatchConsumable("鱼鳃草","stack"),true);
});
