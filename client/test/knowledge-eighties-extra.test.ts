import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("remaining 8.0 guides preserve historical materials, routes, and local limits", () => {
  const catalog = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, source, clues] of [
    ["quest-tamitiya-mystery", "sa80_04.shtml", ["洁素冰晶", "开花", "草莓酱汁牛排", "坤为地坎为水离为火巽为风", "本服"]],
    ["quest-love-painting-girl", "sa80_05.shtml", ["26,47", "红色颜料", "蓝色颜料", "骑宠", "本服"]],
    ["quest-inescapable-trial", "sa80_06.shtml", ["94,48", "52,10", "5,79", "窃贼的足迹", "本服"]],
    ["quest-dragon-evolution", "sa80_07.shtml", ["调伏", "敬爱", "息灾", "增益", "钩召", "利诺恩的首饰", "本服"]],
  ] as const) {
    const entry = catalog.entries.find((item: {id: string}) => item.id === id);
    assert.ok(entry, id);
    const text = entry.sections.map((section: {text: string}) => section.text).join(" ");
    for (const clue of clues) assert.ok(text.includes(clue), `${id}: ${clue}`);
    assert.ok(entry.sources.some((item: {url: string}) => item.url.endsWith(source)), id);
  }
});
