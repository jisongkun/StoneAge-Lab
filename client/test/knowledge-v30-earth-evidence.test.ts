import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("earth-city guides preserve route, native event checks and limits", () => {
  const rows = read("../knowledge/input/guides.tsv").split("\n");
  const sources = read("../knowledge/input/sources.tsv");
  for (const [id, clues, paths] of [
    ["quest-mission-v30-002", ["101 级", "事件 81、72、84", "(25,26)", "(154,147)", "100 级", "10 万", "20167", "20168", "20169", "20149", "20150", "尚未端到端验证"], ["fight.create", "fight-kuga", "fight-engua"]],
    ["quest-mission-v30-008", ["91 级", "事件 81", "(61,60)", "7109 (14,12)", "2401", "20122", "60100 (55,69)", "20123", "800", "20124", "400", "20125", "200", "标价", "尚未端到端验证"], ["salt.create", "salt86_01", "salt86_04"]],
  ] as const) {
    const row = rows.find((line) => line.startsWith(`${id}\t`));
    assert.ok(row, id);
    for (const clue of clues) assert.ok(row.includes(clue), `${id}: ${clue}`);
    for (const path of paths) assert.ok(sources.split("\n").some((line) => line.includes(id) && line.includes(path)), `${id}: ${path}`);
  }
});

test("native event scripts support the stated checks and exchanges", () => {
  const kuga = read("../../gamedata/npc/add80/eden2/fight/fight-kuga");
  assert.match(kuga, /EVENT:LV>100&ENDEV=81&ENDEV=72&ENDEV=84/);
  assert.match(kuga, /ITEM=12201&ITEM=12144&ITEM=12069&ITEM=12064&ITEM=12196&NOWEV=98/);
  for (const [file, item] of [["fight-hans", "20150"], ["fight-carf", "20149"]] as const) {
    const script = read(`../../gamedata/npc/add80/eden2/fight/${file}`);
    assert.ok(script.includes(`GetItem:${item}`));
    assert.ok(script.includes("DelPet:EVPET>0-914"));
    assert.ok(script.includes("DelItem:20168"));
  }
  const salt = read("../../gamedata/npc/add80/eden2/salt/salt86_01");
  assert.match(salt, /ENDEV=86&NOWEV=87&ITEM=2401/);
  assert.match(salt, /GetItem:20122/);
  const guard = read("../../gamedata/npc/add80/eden2/salt/salt86_03");
  assert.ok(guard.includes("WARP:60100,55,69"));
  assert.ok(guard.includes("ENDEV=81&ENDEV=86&ENDEV=87&ITEM=20122"));
  const seller = read("../../gamedata/npc/add80/eden2/salt/salt86_04");
  for (const [item, price] of [[20123, 800], [20124, 400], [20125, 200]]) {
    assert.match(seller, new RegExp(`ITEM=${item}[\\s\\S]*?GetStone:${price}[\\s\\S]*?DelItem:${item}\\*1`));
  }
});
