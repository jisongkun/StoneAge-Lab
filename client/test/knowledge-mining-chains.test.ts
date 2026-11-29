import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { archiveGuide } from '../src/quest-guides.ts';
import { trialScripts } from '../src/quest-trial-catalog.ts';

const root = new URL('../../', import.meta.url);
const bytes = (path: string) => readFileSync(new URL(path, root));
const native = (path: string) => new TextDecoder('gb18030', { fatal: true }).decode(bytes(path));
function rows(path: string) {
  const lines = bytes(path).toString('utf8').trimEnd().split(/\r?\n/), keys = lines.shift()!.split('\t');
  return lines.map(line => Object.fromEntries(line.split('\t').map((value, i) => [keys[i], value])));
}

test('mining guides distinguish Kolk appraisal, Dana contest and hero-island materials', () => {
  const guides = rows('client/knowledge/input/guides.tsv'), sources = rows('client/knowledge/input/sources.tsv');
  for (const [id, terms] of [
    ['quest-mission-v182-010', ['412,337', '2477', '10603', '45,23', '2471', '10605', '42,36', '2474', '五', '历史', '尚未端到端验证']],
    ['quest-mission-v182-026', ['30 级', '31805', '19,21', '33,23', '2536', '2534', '2535', '2533', '2527', '1000', '尚未端到端验证']],
    ['quest-mission-v20-002', ['采矿任务', '2474', '暴龙之路', '黑乌力→找泰坦文件', '本服尚未实测']],
  ] as const) {
    const guide = guides.filter(row => row.id === id); assert.equal(guide.length, 1, id);
    const body = Object.values(guide[0]).join(' ');
    for (const term of terms) assert.ok(body.includes(term), `${id}: ${term}`);
  }
  for (const [path, ids] of [
    ['gamedata/npc/sainasu/event/nevent03.create', ['quest-mission-v182-010']],
    ['gamedata/npc/sainasu/event/nevent03_3', ['quest-mission-v182-010', 'quest-mission-v20-002']],
    ['gamedata/npc/giiru/event/giruev2_1', ['quest-mission-v182-026']],
    ['gamedata/npc/giiru/event/giruev2_2', ['quest-mission-v182-026']],
    ['gamedata/npc/genout/wpm_31805_22_4', ['quest-mission-v182-026']],
    ['client/knowledge/input/stw-v182-classic-notes.md', ['quest-mission-v182-010', 'quest-mission-v182-026']],
    ['client/src/quest-trial-catalog.ts', ['quest-mission-v20-002']],
  ] as const) for (const id of ids) assert.ok(sources.some(s => s.url === `repo:/${path}` && s.entryIds.split(',').includes(id)), `${id}: ${path}`);
  assert.match(native('gamedata/npc/genout/nevent_03.create'), /floorid=100[\s\S]*?borncorner=412,337,412,337[\s\S]*?ss_100_412_337/);
  assert.match(native('gamedata/npc/genout/ss_100_412_337'), /ItemList:2475-2477/);
  assert.match(native('gamedata/npc/sainasu/event/nevent03.create'), /floorid=10603[\s\S]*?borncorner=45,23,45,23[\s\S]*?nevent03_4/);
  assert.match(native('gamedata/npc/sainasu/event/nevent03_4'), /EVENT:LV>0&ITEM!=2471[\s\S]*?GetItem:2471\*1/);
  assert.match(native('gamedata/npc/sainasu/event/nevent03_3'), /EVENT:ITEM=2471\*7,ITEM=2471\*6,ITEM=2471\*5[\s\S]*?DelItem:2471\*5[\s\S]*?GetItem:2474\*1/);
  assert.match(native('gamedata/npc/giiru/event/giruev2_1'), /EVENT:LV>29&ENDEV!=27/);
  assert.match(native('gamedata/npc/giiru/event/giruev2_2'), /EVENT:NOWEV=27&ITEM=2534[\s\S]*?GetItem:2535[\s\S]*?DelItem:2534\*1,2536/);
  assert.match(native('gamedata/npc/genout/wpm_31805_22_4'), /FREE:ITEM=2527\s+DelItem:2527\*1/);
  const heroRoute = trialScripts.find(trial => trial.title === '黑乌力→找泰坦文件');
  assert.ok(heroRoute);
  assert.equal(archiveGuide(heroRoute), 'quest-mission-v20-002');
});
