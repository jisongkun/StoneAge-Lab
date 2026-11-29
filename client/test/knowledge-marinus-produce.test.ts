import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const bytes = (path: string) => readFileSync(new URL(path, root));
const native = (path: string) => new TextDecoder('gb18030', {fatal: true}).decode(bytes(path));
function rows(path: string) {
  const lines = bytes(path).toString('utf8').trimEnd().split(/\r?\n/), keys = lines.shift()!.split('\t');
  return lines.map(line => Object.fromEntries(line.split('\t').map((value, i) => [keys[i], value])));
}
const cases = [
  {id:'guide-marinus-vegetables', pos:'23', rate:1, goods:[[12094,'普通的青椒',5],[12098,'普通的蕃茄',5],[12106,'普通的包心菜',5],[12138,'细的小黄瓜',5]]},
  {id:'guide-marinus-root-vegetables', pos:'26', rate:1, goods:[[12114,'普通的大蒜',20],[12118,'有点过期的豆子',5],[12122,'晒干的香菇',20],[12130,'普通的马铃薯',5],[12222,'普通的白菜',5]]},
  {id:'guide-marinus-fruit', pos:'29', rate:1, goods:[[12150,'普通的桃子',5],[12154,'普通的苹果',5],[12166,'普通的葡萄',5],[12170,'普通的樱桃',5]]},
  {id:'guide-marinus-rice-seasoning', pos:'34', rate:1, goods:[[12142,'普通的米',10],[12178,'普通的盐',5],[12182,'普通的砂糖',5],[12186,'普通的油',10],[12206,'好喝的水',2]]},
  {id:'guide-marinus-regional-produce', pos:'37', rate:4, goods:[[12141,'多多产的小黄瓜',100],[12209,'多多的好喝的水',120],[12177,'塔姆塔姆产的胡椒',160]]},
] as const;

test('produce guides match shop positions, sale prices, and evidence limits', () => {
  const guides = rows('client/knowledge/input/guides.tsv'), sources = rows('client/knowledge/input/sources.tsv');
  const create = native('gamedata/npc/genout/shop_m.create');
  const items = new Map(native('gamedata/item/itemset6.txt').split(/\r?\n/).map(line => line.split(',')).filter(row => row.length >= 104).map(row => [Number(row[16]), row]));
  for (const c of cases) {
    const entries = guides.filter(g => g.id === c.id);
    assert.equal(entries.length, 1, c.id);
    const body = Object.values(entries[0]).join(' ');
    for (const term of ['2009',`27,${c.pos}`,'73,103','73,104','尚未端到端验证']) assert.ok(body.includes(term), `${c.id}: ${term}`);
    const file = `gamedata/npc/genout/ss_2009_27_${c.pos}`;
    for (const path of [file,'gamedata/npc/genout/shop_m.create','gamedata/npc/genout/warp_y.create','gamedata/item/itemset6.txt','server/internal/world/shop.go']) {
      assert.ok(sources.some(s => s.url === `repo:/${path}` && s.entryIds.split(',').includes(c.id)), `${c.id}: ${path}`);
    }
    const block = [...create.matchAll(/\{([^{}]*)\}/g)].map(m => m[1]).find(b => b.includes(`file:genout/ss_2009_27_${c.pos}`));
    assert.ok(block); assert.ok(block.includes('floorid=2009')); assert.ok(block.includes(`borncorner=27,${c.pos},27,${c.pos}`));
    const shop = native(file);
    assert.match(shop, new RegExp(`(?:^|\\n)buy_rate:${c.rate}\\.0\\r?\\n`));
    assert.match(shop, /(?:^|\n)buy_msg:.*买/);
    const list = shop.match(/(?:^|\n)ItemList:([^\r\n]+)/)?.[1]; assert.ok(list);
    const stock = list.split(',').flatMap(part => {const [a,b=a] = part.split('-').map(Number); return Array.from({length:b-a+1},(_,i)=>a+i);}).filter(id => items.has(id)).slice(0,32);
    for (const [id,name,price] of c.goods) {
      assert.ok(stock.includes(id), `${c.id}: ${id}`);
      const item = items.get(id); assert.ok(item);
      assert.equal(item[0], name); assert.equal(Number(item[18]) * c.rate, price);
      for (const term of [String(id),name,String(price)]) assert.ok(body.includes(term), `${c.id}: ${term}`);
    }
    if (c.pos === '37') {assert.equal(stock.length,32); assert.ok(stock.includes(12225)); assert.ok(!stock.includes(12229)); assert.ok(body.includes('32'));}
  }
  const warp = native('gamedata/npc/genout/warp_y.create');
  for (const [y, target] of [[103,25],[104,26]]) {
    const block = [...warp.matchAll(/\{([^{}]*)\}/g)].map(m => m[1]).find(b => b.includes('floorid=2000') && b.includes(`borncorner=73,${y},73,${y}`));
    assert.ok(block?.includes(`enemy=npcgen_warp|2009|10|${target}`));
  }
  assert.match(bytes('server/internal/world/shop.go').toString(), /maxShopItems\s*=\s*32/);
});
