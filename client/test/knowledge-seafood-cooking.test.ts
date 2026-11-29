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

test('seafood shop and two dishes keep actionable ingredients and verification limits', () => {
  const guides = rows('client/knowledge/input/guides.tsv'), sources = rows('client/knowledge/input/sources.tsv');
  const shared = ['gamedata/item/itemset6.txt','gamedata/npc/genout/shop_m.create','server/internal/world/shop.go'];
  for (const c of [
    {id:'guide-marinus-seafood', terms:['2009','27,17','27,15','高级鱼','毛蟹','大王花枝','活跳跳章鱼','高级玛丽娜丝虾','高级的蛋','150','120','25','690','175'], paths:shared},
    {id:'guide-cooking-luxury-sashimi', terms:['12808','高级鱼','毛蟹','大王花枝','活跳跳章鱼','高级玛丽娜丝虾','690','料理','随机','不保证'], paths:[...shared,'server/internal/world/merge.go']},
    {id:'guide-cooking-roe', terms:['12914','高级鱼','高级的蛋','175','料理','随机','不保证'], paths:[...shared,'server/internal/world/merge.go']},
  ]) {
    const matches = guides.filter(g => g.id === c.id);
    assert.equal(matches.length,1,c.id);
    const body = Object.values(matches[0]).join(' ');
    for (const term of c.terms) assert.ok(body.includes(term),`${c.id}: ${term}`);
    assert.ok(body.includes('隔离普通角色实测'),c.id);
    assert.ok(sources.some(s => s.url === 'repo:/client/tools/quest-e2e.cjs' && s.status === 'ready' && s.entryIds.split(',').includes(c.id)),c.id);
    for (const path of [...c.paths,'gamedata/npc/genout/ss_2009_27_17','gamedata/npc/genout/ss_2009_27_15']) {
      assert.ok(sources.some(s => s.url === `repo:/${path}` && s.entryIds.split(',').includes(c.id)),`${c.id}: ${path}`);
    }
  }
});

test('the listed native shop positions, displayed goods and ingredient values match raw data', () => {
  const create = native('gamedata/npc/genout/shop_m.create');
  for (const [file, position, name] of [['ss_2009_27_17','27,17','超商的鱼店'],['ss_2009_27_15','27,15','超商的肉店']] as const) {
    const block = [...create.matchAll(/\{([^{}]*)\}/g)].map(m=>m[1]).find(b=>b.includes(`file:genout/${file}`));
    assert.ok(block,file); assert.ok(block.includes('floorid=2009')); assert.ok(block.includes(`borncorner=${position},${position}`)); assert.ok(block.includes(`name=${name}`));
    assert.match(native(`gamedata/npc/genout/${file}`), /(?:^|\n)buy_rate:1\.0\r?\n/);
  }
  const items = new Map(native('gamedata/item/itemset6.txt').split(/\r?\n/).map(line=>line.split(',')).filter(row=>row.length>=104).map(row=>[Number(row[16]),row]));
  const stock = (file: string) => {
    const list = native(`gamedata/npc/genout/${file}`).match(/(?:^|\n)ItemList:([^\r\n]+)/)?.[1];
    assert.ok(list,file);
    return list.split(',').flatMap(part=>{const [a,b=a]=part.split('-').map(Number);return Array.from({length:b-a+1},(_,i)=>a+i);}).filter(id=>items.has(id)).slice(0,32);
  };
  const fish = stock('ss_2009_27_17'), meat = stock('ss_2009_27_15');
  assert.deepEqual([fish[3],fish[7],fish[11],fish[15],fish[19],meat[7]],[12065,12069,12073,12077,12081,12053]);
  for(const [id,name,cost,ing,value] of [[12065,'高级鱼',150,'鱼',122],[12069,'毛蟹',150,'螃蟹',122],[12073,'大王花枝',120,'花枝',122],[12077,'活跳跳章鱼',120,'章鱼',122],[12081,'高级玛丽娜丝虾',150,'虾',122],[12053,'高级的蛋',25,'卵',122]] as const) {
    const item=items.get(id); assert.ok(item,String(id)); assert.deepEqual([item[0],Number(item[18]),item[92],item[94],Number(item[95])],[name,cost,'1',ing,value]);
  }
  for(const [id,name,ings] of [[12808,'豪华船生鱼片',['鱼','120','花枝','130','虾','130','螃蟹','130','章鱼','130']],[12914,'青鱼子',['鱼','93','卵','93']]] as const) {
    const item=items.get(id); assert.ok(item,String(id)); assert.equal(item[0],name); assert.equal(item[93],'1'); assert.deepEqual(item.slice(94,94+ings.length),ings);
  }
  assert.deepEqual(items.get(12808)!.slice(20,22), ['1','2']); // 战斗中、我方全体
  assert.deepEqual(items.get(12914)!.slice(20,22), ['1','1']); // 战斗中、单个对象
});
