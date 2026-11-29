import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root=new URL('../../',import.meta.url);
const read=(path:string)=>readFileSync(new URL(path,root),'utf8');
const native=(path:string)=>new TextDecoder('gb18030',{fatal:true}).decode(readFileSync(new URL(path,root)));
function rows(path:string) {
  const lines=read(path).trimEnd().split(/\r?\n/), keys=lines.shift()!.split('\t');
  return lines.map(line=>Object.fromEntries(line.split('\t').map((value,i)=>[keys[i],value])));
}

test('defensive spirit guides agree with native equipment, magic and battle implementation',()=>{
  const guides=rows('client/knowledge/input/guides.tsv');
  const sources=rows('client/knowledge/input/sources.tsv');
  const items=native('gamedata/item/itemset6.txt').split(/\r?\n/).map(line=>line.split(','));
  const magics=native('gamedata/battle/magic.txt').split(/\r?\n/).map(line=>line.split(','));
  const cases=[
    {id:'guide-magic-light-shield',equipment:'1455',name:'阿西美拉护身符1',magic:'250',mp:'15',item:'2278',consumable:'圣洁之光',option:'吸',turns:'1'},
    {id:'guide-magic-mirror-shield',equipment:'1460',name:'美丽尼亚护身符1',magic:'260',mp:'5',item:'2280',consumable:'反射之镜',option:'反',turns:'1'},
    {id:'guide-magic-guard-shield',equipment:'1465',name:'威鲁护身符1',magic:'270',mp:'15',item:'2281',consumable:'硬壳之石',option:'无',turns:'2'},
  ];
  for(const c of cases) {
    const guide=guides.filter(row=>row.id===c.id);
    assert.equal(guide.length,1,c.id);
    const text=Object.values(guide[0]).join(' ');
    for(const term of [c.name,c.equipment,c.mp,c.consumable,c.item,'战斗','3 次','物理','未端到端验证']) assert.ok(text.includes(term),`${c.id}: ${term}`);
    const equipment=items.find(row=>row[16]===c.equipment), item=items.find(row=>row[16]===c.item);
    assert.ok(equipment&&item,c.id);
    assert.equal(equipment[0],c.name); assert.equal(equipment[22],'10');
    assert.equal(equipment[55],c.magic); assert.equal(equipment[57],c.mp);
    assert.equal(item[0],c.consumable); assert.equal(item[3],'单:3');
    assert.equal(item[10],'ITEM_useMRecovery'); assert.equal(item[55],c.magic);
    const magic=magics.find(row=>row[4]===c.magic);
    assert.ok(magic,c.magic); assert.equal(magic[2],'MAGIC_MagicDef');
    assert.equal(magic[5],'1'); assert.equal(magic[6],'1');
    assert.equal(magic[3].trim().replace(/\s+/g,' '),`${c.option} turn ${c.turns}`);
    for(const url of ['repo:/gamedata/battle/magic.txt','repo:/gamedata/item/itemset6.txt','repo:/server/internal/battle/battle.go']) {
      assert.ok(sources.some(row=>row.url===url&&row.entryIds.split(',').includes(c.id)),`${c.id}: ${url}`);
    }
  }
  const battle=read('server/internal/battle/battle.go');
  assert.match(battle,/case dmg > 0 && d\.Vanish > 0:[\s\S]*case dmg > 0 && d\.Absorb > 0:[\s\S]*case dmg > 0 && d\.Reflect > 0 && !a\.throwing\(\)/);
  assert.match(read('server/internal/battle/magic.go'),/t\.Absorb = n[\s\S]*t\.Reflect = n[\s\S]*t\.Vanish = n/);
  assert.match(read('server/internal/battle/item.go'),/case "ITEM_useMRecovery":/);
  assert.match(read('server/internal/battle/item2.go'),/noBarrier: true/);
});
