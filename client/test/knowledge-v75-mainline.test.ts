import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("7.5 mainline guides retain actionable historical routes and local differences", () => {
  const { entries } = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, clues] of [
    ["quest-mission-v75-001", ["82 级", "梦见仙人", "1、2、4、8", "威灵石", "反射之镜", "珍珠"]],
    ["quest-mission-v75-002", ["地牢", "吉比", "大福", "不可思议的贝壳", "弗斯温蒂", "哈利恩斯", "本服"]],
    ["quest-mission-v75-003", ["解除麻痹", "十个", "1/7", "一分钟", "绿珀石", "四种水晶", "尚未端到端验证"]],
    ["quest-mission-v75-005", ["十五", "碎片", "80 级", "事件 63、136、175、176", "收走", "本服"]],
  ] as const) {
    const entry = entries.find((e: {id: string}) => e.id === id);
    assert.ok(entry, id);
    const content = entry.sections.map((s: {text: string}) => s.text).join(" ");
    for (const clue of clues) assert.ok(content.includes(clue), `${id}: ${clue}`);
    assert.ok(entry.sources.some((s: {url: string}) => s.url === "repo:/client/knowledge/input/stw-v75-mainline-notes.md"), id);
  }
});
