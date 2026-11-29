import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const table = (path: string) => read(path).trimEnd().split("\n").slice(1).map((line) => line.split("\t"));

test("Jilu travel and mechanical tyrannosaur guides preserve evidence boundaries", () => {
  const guides = table("client/knowledge/input/guides.tsv");
  const sources = table("client/knowledge/input/sources.tsv");
  for (const [id, clues, paths] of [
    ["guide-jilu-dana-quarry-travel", ["510,151", "511,151", "239,98", "31901 (0,44)", "31903", "钥匙", "静态配置"], ["warp_g1_mura.create", "dungeon02.create", "quest-e2e.cjs"]],
    ["guide-dark-cave-boss-passage", ["32010", "54,30", "32011", "56,36", "32020", "20,9", "32021", "29,57", "定向测试", "战斗结果"], ["sb_sikkoku.create", "quest_cave_test.go"]],
    ["guide-mechanical-tyrannosaur-licence", ["20296", "五转", "六转", "5030", "50,12", "NPCPOINT", "未验证", "洞窟"], ["rider.arg", "ride_test.go"]],
  ] as const) {
    const row = guides.find((line) => line[0] === id);
    assert.ok(row, id);
    for (const clue of clues) assert.ok(row.join(" ").includes(clue), `${id}: ${clue}`);
    for (const path of paths) assert.ok(sources.some((source) => source[2].endsWith(path) && source[3].split(",").includes(id)), `${id}: ${path}`);
  }
  assert.match(read("gamedata/npc/genout/warp_g1_mura.create"), /borncorner=510,151,510,151[\s\S]*?npcgen_warp\|5100\|49\|37/);
  assert.match(read("gamedata/npc/genout/dungeon02.create"), /borncorner=239,98,239,98[\s\S]*?npcgen_warp\|31901\|0\|43/);
  const quarry = guides.find((line) => line[0] === "guide-jilu-dana-quarry-travel")!;
  assert.doesNotMatch(quarry.join(" "), /31901 \(0,43\)/);
  assert.match(read("gamedata/npc/300/sb_skr.arg"), /warpfl:32011\s+warpx:56\s+warpy:36/);
  assert.match(read("gamedata/npc/300/sb_skt.arg"), /warpfl:32021\s+warpx:29\s+warpy:57/);
  assert.match(read("gamedata/npc/eden3/rider.arg"), /TRANS=5&ITEM!=20296.*TRANS=6&ITEM!=20296/);
  assert.match(read("gamedata/npc/eden3/rider.arg"), /NPCPOINT:.*5030,50,12/);
});
