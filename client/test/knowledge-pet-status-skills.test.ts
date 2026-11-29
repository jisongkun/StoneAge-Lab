import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const root=new URL('../../',import.meta.url);
const text=(path:string)=>readFileSync(new URL(path,root),'utf8');
function tsv(path:string) {
  const lines=text(path).trimEnd().split(/\r?\n/), keys=lines.shift()!.split('\t');
  return lines.map(line=>Object.fromEntries(line.split('\t').map((value,i)=>[keys[i],value])));
}

test('pet status guides identify native skills, trainers, costs and verification boundaries', () => {
  const guides=tsv('client/knowledge/input/guides.tsv');
  const sources=tsv('client/knowledge/input/sources.tsv');
  const cases=[
    {id:'guide-pet-status-poison', clues:['60','61','2500','4000','3000','4800','5103','11,10','2003','18,14','剧毒'], shops:['psks_5103_11_10','psks_2003_18_14']},
    {id:'guide-pet-status-stone', clues:['80','2300','1103','14,13','石化'], shops:['psks_1103_14_13']},
    {id:'guide-pet-status-confusion-sleep', clues:['90','110','2000','2500','2003','18,14','混乱','睡眠'], shops:['psks_2003_18_14']},
    {id:'guide-pet-status-drunk', clues:['100','2000','2400','1203','18,13','酒醉'], shops:['psks_1203_18_13']},
  ];
  for(const c of cases) {
    const matches=guides.filter(row=>row.id===c.id);
    assert.equal(matches.length,1,c.id);
    const guide=matches[0], body=Object.values(guide).join(' ');
    assert.equal(guide.category,'技能');
    for(const clue of [...c.clues,'技能栏','未','实测']) assert.ok(body.includes(clue),`${c.id}: ${clue}`);
    for(const path of ['repo:/gamedata/battle/petskill2.txt','repo:/server/internal/world/petskillshop.go','repo:/server/internal/battle/skill.go','repo:/server/internal/battle/battle.go'])
      assert.ok(sources.some(s=>s.url===path&&s.entryIds.split(',').includes(c.id)),`${c.id}: ${path}`);
    for(const shop of c.shops) {
      const row=sources.find(s=>s.url===`repo:/gamedata/npc/genout/${shop}`&&s.entryIds.split(',').includes(c.id));
      assert.equal(row?.status,'needs-check',`${c.id}: ${shop}`);
    }
  }
});

test('status guide prices and effect types are grounded in native skill and trainer data', () => {
  const skillText=new TextDecoder('gb18030').decode(readFileSync(new URL('gamedata/battle/petskill2.txt',root)));
  const skills=new Map(skillText.split(/\r?\n/).map(line=>line.split(',')).filter(cols=>cols.length>10).map(cols=>[Number(cols[6]),cols]));
  for(const [id,name,option,price] of [[60,'毒攻击','毒 turn 3 攻%-30',2500],[61,'猛毒攻击','毒 turn 5 攻%-50',4000],
    [80,'石化攻击','石 turn 3 攻%-30',2300],[90,'混乱攻击','乱 turn 3 攻%-30',2000],
    [100,'泥醉攻击','醉 turn 3 攻%-30',2000],[110,'催眠攻击','眠 turn 3 攻%-30',2500]] as const) {
    const row=skills.get(id);assert.ok(row,id.toString());
    assert.deepEqual([row[0],row[2],row[3],Number(row[10])],[name,'PETSKILL_StatusChange',option,price]);
  }
  for(const [name,rate,ids] of [['psks_5103_11_10','1.2',[60,61]],['psks_2003_18_14','1.0',[61,90,110]],
    ['psks_1103_14_13','1.0',[80]],['psks_1203_18_13','1.2',[100]]] as const) {
    const config=text(`gamedata/npc/genout/${name}`);
    assert.match(config,new RegExp(`skill_rate:${rate.replace('.','\\.')}`));
    const list=config.match(/pet_skill:([^\r\n]+)/)?.[1].split(',').map(Number) ?? [];
    for(const id of ids) assert.ok(list.includes(id),`${name}: ${id}`);
  }
});

test('trainer coordinates identify the configured NPCs rather than merely a shop filename', () => {
  for(const [file,floor,position,config] of [
    ['shop_m.create',1103,'14,13','psks_1103_14_13'],
    ['shop_m.create',1203,'18,13','psks_1203_18_13'],
    ['shop_m.create',2003,'18,14','psks_2003_18_14'],
    ['shop_m3.create',5103,'11,10','psks_5103_11_10'],
  ] as const) {
    const data=new TextDecoder('gb18030').decode(readFileSync(new URL(`gamedata/npc/genout/${file}`,root)));
    const blocks=[...data.matchAll(/\{([^{}]+)\}/g)].map(m=>m[1]);
    const block=blocks.find(b=>b.includes(`file:genout/${config}`));
    assert.ok(block,config);
    assert.match(block,new RegExp(`floorid=${floor}\\b`));
    assert.ok(block.includes(`borncorner=${position},${position}`));
  }
});
