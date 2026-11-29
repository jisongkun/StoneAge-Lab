import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const bundle = new URL("../knowledge/", import.meta.url);

type Entry = {
  id: string, title: string, category: string, era: string, aliases: string[], summary: string,
  sections: {title: string, text: string}[], sources: {label: string, url: string}[],
  attachments?: string[], local?: {questLogId?: number, events?: number[]}
};
type Status = "ready" | "needs-check" | "unavailable";
type Coverage = {id: string, status: Status, reason?: string};
type Source = {collection: string, url: string, title: string, entryIds: string[], status: Status, reason?: string};

function load<T>(filename: string): T {
  const path = new URL(filename, bundle);
  assert.ok(existsSync(path), `missing offline knowledge file: ${filename}`);
  return JSON.parse(readFileSync(path, "utf8"));
}

test("quest guides include locally readable routes and verified quest-log/event pairs", () => {
  const {entries} = load<{entries: Entry[]}>("catalog.json");
  const guides = [
    ["弥生", 2, [2], "仙尼亚的花"], ["泪之石", 50, [136], "洛林"],
    ["思念故乡的贝克", 66, [186], "贝壳"], ["慰灵碑", 64, [187,188,190], "手环"],
    ["黄泉之路", 67, [195,196,197], "夜"], ["塔蜜", 63, [191,192,193,194], "花盆"],
    ["爱作画", 65, [185], "宠"], ["无法逃离", 68, [198], "职业"],
    ["人龙进化", 69, [199,206], "人龙"]
  ] as const;
  for (const [name, id, events, clue] of guides) {
    const entry = entries.find(e => e.category === "任务" && [e.title,...e.aliases].some(t => t.includes(name)) && e.local?.questLogId === id);
    assert.ok(entry, name);
    for (const event of events) assert.ok(entry.local?.events?.includes(event), name);
    assert.ok(entry.sources.some(source => source.url.includes("17173.com/")), name);
    assert.ok(entry.sections.map(s => s.text).join(" ").includes(clue), name);
  }
});

test("coverage accounts for both historical indices and points to existing local content", () => {
  const catalog = load<{version: number, entries: Entry[]}>("catalog.json");
  const coverage = load<{version: number, entries: Coverage[], sources: Source[]}>("coverage.json");
  assert.equal(catalog.version, 1);
  assert.equal(coverage.version, 1);
  const entries = new Map(catalog.entries.map(e => [e.id, e]));
  assert.equal(entries.size, catalog.entries.length);
  const indexed = new Map(coverage.entries.map(e => [e.id,e]));
  assert.deepEqual(new Set(indexed.keys()), new Set(entries.keys()));
  assert.equal(indexed.size, coverage.entries.length);
  for (const row of coverage.entries) {
    assert.ok(["ready", "needs-check", "unavailable"].includes(row.status));
    const entry = entries.get(row.id)!;
    if (row.status === "ready") {
      assert.ok(entry.summary.trim() && entry.sections.some(s => s.text.trim() !== ""), row.id);
      assert.ok(entry.sources.length && entry.sources.every(s => s.url && s.label), row.id);
    } else assert.ok(row.reason?.trim(), row.id);
    for (const asset of entry.attachments ?? []) {
      const url = new URL(asset, bundle);
      assert.ok(url.href.startsWith(bundle.href) && existsSync(url), asset);
    }
  }
  for (const [collection, total] of [["17173",148], ["版本任务库",131]] as const) {
    const rows = coverage.sources.filter(r => r.collection === collection);
    assert.equal(rows.length, total, collection);
    assert.equal(new Set(rows.map(r => r.url)).size, total, collection);
    for (const row of rows) {
      assert.ok(row.title && row.entryIds.length, row.url);
      for (const id of row.entryIds) assert.ok(entries.get(id)?.sources.some(s => s.url === row.url), row.url);
      if (row.status !== "ready") assert.ok(row.reason, row.url);
    }
  }
  // The first entry of each version-index page is its primary task.
  const versionIds = coverage.sources.filter(r => r.collection === "版本任务库").map(r => r.entryIds[0]);
  assert.equal(versionIds.filter(id => entries.get(id)?.era === "8.5").length, 13);
  assert.equal(versionIds.filter(id => entries.get(id)?.era !== "8.5").length, 118);
});

test("readers can find specific records from each local game-data directory", () => {
  const {entries} = load<{entries: Entry[]}>("catalog.json");
  for (const [category, needle] of [["物品装备","小斧头"],["精灵魔法","治愈的精灵"],["宠物","乌力"],["骑乘","骑乘"],["技能","连续攻击"],["地图","萨姆吉尔"],["商店","店"],["料理","料理"],["合成","成分"]]) {
    assert.ok(entries.some(e => e.category === category && [e.title,...e.sections.flatMap(s => [s.title,s.text])].join(" ").includes(needle)), category);
  }
});

test("revival guide links local equipment, battle rules and unverified shop locations", () => {
  const {entries} = load<{entries: Entry[]}>("catalog.json");
  const {sources} = load<{sources: Source[]}>("coverage.json");
  const guide = entries.find(entry => entry.id === "guide-magic-revive");
  assert.ok(guide);
  assert.equal(guide.category, "精灵魔法");
  const content = guide.sections.map(section => section.text).join(" ");
  for (const detail of ["1451", "10920", "47,51", "35", "1452", "1008", "28,18", "50", "PvP", "未", "实测"]) {
    assert.ok(content.includes(detail), detail);
  }
  for (const path of ["repo:/gamedata/battle/magic.txt", "repo:/gamedata/item/itemset6.txt", "repo:/server/internal/battle/magic.go", "repo:/gamedata/npc/genout/ss_10920_47_51", "repo:/gamedata/npc/genout/ss_1008_28_18"]) {
    assert.ok(guide.sources.some(source => source.url === path), path);
    assert.ok(sources.some(source => source.url === path && source.entryIds.includes(guide.id)), path);
  }
  for (const source of sources.filter(source => source.entryIds.includes(guide.id) && source.url.includes("/npc/genout/"))) {
    assert.equal(source.status, "needs-check");
    assert.ok(source.reason);
  }
});

test("poison cleansing guide distinguishes single and group spells and states local limitations", () => {
  const {entries} = load<{entries: Entry[]}>("catalog.json");
  const {sources} = load<{sources: Source[]}>("coverage.json");
  const guide = entries.find(entry => entry.id === "guide-magic-cure-poison");
  assert.ok(guide);
  assert.equal(guide.category, "精灵魔法");
  const content = guide.sections.map(section => section.text).join(" ");
  for (const clue of ["801", "901", "1101", "12,18", "3 气力", "9 气力", "单", "全体", "最高", "未", "实测"]) assert.ok(content.includes(clue), clue);
  for (const path of ["repo:/gamedata/battle/magic.txt", "repo:/gamedata/item/itemset6.txt", "repo:/server/internal/battle/magic.go", "repo:/gamedata/npc/genout/ss_1101_12_18"]) {
    assert.ok(guide.sources.some(source => source.url === path), path);
    assert.ok(sources.some(source => source.url === path && source.entryIds.includes(guide.id)), path);
  }
  assert.equal(sources.find(source => source.url === "repo:/gamedata/npc/genout/ss_1101_12_18" && source.entryIds.includes(guide.id))?.status, "needs-check");
});

test("cooking guide connects skill learning, materials and variable results", () => {
  const {entries} = load<{entries: Entry[]}>("catalog.json");
  const {sources} = load<{sources: Source[]}>("coverage.json");
  const guide = entries.find(entry => entry.id === "guide-cooking-first-meal");
  assert.ok(guide);
  assert.equal(guide.category, "料理");
  const content = guide.sections.map(section => section.text).join(" ");
  for (const clue of ["2003", "18,14", "1000", "201", "2009", "12141", "12209", "12871", "随机", "消耗", "实测"]) assert.ok(content.includes(clue), clue);
  for (const path of ["repo:/gamedata/npc/genout/psks_2003_18_14", "repo:/gamedata/npc/genout/ss_2009_27_37", "repo:/server/internal/world/merge.go", "repo:/docs/legacy-assistant-compatibility.md"]) {
    assert.ok(guide.sources.some(source => source.url === path), path);
    assert.ok(sources.some(source => source.url === path && source.entryIds.includes(guide.id)), path);
  }
  assert.ok(sources.some(source => source.entryIds.includes(guide.id) && source.status === "needs-check" && source.reason));
});

test("pet battle skill guides connect learning locations and local behavior", () => {
  const {entries} = load<{entries: Entry[]}>("catalog.json");
  const {sources} = load<{sources: Source[]}>("coverage.json");
  for (const [id, clues, shop] of [
    ["guide-pet-skill-combo", ["连续攻击", "10", "11", "1003", "2003", "2000", "5000", "两", "三"], "repo:/gamedata/npc/genout/psks_2003_18_14"],
    ["guide-pet-skill-guard-break", ["破除防御", "1003", "1500", "防御", "未", "实测"], "repo:/gamedata/npc/genout/psks_1003_18_13"],
    ["guide-pet-skill-power-balance", ["背水", "50", "51", "25%", "35%", "45%", "55%", "说明"], "repo:/gamedata/npc/genout/psks_2003_18_14"],
  ] as const) {
    const guide = entries.find(entry => entry.id === id);
    assert.ok(guide, id);
    assert.equal(guide.category, "技能");
    const text = guide.sections.map(section => section.text).join(" ");
    for (const clue of clues) assert.ok(text.includes(clue), `${id}: ${clue}`);
    for (const path of [shop, "repo:/gamedata/battle/petskill2.txt", "repo:/server/internal/battle/skill.go"]) {
      assert.ok(guide.sources.some(source => source.url === path), path);
      assert.ok(sources.some(source => source.url === path && source.entryIds.includes(id)), path);
    }
  }
});

test("feather shop guides connect native village entrances, sellers and destinations", () => {
  const {entries} = load<{entries: Entry[]}>("catalog.json");
  const {sources} = load<{sources: Source[]}>("coverage.json");
  for (const [id, clues, shop] of [
    ["guide-feather-shops-jilu", ["5000", "52,30", "5001", "25,12", "13065", "45,53", "5100", "22,31", "5106", "13067", "实测"], "repo:/gamedata/npc/genout/ss_5001_25_12"],
    ["guide-feather-shops-nis", ["1100", "69,77", "1102", "18,16", "13068", "3100", "83,72", "13069", "3400", "63,46", "13066"], "repo:/gamedata/npc/genout/ss_1102_18_16"],
  ] as const) {
    const guide = entries.find(entry => entry.id === id);
    assert.ok(guide, id);
    assert.equal(guide.category, "商店");
    const text = guide.sections.map(section => section.text).join(" ");
    for (const clue of clues) assert.ok(text.includes(clue), `${id}: ${clue}`);
    for (const url of [shop, "repo:/gamedata/map/mapwarp.txt", "repo:/client/src/quest-feathers.ts", "repo:/docs/legacy-assistant-compatibility.md"]) {
      assert.ok(guide.sources.some(source => source.url === url), url);
      assert.ok(sources.some(source => source.url === url && source.entryIds.includes(id)), url);
    }
    assert.ok(sources.some(source => source.entryIds.includes(id) && source.status === "needs-check"));
  }
});

test("encounter avoidance guides explain local floors, item limits and test evidence", () => {
  const {entries} = load<{entries: Entry[]}>("catalog.json");
  const {sources} = load<{sources: Source[]}>("coverage.json");
  for (const [id, clues] of [
    ["guide-travel-sun-charm", ["18546", "100", "200", "300", "400", "500", "8252", "8256", "40 级普通角色", "重登"]],
    ["guide-travel-moon-and-ward", ["20126–20128", "2068", "1844", "18544", "分钟", "下线", "定向测试"]],
  ] as const) {
    const guide = entries.find(entry => entry.id === id);
    assert.ok(guide, id);
    assert.equal(guide.category, "物品装备");
    const text = guide.sections.map(section => section.text).join(" ");
    for (const clue of clues) assert.ok(text.includes(clue), `${id}: ${clue}`);
    for (const url of ["repo:/gamedata/item/itemset6.txt", "repo:/server/internal/world/noenemy.go", "repo:/server/internal/world/fight.go", "repo:/server/internal/world/noenemy_test.go"]) {
      assert.ok(guide.sources.some(source => source.url === url), url);
      assert.ok(sources.some(source => source.url === url && source.entryIds.includes(id)), url);
    }
  }
});

test("Chinuyi underwater guide identifies three same-name guards by destination", () => {
  const {entries} = load<{entries: Entry[]}>("catalog.json");
  const guide = entries.find(entry => entry.id === "guide-chinuyi-sea-passage");
  assert.ok(guide);
  assert.equal(guide.category, "地图");
  const text = guide.sections.map(section => section.text).join(" ");
  for (const clue of ["地图 40", "300 石币", "31301 (10,104)", "31401 (92,27)", "31501 (32,2)"]) {
    assert.ok(text.includes(clue), clue);
  }
  for (const suffix of ["40npc.create", "wpm_40_13_1", "wpm_40_1_8", "wpm_40_12_18"]) {
    assert.ok(guide.sources.some(source => source.url === `repo:/gamedata/npc/genout/${suffix}`), suffix);
  }
});

test("alternate names and source rows resolve to the same sleeping-medicine quest", () => {
  const {entries} = load<{entries: Entry[]}>("catalog.json");
  const coverage = load<{sources: Source[]}>("coverage.json");
  const find = (name: string) => entries.filter(e => [e.title, ...e.aliases].includes(name));
  const medicine = find("安眠药任务");
  const song = find("来自海底深处的歌声");
  assert.equal(medicine.length, 1);
  assert.equal(song.length, 1);
  assert.equal(medicine[0].id, song[0].id);
  assert.equal(song[0].local?.questLogId, 57);
  for (const title of ["安眠药任务", "来自海底深处的歌声"]) {
    const source = coverage.sources.find(s => s.title === title);
    assert.ok(source, title);
    assert.deepEqual(source.entryIds, [song[0].id]);
  }
  const archive = coverage.sources.find(s => s.collection === "17173" && s.title === "海底的歌声");
  assert.deepEqual(archive?.entryIds, ["quest-mission-v70-026"]);
  assert.equal(archive?.status, "needs-check");
});

test("historical job guides retain actionable trial requirements and local limitations", () => {
  const {entries} = load<{entries: Entry[]}>("catalog.json");
  for (const [id, source, clues] of [
    ["quest-mission-v70-001", "sa70_30.htm", ["塔希摩比奥", "药草", "水蛇"]],
    ["quest-mission-v70-002", "sa70_28.htm", ["三块人龙的肉", "暴龙的牙", "20 级", "登出"]],
    ["quest-mission-v70-003", "sa70_29.htm", ["一级小猪", "羊齿草", "猴的肉", "110 级"]],
  ] as const) {
    const entry = entries.find(e => e.id === id);
    assert.ok(entry, id);
    const content = entry.sections.map(s => s.text).join(" ");
    for (const clue of clues) assert.ok(content.includes(clue), `${id}: ${clue}`);
    assert.ok(content.includes("本服当前无职业"), id);
    assert.ok(entry.sources.some(s => s.url.endsWith(source)), id);
    assert.ok(entry.sources.some(s => s.url === "repo:/server/internal/world/item.go"), id);
  }
});

test("unreadable game-map characters are explicitly marked", () => {
  const {entries} = load<{entries: Entry[]}>("catalog.json");
  for (const entry of entries.filter(e => e.category === "地图")) {
    assert.ok(!JSON.stringify(entry).includes("\uFFFD"), entry.id);
  }
  assert.ok(entries.some(e => e.category === "地图" && e.sections.some(s => s.title.includes("字迹无法识别"))));
});

test("shop directories expose named goods and skills at their actual locations", () => {
  const {entries} = load<{entries: Entry[]}>("catalog.json");
  const shops = entries.filter(e => e.category === "商店" && e.id.startsWith("game-shops-"));
  const find = (title: string) => shops.flatMap(e => e.sections).find(s => s.title.startsWith(title));
  const items = find("萨姆吉尔的道具店");
  assert.ok(items?.text.includes("萨姆吉尔的道具店 (18,15)"));
  assert.ok(items?.text.includes("青色双重手环（1202）"));
  assert.ok(items?.text.includes("商品 配置编号：1202,1250"));
  const skills = find("超级饲育员");
  assert.ok(skills?.text.includes("萨姆吉尔的宠物店 (18,13)"));
  assert.ok(skills?.text.includes("连续攻击（10）"));
  const range = find("萨姆吉尔的肉店");
  assert.ok(range?.text.includes("2344-2347"));
  assert.ok(range?.text.includes("（2344）") && range.text.includes("（2347）"));
  const jba = find("ＪＢＡ的道具屋");
  assert.ok(jba?.text.includes("配置编号：等一下！您的道具不是已经满了吗？ItemList"));
  assert.ok(jba?.text.includes("小斧头（0）")); // The native parser treats this malformed value as zero.
  assert.ok(shops.every(e => e.summary.includes("32") && e.summary.includes("条件")));
  assert.ok(shops.every(e => e.sources.some(s => s.url === "repo:/gamedata/item/itemset6.txt")));
  assert.ok(shops.every(e => e.sources.some(s => s.url === "repo:/gamedata/battle/petskill2.txt")));
});

test("2.5 quest guides retain historical routes and local implementation limits", () => {
  const {entries} = load<{entries: Entry[]}>("catalog.json");
  for (const [id, clues] of [
    ["quest-mission-v25-004", ["黑蛙王的金珠", "(46,23)", "四灵石", "79 级", "80 级", "事件 4、69、70", "尚未端到端验证"]],
    ["quest-mission-v25-003", ["75 级", "85 级", "四色原石", "灵力护铠", "本服", "尚未端到端验证"]],
    ["quest-mission-v25-002", ["装备灵力护铠", "天空之岛", "柯黑穆肯", "黑羊", "本服", "尚未端到端验证"]],
  ] as const) {
    const entry = entries.find(e => e.id === id);
    assert.ok(entry, id);
    const content = entry.sections.map(s => s.text).join(" ");
    for (const clue of clues) assert.ok(content.includes(clue), `${id}: ${clue}`);
  }
  for (const id of ["quest-mission-v25-002", "quest-mission-v25-003", "quest-mission-v25-004"]) {
    const entry = entries.find(e => e.id === id)!;
    assert.ok(entry.sources.some(s => s.url.includes("17173.com/")), id);
  }
  assert.ok(entries.find(e => e.id === "quest-mission-v25-003")!.sources.some(s => s.url.endsWith("sa25_04.htm")));
});
