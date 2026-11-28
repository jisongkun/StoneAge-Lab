import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("5.0 historical quests retain routes, conflicting versions, and local limits", () => {
  const catalog = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  const coverage = JSON.parse(readFileSync(new URL("../knowledge/coverage.json", import.meta.url), "utf8"));
  for (const [id, source, clues] of [
    ["quest-mission-v50-006", "sa50_rw1.htm", ["帕加", "布洛乌乌", "阿谷拔", "布洛沙达", "巧克力", "飞龙蛋", "50 级", "80 级", "LV>129", "PET>99-1042", "21344", "尚未端到端验证"]],
    ["quest-mission-v50-001", "sa50_rw2.htm", ["特雷金", "骷髅龙", "幽灵使者", "100 级砂鲨", "三勾玉", "10 万", "20 万", "7209 (8,4)", "尚未端到端验证"]],
    ["quest-mission-v50-004", "sa50_rw3.htm", ["比达比达", "比达可比", "大弟子", "四弟子", "二弟子", "一 2 个", "8 个", "15 个", "本服", "尚未端到端验证"]],
  ] as const) {
    const entry = catalog.entries.find((item: {id: string}) => item.id === id);
    assert.ok(entry, id);
    const text = entry.sections.map((section: {text: string}) => section.text).join(" ");
    for (const clue of clues) assert.ok(text.includes(clue), `${id}: ${clue}`);
    assert.ok(entry.sources.some((item: {url: string}) => item.url.endsWith(source)), id);
    assert.ok(entry.sources.some((item: {url: string}) => item.url === "repo:/client/knowledge/input/stw-v50-notes.md"), id);
  }
  for (const id of ["quest-mission-v50-006", "quest-mission-v50-001"]) {
    const entry = catalog.entries.find((item: {id: string}) => item.id === id);
    const local = entry.sources.find((item: {url: string}) => item.url.endsWith(".create"));
    assert.ok(local, id);
    assert.ok(coverage.sources.some((item: {url: string, status: string}) => item.url === local.url && item.status === "needs-check"), id);
  }
});
