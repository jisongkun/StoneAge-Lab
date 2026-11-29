import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const readGame = (path: string) => new TextDecoder("gb18030").decode(readFileSync(new URL(`../../gamedata/${path}`, import.meta.url)));

function rowById(id: string): Record<string, string> {
  const [head, ...lines] = read("../knowledge/input/guides.tsv").trimEnd().split("\n");
  const row = lines.find((line) => line.split("\t")[0] === id);
  assert.ok(row, id);
  return Object.fromEntries(head.split("\t").map((name, i) => [name, row.split("\t")[i] ?? ""]));
}

test("South Island cave guides keep actionable routes and distinguish configured conditions from history", () => {
  for (const [id, clues] of [
    ["quest-mission-v182-021", ["(433,742)", "13,63", "LV>0", "40 级", "2457", "2458", "2459", "2505", "(7,8)", "(23,6)", "(41,14)", "2460", "2461", "2462", "尚未端到端验证"]],
    ["quest-mission-v182-023", ["(285,926)", "2486", "2487", "红色月亮的光芒", "蓝色山脉即力量", "白色之风即速度", "沙拉", "再找强恩", "2488", "2489", "吉德收信", "20,21,22"]],
  ] as const) {
    const text = Object.values(rowById(id)).join(" ");
    for (const clue of clues) assert.ok(text.includes(clue), `${id}: ${clue}`);
    assert.match(read("../knowledge/input/sources.tsv"), new RegExp(`repo:/client/knowledge/input/stw-v182-south-caves-notes\\.md\\t[^\\n]*${id}`));
  }
});

test("cave guide details are backed by current local NPC and route inputs", () => {
  const maps = readGame("map/mapwarp.txt");
  assert.ok(maps.includes("200,433,742:20801,33,69"));
  assert.ok(maps.includes("200,285,926:20601,9,59"));
  const guard = readGame("npc/jaruga/event/event17_4");
  assert.match(guard, /EVENT:LV>0&ITEM!=2505/);
  assert.match(guard, /EVENT:NOWEV=17&ITEM!=2505/);
  for (const [file, reward] of [["event17_1", 2462], ["event17_2", 2460], ["event17_3", 2461]] as const) {
    const npc = readGame(`npc/jaruga/event/${file}`);
    assert.match(npc, /EVENT:NOWEV=17&ITEM=2457&ITEM=2458&ITEM=2459&ITEM=2505/);
    assert.ok(npc.includes(`GetItem:${reward}`));
    assert.ok(npc.includes("DelItem:2457,2458,2459,2505"));
  }
  for (const [file, phrase] of [["wpm_20604_11_53", "红色月亮的光芒"], ["wpm_20605_51_4", "蓝色山脉即力量"], ["wpm_20606_9_23", "白色之风即速度"]] as const) {
    assert.ok(readGame(`npc/genout/${file}`).includes(`warp_msg:${phrase}`));
  }
  assert.match(readGame("npc/jaruga/event/event20_4"), /GetRandItem:2490,2491,2492,2493,2494/);
  assert.match(readGame("npc/jaruga/event/event20_6"), /EVENT:NOWEV=21&ENDEV=22&ITEM!=2488/);
  assert.match(readGame("npc/jaruga/event/event20_2"), /DelItem:2488\s+GetItem:2489/);
});
