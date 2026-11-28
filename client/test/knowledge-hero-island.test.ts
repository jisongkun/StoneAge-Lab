import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("hero island guides retain the historical steps, supplies and local verification status offline", () => {
  const catalog = JSON.parse(readFileSync(new URL("../knowledge/catalog.json", import.meta.url), "utf8"));
  for (const [id, sources, clues] of [
    ["quest-mission-v20-001", ["news_01.htm", "news_10.htm"], ["355,341", "599,461", "补血罐200", "气瓶", "烤猪排", "肉汤", "蘑菇", "五个勾玉", "120 级", "本服尚未实测"]],
    ["quest-mission-v20-002", ["news_02.htm", "news_09.htm"], ["147,304", "两份公文", "鲁乌", "30 级", "采石鉴定书", "迪欧", "伐木许可证", "33 级", "仙人钓竿", "钥匙", "现代", "金虎", "本服尚未实测"]],
  ] as const) {
    const entry = catalog.entries.find((item: { id: string }) => item.id === id);
    assert.ok(entry, id);
    const text = entry.sections.map((section: { text: string }) => section.text).join(" ");
    for (const clue of clues) assert.ok(text.includes(clue), `${id}: ${clue}`);
    for (const source of sources) assert.ok(entry.sources.some((item: { url: string }) => item.url.endsWith(source)), `${id}: ${source}`);
  }
});
