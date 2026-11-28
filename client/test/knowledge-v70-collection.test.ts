import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("7.0 collection guides preserve historical routes and local availability limits", () => {
  const { entries } = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, clues, source] of [
    ["quest-mission-v70-017", ["(62,43)", "(63,44)", "贝鲁卡", "贝鲁伊卡", "格鲁西斯", "福尔德", "只能解一次", "不带", "2010–2013", "尚未端到端验证"], "sa70_02.htm"],
    ["quest-mission-v70-007", ["(64,77)", "(63,77)", "(393,464)", "(392,471)", "1 级", "铁壁之石", "1821", "尚未端到端验证"], "sa70_15.htm"],
    ["quest-mission-v70-022", ["(66,92)", "(66,93)", "愿藏的斧头", "近藏的棍棒", "古代木", "珍贵的壳", "双尖枪", "乱射弓", "2004", "2005", "尚未端到端验证"], "sa70_05.htm"],
  ] as const) {
    const entry = entries.find((e: {id: string}) => e.id === id);
    assert.ok(entry, id);
    const content = entry.sections.map((s: {text: string}) => s.text).join(" ");
    for (const clue of clues) assert.ok(content.includes(clue), `${id}: ${clue}`);
    assert.ok(entry.sources.some((s: {url: string}) => s.url.endsWith(source)), id);
    assert.ok(entry.sources.some((s: {url: string}) => s.url === "repo:/client/knowledge/input/stw-v70-collection-notes.md"), id);
    assert.ok(entry.sources.some((s: {url: string}) => s.url === "repo:/gamedata/item/itemset6.txt"), id);
  }
});
