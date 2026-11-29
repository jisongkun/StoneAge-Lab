import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { scanStwScript } from '../tools/stw-script.ts';
import { indexStwWarps } from '../tools/stw-warp-index.ts';

const source=['地图 60041','标记 再试','坐标 47 34','切换地图 48 34','设定等待 地图,3000','地图 60042','错误跳转 再试','坐标 4 17','结束'];
const warp={Floor:60041,X:48,Y:34,ToFloor:60042,ToX:0,ToY:17,Free:'',Source:'mapwarp.txt'};

test('verified STW retry becomes one branch after its original timeout setting', () => {
  const r=scanStwScript(source.join('\n'),indexStwWarps([warp,{...warp,Source:'npc'}]));
  assert.ok(r.candidate,JSON.stringify(r));
  assert.deepEqual(r.candidate.steps.map(s=>s.kind),['waitmap','label','walk','stwMapWait','stwWarpBranch','walk','end']);
  assert.deepEqual(r.candidate.steps[4],{kind:'stwWarpBranch',floor:60041,x:48,y:34,destination:60042,landingX:0,landingY:17,target:1});
  assert.deepEqual(r.candidate.lines,[1,2,3,5,6,8,9]);
  assert.equal(r.lines[3].status,'supported');assert.equal(r.lines[6].status,'supported');
});

test('same tile walk is consumed only on exact adjacency', () => {
  const same=[...source];same[2]='坐标 48 34';
  const r=scanStwScript(same.join('\n'),indexStwWarps([warp]));assert.ok(r.candidate,JSON.stringify(r));
  assert.equal(r.candidate.lines.includes(3),false);
  const separated=[...same];separated.splice(3,0,'延迟 50');
  const x=scanStwScript(separated.join('\n'),indexStwWarps([warp]));
  assert.equal(x.candidate,undefined);
});

test('an adjacent coordinate warp uses the same verified branch without walking early', () => {
  const implicit=[...source];implicit[3]='坐标 48 34';
  const r=scanStwScript(implicit.join('\n'),indexStwWarps([warp]));
  assert.ok(r.candidate,JSON.stringify(r));
  assert.deepEqual(r.candidate.steps.map(s=>s.kind),['waitmap','label','walk','stwMapWait','stwWarpBranch','walk','end']);
  assert.deepEqual(r.candidate.lines,[1,2,3,5,6,8,9]);
  const without=scanStwScript(implicit.join('\n'));assert.equal(without.candidate,undefined);
});

test('missing, required, conflicting, wrong destination and unresolved branches remain blocked', () => {
  for(const warps of [[],[{...warp,Free:'LV>10'}],[warp,{...warp,ToX:1}],[{...warp,ToFloor:60043}],[{...warp,ToFloor:60041}]]) {
    assert.equal(scanStwScript(source.join('\n'),indexStwWarps(warps)).candidate,undefined);
  }
  const wrong=[...source];wrong[6]='错误跳转 缺失';assert.equal(scanStwScript(wrong.join('\n'),indexStwWarps([warp])).candidate,undefined);
  const branch=[...source];branch.splice(7,0,'正确跳转 再试');assert.equal(scanStwScript(branch.join('\n'),indexStwWarps([warp])).candidate,undefined);
  assert.equal(scanStwScript(source.join('\n')).candidate,undefined);
});

test('invalid warp exports are rejected before any conversion', () => {
  for(const data of [null,{},[{}],[{...warp,Free:null}],[{...warp,X:-1}],[{...warp,ToX:1500}]]) {
    assert.throws(()=>indexStwWarps(data),/Invalid native warp export/);
  }
});

test('batch opts into verified warp data, and does not infer it when omitted', () => {
  const root=mkdtempSync(join(tmpdir(),'stw-warp-branch-'));
  try {
    const dir=join(root,'stw');mkdirSync(dir);writeFileSync(join(dir,'a.txt'),source.join('\n'));
    const native=join(root,'warps.json');writeFileSync(native,JSON.stringify([warp]));
    const cli=join(process.cwd(),'client/tools/quest-batch.ts');
    for(const [name,args,expected] of [['yes',['--warps',native],'candidate'],['no',[],'blocked']] as const) {
      const out=join(root,name);execFileSync(process.execPath,[cli,'--stw',dir,'--out',out,...args]);
      assert.equal(JSON.parse(readFileSync(join(out,'report.json'),'utf8')).files[0].status,expected);
    }
  } finally {rmSync(root,{recursive:true,force:true});}
});
