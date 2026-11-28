import assert from "node:assert/strict";
import { levelOneEnemies, petNickname, projectPet, csvCell } from "../src/assistant-data.ts";
import type { S2CBattleStart } from "../src/proto.gen.ts";
import { simplified } from "../src/localization.ts";

const battle = {
  mySlot: 0,
  fighters: [
    { slot: 5, level: 1, name: "出战宠物", sprite: 1 },
    { slot: 10, level: 1, name: "乌力", sprite: 2 },
    { slot: 11, level: 3, name: "凯比", sprite: 3 },
    { slot: 12, level: 1, name: "乌力", sprite: 2 },
  ],
} as S2CBattleStart;
assert.deepEqual(levelOneEnemies(battle).map(enemy => enemy.name), ["乌力"]);
assert.deepEqual(levelOneEnemies({ ...battle, pvp: true }), []);
assert.deepEqual(levelOneEnemies({ ...battle, event: true }), []);
assert.deepEqual(levelOneEnemies({ ...battle, watch: true }), []);
assert.equal(petNickname([10, 9, 7, 34]), "34.10.9.7");
assert.equal(petNickname([10000, 2000, 3000, 4000]), "");
assert.equal(petNickname([]), "");
assert.deepEqual(projectPet([10, 9, 7, 34], [142, 110, 92, 324], 10), [23, 19, 15, 63]);
assert.equal(csvCell('a,"b"'), '"a,""b"""');
assert.equal(csvCell("=a1"), "'=a1");
assert.equal(simplified("寵物成長、戰鬥記錄、角色資訊、滑鼠、帳號 HP"), "宠物成长、战斗记录、角色信息、鼠标、账号 HP");
console.log("助手数据、兼容性和简体中文转换测试通过");
