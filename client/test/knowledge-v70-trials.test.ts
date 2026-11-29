import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("7.0 trial and village guides retain actionable historical steps and evidence limits", () => {
  const { entries } = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, clues] of [
    ["quest-mission-v70-001", ["(68,29)", "塔希摩比奥", "(151,5)", "100 级", "本服当前无职业"]],
    ["quest-mission-v70-002", ["(27,23)", "三块人龙的肉", "五次", "熊皮", "20 级", "本服当前无职业"]],
    ["quest-mission-v70-003", ["(107,93)", "一级小猪", "不可交易", "0 转 80 级", "本服当前无职业"]],
    ["quest-mission-v70-008", ["蝙蝠的翅膀", "20 万石币", "哈恩", "回魂之玉", "7.5", "尚未端到端验证"]],
    ["quest-mission-v70-014", ["奇宝肉", "咖啡色", "(61,53)", "患难见真情", "尚未端到端验证"]],
    ["quest-mission-v70-016", ["(112,67)", "(452,163)", "药材", "无限", "尚未端到端验证"]],
    ["quest-mission-v70-023", ["不可思议的贝壳", "(40,444)", "保护", "三", "尚未端到端验证"]],
    ["quest-mission-v70-024", ["(386,196)", "20 层", "100 层", "132 层", "尚未端到端验证"]],
    ["quest-mission-v70-025", ["布鲁顿的牙", "黄人龙的牙", "30 级", "沉默", "尚未端到端验证"]],
  ] as const) {
    const entry = entries.find((e: {id: string}) => e.id === id);
    assert.ok(entry, id);
    const content = entry.sections.map((s: {text: string}) => s.text).join(" ");
    for (const clue of clues) assert.ok(content.includes(clue), `${id}: ${clue}`);
    assert.ok(entry.sources.some((s: {url: string}) => s.url === "repo:/client/knowledge/input/stw-v70-trials-notes.md"), id);
  }
});
