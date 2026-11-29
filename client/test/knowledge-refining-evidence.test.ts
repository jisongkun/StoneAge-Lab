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

test('refining book and ice-crystal guide distinguish native records from historical routes', () => {
  const guides = rows('client/knowledge/input/guides.tsv');
  const sources = rows('client/knowledge/input/sources.tsv');
  const items = native('gamedata/item/itemset6.txt').split(/\r?\n/).map(line => line.split(','));
  const book = items.find(row => row[16] === '21600');
  assert.equal(book?.[3], '202');
  assert.equal(book?.[10], 'ITEM_useSkillCanned');
  for (const [id, value] of [
    ['21644', '425'], ['21645', '565'], ['21646', '725'], ['21647', '905'],
    ['21648', '1125'], ['21649', '1354'], ['21164', '1594'], ['21165', '1825'],
    ['21166', '2105'], ['21167', '2405'], ['21168', '2725'],
  ]) {
    const item = items.find(row => row[16] === id);
    assert.deepEqual([item?.[0], item?.[92], item?.[93], item?.[94], item?.[95]], ['恒冰结晶', '1', '0', '恒冰', value], id);
  }
  const ice = guides.filter(row => row.id === 'guide-refining-ice-crystal');
  assert.equal(ice.length, 1);
  for (const term of ['21644–21649', '21164–21168', '庄董', '随机', '消耗所交宠物', '未端到端验证'])
    assert.ok(Object.values(ice[0]).join(' ').includes(term), term);
  const learning = guides.filter(row => row.id === 'guide-refining-book-learning');
  assert.equal(learning.length, 1);
  for (const term of ['21600', '202', '替换', '整本书消失', '历史', '尚未端到端验证'])
    assert.ok(Object.values(learning[0]).join(' ').includes(term), term);
  for (const [id, urls] of [
    ['guide-refining-book-learning', ['repo:/gamedata/item/itemset6.txt', 'repo:/server/internal/world/itemuse.go']],
    ['guide-refining-ice-crystal', ['repo:/gamedata/item/itemset6.txt', 'repo:/server/internal/world/merge.go', 'repo:/gamedata/npc/eden3/gan/wuwan', 'repo:/gamedata/npc/eden3/gan/gan.create']],
  ] as const) for (const url of urls)
    assert.ok(sources.some(row => row.url === url && row.entryIds.split(',').includes(id)), `${id}: ${url}`);
  const npc = native('gamedata/npc/eden3/gan/wuwan');
  assert.match(npc, /EVENT:ENDEV=4&PET>0-962/);
  assert.match(npc, /DelPet:PET>0-962\*1[\s\S]*?GetRandItem:21161,21162,21163,21164,20599,20600/);
  assert.match(native('gamedata/npc/eden3/gan/gan.create'), /name=庄董\s+floorid=3016\s+borncenter=31,49/);
  assert.match(read('server/internal/world/merge.go'), /if !d\.CanMergeTo/);
  assert.match(read('server/internal/world/itemuse.go'), /pet\.Skills\[n\] = sk\.ID/);
});
