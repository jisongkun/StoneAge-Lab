import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("8.0 historical route details distinguish local item records from verified play", () => {
  const catalog = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, clues] of [
    ["quest-homesick-beck", ["5.0 和 6.0 海贼王", "(33,5)", "修尼修尼的肉", "不能由此推断"]],
    ["quest-memorial-task", ["妮提希斯", "健康手环", "智慧手环", "20873", "不证明"]],
    ["quest-love-painting-girl", ["逐只交给迪伊恩", "贝洛宝利", "加比奥", "朵洛将恩", "格尔希洛", "布林帖斯", "21475–21479", "不能证明"]],
  ] as const) {
    const entry = catalog.entries.find((item: {id: string}) => item.id === id);
    assert.ok(entry, id);
    const text = entry.sections.map((section: {text: string}) => section.text).join(" ");
    for (const clue of clues) assert.ok(text.includes(clue), `${id}: ${clue}`);
    for (const url of ["repo:/client/knowledge/input/stw-v80-routes-notes.md", "repo:/gamedata/item/itemset6.txt"])
      assert.ok(entry.sources.some((source: {url: string}) => source.url === url), `${id}: ${url}`);
  }
});
