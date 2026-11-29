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

test("4.0 fire and black tiger guides distinguish native gates and rewards from history", () => {
  const guides = tsv("client/knowledge/input/guides.tsv");
  const sources = tsv("client/knowledge/input/sources.tsv");
  for (const [id, clues] of [
    ["quest-mission-v40-001", ["91 级", "20173", "20174", "20201", "20204", "20175", "60341", "重登仍在"]],
    ["quest-mission-v40-002", ["101 级", "事件 110", "20176", "20177", "60337", "第 20 队", "重登仍在"]],
    ["quest-mission-v40-003", ["90 级", "20178", "20179", "20192", "20196", "1611", "778", "没有检查", "尚未端到端验证"]],
  ] as const) {
    const guide = guides.find((row) => row.id === id);
    assert.ok(guide, id);
    const text = Object.values(guide).join(" ");
    for (const clue of clues) assert.ok(text.includes(clue), `${id}: ${clue}`);
    assert.ok(sources.some((source) => source.entryIds.split(",").includes(id) && source.url.startsWith("repo:/gamedata/")), id);
  }
  const druve = native("gamedata/npc/eden3/offer/druve");
  assert.match(druve, /LV>90&ENDEV=4&ENDEV=81&NOWEV=110&ITEM=20201&ITEM=20202&ITEM=20203&ITEM=20204/);
  assert.match(druve, /GetItem:20175[\s\S]*EndSetFlg:110/);
  const priest = native("gamedata/npc/eden3/offer/larfart");
  assert.match(priest, /ITEM=20174[\s\S]*DelItem:20174\*1,20201\*1,20202\*1,20203\*1,20204\*1[\s\S]*GetItem:20173/);
  assert.match(native("gamedata/npc/eden3/warrior/zingclear"), /LV>100&ENDEV=4&ENDEV=81&ENDEV=110/);
  assert.match(native("gamedata/npc/eden3/warrior/hokenhow"), /GetItem:20176[\s\S]*EndSetFlg:111/);
  assert.match(native("gamedata/npc/eden3/warrior/saramanda"), /ENDEV=110&ENDEV=111&ITEM!=20177[\s\S]*GetItem:20177/);
  const weina = native("gamedata/npc/eden3/karo/weina");
  assert.match(weina, /EVENT:LV>89&ENDEV=4&ENDEV=81&ITEM=20178/);
  assert.match(native("gamedata/npc/eden3/karo/weinah"), /ITEM=20192&ITEM=20193&ITEM=20194&ITEM=20195[\s\S]*GetItem:20196/);
  assert.match(native("gamedata/npc/eden3/karo/karo3"), /GetPet:1611[\s\S]*EndSetFlg:112/);
  assert.match(native("gamedata/battle/enemy1.txt"), /萨格鲁,[^\r\n]*,1611,778,1,1,/);
});
