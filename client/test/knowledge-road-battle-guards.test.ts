import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));
function rows(path: string) {
  const lines = read(path).toString('utf8').trimEnd().split(/\r?\n/);
  const keys = lines.shift()!.split('\t');
  return lines.map(line => Object.fromEntries(line.split('\t').map((value, i) => [keys[i], value])));
}
const decoded = (path: string) => new TextDecoder('gb18030', {fatal: true}).decode(read(path));

test('road guard guides retain native positions, battle prompts, outcomes and test boundaries', () => {
  const guides = rows('client/knowledge/input/guides.tsv');
  const sources = rows('client/knowledge/input/sources.tsv');
  const cases = [
    {id: 'guide-road-guard-ganzo', name: '坏心眼的愿藏', floor: '100', npc: '472,297', start: '472,298', end: '472,291', prompt: '如果能赢过我的话就让你通过', config: '100/sb_ganzo'},
    {id: 'guide-road-guard-kinzo', name: '想成为山贼的近藏', floor: '200', npc: '479,507', start: '479,508', end: '479,502', prompt: '如果想通过就先打倒我', config: '200/sb_kinzo'},
  ];
  for (const c of cases) {
    const matches = guides.filter(row => row.id === c.id);
    assert.equal(matches.length, 1, c.id);
    const text = Object.values(matches[0]).join(' ');
    for (const term of [c.name, c.floor, c.npc, c.start, c.end, c.prompt, '逃跑', '60', '世界层', '140', '浏览器', '完整路线']) {
      assert.ok(text.includes(term), `${c.id}: ${term}`);
    }
    for (const suffix of [`gamedata/npc/${c.config}.create`, `gamedata/npc/${c.config}.arg`, 'gamedata/battle/enemy1.txt', 'gamedata/battle/enemybase1.txt', 'server/internal/world/npcenemy.go']) {
      assert.ok(sources.some(row => row.url === `repo:/${suffix}` && row.entryIds.split(',').includes(c.id)), `${c.id}: ${suffix}`);
    }
    const create = decoded(`gamedata/npc/${c.config}.create`);
    const arg = decoded(`gamedata/npc/${c.config}.arg`);
    assert.ok(create.includes(`name=${c.name}`));
    assert.ok(create.includes(`floorid=${c.floor}`));
    assert.ok(create.includes(`borncenter=${c.npc},1,1`));
    assert.ok(arg.includes(`askbattlemsg1:${c.prompt}`));
    assert.match(arg, /(?:^|\n)dieact:0\r?\n/);
    assert.match(arg, /(?:^|\n)time=60\r?\n/);
  }
});

test('guard battle enemy names and sprites come from distinct native enemy and template rows', () => {
  const enemies = decoded('gamedata/battle/enemy1.txt').split(/\r?\n/).map(line => line.split(','));
  const templates = decoded('gamedata/battle/enemybase1.txt').split(/\r?\n/).map(line => line.split(','));
  for (const [id, name, template, sprite] of [[253,'坏心眼的愿藏',500,100401], [254,'呼拔雄',501,100280], [440,'山贼志愿的近藏',507,100407], [441,'小卡',508,100323]] as const) {
    const enemy = enemies.find(row => Number(row[3]) === id);
    assert.ok(enemy, String(id));
    assert.equal(enemy[0], name);
    assert.equal(Number(enemy[4]), template);
    const base = templates.find(row => Number(row[6]) === template);
    assert.ok(base, String(template));
    assert.equal(Number(base[36]), sprite);
  }
});
