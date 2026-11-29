const test = require('node:test');
const assert = require('node:assert/strict');
const { parseArgs, runJobs, narrowEncounterRows } = require('./quest-e2e.cjs');

test('gathering overlay narrows the region without changing its native group weight', () => {
  const native = '844,60340,1,1,50,50,1,5,5,1,999,1000,1001,1002,997,,,,,,10,10,10,10,5,,,,,,,,';
  const [row] = narrowEncounterRows([native], [{prefix:'844,60340,', rectangle:['44','27','45','27'], group:'997'}]);
  const fields = row.split(',');
  assert.deepEqual(fields.slice(0,10), ['844','60340','44','27','45','27','1','5','5','1']);
  assert.deepEqual(fields.slice(10,20).filter(Boolean), ['997']);
  assert.deepEqual(fields.slice(20,30).filter(Boolean), ['5']);
  assert.throws(() => narrowEncounterRows([native], [{prefix:'844,60340,', rectangle:['44','27','45','27'], group:'998'}]));
});

test('STW archive candidates are an explicit batch and require a local scan report', () => {
  assert.ok(!parseArgs([]).cases.includes('stw-candidates'));
  assert.throws(() => parseArgs(['--cases', 'stw-candidates']), /--stw-report/);
  assert.deepEqual(parseArgs(['--cases','stw-candidates,scenic','--stw-report','local.json']).cases, ['stw-candidates','scenic']);
});

test('STW probe derives only a finite native movement path and preserves its archive identity', () => {
  const { planStwProbes } = require('./stw-native-cases.cjs');
  const program = {
    lines:[1,2,3,4,5,6,7,8],
    steps:[{kind:'waitmap',floor:3000,timeout:180000},{kind:'walk',x:1,y:2,timeout:180000},
      {kind:'walk',x:3,y:4,timeout:180000},{kind:'waitmap',floor:200,timeout:180000},
      {kind:'goto',target:6},{kind:'walk',x:9,y:9,timeout:180000},
      {kind:'walk',x:5,y:6,timeout:180000},{kind:'end'}],
  };
  const candidate = (path, steps = program.steps) => ({
    group:'stw',status:'candidate',path,sha256:'a'.repeat(64),candidate:{...program,steps},
  });
  const probes = planStwProbes({files:[
    candidate('root/routing.sec'),
    candidate('root/loop.sec', program.steps.map((step,i) => i===4 ? {kind:'goto',target:2} : step)),
    candidate('root/items.sec', program.steps.map((step,i) => i===4 ? {kind:'assaMoveItem',from:9,to:10} : step)),
    candidate('root/landing.sec', program.steps.map((step,i) => i===4 ? {kind:'end'} : step)),
  ]});
  const [route,loop,items,landing] = probes;
  assert.equal(route.path,'root/routing.sec');
  assert.equal(route.sha256,'a'.repeat(64));
  assert.deepEqual(route.start,{floor:3000,x:1,y:2});
  assert.deepEqual(route.end,{floor:200,x:5,y:6});
  assert.deepEqual(route.floorSequence,[3000,200]);
  assert.deepEqual(route.visitedLines,[1,2,3,4,5,7,8]);
  assert.match(loop.reason,/loop/i);
  assert.match(items.reason,/assaMoveItem/);
  assert.deepEqual(landing.end,{floor:200});
});

test('STW probes can execute more than 128 compiled steps in a single bounded route', () => {
  const {planStwProbes} = require('./stw-native-cases.cjs');
  const steps = [
    {kind:'waitmap',floor:1000,timeout:180000},
    ...Array.from({length:140}, (_, index) => ({kind:'walk',x:25 + index,y:30,timeout:180000})),
    {kind:'end'},
  ];
  const file = {group:'stw', status:'candidate', path:'long.sec', sha256:'a'.repeat(64),
    candidate:{steps, lines:steps.map((_, index) => index + 1)}};
  const [probe] = planStwProbes({files:[file]});
  assert.equal(probe.reason,undefined);
  assert.equal(probe.visitedLines.length,142);
  assert.deepEqual(probe.end,{floor:1000,x:164,y:30});
});

test('a pause can resume a route, with no automatic substitution for a manual map change', () => {
  const {planStwProbes} = require('./stw-native-cases.cjs');
  const start = {kind:'waitmap',floor:1000,timeout:180000};
  const walk = {kind:'walk',x:25,y:30,timeout:180000};
  function candidate(afterPause) {
    const steps = [start,walk,{kind:'pause'},afterPause,{kind:'end'}];
    return {group:'stw',status:'candidate',path:'pause.sec',sha256:'a'.repeat(64),
      candidate:{steps,lines:[1,2,3,4,5]}};
  }
  const [route, manual] = planStwProbes({files:[
    candidate({ ...walk, x:26 }),
    candidate({ ...start, floor:2000 }),
  ]});
  assert.equal(route.pauses,1);
  assert.match(manual.reason,/manual map change/);
});

test('invalid concurrency and unknown or duplicate cases are rejected before launching anything', () => {
  assert.throws(() => parseArgs(['--parallel','0']), /parallel/);
  assert.throws(() => parseArgs(['--cases','herb,missing']), /case/);
  assert.throws(() => parseArgs(['--cases','herb,herb']), /case/);
});

test('default browser batch includes every currently runnable preset', () => {
  const { cases } = parseArgs([]);
  for (const id of ['friendship', 'adult', 'herb', 'axe', 'letter', 'battle', 'scenic', 'hotel-katan', 'samgir-manor', 'samgir-marinas', 'kakara-manor', 'cucumber-juice', 'geya', 'lumber', 'fishing', 'five-brothers', 'dream-cave', 'fire-festival', 'fire-warrior', 'salt-mine', 'john', 'marju', 'dragon-cave']) assert.ok(cases.includes(id), id);
  assert.deepEqual(parseArgs(['--cases', 'friendship,adult']).cases, ['friendship', 'adult']);
});

test('original shop command can be selected for isolated browser verification', () => {
  assert.deepEqual(parseArgs(['--cases', 'shop-say']).cases, ['shop-say']);
  assert.ok(!parseArgs([]).cases.includes('shop-say'));
});

test('STW auto escape browser fixture is opt-in', () => {
  assert.deepEqual(parseArgs(['--cases', 'stw-auto-escape,stw-auto-escape-stop']).cases, ['stw-auto-escape','stw-auto-escape-stop']);
  assert.ok(!parseArgs([]).cases.includes('stw-auto-escape'));
  assert.ok(!parseArgs([]).cases.includes('stw-auto-escape-stop'));
});

test('material trial can be selected alongside the existing manor trial', () => {
  assert.deepEqual(parseArgs(['--cases','trial-marinas-manor,trial-pearl']).cases, ['trial-marinas-manor','trial-pearl']);
  assert.ok(!parseArgs([]).cases.includes('trial-pearl'));
});

test('the stacking trial can be selected explicitly', () => {
  assert.deepEqual(parseArgs(['--cases','trial-stacking']).cases,['trial-stacking']);
  assert.ok(!parseArgs([]).cases.includes('trial-stacking'));
});

test('legacy NPC confirmation is opt-in as an isolated command fixture', () => {
  assert.deepEqual(parseArgs(['--cases', 'npc-assa']).cases, ['npc-assa']);
  assert.ok(!parseArgs([]).cases.includes('npc-assa'));
  assert.deepEqual(parseArgs(['--cases', 'npc-pages-assa,npc-board-assa,npc-yam-assa']).cases, ['npc-pages-assa','npc-board-assa','npc-yam-assa']);
  assert.ok(!parseArgs([]).cases.includes('npc-pages-assa'));
});

test('legacy shop purchases are opt-in as an isolated command fixture', () => {
  assert.deepEqual(parseArgs(['--cases', 'shop-buy']).cases, ['shop-buy']);
  assert.ok(!parseArgs([]).cases.includes('shop-buy'));
});

test('batch limits concurrency, preserves case order and reports every failure', async () => {
  let active = 0, max = 0;
  const out = await runJobs(['a','b','c'], 2, async name => {
    max = Math.max(max, ++active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--;
    if (name === 'b') throw Error('broken case');
    return { id: name, status: 'passed' };
  });
  assert.equal(max, 2);
  assert.deepEqual(out.map(x => x.id), ['a','b','c']);
  assert.equal(out[1].status, 'failed');
  assert.match(out[1].error, /broken case/);
});

test('battle overlay contains real map directories and leaves the original encounter file unchanged', () => {
  const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
  const { battleOverlay } = require('./quest-e2e.cjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quest-overlay-test-'));
  const data = path.join(root, 'source'), run = path.join(root, 'case');
  fs.mkdirSync(path.join(data, 'map', 'nested'), {recursive:true});
  fs.mkdirSync(path.join(data, 'battle'), {recursive:true});
  fs.writeFileSync(path.join(data, 'map', 'nested', 'mapfile'), 'map');
  fs.writeFileSync(path.join(data, 'battle', 'encount.txt'), 'original');
  const overlay = battleOverlay(data, run);
  assert.equal(fs.lstatSync(path.join(overlay, 'map')).isDirectory(), true);
  assert.equal(fs.readFileSync(path.join(overlay, 'map', 'nested', 'mapfile'), 'utf8'), 'map');
  assert.equal(fs.readFileSync(path.join(data, 'battle', 'encount.txt'), 'utf8'), 'original');
  assert.match(fs.readFileSync(path.join(overlay, 'battle', 'encount.txt'), 'utf8'), /^2001,/);
  fs.rmSync(root, {recursive:true});
});

test('missing report directory fails without writing a report into the working directory', () => {
  const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), {spawnSync} = require('node:child_process');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'quest-no-output-'));
  const result = spawnSync(process.execPath, [path.join(__dirname,'quest-e2e.cjs'), '--cases','herb'], {cwd:temp,encoding:'utf8'});
  assert.notEqual(result.status,0);
  assert.equal(fs.existsSync(path.join(temp,'quest-e2e-report.json')),false);
  fs.rmSync(temp,{recursive:true});
});

test('bootstrap failure writes a failed machine-readable report and exits nonzero', () => {
  const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), {spawnSync} = require('node:child_process');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'quest-bootstrap-'));
  const result = spawnSync(process.execPath, [path.join(__dirname,'quest-e2e.cjs'), '--out',temp, '--client',path.join(temp,'missing'), '--playwright',temp, '--chrome',temp], {encoding:'utf8'});
  assert.notEqual(result.status,0);
  const report = JSON.parse(fs.readFileSync(path.join(temp,'quest-e2e-report.json'),'utf8'));
  assert.equal(report.status, 'failed');
  assert.match(report.error,/built dist/);
  fs.rmSync(temp,{recursive:true});
});

test('missing server executable becomes a reported case failure', async () => {
  const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
  const { launchGame } = require('./quest-e2e.cjs');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'quest-no-server-'));
  const server = require('node:net').createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  await assert.rejects(launchGame({server:path.join(temp,'missing'), data:temp, assets:temp, client:temp}, {kind:'complete'}, temp, port), /failed to start/);
  fs.rmSync(temp,{recursive:true});
});

test('nearpos first-floor fixture is explicitly selectable alongside existing checkpoints', () => {
  assert.deepEqual(parseArgs(['--cases','nearpos-fish-start,nearpos-fish-main,nearpos-fish-manor']).cases,
    ['nearpos-fish-start','nearpos-fish-main','nearpos-fish-manor']);
  assert.ok(!parseArgs([]).cases.includes('nearpos-fish-start'));
});

test('native no-encounter amulet browser scenarios are explicitly selected', () => {
  const cases=['noenemy-assa','noenemy-low','noenemy-duplicate','noenemy-equipped','noenemy-outside'];
  assert.deepEqual(parseArgs(['--cases',cases.join(',')]).cases,cases);
  for (const id of cases) assert.ok(!parseArgs([]).cases.includes(id));
});

test('underwater native guard browser scenarios are opt-in', () => {
  const cases=['stw-guard-ford','stw-guard-hotel','stw-guard-tamtam','stw-guard-poor'];
  assert.deepEqual(parseArgs(['--cases',cases.join(',')]).cases,cases);
  for (const id of cases) assert.ok(!parseArgs([]).cases.includes(id));
});

test('guard battle browser scenarios are explicitly selected', () => {
  const cases=['stw-ganzo','stw-kinzo','stw-ganzo-reverse','stw-kinzo-reverse','stw-ganzo-deny'];
  assert.deepEqual(parseArgs(['--cases',cases.join(',')]).cases,cases);
  for(const id of cases) assert.ok(!parseArgs([]).cases.includes(id));
});

test('fixed native WarpMan browser scenarios are opt-in', () => {
  const cases=['stw-warp-ticket','stw-warp-denied','stw-warp-chain'];
  assert.deepEqual(parseArgs(['--cases',cases.join(',')]).cases,cases);
  for(const id of cases) assert.ok(!parseArgs([]).cases.includes(id));
});

test('STW shop and item-count browser scenarios are opt-in', () => {
  const cases=['stw-buy','stw-buy-poor','stw-dana-feather-capture','stw-count-pile3','stw-count-pile4','stw-count-14','stw-count-15','stw-count-ambiguous'];
  assert.deepEqual(parseArgs(['--cases',cases.join(',')]).cases,cases);
  for (const id of cases) assert.ok(!parseArgs([]).cases.includes(id));
});

test('STW Ab cave original movement fixtures are opt-in', () => {
  const cases=['stw-ab-step-24','stw-ab-step-25','trial-stw-ab-six','trial-stw-ab-seven-pause','abu-water-purchase-probe'];
  assert.deepEqual(parseArgs(['--cases',cases.join(',')]).cases,cases);
  for(const id of cases) assert.ok(!parseArgs([]).cases.includes(id));
});

test('STW warp retry browser scenarios are opt-in', () => {
  const cases=['stw-warp-retry','stw-warp-wrong-floor','stw-warp-wrong-start','trial-stw-zoo-flag','stw-implicit-warp-airline'];
  assert.deepEqual(parseArgs(['--cases',cases.join(',')]).cases,cases);
  for(const id of cases) assert.ok(!parseArgs([]).cases.includes(id));
});

test('Geya shell refill browser scenarios are opt-in', () => {
  const cases=['geya-refill-active','geya-refill-completed','geya-refill-no-quest','assistant-mail-shortcut'];
  assert.deepEqual(parseArgs(['--cases',cases.join(',')]).cases,cases);
  for(const id of cases) assert.ok(!parseArgs([]).cases.includes(id));
});

test('Marinas seafood cooking browser scenarios are opt-in', () => {
  const cases=['marinus-sashimi','marinus-roe','marinus-sashimi-poor','marinus-roe-no-cook'];
  assert.deepEqual(parseArgs(['--cases',cases.join(',')]).cases,cases);
  for(const id of cases) assert.ok(!parseArgs([]).cases.includes(id));
});
