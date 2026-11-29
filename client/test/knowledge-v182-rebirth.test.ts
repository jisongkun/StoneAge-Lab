import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("rebirth guides retain historical routes and distinguish local quest evidence", () => {
  const catalog = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  const cases = [
    ["032", ["(226,989)", "(229,988)", "2698", "2699", "2701", "进行中"]],
    ["033", ["(342,355)", "(346,356)", "2736", "2735", "42"]],
    ["034", ["(73,697)", "(73,696)", "2767", "2768", "2769", "2770"]],
    ["035", ["(502,648)", "2706", "2707", "40"]],
    ["036", ["39、40、42、46", "693", "696", "出生", "六转"]],
  ] as const;
  for (const [suffix, clues] of cases) {
    const id = `quest-mission-v182-${suffix}`;
    const entry = catalog.entries.find((item: {id: string}) => item.id === id);
    assert.ok(entry, id);
    const content = entry.sections.map((section: {text: string}) => section.text).join(" ");
    for (const clue of clues) assert.ok(content.includes(clue), `${id}: ${clue}`);
    assert.match(content, /历史/);
    assert.match(content, /本服/);
    assert.match(content, /(?:未|并非).*全程|全程.*未/);
    assert.ok(entry.sources.some((source: {url: string}) => source.url === "repo:/client/knowledge/input/stw-v182-rebirth-notes.md"), id);
  }
});
