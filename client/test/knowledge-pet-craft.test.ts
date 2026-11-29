import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const root=new URL('../../',import.meta.url);
const text=(path:string)=>readFileSync(new URL(path,root),'utf8');
const native=(path:string)=>new TextDecoder('gb18030',{fatal:true}).decode(readFileSync(new URL(path,root)));
function rows(path:string) {
  const lines=text(path).trimEnd().split(/\r?\n/), keys=lines.shift()!.split('\t');
  return lines.map(line=>Object.fromEntries(line.split('\t').map((value,i)=>[keys[i],value])));
}

test('pet crafting guides match native skill, NPC, material and server rules',()=>{
  const guides=rows('client/knowledge/input/guides.tsv'), sources=rows('client/knowledge/input/sources.tsv');
  const skills=native('gamedata/battle/petskill2.txt').split(/\r?\n/).map(line=>line.split(','));
  const items=native('gamedata/item/itemset6.txt').split(/\r?\n/).map(line=>line.split(','));
  const cases=[
    {id:'guide-pet-item-processing',skill:'200',fn:'PETSKILL_Merge',price:'1500',terms:['2003','18,14','1500','随机','两格','空背包','料理材料','未逐项实测']},
    {id:'guide-pet-item-repair',skill:'540',fn:'PETSKILL_Fixitem',price:'0',terms:['7205','1,7','80%','500','1638','两格','定向测试','尚未端到端验证']},
    {id:'guide-pet-jewel-inlay',skill:'572',fn:'PETSKILL_Inslay',price:'0',terms:['INSLAY','20288','3 颗','不回滚','获取方式尚未核实','尚未端到端验证']},
  ];
  for(const c of cases) {
    const found=guides.filter(row=>row.id===c.id); assert.equal(found.length,1,c.id);
    const contents=Object.values(found[0]).join(' ');
    for(const term of c.terms) assert.ok(contents.includes(term),`${c.id}: ${term}`);
    const skill=skills.find(row=>row[6]===c.skill); assert.ok(skill,c.skill);
    assert.equal(skill[2],c.fn); assert.equal(skill[10],c.price);
    for(const url of ['repo:/gamedata/battle/petskill2.txt','repo:/gamedata/item/itemset6.txt','repo:/server/internal/world/merge.go']) {
      assert.ok(sources.some(row=>row.url===url&&row.entryIds.split(',').includes(c.id)),`${c.id}: ${url}`);
    }
  }
  const processing=native('gamedata/npc/genout/psks_2003_18_14');
  assert.match(processing,/skill_rate:1\.0/); assert.match(processing,/pet_skill:.*\b200\b/);
  const repair=native('gamedata/npc/add80/genout/psks_7205_1_7');
  assert.match(repair,/skill_rate:1\.2/); assert.match(repair,/pet_skill:.*\b540\b/);
  assert.match(native('gamedata/npc/genout/shop_m.create'),/floorid=2003\s+borncorner=18,14,18,14[\s\S]*?psks_2003_18_14/);
  assert.match(native('gamedata/npc/add80/genout/shop.create'),/floorid=7205\s+borncorner=1,7,1,7[\s\S]*?psks_7205_1_7/);
  assert.equal(items.find(row=>row[16]==='1638')?.[3],'FIXITEMALL');
  assert.equal(items.find(row=>row[16]==='20288')?.[4],'Aa');
  const merge=text('server/internal/world/merge.go');
  assert.match(merge,/float64\(cur\) >= float64\(fdef\.Durability\)\*0\.80/);
  assert.match(merge,/fdef\.Durability < 500/);
  assert.match(merge,/max\(3, min\(data\.Atoi\(s\.Option\), 25\)\)/);
  assert.match(merge,/e\.inv\[x\] = nil/);
});

test('fusion guide separates historical claims from unimplemented native GetEgg action',()=>{
  const guide=rows('client/knowledge/input/guides.tsv').find(row=>row.id==='guide-fusion');
  assert.ok(guide); assert.equal(guide.era,'历史 5.0');
  assert.match(guide.note,/没有接入.*GetEgg/); assert.match(guide.note,/转生与融合不同/);
  const exchange=text('server/internal/world/exchangeman.go');
  assert.match(exchange,/GetEgg（_NPC_FUSION）.*没做/);
  assert.doesNotMatch(exchange,/case\s+"GetEgg"/);
});
