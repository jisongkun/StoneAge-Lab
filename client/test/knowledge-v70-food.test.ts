import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("7.0 historical food and treasure guides retain routes and local evidence limits", () => {
  const { entries } = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, clues, web] of [
    ["quest-mission-v70-006", ["(77,119)", "合约书", "丸丸肉", "2 或 3", "2 块干燥肉", "12889–12893", "尚未端到端验证"], "sa70_01.htm"],
    ["quest-mission-v70-019", ["(57,66)", "照烧煮鱼", "清脆沙拉", "10000", "1840", "鱼1、水1、盐2、油2", "胡椒3", "配方", "尚未端到端验证"], "sa70_03.htm"],
    ["quest-mission-v70-020", ["(116,101)", "(25,23)", "(568,245)", "(568,24)", "布鲁斯", "2003-12-02", "2023", "尚未端到端验证"], "sa70_04.htm"],
    ["quest-mission-v70-012", ["(31,71)", "(147,26)", "(147,35)", "(152,45)", "(237,98)", "(242,73)", "1852", "1858–1860", "尚未端到端验证"], "sa70_16.htm"],
  ] as const) {
    const entry = entries.find((e: {id: string}) => e.id === id);
    assert.ok(entry, id);
    const content = entry.sections.map((s: {text: string}) => s.text).join(" ");
    for (const clue of clues) assert.ok(content.includes(clue), `${id}: ${clue}`);
    assert.ok(entry.sources.some((s: {url: string}) => s.url.endsWith(web)), id);
    assert.ok(entry.sources.some((s: {url: string}) => s.url === "repo:/client/knowledge/input/stw-v70-notes.md"), id);
    assert.ok(entry.sources.some((s: {url: string}) => s.url === "repo:/gamedata/item/itemset6.txt"), id);
  }
});
