#!/usr/bin/env node
// Extract travel-only presets from the checked-in compiled archive ASTs.
// Run from the repository root: node client/tools/generate-stw-travel.cjs
const { readFileSync, writeFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const sources = JSON.parse(readFileSync('client/tools/stw-travel-sources.json', 'utf8'));
const warps = new Map();
for (const line of readFileSync('gamedata/map/mapwarp.txt', 'utf8').split(/\r?\n/)) {
  const m = /:(\d+),(\d+),(\d+):(\d+),(\d+),(\d+):/.exec(line);
  if (m) warps.set(m.slice(1,4).join(','), m.slice(4,7).map(Number));
}
const publicity = new Set(['此脚本是由〖脚指头〗为你制作','石器就是我的家，大家都要爱护她','目的地到了谢谢使用〖脚指头〗为你制作的脚本','如果有问题请登陆MX论坛脚本区','感谢使用上海网通１lzl制作的脚本，家族位置第30页297号','更多欢乐更多选择尽在万宇在线','请锁定史凯勒顿来打才容易出铜矿，记得哦！','外面空气真好，里面闷死了','又进洞了，为了练级没办法','都是135左右的，练吧兄弟','已经到达森林洞窟顶楼，慢慢欣赏这里的美景吧','脚本结束，已经有问题请登陆MX论坛脚本区','感谢使用飞天御剑流制作的脚本','已经到达火城庄园']);
for (const text of ['欢迎使用广4丫丫为你制作的脚本', '感谢使用广4丫丫为你制作的脚本']) publicity.add(text);
const routes = [];
for (const source of sources) {
  const steps = source.candidate.steps;
  assert.equal(steps.length, source.candidate.lines.length);
  assert.equal(steps[0].kind, 'waitmap');
  assert.equal(steps.at(-1).kind, 'end');
  const output = [], checkpoints = [];
  let floor, lastWalk, startIndex = -1, closed = false, autoEscape = false;
  for (const [index, step] of steps.entries()) {
    assert.ok(!closed, `steps after end: ${source.id}`);
    if (step.kind === 'waitmap') {
      if (floor === step.floor && steps[index - 1]?.kind === 'waitmap') continue;
      if (floor !== undefined) {
        assert.ok(lastWalk, `Missing movement before map transition in ${source.id}`);
        const landing = warps.get([floor,lastWalk.x,lastWalk.y].join(','));
        assert.equal(landing?.[0], step.floor, `${source.id} transition ${floor} → ${step.floor}`);
      }
      floor = step.floor; lastWalk = undefined; startIndex = output.length;
      output.push(`waitmap ${floor},${step.timeout / 1000}`);
    } else if (step.kind === 'walk') {
      assert.ok(floor && Number.isSafeInteger(step.x) && Number.isSafeInteger(step.y));
      lastWalk = step;
      if (startIndex >= 0 && !warps.has([floor,step.x,step.y].join(','))) {
        checkpoints.push({start:{floor,x:step.x,y:step.y}, mapIndex:startIndex, walkIndex:output.length, autoEscape});
        startIndex = -1;
      }
      output.push(`walkpos(${step.x},${step.y},${step.timeout})`);
    } else if (step.kind === 'delay') {
      output.push(`delay ${step.milliseconds}`);
    } else if (step.kind === 'stwAutoEscape') {
      assert.equal(typeof step.enabled, 'boolean', `invalid automatic escape state in ${source.id}`);
      autoEscape = step.enabled;
      output.push(`stwescape ${autoEscape ? 1 : 0}`);
    } else if (step.kind === 'pause') {
      assert.equal(steps[index-1]?.kind, 'say', `unreviewed pause in ${source.id}`);
      assert.equal(steps[index-1]?.text, '要换训兽戒指的停止否就继续', `unreviewed pause in ${source.id}`);
      output.push('pause');
    } else if (step.kind === 'say') {
      if (step.text === '要换训兽戒指的停止否就继续' && steps[index+1]?.kind === 'pause') continue;
      assert.ok(publicity.has(step.text), `unreviewed speech in ${source.id} line ${source.candidate.lines[index]}`);
    } else if (step.kind === 'assaTurn') {
      assert.ok(steps.slice(index+1).every(s => s.kind === 'say' || s.kind === 'end'), `nonterminal turn in ${source.id}`);
    } else if (step.kind === 'end') {
      closed = true;
    } else throw Error(`Non-travel ${step.kind} in ${source.id}`);
  }
  assert.ok(closed && lastWalk && startIndex === -1);
  const end = {floor,x:lastWalk.x,y:lastWalk.y};
  const candidates = checkpoints.map(({start,mapIndex,walkIndex,autoEscape}) => {
    // Restore the mode in effect before the checkpoint's first movement.
    const prefix = autoEscape ? [output[mapIndex], 'stwescape 1'] : [output[mapIndex]];
    return {start,script:[...prefix,...output.slice(walkIndex),'end'].join('\n')+'\n'};
  });
  if (!candidates.some(c => JSON.stringify(c.start) === JSON.stringify(end))) candidates.push({start:end,script:`waitmap ${floor},10\nwalkpos ${end.x},${end.y}\nend\n`});
  routes.push({id:source.id,reportId:source.reportId,path:source.path,sha256:source.sha256,end,candidates});
}
// Preserve source order; duplicate checkpoints are safe only when their entire
// remaining programs agree. A planner can then select one unambiguous tail.
function mergeRoutes(unmerged) {
  const groups = new Map();
  for (const route of unmerged) {
    const variants = groups.get(route.id) ?? [];
    variants.push(route); groups.set(route.id, variants);
  }
  return [...groups.values()].map(variants => {
    if (variants.length === 1) return variants[0];
    const first = variants[0], candidates = [], seen = new Map();
    for (const variant of variants) {
      assert.deepEqual(variant.end, first.end, `Different destinations for ${first.id}`);
      for (const candidate of variant.candidates) {
        const key = JSON.stringify(candidate.start), existing = seen.get(key);
        if (existing) {
          assert.equal(candidate.script, existing.script, `Conflicting route tails for ${first.id} at ${key}`);
          existing.sourceReportIds.push(variant.reportId);
        } else {
          const entry = {...candidate, sourceReportIds:[variant.reportId]};
          seen.set(key,entry); candidates.push(entry);
        }
      }
    }
    const endpoint = candidates.findIndex(candidate => JSON.stringify(candidate.start) === JSON.stringify(first.end));
    assert.ok(endpoint >= 0, `Missing endpoint for ${first.id}`);
    candidates.push(...candidates.splice(endpoint,1));
    return {id:first.id, sources:variants.map(({reportId,path,sha256}) => ({reportId,path,sha256})), end:first.end, candidates};
  });
}
const mergedRoutes = mergeRoutes(routes);
const header = '// Generated by client/tools/generate-stw-travel.cjs; do not edit.\n';
const ts = header + 'export const generatedTravelRoutes = ' + JSON.stringify(Object.fromEntries(mergedRoutes.map(route => [route.id, route])),null,2) + ' as const;\n';
let go = '// Code generated by client/tools/generate-stw-travel.cjs; DO NOT EDIT.\npackage world\n\nimport "sa/server/internal/data"\n\nvar generatedTravelGoals = map[string][]data.RoutePoint{\n';
const keyWidth = Math.max(...mergedRoutes.map(route => JSON.stringify(route.id).length + 1)) + 1;
for (const route of mergedRoutes) go += `\t${(JSON.stringify(route.id) + ':').padEnd(keyWidth)}{${route.candidates.map(({start:p}) => `{Floor: ${p.floor}, X: ${p.x}, Y: ${p.y}}`).join(', ')}},\n`;
go += '}\n';
if (require.main === module) for (const [path, contents] of [['client/src/quest-generated-travel.ts',ts], ['server/internal/world/route_generated_travel.go',go]]) {
  if (process.argv.includes('--check')) assert.equal(readFileSync(path,'utf8'), contents, `${path} is stale`);
  else writeFileSync(path,contents);
}

module.exports = {mergeRoutes};
