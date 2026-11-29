import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../../", import.meta.url);
function utf8(path: string): string { return readFileSync(new URL(path, root), "utf8"); }
function native(path: string): string { return new TextDecoder("gb18030").decode(readFileSync(new URL(path, root))); }
function tsv(path: string): Record<string, string>[] {
  const [head, ...lines] = utf8(path).trimEnd().split("\n");
  const keys = head.split("\t");
  return lines.map((line) => Object.fromEntries(line.split("\t").map((value, i) => [keys[i], value])));
}

test("4.0 pig and lumber guides preserve local conditions, rewards, and verification limits", () => {
  const guides = tsv("client/knowledge/input/guides.tsv");
  const sources = tsv("client/knowledge/input/sources.tsv");
  for (const [id, clues] of [
    ["quest-mission-v40-005", ["100821", "100250", "2414", "966", "726", "60 级", "尚未端到端验证"]],
    ["quest-mission-v40-006", ["20214", "20198", "20185", "两场战斗", "直接设置前置", "尚未端到端验证"]],
    ["quest-pig-laibi-delivery", ["1929", "1559", "966", "726", "交付物"]],
    ["item-wind-magic-ring-3", ["20185", "20198", "20191", "20 气力", "补领"]],
    ["quest-eden-four-zero-chain", ["113", "114", "115", "未列贝壳", "尚未端到端验证"]],
  ] as const) {
    const guide = guides.find((row) => row.id === id);
    assert.ok(guide, id);
    const text = Object.values(guide).join(" ");
    for (const clue of clues) assert.ok(text.includes(clue), `${id}: ${clue}`);
    assert.ok(sources.some((source) => source.entryIds.split(",").includes(id) && source.url.startsWith("repo:/gamedata/")), id);
  }
  assert.match(native("gamedata/npc/eden3/pig/ken"), /ITEM=2414.*NOWEV=113&BBI=100821/);
  assert.match(native("gamedata/npc/eden3/pig/raido"), /GetPet:1929/);
  const oody = native("gamedata/npc/eden3/pig/oody");
  assert.match(oody, /PET>59-966/);
  assert.match(oody, /GetPet:1559[\s\S]*DelPet:PET>59-966/);
  const windy = native("gamedata/npc/add80/eden3/lumberjack/windy");
  assert.match(windy, /NOWEV=115&ITEM=20198&ITEM!=20185/);
  assert.match(windy, /DelItem:20198[\s\S]*GetItem:20185[\s\S]*EndSetFlg:115/);
});
