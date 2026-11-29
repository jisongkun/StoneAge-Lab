import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = (path: string, encoding: BufferEncoding = "utf8") => readFileSync(new URL(path, root), encoding);

test("historical Eden games and bee skill retain evidence and local limits", () => {
  const catalog = JSON.parse(read("client/knowledge/catalog.json"));
  const coverage = JSON.parse(read("client/knowledge/coverage.json"));
  const cases = [
    ["guide-stw-eden-park", ["5000", "10000", "10 回合", "宾果", "竞速", "80 点", "120 点", "480 点", "7002", "(32,32)", "欢迎语", "未经本服验证"], ["gamedata/npc/add80/genout/eden_casino.create", "gamedata/npc/add80/genout/msg_7002_32_32"]],
    ["guide-stw-bee-skill", ["(271,349)", "普通蜂蜜", "特制蜂蜜", "精致蜂蜜", "随机传送", "群蜂乱舞改", "不可传", "尚未端到端验证"], ["gamedata/battle/petskill2.txt"]],
  ] as const;
  for (const [id, clues, localSources] of cases) {
    const entry = catalog.entries.find((item: {id: string}) => item.id === id);
    assert.ok(entry, id);
    const content = entry.sections.map((section: {text: string}) => section.text).join(" ");
    for (const clue of clues) assert.ok(content.includes(clue), `${id}: ${clue}`);
    for (const path of ["client/knowledge/input/stw-eden-bee-notes.md", ...localSources]) {
      const url = `repo:/${path}`;
      assert.ok(entry.sources.some((source: {url: string}) => source.url === url), url);
      assert.ok(coverage.sources.some((source: {url: string, status: string, entryIds: string[]}) => source.url === url && source.status === "needs-check" && source.entryIds.includes(id)), url);
      assert.ok(readFileSync(new URL(path, root)).length > 0, path);
    }
  }
  const decode = (path: string) => new TextDecoder("gb18030").decode(readFileSync(new URL(path, root)));
  const npc = decode("gamedata/npc/add80/genout/eden_casino.create");
  assert.match(npc, /floorid=7002\s+borncorner=32,32,32,32[\s\S]*?enemy=npcgen_man\|file:add80\/genout\/msg_7002_32_32/);
  assert.equal(decode("gamedata/npc/add80/genout/msg_7002_32_32").trim(), "欢迎来到伊甸游乐场，希望你玩得高兴。");
  assert.match(decode("gamedata/battle/petskill2.txt"), /群蜂乱舞改\[不可传\],防御下降30% 全体麻痹两回合/);
});
