import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const native = (path: string) => new TextDecoder('gb18030', { fatal: true }).decode(readFileSync(new URL(path, root)));
const rows = (path: string) => {
  const lines = read(path).trimEnd().split(/\r?\n/), keys = lines.shift()!.split('\t');
  return lines.map(line => Object.fromEntries(line.split('\t').map((value, i) => [keys[i], value])));
};

test('jewel guides preserve configured routes and distinguish tested behavior', () => {
  const guides = rows('client/knowledge/input/guides.tsv');
  const sources = rows('client/knowledge/input/sources.tsv');
  const items = native('gamedata/item/itemset6.txt').split(/\r?\n/).map(line => line.split(','));
  const item = (id: number) => items.find(row => row[16] === String(id))!;
  for (const [id, code, offset, value] of [[20288, 'Aa', 37, '10'], [20289, 'Ab', 43, '30'], [20290, 'Ac', 39, '10'], [20291, 'Ad', 41, '10']] as const) {
    assert.equal(item(id)[4], code);
    assert.deepEqual(item(id).slice(offset, offset + 2), [value, value]);
  }
  assert.equal(item(20287)[4], '');
  const maker = native('gamedata/npc/eden3/process/maker1.arg');
  for (let i = 0; i < 5; i++) {
    const ore = 20236 + i, gem = 20287 + i;
    const block = maker.split('}').find(b => b.includes(`CHANGEITEM:${gem}\n`))!;
    assert.match(block, new RegExp(`ENDEV=4&ENDEV=81&ITEM=${ore}\\*3&GOLD>=150&reITEM>=1`));
    assert.match(block, new RegExp(`DelItem:${ore}\\*3`));
    assert.match(block, new RegExp(`AddItem:${gem}`));
  }
  const create = native('gamedata/npc/eden3/process/process.create');
  assert.match(create, /name=宝石提炼师\s+floorid=7111\s+borncenter=21,16/);
  for (let type = 1; type <= 4; type++) {
    const blocks = native(`gamedata/npc/eden3/process/blacksmith${type}.arg`).split('}').filter(b => b.includes('CHANGEITEM:'));
    assert.equal(blocks.length, 6);
    for (const [index, count] of [1, 4, 6, 7, 8, 10].entries()) {
      assert.match(blocks[index], new RegExp(`ITEM=20287${count === 1 ? '&' : `\\*${count}&`}`));
      assert.match(blocks[index], /GOLD>=1500&reITEM>=1/);
    }
  }
  const enemies = native('gamedata/battle/enemy1.txt').split(/\r?\n/).map(line => line.split(','));
  for (const [enemy, ore] of [[1941, 20239], [1937, 20238], [1940, 20237], [1934, 20240], [1942, 20236]]) {
    const row = enemies.find(r => r[3] === String(enemy));
    assert.ok(row?.includes(String(ore)), `${enemy}/${ore}`);
  }
  const groups = native('gamedata/battle/group1.txt').split(/\r?\n/).map(line => line.split(','));
  const encounters = native('gamedata/battle/encount.txt').split(/\r?\n/).map(line => line.split(','));
  for (const [floor, group, enemy] of [[701, 862, 1941], [703, 878, 1937], [706, 897, 1940], [7402, 1045, 1934], [32019, 1053, 1942], [32020, 1053, 1942]]) {
    assert.ok(groups.some(row => row[1] === String(group) && row.slice(4, 14).includes(String(enemy))), `${group}/${enemy}`);
    assert.ok(encounters.some(row => row[1] === String(floor) && row.slice(10, 20).includes(String(group))), `${floor}/${group}`);
  }
  for (const id of ['guide-jewel-ore-sources', 'guide-jewel-refiner', 'guide-jewel-color-effects', 'guide-diamond-magic-rings']) {
    const matching = guides.filter(row => row.id === id);
    assert.equal(matching.length, 1, id);
    assert.match(Object.values(matching[0]).join(' '), /未.*端到端验证|完整流程未验证/);
    assert.ok(sources.some(row => row.url === 'repo:/gamedata/item/itemset6.txt' && row.entryIds.split(',').includes(id)), id);
  }
  assert.match(read('server/internal/world/merge.go'), /tc == "" \|\| tc == "NULL"/);
  assert.match(read('server/internal/world/npcs3_test.go'), /ore != 0 \|\| gem != 1 \|\| gold != 50/);
});
