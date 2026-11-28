import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("6.0 historical guides preserve routes, version differences, and local evidence limits", () => {
  const { entries } = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, clues, web] of [
    ["quest-mission-v60-001", ["(50,31)", "(49,31)", "80 级", "持有百年海主人的肉", "1795", "1797", "尚未端到端验证"], "sa60_rw9.htm"],
    ["quest-mission-v60-009", ["不可思议的贝壳", "(63,101)", "(63,102)", "(119,93)", "(118,92)", "对话两次", "老鼠的牙", "老鼠的骨", "事件 140", "尚未端到端验证"], "sa60_rw2.htm"],
    ["quest-mission-v60-008", ["成人", "65 级", "60 级", "(97,104)", "(98,103)", "悔过书", "假的货物", "事件 137", "尚未端到端验证"], "sa60_rw3.htm"],
  ] as const) {
    const entry = entries.find((e: {id: string}) => e.id === id);
    assert.ok(entry, id);
    const content = entry.sections.map((s: {text: string}) => s.text).join(" ");
    for (const clue of clues) assert.ok(content.includes(clue), `${id}: ${clue}`);
    assert.ok(entry.sources.some((s: {url: string}) => s.url.endsWith(web)), id);
    assert.ok(entry.sources.some((s: {url: string}) => s.url === "repo:/client/knowledge/input/stw-v60-notes.md"), id);
    assert.ok(entry.sources.some((s: {url: string}) => s.url === "repo:/gamedata/item/itemset6.txt"), id);
  }
});
