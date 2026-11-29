import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const guide = (id: string) => {
  const line = read("../knowledge/input/guides.tsv").split("\n").find(row => row.startsWith(`${id}\t`));
  assert.ok(line, id);
  return line.split("\t");
};

test("gold flight guide separates the historical route from native transport and reward conditions", () => {
  const quest = guide("quest-mission-v30-003");
  const travel = guide("guide-native-gold-flight");
  for (const clue of ["(599,469)", "(24,90)", "(58,20)", "19698", "19699", "20228", "删除", "尚未端到端验证"]) {
    assert.ok(quest.join(" ").includes(clue), clue);
  }
  for (const clue of ["5579", "(18,11)", "(14,11)", "(10,11)", "7000", "10000", "2402–2413", "未由普通角色端到端验证"]) {
    assert.ok(travel.join(" ").includes(clue), clue);
  }
  const npc = read("../../gamedata/npc/add80/eden1/init/eden81_2");
  assert.match(npc, /DelPet:PET>0-271\*1/);
  assert.match(npc, /EVENT:NOWEV=81&ITEM=19698/);
  assert.match(read("../../gamedata/npc/add80/eden1/init/eden81_10"), /EVENT:ENDEV=81&ITEM=19699&ITEM=19698,/);
  for (const [n, start, end] of [[1, "18,11", "103,46"], [2, "14,11", "103,49"], [3, "10,11", "103,52"]] as const) {
    const route = read(`../../gamedata/npc/add80/eden1/eden_airway_${n}.arg`);
    for (const clue of [`5579,${start}`, `7000,${end}`, "needstone:10000", "oneway:0"]) assert.ok(route.includes(clue), clue);
  }
  const sources = read("../knowledge/input/sources.tsv");
  for (const path of ["stw-gold-flight-notes.md", "eden81_10", "eden_airway_1.arg", "eden_airway_2.arg", "eden_airway_3.arg", "world/bus.go"]) {
    assert.ok(sources.includes(path), path);
  }
});
