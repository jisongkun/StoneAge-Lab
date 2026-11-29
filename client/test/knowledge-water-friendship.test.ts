import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("friendship and water-monster guides distinguish historical routes from native evidence", () => {
  const {entries} = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, clues, sources] of [
    ["quest-mission-v182-003", ["记录点", "登记", "(57,124)", "(55,92)", "2414", "2415", "萨姆吉尔", "玛丽娜丝", "卡鲁它那", "加加", "尚未端到端验证"], ["repo:/gamedata/npc/sainasu/event/event02.create", "repo:/server/internal/world/npcs.go"]],
    ["quest-mission-v30-006", ["(103,25)", "(104,27)", "91 级", "地下", "(55,16)", "莫拉斯", "绿蛙", "20147", "历史", "尚未端到端验证"], ["repo:/client/knowledge/input/stw-v30-water-notes.md", "repo:/gamedata/npc/add80/eden2/kraken/kraken88_01"]],
  ] as const) {
    const entry = entries.find((e: {id: string}) => e.id === id);
    assert.ok(entry, id);
    const content = entry.sections.map((s: {text: string}) => s.text).join(" ");
    for (const clue of clues) assert.ok(content.includes(clue), `${id}: ${clue}`);
    for (const source of sources) assert.ok(entry.sources.some((s: {url: string}) => s.url === source), `${id}: ${source}`);
  }
});
