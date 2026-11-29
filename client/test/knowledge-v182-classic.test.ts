import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("classic guides retain actionable historical routes, disagreements and local limits", () => {
  const { entries } = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, clues, page] of [
    ["quest-mission-v182-001", ["(260,170)", "(259,171)", "再与马提", "2416", "2423", "2448", "普通角色跑完", "重登续跑"], "b1.htm"],
    ["quest-mission-v182-011", ["(403,253)", "(77,109)", "(77,93)", "超级海主人", "名人竿", "仙人竿", "2432–2434", "(390,273)", "(11,99)", "一键收集", "从加加村持手环出发"], "n13.htm"],
    ["quest-mission-v182-014", ["(132,421)", "铁兵的小玛摩", "铁壁的小守", "恢复全部", "500", "2428–2430", "2450", "日志 9 完成", "重登保留奖励"], "b8.htm"],
    ["quest-mission-v182-018", ["(515,770)", "(517,766)", "(395,821)", "(396,823)", "14 根", "收回", "最后一击", "2478", "2481", "(543,398)", "20,000 石币", "独立普通角色存档"], "n3.htm"],
  ] as const) {
    const entry = entries.find((e: {id: string}) => e.id === id);
    assert.ok(entry, id);
    const content = entry.sections.map((s: {text: string}) => s.text).join(" ");
    for (const clue of clues) assert.ok(content.includes(clue), `${id}: ${clue}`);
    for (const url of [page, "repo:/client/knowledge/input/stw-v182-classic-notes.md", "repo:/gamedata/item/itemset6.txt"]) {
      assert.ok(entry.sources.some((s: {url: string}) => s.url.endsWith(url)), `${id}: ${url}`);
    }
  }
});

test("Abu Cave guides distinguish native passage, the two same-name stores and historical enemy levels", () => {
  const {entries} = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, clues, evidence] of [
    ["quest-mission-v182-008", ["(191,365)", "(24,33)", "(47,23)", "2440–2442", "手动打守卫"], "gamedata/map/mapwarp.txt"],
    ["guide-abu-spring-shops", ["(38,24)", "(39,35)", "暗号", "2400", "100 石币", "500 扣至 400"], "gamedata/npc/genout/ss_10007_38_24"],
    ["guide-abu-sixth-floor-turtles", ["10006", "28–30 级", "旧练级资料记六楼有 60–70 级", "1734", "1236"], "gamedata/battle/encount.txt"],
  ] as const) {
    const entry = entries.find((item: {id: string}) => item.id === id);
    assert.ok(entry, id);
    const body = entry.sections.map((section: {text: string}) => section.text).join(" ");
    for (const clue of clues) assert.ok(body.includes(clue), `${id}: ${clue}`);
    assert.ok(entry.sources.some((source: {url: string}) => source.url === `repo:/${evidence}`), evidence);
  }
});
