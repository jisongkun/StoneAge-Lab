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

test('tear sea entrance and breathing guides are grounded in native data', () => {
  const warp = native('gamedata/map/mapwarp.txt');
  for (const point of ['100,1021', '101,1021', '102,1022', '103,1021', '104,1021']) {
    assert.ok(warp.includes(`200,${point}:817,146,19`), point);
  }
  assert.ok(warp.includes('817,146,19:200,102,1022'));
  const items = native('gamedata/item/itemset6.txt').split(/\r?\n/).map(line => line.split(','));
  for (const [id, name, time] of [['1721', '鱼鳃草', 'time:60'], ['1863', '碧绿海藻', 'time:240']]) {
    const item = items.find(row => row[16] === id)!;
    assert.equal(item[0], name);
    assert.equal(item[3], time);
    assert.ok(item.includes('ITEM_WaterWordStatus'));
  }
  const code = read('server/internal/world/itemuse3.go');
  assert.match(code, /if e\.water > 0 \{\s*w\.sysMsg\(e, "水中呼吸时间不得累积。"/);
  assert.match(code, /e\.inv\[slot\] = nil/);
  assert.match(code, /e\.water--/);
  assert.match(code, /float64\(maxHP\)\*0\.033/);
  assert.match(read('server/internal/world/world.go'), /water\s+int.*不存档/);
});

test('fish gill herb sources link the encounter regions to enemy drops', () => {
  const parse = (path: string) => native(path).split(/\r?\n/).map(line => line.split(','));
  const enemies = parse('gamedata/battle/enemy1.txt');
  const groups = parse('gamedata/battle/group1.txt');
  const encounters = parse('gamedata/battle/encount.txt');
  for (const [enemy, group, area, rect] of [
    ['2149', '1140', '919', ['141', '18', '148', '26']],
    ['2149', '1143', '919', ['141', '18', '148', '26']],
    ['2154', '1147', '923', ['142', '69', '163', '83']],
    ['2154', '1149', '923', ['142', '69', '163', '83']],
  ] as const) {
    assert.ok(enemies.some(row => row[3] === enemy && row.slice(14, 24).includes('1721')), enemy);
    assert.ok(groups.some(row => row[1] === group && row.slice(4, 14).includes(enemy)), group);
    const encounter = encounters.find(row => row[0] === area)!;
    assert.equal(encounter[1], '817');
    assert.deepEqual(encounter.slice(2, 6), rect);
    assert.ok(encounter.slice(10, 20).includes(group));
  }
  const guides = rows('client/knowledge/input/guides.tsv');
  const sources = rows('client/knowledge/input/sources.tsv');
  for (const id of ['guide-tear-sea-entry-breath', 'guide-tear-sea-gill-herb-sources']) {
    const matching = guides.filter(row => row.id === id);
    assert.equal(matching.length, 1, id);
    assert.match(Object.values(matching[0]).join(' '), /静态配置/);
    assert.ok(sources.some(row => row.url === 'repo:/gamedata/item/itemset6.txt' && row.entryIds.split(',').includes(id)));
  }
  for (const path of ['enemy1.txt', 'group1.txt', 'encount.txt']) {
    assert.ok(sources.some(row => row.url === `repo:/gamedata/battle/${path}` && row.entryIds.split(',').includes('guide-tear-sea-gill-herb-sources')));
  }
});
