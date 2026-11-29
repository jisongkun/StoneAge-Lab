import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const text = (path: string) => readFileSync(new URL(path, root), 'utf8');
function rows(path: string) {
  const lines = text(path).trimEnd().split(/\r?\n/), keys = lines.shift()!.split('\t');
  return lines.map(line => Object.fromEntries(line.split('\t').map((value, i) => [keys[i], value])));
}

test('family guides identify native conditions and their evidence', () => {
  const guides = rows('client/knowledge/input/guides.tsv');
  const sources = rows('client/knowledge/input/sources.tsv');
  const cases = [
    {id:'guide-family-foundation', terms:['30 级','成人礼','10000','1006','18,24','2006','29,16','5 人','10 人','未实测'], url:'repo:/server/internal/world/family.go'},
    {id:'guide-family-join-management', terms:['组队','战斗','50 个','5 位','长老','审核','定向测试'], url:'repo:/server/internal/world/familycmd.go'},
    {id:'guide-family-manor-application', terms:['10 名','1000','607,563','73,588','497,354','274,532','1041','2031','3031','4031','测试状态'], url:'repo:/server/internal/world/manor.go'},
    {id:'guide-family', terms:['18,30','29,20','27,20','16,30','1 亿','10 亿','退族','族长或长老','定向测试'], url:'repo:/gamedata/npc/family/bankman.create'},
  ];
  for (const c of cases) {
    const found = guides.filter(row => row.id === c.id);
    assert.equal(found.length, 1, c.id);
    const body = Object.values(found[0]).join(' ');
    for (const term of c.terms) assert.ok(body.includes(term), `${c.id}: ${term}`);
    assert.ok(sources.some(row => row.url === c.url && row.entryIds.split(',').includes(c.id)), c.id);
  }
  const family = text('server/internal/world/family.go');
  for (const rule of [/fmMaxMember\s*=\s*50/, /fmMaxElder\s*=\s*5/, /fmSetupNum\s*=\s*5/, /fmFee\s*=\s*10000/, /eventDone\(4\)/]) assert.match(family, rule);
  assert.match(text('server/internal/world/familycmd.go'), /e\.party != nil \|\| e\.fight != nil/);
  const manor = text('server/internal/world/manor.go');
  assert.match(manor, /fmPointFame\s*=\s*100000/);
  assert.match(manor, /fmPointJoin\s*=\s*10/);
  for (const coordinates of ['100, 607, 563, 1041', '200, 73, 588, 2031', '300, 497, 354, 3031', '400, 274, 532, 4031']) assert.ok(manor.includes(coordinates));
  const managers = text('gamedata/npc/family/familyman.create');
  for (const [floor, pos] of [[1006,'18,24'],[2006,'29,16']]) assert.match(managers, new RegExp(`floorid=${floor}\\s+borncenter=${pos},1,1`));
  const bankers = text('gamedata/npc/family/bankman.create');
  for (const [floor, pos] of [[1006,'18,30'],[2006,'29,20'],[3006,'27,20'],[4006,'16,30']]) assert.match(bankers, new RegExp(`floorid=${floor}\\s+borncenter=${pos},1,1`));
});
