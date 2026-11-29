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

test('magic ring guides trace awards and every configured diamond recipe', () => {
  const guides = rows('client/knowledge/input/guides.tsv');
  const sources = rows('client/knowledge/input/sources.tsv');
  const entry = (id: string) => {
    const matches = guides.filter(row => row.id === id);
    assert.equal(matches.length, 1, id);
    assert.ok(sources.some(row => row.entryIds.split(',').includes(id)), id);
    assert.match(Object.values(matches[0]).join(' '), /未.*端到端验证/);
    return Object.values(matches[0]).join(' ');
  };
  const first = entry('guide-elemental-rings-first');
  for (const [i, num] of [16, 18, 20, 22].entries()) {
    const id = 19641 + i;
    const npc = native(`gamedata/npc/king/event69_${num}`);
    assert.match(npc, new RegExp(`NOWEV=72&ITEM!=${id}`));
    assert.match(npc, new RegExp(`GetItem:${id}`));
    assert.ok(first.includes(String(id)), String(id));
  }
  const second = entry('guide-elemental-rings-second');
  for (const [file, pair] of [['saveking1', [19729, 19730]], ['saveking2', [19731, 19732]]] as const) {
    const npc = native(`gamedata/npc/add80/eden1/saveking/${file}`);
    assert.ok(npc.includes(`ITEM!=${pair[0]}&ITEM!=${pair[1]}`));
    assert.ok(npc.includes(`GetRandItem:${pair.join(',')}`));
    pair.forEach(id => assert.ok(second.includes(String(id)), String(id)));
  }
  const mapping = entry('guide-magic-rings-grade-mapping');
  const inputs = [[19641,19729,20169,20581,20582,20583], [19642,19730,20180,20584,20585,20586], [19643,19731,20177,20587,20588,20589], [19644,19732,20185,20590,20591,20592]];
  for (let type = 0; type < 4; type++) {
    const blocks = native(`gamedata/npc/eden3/process/blacksmith${type + 1}.arg`).split('}').filter(b => b.includes('CHANGEITEM:'));
    assert.equal(blocks.length, 6);
    for (const [index, count] of [1, 4, 6, 7, 8, 10].entries()) {
      const input = inputs[type][index], output = 20245 + type * 6 + index, block = blocks[index];
      assert.ok(block.includes(`NeedItem:20287,${input}`));
      assert.match(block, new RegExp(`ENDEV=4&ENDEV=81&ITEM=20287${count === 1 ? "" : `\\*${count}`}&ITEM=${input}&GOLD>=1500&reITEM>=1`));
      assert.match(block, new RegExp(`DelItem:20287\\*${count},${input}(?:\\*1)?(?:\\r?\\n)`));
      assert.ok(block.includes(`AddItem:${output}`));
      if (index !== 0 && index !== 1) assert.ok(mapping.includes(String(input)), String(input));
      assert.ok(mapping.includes(String(output)), String(output));
    }
  }
  const final = entry('guide-magic-ring-final');
  const smith = native('gamedata/npc/eden3/process/blacksmith5.arg');
  assert.match(smith, /ITEM=20287\*13&ITEM=20191&GOLD>=15000&reITEM>=1/);
  assert.match(smith, /DelItem:20287\*13,20191\*1/);
  assert.match(smith, /AddItem:20269/);
  const items = native('gamedata/item/itemset6.txt').split(/\r?\n/).map(line => line.split(','));
  for (const [id, mp] of [[20191, '100'], [20269, '80']] as const) {
    const item = items.find(row => row[16] === String(id))!;
    assert.equal(item[55], '325');
    assert.equal(item[57], mp);
    assert.ok(final.includes(String(id)));
  }
});
