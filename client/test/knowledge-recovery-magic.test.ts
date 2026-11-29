import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));

test("recovery spirit guides connect magic, equipment, shops and actual use limits", () => {
  const { entries } = JSON.parse(read("client/knowledge/catalog.json").toString());
  const { sources } = JSON.parse(read("client/knowledge/coverage.json").toString());
  const cases = [
    { id: "guide-magic-self-heal", magic: "治愈的精灵 Lv1", item: "哈鲁Lv1铠1（1001）", shop: "柯奥的防具店", file: "ss_1101_12_18", clues: ["(12,18)", "1001", "5 气力", "自己", "80", "实测"] },
    { id: "guide-magic-single-heal", magic: "滋润的精灵 Lv1", item: "芙雷雅Lv1铠1（1002）", shop: "柯尔克的防具店", file: "ss_1201_17_13", clues: ["(17,13)", "1002", "8 气力", "宠物", "65", "实测"] },
    { id: "guide-magic-party-heal", magic: "恩惠的精灵Lv1", item: "提欧Lv1铠1（1004）", shop: "卡坦的防具店", file: "ss_1401_18_13", clues: ["(18,13)", "1004", "20 气力", "战斗", "50", "实测"] },
  ];
  for (const c of cases) {
    const guide = entries.find((e: {id: string}) => e.id === c.id);
    assert.ok(guide, c.id);
    const text = guide.sections.map((s: {text: string}) => s.text).join(" ");
    for (const clue of c.clues) assert.ok(text.includes(clue), `${c.id}: ${clue}`);
    const magic = entries.find((e: {id: string}) => e.id === "game-magic-0");
    assert.ok(magic.sections.some((s: {title: string}) => s.title.includes(c.magic)));
    const item = entries.flatMap((e: {category: string, sections: {title: string, text: string}[]}) => e.category === "物品装备" ? e.sections : []).find((s: {title: string}) => s.title === c.item);
    assert.ok(item?.text.includes(c.magic));
    const shop = entries.flatMap((e: {category: string, sections: {title: string, text: string}[]}) => e.category === "商店" ? e.sections : []).find((s: {title: string}) => s.title.includes(c.shop));
    assert.ok(shop?.text.includes(c.item));
    const path = `repo:/gamedata/npc/genout/${c.file}`;
    assert.ok(guide.sources.some((s: {url: string}) => s.url === path));
    assert.ok(sources.some((s: {url: string, entryIds: string[], status: string}) => s.url === path && s.entryIds.includes(c.id) && s.status === "needs-check"));
    assert.ok(read(path.slice(6)).length > 0);
  }
});
