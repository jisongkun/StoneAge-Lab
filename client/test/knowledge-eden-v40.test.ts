import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("4.0 royal quests retain their historical routes and local requirements offline", () => {
  const catalog = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, source, clues] of [
    ["quest-mission-v40-004", "sa40_04.htm", ["90 级", "比吉斯", "火城", "76,69", "76,29", "比凯", "20184", "尚未端到端"]],
    ["quest-mission-v40-008", "sa40_09.htm", ["90 级", "事件 112", "多莉", "83,365", "55,14", "88,18", "50 级", "交出", "20180", "尚未端到端"]],
  ] as const) {
    const entry = catalog.entries.find((item: {id: string}) => item.id === id);
    assert.ok(entry, id);
    const text = entry.sections.map((section: {text: string}) => section.text).join(" ");
    for (const clue of clues) assert.ok(text.includes(clue), `${id}: ${clue}`);
    assert.ok(entry.sources.some((item: {url: string}) => item.url.endsWith(source)), id);
    assert.ok(entry.sources.some((item: {url: string}) => item.url.startsWith("repo:/gamedata/npc/eden3/")), id);
  }
});
