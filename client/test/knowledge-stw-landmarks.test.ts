import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const base = new URL("../knowledge/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, base), "utf8");
const catalog = () => JSON.parse(read("catalog.json"));

test("historical map points distinguish the old coordinates from native warp tiles", () => {
  const entries = catalog().entries.filter((e: any) => e.id.startsWith("stw-landmarks-"));
  assert.ok(entries.length >= 10);
  const north = entries.find((e: any) => e.id === "stw-landmarks-100");
  assert.equal(north.category, "地图");
  const cave = north.sections.find((s: any) => s.title.includes("盗贼洞窟"));
  assert.ok(cave?.text.includes("历史坐标 (132,422)"));
  assert.ok(cave?.text.includes("本服换图格 (132,421)"));
  assert.ok(cave?.title.includes("A2"));
  assert.ok(north.summary.includes("不提供瞬移"));
  assert.ok(north.sources.some((s: any) => s.url === "repo:/client/knowledge/input/stw-landmarks.tsv"));
  const coverage = JSON.parse(read("coverage.json"));
  for (const entry of entries) assert.ok(coverage.entries.some((r: any) => r.id === entry.id && r.status === "ready"));
  assert.ok(coverage.sources.some((r: any) => r.url === "repo:/client/knowledge/input/stw-landmarks.tsv"));
});

test("each included historical location has an adjacent recorded server warp", () => {
  const [header, ...lines] = read("input/stw-landmarks.tsv").trimEnd().split("\n");
  assert.equal(header, "row\tfloor\tmap\tx\ty\tname\twarp_x\twarp_y\twarp_source");
  assert.ok(lines.length >= 30);
  const catalogEntries = catalog().entries;
  for (const line of lines) {
    const [row, floor, map, xs, ys, name, wxs, wys, source] = line.split("\t");
    const [x, y, wx, wy] = [xs, ys, wxs, wys].map(Number);
    assert.ok(Math.abs(x - wx) + Math.abs(y - wy) <= 1, row);
    const serverMap = catalogEntries.filter((e: any) => e.id.startsWith("game-maps-"))
      .flatMap((e: any) => e.sections).find((s: any) => s.title === `${map}（${floor}）`);
    assert.ok(serverMap, row);
    const dimensions = /地图宽 (\d+) 格、高 (\d+) 格/.exec(serverMap.text);
    assert.ok(dimensions && x >= 0 && x < Number(dimensions[1]) && y >= 0 && y < Number(dimensions[2]), row);
    const entry = catalogEntries.find((e: any) => e.id === `stw-landmarks-${floor}`);
    assert.ok(entry, row);
    const section = entry.sections.find((s: any) => s.title.includes(`${name}（${row}）`));
    assert.ok(section?.text.includes(`${map}（${floor}）`), row);
    assert.ok(section?.text.includes(`历史坐标 (${x},${y})`), row);
    assert.ok(section?.text.includes(`本服换图格 (${wx},${wy})`), row);
    const native = readFileSync(new URL(`../../gamedata/npc/${source}`, import.meta.url), "utf8");
    const blocks = native.match(/\{[^{}]*\}/g) ?? [];
    assert.ok(blocks.some(block => new RegExp(`^floorid=${floor}\\s*$`, "m").test(block)
      && new RegExp(`^borncorner=${wx},${wy},${wx},${wy}\\s*$`, "m").test(block)
      && /^enemy=npcgen_warp\|/m.test(block)), row);
  }
});
