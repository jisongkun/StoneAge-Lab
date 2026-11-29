import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("moon festival stages preserve historical and local exchange differences", () => {
  const { entries } = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, clues, sources] of [
    ["guide-moon-cake-materials", ["(44,44)", "(28,61)", "卡比特", "特洛昆", "米2、豆子2、砂糖", "2207", "2208", "12821", "未端到端验证"], ["item/itemset6.txt"]],
    ["guide-moon-cake-exchange", ["至少 60 级", "事件 4", "1000000", "20000", "(19,15)", "2209", "2210", "8255 (3,18)", "重复的编号是权重", "事件 210", "不能假定可花钱重抽", "未端到端验证"], ["sa80/moon/cooker", "exchangeman.go"]],
    ["guide-moon-cave-axe", ["(37,46)", "克克尔", "七逃狼", "(28,24)", "2211、2224、2225", "2226", "尚未端到端验证"], ["sa80/moon/girl"]],
    ["guide-moon-water-axe", ["(9,22)", "(29,51)", "(33,38)", "2227", "2228", "2229", "2236", "6004 (19,16)", "随机宠物", "尚未由普通角色端到端验证"], ["sa80/moon/wugan", "sa80/moon/rabbit", "sa80/moon/can"]],
  ] as const) {
    const entry = entries.find((item: { id: string }) => item.id === id);
    assert.ok(entry, id);
    const content = entry.sections.map((section: { text: string }) => section.text).join(" ");
    for (const clue of clues) assert.ok(content.includes(clue), `${id}: ${clue}`);
    for (const source of sources) assert.ok(entry.sources.some((item: { url: string }) => item.url.endsWith(source)), `${id}: ${source}`);
    assert.ok(entry.sources.some((item: { url: string }) => item.url === "repo:/client/knowledge/input/guides.tsv"), id);
  }
});
