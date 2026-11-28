import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("8.0 routes preserve the steps and caveats needed to follow the historical quest chain offline", () => {
  const catalog = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, source, clues] of [
    ["quest-homesick-beck", "sa80_01.shtml", ["取消任务", "5 个漩涡", "测试", "本服"]],
    ["quest-memorial-task", "sa80_02.shtml", ["哈鲁的精灵请赐给我力量", "13", "塔利姆", "本服"]],
    ["quest-road-to-hades", "sa80_03.shtml", ["原登", "四间", "鬼王", "本服"]],
  ] as const) {
    const entry = catalog.entries.find((item: {id: string}) => item.id === id);
    assert.ok(entry, id);
    const text = entry.sections.map((section: {text: string}) => section.text).join(" ");
    for (const clue of clues) assert.ok(text.includes(clue), `${id}: ${clue}`);
    assert.ok(entry.sources.some((item: {url: string}) => item.url.endsWith(source)), id);
  }
});
