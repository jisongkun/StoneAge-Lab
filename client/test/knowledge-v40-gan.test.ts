import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../../", import.meta.url);
function read(path: string): string { return readFileSync(new URL(path, root), "utf8"); }
function native(path: string): string { return new TextDecoder("gb18030").decode(readFileSync(new URL(path, root))); }
function tsv(path: string): Record<string, string>[] {
  const [header, ...lines] = read(path).trimEnd().split("\n");
  const keys = header.split("\t");
  return lines.map(line => Object.fromEntries(line.split("\t").map((value, i) => [keys[i], value])));
}

test("讦谯龙 guide separates historical route from local gates and actual reward records", () => {
  const guides = tsv("client/knowledge/input/guides.tsv");
  const sources = tsv("client/knowledge/input/sources.tsv");
  for (const [id, clues] of [
    ["quest-mission-v40-007", ["30 级", "76 级", "20215", "20216", "20219", "20223", "20221", "20220", "20222", "20000", "961", "953", "962", "尚未端到端验证"]],
    ["guide-gan-letter-reset-wine", ["21161", "21162", "21163", "21164", "20599", "20600", "PROPERTY", "尚未端到端验证"]],
  ] as const) {
    const guide = guides.find(row => row.id === id);
    assert.ok(guide, id);
    const text = Object.values(guide).join(" ");
    for (const clue of clues) assert.ok(text.includes(clue), `${id}: ${clue}`);
    assert.ok(sources.some(source => source.entryIds.split(",").includes(id) && source.url === "repo:/gamedata/npc/eden3/gan/wuwan" && source.status === "needs-check"), id);
  }
  assert.match(native("gamedata/npc/eden3/gan/warppoint.arg"), /LV>29&ENDEV=4&ITEM=20215/);
  const wuwan = native("gamedata/npc/eden3/gan/wuwan");
  assert.match(wuwan, /ITEM=20220&ITEM=20221[\s\S]*?DelStone:20000[\s\S]*?GetItem:20222/);
  assert.match(wuwan, /PET>0-962[\s\S]*?GetRandItem:21161,21162,21163,21164,20599,20600/);
  const items = native("gamedata/item/itemset6.txt");
  for (const [name, id] of [["合成鳍护套1", "21161"], ["合成翅膀防具1", "21162"], ["A级GM的委托书", "21163"], ["恒冰结晶", "21164"], ["尚青啤酒", "20599"], ["鸡尾酒", "20600"]]) {
    assert.ok(items.split("\n").some(line => line.startsWith(name + ",") && line.split(",")[16] === id), id);
  }
  assert.match(read("server/internal/world/petfight.go"), /961: \{20219\}, 953: \{20223\}, 962: \{20222\}/);
  assert.match(read("server/internal/world/itemuse.go"), /if !hpOn && !mpOn && !charmOn && !aiOn/);
});
