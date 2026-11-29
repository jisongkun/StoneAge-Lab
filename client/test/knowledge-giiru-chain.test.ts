import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("吉鲁采石场、五兄弟与梦幻洞窟 retain the local reward conditions", () => {
  const catalog = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  const coverage = JSON.parse(readFileSync(new URL("../knowledge/coverage.json", import.meta.url), "utf8"));
  for (const [id, clues] of [
    ["quest-mission-v182-028", ["五兄弟", "2547", "2532", "两种路线", "尚未端到端验证"]],
    ["quest-mission-v182-029", ["大于 30 级", "2507", "2517", "事件 31"]],
    ["guide-giiru-mirror-sheep", ["31902 (9,7)", "30600 (15,10)", "2549", "2547", "2532", "模板 355", "尚未端到端验证"]],
    ["guide-five-brothers-answers-rewards", ["青、424、火风、地、火", "31705 (25,21)", "利诺恩", "2518", "2520", "2526", "2525", "481", "布鲁顿", "会随下线消失"]],
    ["quest-mission-v182-031", ["先见之光 2603", "2606", "2605", "2604", "日志 19", "重登仍在"]],
    ["quest-dragon-evolution", ["五兄弟", "事件 31", "尚未端到端验证"]],
  ] as const) {
    const entry = catalog.entries.find((item: {id: string}) => item.id === id);
    assert.ok(entry, id);
    const text = entry.sections.map((section: {text: string}) => section.text).join(" ");
    for (const clue of clues) assert.ok(text.includes(clue), `${id}: ${clue}`);
    assert.ok(entry.sources.some((source: {url: string}) => source.url.startsWith("repo:/gamedata/npc/")), id);
    assert.ok(entry.sources.some((source: {url: string}) => source.url.startsWith("https://")), id);
  }
  for (const url of ["repo:/gamedata/npc/king/event69_1", "repo:/gamedata/npc/giiru/event/ev28_end"]) {
    assert.ok(coverage.sources.some((source: {url: string, status: string}) => source.url === url && source.status === "needs-check"), url);
  }
});
