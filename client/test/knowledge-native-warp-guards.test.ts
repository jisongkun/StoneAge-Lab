import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const text = (path: string) => readFileSync(new URL(path, root), 'utf8');
const native = (path: string) => new TextDecoder('gb18030', {fatal: true}).decode(readFileSync(new URL(path, root)));
function rows(path: string) {
  const lines = text(path).trimEnd().split(/\r?\n/), keys = lines.shift()!.split('\t');
  return lines.map(line => Object.fromEntries(line.split('\t').map((value, i) => [keys[i], value])));
}

test('quarry and dark-cave guides identify actual guards and clearly bound verification', () => {
  const guides = rows('client/knowledge/input/guides.tsv'), sources = rows('client/knowledge/input/sources.tsv');
  for (const c of [
    {id:'guide-quarry-permission-gate', terms:['31903','39,4','采石场的钥匙','2549','31904','7,3','背包','组队','浏览器'], paths:['gamedata/npc/genout/31900npc.create','gamedata/npc/genout/wpm_31903_39_4','gamedata/item/itemset6.txt']},
    {id:'guide-dark-cave-warp-guards', terms:['300','103,228','105,228','108,225','32001','29,3','32016','31,39','31,37','32021','31,51','32,47','80','39','40','42','46','世界层','浏览器','完整路线'], paths:['gamedata/npc/genout/sikkoku.create','gamedata/npc/genout/wpm_300_103_228','gamedata/npc/genout/wpm_300_108_225','gamedata/npc/genout/wpm_32016_31_39','gamedata/npc/genout/wpm_32021_31_51','server/internal/world/quest_cave_test.go']},
  ]) {
    const matches = guides.filter(row => row.id === c.id);
    assert.equal(matches.length, 1, c.id);
    const body = Object.values(matches[0]).join(' ');
    for (const term of c.terms) assert.ok(body.includes(term), `${c.id}: ${term}`);
    for (const path of [...c.paths,'server/internal/world/npccond.go','server/internal/world/npcs.go']) {
      assert.ok(sources.some(s => s.url === `repo:/${path}` && s.entryIds.split(',').includes(c.id)), `${c.id}: ${path}`);
    }
  }
});

test('native warp guard records bind names, sprites, requirements and destinations', () => {
  const cases = [
    {create:'31900npc.create',arg:'wpm_31903_39_4',floor:31903,pos:'39,4',name:'看门者J?',sprite:16055,requirement:'ITEM=2549',destination:'31904,7,3'},
    {create:'sikkoku.create',arg:'wpm_300_103_228',floor:300,pos:'103,228',name:'守门人',sprite:16209,requirement:'LV>79&ENDEV=39&ENDEV=40&ENDEV=42&ENDEV=46',destination:'300,105,228'},
    {create:'sikkoku.create',arg:'wpm_300_108_225',floor:300,pos:'108,225',name:'守门人２',sprite:16201,requirement:'LV>79&ENDEV=39&ENDEV=40&ENDEV=42&ENDEV=46',destination:'32001,29,3'},
    {create:'sikkoku.create',arg:'wpm_32016_31_39',floor:32016,pos:'31,39',name:'守门人',sprite:16201,requirement:'LV>79&ENDEV=39&ENDEV=40&ENDEV=42&ENDEV=46',destination:'32016,31,37'},
    {create:'sikkoku.create',arg:'wpm_32021_31_51',floor:32021,pos:'31,51',name:'守门人',sprite:100436,requirement:'LV>79&ENDEV=39&ENDEV=40&ENDEV=42&ENDEV=46',destination:'32021,32,47'},
  ];
  for (const c of cases) {
    const create = native(`gamedata/npc/genout/${c.create}`);
    const block = [...create.matchAll(/\{([^{}]*)\}/g)].map(m => m[1]).find(b => b.includes(`file:genout/${c.arg}`));
    assert.ok(block,c.arg);
    for (const fact of [`floorid=${c.floor}`, `borncorner=${c.pos},${c.pos}`, `name=${c.name}`, `graphicname=${c.sprite}`]) assert.ok(block.includes(fact), `${c.arg}: ${fact}`);
    const arg = native(`gamedata/npc/genout/${c.arg}`);
    for (const fact of [`WARP:${c.destination}`, `FREE:${c.requirement}`, 'MONEY:-1', 'FreeMsg:', 'PayMsg:', 'PartyMsg:']) assert.ok(arg.includes(fact), `${c.arg}: ${fact}`);
  }
  const key = native('gamedata/item/itemset6.txt').split(/\r?\n/).map(line => line.split(',')).find(cols => cols[16] === '2549');
  assert.equal(key?.[0], '采石场的钥匙');
});
