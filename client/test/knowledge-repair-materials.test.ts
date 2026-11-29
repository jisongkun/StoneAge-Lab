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

test('repair material examples match native equipment, materials and shop lists', () => {
  const items = native('gamedata/item/itemset6.txt').split(/\r?\n/).map(line => line.split(','));
  const item = (id: number) => items.find(row => row[16] === String(id))!;
  const ingredients = (row: string[]) => [94, 96, 98, 100, 102].map(i => row[i]).filter(Boolean);
  const examples: [number, number[], number][] = [
    [0, [11800, 11810], 200000], [10, [11800, 11820], 200000],
    [1397, [11840, 11820], 2000000], [1398, [11840, 11800], 2000000],
    [1451, [11880, 11830, 11920], 300000], [1455, [11880, 11800, 11860], 2500000],
  ];
  for (const [equipment, materials, durability] of examples) {
    assert.equal(Number(item(equipment)[31]), durability, String(equipment));
    for (const material of materials) assert.ok(ingredients(item(equipment)).includes(item(material)[94]), `${equipment}/${material}`);
  }
  for (const [shop, ranges] of [
    ['17', ['11800-11807', '11810-11817', '11820-11827']],
    ['24', ['11830-11837', '11840-11847', '11880-11887']],
    ['28', ['11860-11867', '11920-11927']],
  ] as const) {
    const list = native(`gamedata/npc/genout/ss_1009_27_${shop}`);
    for (const range of ranges) assert.ok(list.includes(range), `${shop}: ${range}`);
  }
  const guides = rows('client/knowledge/input/guides.tsv'), sources = rows('client/knowledge/input/sources.tsv');
  for (const id of ['guide-repair-axe-materials', 'guide-repair-armour-materials', 'guide-repair-amulet-materials']) {
    const found = guides.filter(row => row.id === id);
    assert.equal(found.length, 1, id);
    const text = Object.values(found[0]).join(' ');
    assert.match(text, /尚未端到端验证/);
    assert.match(text, /材料格/);
    for (const url of ['repo:/gamedata/item/itemset6.txt', 'repo:/server/internal/world/merge.go', 'repo:/gamedata/npc/genout/shop_m.create'])
      assert.ok(sources.some(row => row.url === url && row.entryIds.split(',').includes(id)), `${id}: ${url}`);
  }
  const code = read('server/internal/world/merge.go');
  assert.match(code, /ing\.Name == odef\.Ings\[0\]\.Name/);
  assert.match(code, /float64\(cur\) >= float64\(fdef\.Durability\)\*0\.80/);
  assert.match(code, /e\.inv\[s\] = nil/);
});
