import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("historical summon branches and classic quests retain practical details and limits", () => {
  const { entries } = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, source, clues] of [
    ["quest-mission-v75-004", "stw-v75-mainline-notes.md", ["米2", "(272,178)", "氧气草", "(213,26)", "(308,281)", "(239,97)", "一小时", "本服"]],
    ["quest-mission-v182-002", "stw-v182-classic-notes.md", ["15 级", "琉璃", "三十分之一", "本服"]],
    ["quest-mission-v182-004", "stw-v182-classic-notes.md", ["攻 +50", "攻 +45", "攻 +36", "本服"]],
    ["quest-mission-v182-005", "stw-v182-classic-notes.md", ["阿鲁姆", "奇喀喀", "25 级", "本服"]],
    ["quest-mission-v182-007", "stw-v182-classic-notes.md", ["七楼", "两个守护石", "美丽的勾玉", "本服"]],
    ["quest-mission-v182-012", "stw-v182-classic-notes.md", ["30–70", "受理 B", "(29,19)", "十二楼", "本服"]],
    ["quest-mission-v182-013", "stw-v182-classic-notes.md", ["混乱草 1–8", "混乱攻击", "3000", "本服"]],
  ] as const) {
    const entry = entries.find((item: {id: string}) => item.id === id);
    assert.ok(entry, id);
    const content = entry.sections.map((section: {text: string}) => section.text).join(" ");
    for (const clue of clues) assert.ok(content.includes(clue), `${id}: ${clue}`);
    assert.ok(entry.sources.some((item: {url: string}) => item.url.endsWith(source)), id);
  }
});
