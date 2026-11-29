#!/usr/bin/env node
// Convert complete candidates from offline quest-batch reports, without shipping archive text.
// node client/tools/generate-quest-trials.cjs --stw-report REPORT --assa-report REPORT --warps WARP_EXPORT [--check]
const {createHash} = require('node:crypto');
const {readFileSync, writeFileSync} = require('node:fs');
const {posix} = require('node:path');
const assert = require('node:assert/strict');
const {planStwProbes} = require('./stw-native-cases.cjs');

// Only literal author/site promotions, checked individually; instructions and
// destination notices remain executable. A no-op keeps compiled jump targets intact.
const publicity = new Set([
  '欢迎使用广四人王制作的Assa外挂脚本',
  '此脚本是由〖脚指头〗为你制作',
  '如果有问题请登陆MX论坛脚本区',
  '感谢使用飞天御剑流制作的脚本',
  '欢迎使用飞天御剑流制作的脚本',
  '欢迎使用广4丫丫为你制作的脚本',
  '感谢使用广4丫丫为你制作的脚本',
  '更多欢乐更多选择尽在万宇在线',
]);
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const digest = value => createHash('sha256').update(value).digest('hex');
const entranceSetup = new Set(['label','delay','stwClearChat','stwMapWait','stwAutoEscape','assaQuickBattle']);
const nearposPrefix = new Set(['label','delay','say','assaPrint','stwNotice','stwAutoEscape','assaQuickBattle']);
const passiveAtShop = new Set(['label','delay','assaPrint','stwClearChat']);
const purchaseContinuation = new Set(['assaBuy','walk','end']);
function indexWarps(warps) {
  if (!Array.isArray(warps)) throw Error('Invalid native warp export.');
  const byPoint = new Map(), byOrigin = new Map();
  for (const w of warps) {
    if (!w || !['Floor','X','Y','ToFloor','ToX','ToY'].every(k => Number.isSafeInteger(w[k]) && w[k] >= 0) || typeof w.Free !== 'string') throw Error('Invalid native warp row.');
    const point = `${w.X},${w.Y}`, origin = `${w.Floor},${point}`;
    if (!byPoint.has(point)) byPoint.set(point,[]);
    if (!byOrigin.has(origin)) byOrigin.set(origin,[]);
    byPoint.get(point).push(w); byOrigin.get(origin).push(w);
  }
  return {byPoint,byOrigin};
}
function inferredFirstFloor(steps, index, warps) {
  const wait = steps.findIndex((step,i) => i > index && step.kind === 'waitmap');
  if (wait <= index+1) return null;
  const delayedExit = steps[wait-1].kind === 'delay';
  const warpIndex = wait - (delayedExit ? 2 : 1);
  if (warpIndex <= index || steps[warpIndex].kind !== 'walk' ||
      steps.slice(index+1,wait).some(step => !['walk','delay','assaPrint','label'].includes(step.kind))) return null;
  // A delay after the exit belongs to the original retry sequence. Only infer
  // checkpoints from an uninterrupted walk to that exit, and retain the retry.
  if (delayedExit && (steps.slice(index+1,warpIndex).some(step => step.kind !== 'walk') ||
      steps[wait].relative !== true || !Number.isInteger(steps[wait].onTimeout) ||
      steps[wait].onTimeout <= index || steps[wait].onTimeout > warpIndex)) return null;
  const last = steps[warpIndex], map = steps[wait].floor;
  if (![last.x,last.y,map].every(Number.isSafeInteger) || map < 1 || map > 65535) return null;
  const rows = warps.byPoint.get(`${last.x},${last.y}`) || [];
  const matchingOrigins = [...new Set(rows.filter(w => w.ToFloor === map).map(w => `${w.Floor},${w.X},${w.Y}`))];
  if (matchingOrigins.length !== 1) return null;
  const matching = warps.byOrigin.get(matchingOrigins[0]);
  if (matching.some(w => w.Free !== '') || new Set(matching.map(w => `${w.ToFloor},${w.ToX},${w.ToY}`)).size !== 1) return null;
  const floor = matching[0].Floor;
  if (floor < 1 || floor > 65535 || steps.slice(wait).some(step => step.kind === 'waitmap' && step.floor === floor) ||
      steps.slice(index+1,warpIndex).some(step => step.kind === 'walk' && warps.byOrigin.has(`${floor},${step.x},${step.y}`))) return null;
  return {floor,warpIndex,delayedExit};
}
function safeNearposPrefix(steps, index) {
  if (steps.slice(0,index).every(step => nearposPrefix.has(step.kind))) return true;
  // An inventory prerequisite may display a warning and stop, or jump over
  // that warning into the normal setup. It must execute before nearpos.
  const [notice,pause,guard,warning,stop] = steps;
  return notice?.kind === 'stwNotice' && pause?.kind === 'pause' &&
    guard?.kind === 'ifitem' && guard.relative === true && guard.target === 5 &&
    warning?.kind === 'say' && stop?.kind === 'end' &&
    steps.slice(5,index).every(step => nearposPrefix.has(step.kind));
}
// This is the one return item/map pairing evidenced by the Dana archive route.
// Other items and destinations must not acquire a shortcut by resemblance.
function dualNearpos(steps, index, warps) {
  const second = steps.findIndex((step,i) => i > index && step.kind === 'assaNearPos');
  if (second < 0 || steps.slice(0,index).some(step => !nearposPrefix.has(step.kind))) return null;
  const between = steps.slice(index+1,second);
  if (between.at(-1)?.kind !== 'assaUseItem' || between.at(-1).text !== '达那村' ||
      between.slice(0,-1).some(step => !['label','delay','assaPrint'].includes(step.kind))) return null;
  const wait = steps[second+1], delay = steps[second+2], firstWalk = second+3;
  if (wait?.kind !== 'waitmap' || wait.floor !== 5106 ||
      (wait.onTimeout !== undefined && wait.onTimeout !== second) ||
      delay?.kind !== 'delay' || steps[firstWalk]?.kind !== 'walk' ||
      steps.slice(second+1).some((step,i) => step.kind === 'assaNearPos' ||
        (Number.isInteger(step.target) && step.target <= second) ||
        (Number.isInteger(step.onTimeout) && step.onTimeout <= second && !(i === 0 && step.onTimeout === second)))) return null;

  const checkpoints = [], seen = new Set([wait.floor]);
  let floor = wait.floor, section = firstWalk;
  for (let i=firstWalk; i<steps.length; i++) {
    const step = steps[i];
    if (step.kind !== 'walk' || ![step.x,step.y].every(n => Number.isInteger(n) && n >= 0 && n <= 1499)) break;
    const rows = warps.byOrigin.get(`${floor},${step.x},${step.y}`) || [];
    const next = steps[i+1];
    if (rows.length || next?.kind === 'waitmap') {
      if (!rows.length || next?.kind !== 'waitmap' || !Number.isSafeInteger(next.floor) || next.floor < 1 || next.floor > 65535 ||
          seen.has(next.floor) || rows.some(w => w.Free !== '' || w.ToFloor !== next.floor) ||
          new Set(rows.map(w => `${w.ToFloor},${w.ToX},${w.ToY}`)).size !== 1 ||
          (next.onTimeout !== undefined && (!Number.isInteger(next.onTimeout) || next.onTimeout < section || next.onTimeout > i))) break;
      floor = next.floor; seen.add(floor); section = i+2; i++;
    } else checkpoints.push({floor,x:step.x,y:step.y,index:i});
  }
  // A later revisit of the same floor is not a reliable position anchor.
  const counts = new Map();
  for (const step of steps.slice(second+1)) if (step.kind === 'waitmap') counts.set(step.floor,(counts.get(step.floor) || 0)+1);
  const unique = checkpoints.filter(point => counts.get(point.floor) === 1);
  return unique.length ? {index,afterFeather:{index:second,firstWalk,floor:wait.floor},checkpoints:unique} : null;
}
function nearposCheckpoints(steps, warps) {
  const index = steps.findIndex(step => step.kind === 'assaNearPos');
  if (index < 0) return undefined;
  if (steps.slice(index+1).some(step => step.kind === 'assaNearPos')) return dualNearpos(steps,index,warps);
  if (!safeNearposPrefix(steps,index) ||
      steps.slice(index+1).some(step => step.kind === 'assaNearPos' ||
        (Number.isInteger(step.target) && step.target <= index) ||
        (Number.isInteger(step.onTimeout) && step.onTimeout <= index))) return null;
  const first = inferredFirstFloor(steps,index,warps);
  // Guarded prefixes are only admitted for the verified delayed-exit pattern.
  if (steps.slice(0,index).some(step => !nearposPrefix.has(step.kind)) && !first?.delayedExit) return null;
  // Preserve the opening delay before resolving nearpos; only resume on the
  // first floor when its unique, unconditional exit proves that floor.
  if (steps[index+1]?.kind === 'delay') {
    if (!first || steps[index+2]?.kind !== 'walk' || first.warpIndex <= index+2 ||
        steps.slice(index+2,first.warpIndex).some(step => step.kind !== 'walk' ||
          ![step.x,step.y].every(n => Number.isInteger(n) && n >= 0 && n <= 1499)) ||
        steps.slice(index+1).some(step =>
          (Number.isInteger(step.target) && step.target <= index+1) ||
          (Number.isInteger(step.onTimeout) && step.onTimeout <= index+1))) return null;
    return {index,afterDelay:true,checkpoints:steps.slice(index+2,first.warpIndex)
      .map((step,i) => ({floor:first.floor,x:step.x,y:step.y,index:index+2+i}))};
  }
  const checkpoints = [], firstCheckpoints = []; let floor = first?.floor ?? null;
  for (let i=index+1; i<steps.length; i++) {
    const step=steps[i];
    if (step.kind === 'waitmap') {
      if (!Number.isSafeInteger(step.floor) || step.floor < 1 || step.floor > 65535) break;
      floor=step.floor;
    } else if (step.kind === 'walk') {
      if (![step.x,step.y].every(n => Number.isInteger(n) && n >= 0 && n <= 1499)) break;
      if (floor !== null && i !== first?.warpIndex) (first && i < first.warpIndex ? firstCheckpoints : checkpoints).push({floor,x:step.x,y:step.y,index:i});
    } else break;
  }
  checkpoints.push(...firstCheckpoints);
  return checkpoints.length ? {index,checkpoints} : null;
}
// Object member order is not part of a compiled step's behavior.
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key,canonical(value[key])])) : value;

function buildCatalog(reports, warps = []) {
  const warpIndex = indexWarps(warps);
  const files = [];
  for (const entry of reports) {
    const report = entry.report || entry, group = entry.group;
    if (report.version !== undefined && report.version !== 1 || !Array.isArray(report.files)) throw Error('Invalid batch report.');
    files.push(...report.files.filter(f => f.status === 'candidate' && (!group || f.group === group)));
  }
  files.sort((a,b) => compare(a.group,b.group) || compare(a.path,b.path));
  const unique = new Map(), identities = new Map();
  for (const file of files) {
    if (!['stw','assa'].includes(file.group) || typeof file.path !== 'string' || !file.path || !/^[0-9a-f]{64}$/.test(file.sha256)) throw Error('Missing archive identity.');
    const {steps,lines} = file.candidate || {};
    if (!Array.isArray(steps) || !steps.length || !Array.isArray(lines) || steps.length !== lines.length ||
        lines.some((line,i) => !Number.isSafeInteger(line) || line < 1 || i > 0 && line < lines[i-1]) ||
        steps.some(step => !step || typeof step.kind !== 'string')) throw Error(`Invalid candidate program: ${file.path}`);
    if (file.group === 'assa') {
      // The purchase leaves the original shop open. Mixing at that window
      // would stop after the script has already spent the player's money.
      const actions = steps.filter(step => !passiveAtShop.has(step.kind));
      if (actions.some(step=>step.kind==='assaMix') && actions.some((step,index) =>
        step.kind === 'assaBuy' && !purchaseContinuation.has(actions[index+1]?.kind ?? 'end'))) continue;
    }
    const nearpos = nearposCheckpoints(steps,warpIndex);
    if (nearpos === null || (nearpos && file.group !== 'assa')) continue;
    const key = JSON.stringify([file.group,canonical(steps)]);
    const pathKey = JSON.stringify([file.group,file.path]);
    if (identities.has(pathKey) && identities.get(pathKey) !== JSON.stringify([file.sha256,key])) throw Error(`Conflicting archive identity: ${file.path}`);
    identities.set(pathKey,JSON.stringify([file.sha256,key]));
    if (unique.has(key)) { const item = unique.get(key); if (!item.sourcePaths.includes(file.path)) item.sourcePaths.push(file.path); continue; }
    let start = null;
    if (file.group === 'stw') {
      const first = steps[0];
      if (first.kind === 'stwStart') {
        const {floor,x,y} = first;
        if (!Number.isSafeInteger(floor) || floor < 1 || floor > 65535 ||
            ![x,y].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 1499)) throw Error(`Invalid STW starting point: ${file.path}`);
        start = {floor,x,y};
      } else {
        start = planStwProbes({files:[file]})[0].start || null;
        const firstWalk = steps.findIndex(step => step.kind === 'walk');
        if (start && steps.slice(0,firstWalk).some(step => step.kind === 'pause' || step.kind === 'stwNotice')) start = null;
      }
    }
    const firstAction = steps.findIndex(step => !entranceSetup.has(step.kind));
    const firstMap = steps[firstAction];
    const floor = (firstMap?.kind === 'waitmap' || firstMap?.kind === 'stwStart') &&
      Number.isSafeInteger(firstMap.floor) && firstMap.floor >= 1 && firstMap.floor <= 65535 ? firstMap.floor : null;
    if (!start && floor !== null) {
      const firstStep = steps.slice(firstAction+1).find(step => !entranceSetup.has(step.kind));
      if (firstStep?.kind === 'walk' && [firstStep.x,firstStep.y].every(n => Number.isInteger(n) && n >= 0 && n <= 1499)) {
        start = {floor,x:firstStep.x,y:firstStep.y};
      }
    }
    const cleaned = steps.map((step,i) => step.kind === 'say' && publicity.has(step.text) ? {kind:'label',name:`trial_publicity_${i}`} : step);
    unique.set(key,{id:`trial-${digest(key).slice(0,24)}`,title:posix.basename(file.path).replace(/\.[^.]+$/, ''),sourcePaths:[file.path],group:file.group,start:nearpos ? null : start,floor:nearpos ? null : floor,...(nearpos ? {nearpos} : {}),steps:cleaned,lines});
  }
  const entries = [...unique.values()];
  if (new Set(entries.map(x => x.id)).size !== entries.length) throw Error('Trial digest collision.');
  return entries;
}

function render(catalog) {
  const ts = '// Generated by client/tools/generate-quest-trials.cjs; do not edit.\nimport type { QuestTrial } from "./quest-trial.ts";\n\nexport const trialScripts: readonly QuestTrial[] = ' + JSON.stringify(catalog,null,2) + ';\n';
  let go = '// Code generated by client/tools/generate-quest-trials.cjs; DO NOT EDIT.\npackage world\n\nimport "sa/server/internal/data"\n\nvar generatedTrialGoals = map[string]data.RoutePoint{\n';
  for (const item of catalog) if (item.start) go += `\t${JSON.stringify(item.id)}: {Floor: ${item.start.floor}, X: ${item.start.x}, Y: ${item.start.y}},\n`;
  go += '}\n\nvar generatedTrialCheckpoints = map[string][]data.RoutePoint{\n';
  for (const item of catalog) if (item.nearpos) go += `\t${JSON.stringify(item.id)}: {${item.nearpos.checkpoints.map(p => `{Floor: ${p.floor}, X: ${p.x}, Y: ${p.y}}`).join(', ')}},\n`;
  return {ts,go:go+'}\n'};
}
function main(args) {
  let check=false; const paths={};
  while (args.length) {
    const arg=args.shift();
    if (arg === '--check' && !check) { check=true; continue; }
    if (!['--stw-report','--assa-report','--warps'].includes(arg) || paths[arg] || !args[0] || args[0].startsWith('--')) throw Error('Usage: generate-quest-trials.cjs --stw-report REPORT --assa-report REPORT --warps WARP_EXPORT [--check]');
    paths[arg]=args.shift();
  }
  if (!paths['--stw-report'] || !paths['--assa-report'] || !paths['--warps']) throw Error('Both reports and the native warp export are required.');
  const reports=['stw','assa'].map(group => ({group,report:JSON.parse(readFileSync(paths[`--${group}-report`],'utf8'))}));
  for (const {group,report} of reports) if (!report.files?.some(f => f.group === group && f.status === 'candidate')) throw Error(`No ${group} candidates.`);
  const catalog=buildCatalog(reports,JSON.parse(readFileSync(paths['--warps'],'utf8'))), output=render(catalog);
  for (const [path,content] of [['client/src/quest-trial-catalog.ts',output.ts],['server/internal/world/route_generated_trials.go',output.go]]) {
    if (check) assert.equal(readFileSync(path,'utf8'),content,`${path} is stale`);
    else writeFileSync(path,content);
  }
  console.log(`Generated ${catalog.length} trials (${catalog.reduce((n,x)=>n+x.sourcePaths.length,0)} sources), ${catalog.filter(x=>x.start).length} with start points.`);
}
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { console.error(error); process.exitCode=1; } }
module.exports={buildCatalog,render};
