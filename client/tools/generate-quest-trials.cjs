#!/usr/bin/env node
// Convert complete candidates from offline quest-batch reports, without shipping archive text.
// node client/tools/generate-quest-trials.cjs --stw-report REPORT --assa-report REPORT [--check]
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
function nearposCheckpoints(steps) {
  const index = steps.findIndex(step => step.kind === 'assaNearPos');
  if (index < 0) return undefined;
  if (steps.slice(0,index).some(step => !nearposPrefix.has(step.kind)) ||
      steps.slice(index+1).some(step => step.kind === 'assaNearPos' ||
        (Number.isInteger(step.target) && step.target <= index) ||
        (Number.isInteger(step.onTimeout) && step.onTimeout <= index))) return null;
  const checkpoints = []; let floor = null;
  for (let i=index+1; i<steps.length; i++) {
    const step=steps[i];
    if (step.kind === 'waitmap') {
      if (!Number.isSafeInteger(step.floor) || step.floor < 1 || step.floor > 65535) break;
      floor=step.floor;
    } else if (step.kind === 'walk') {
      if (![step.x,step.y].every(n => Number.isInteger(n) && n >= 0 && n <= 1499)) break;
      if (floor !== null) checkpoints.push({floor,x:step.x,y:step.y,index:i});
    } else break;
  }
  return checkpoints.length ? {index,checkpoints} : null;
}
// Object member order is not part of a compiled step's behavior.
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key,canonical(value[key])])) : value;

function buildCatalog(reports) {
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
    const nearpos = nearposCheckpoints(steps);
    if (nearpos === null || (nearpos && file.group !== 'assa')) continue;
    const key = JSON.stringify([file.group,canonical(steps)]);
    const pathKey = JSON.stringify([file.group,file.path]);
    if (identities.has(pathKey) && identities.get(pathKey) !== JSON.stringify([file.sha256,key])) throw Error(`Conflicting archive identity: ${file.path}`);
    identities.set(pathKey,JSON.stringify([file.sha256,key]));
    if (unique.has(key)) { const item = unique.get(key); if (!item.sourcePaths.includes(file.path)) item.sourcePaths.push(file.path); continue; }
    let start = null;
    if (file.group === 'stw') start = planStwProbes({files:[file]})[0].start || null;
    const firstWalk = steps.findIndex(step => step.kind === 'walk');
    if (start && steps.slice(0,firstWalk).some(step => step.kind === 'pause' || step.kind === 'stwNotice')) start = null;
    const firstAction = steps.findIndex(step => !entranceSetup.has(step.kind));
    const firstMap = steps[firstAction];
    const floor = firstMap?.kind === 'waitmap' && Number.isSafeInteger(firstMap.floor) && firstMap.floor >= 1 && firstMap.floor <= 65535 ? firstMap.floor : null;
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
    if (!['--stw-report','--assa-report'].includes(arg) || paths[arg] || !args[0] || args[0].startsWith('--')) throw Error('Usage: generate-quest-trials.cjs --stw-report REPORT --assa-report REPORT [--check]');
    paths[arg]=args.shift();
  }
  if (!paths['--stw-report'] || !paths['--assa-report']) throw Error('Both reports are required.');
  const reports=['stw','assa'].map(group => ({group,report:JSON.parse(readFileSync(paths[`--${group}-report`],'utf8'))}));
  for (const {group,report} of reports) if (!report.files?.some(f => f.group === group && f.status === 'candidate')) throw Error(`No ${group} candidates.`);
  const catalog=buildCatalog(reports), output=render(catalog);
  for (const [path,content] of [['client/src/quest-trial-catalog.ts',output.ts],['server/internal/world/route_generated_trials.go',output.go]]) {
    if (check) assert.equal(readFileSync(path,'utf8'),content,`${path} is stale`);
    else writeFileSync(path,content);
  }
  console.log(`Generated ${catalog.length} trials (${catalog.reduce((n,x)=>n+x.sourcePaths.length,0)} sources), ${catalog.filter(x=>x.start).length} with start points.`);
}
if (require.main === module) { try { main(process.argv.slice(2)); } catch (error) { console.error(error); process.exitCode=1; } }
module.exports={buildCatalog,render};
