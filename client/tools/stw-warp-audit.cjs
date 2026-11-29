#!/usr/bin/env node
// Offline STW fixed-warp audit; never edits source scripts or certifies runtime.
const fs = require('node:fs');
const crypto = require('node:crypto');
function indexWarps(warps) {
  const index = new Map();
  for (const w of warps) {
    const key = [w.Floor, w.X, w.Y].join(',');
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(w);
  }
  return index;
}
function classify(index, from, target) {
  const rows = index.get(from.join(','));
  if (!rows) return { status: 'missing' };
  const destinations = [...new Set(rows.map(w => [w.ToFloor,w.ToX,w.ToY].join(',')))].sort();
  if (rows.some(w => w.Free)) return { status: 'conditional', destinations };
  if (destinations.length !== 1) return { status: 'ambiguous', destinations };
  const actual = destinations[0].split(',').map(Number);
  if (actual[0] !== target) return { status: 'conflict', destinations };
  return { status: 'fixed-match', destinations, sources: [...new Set(rows.map(w => w.Source))].sort() };
}
function auditFile(file, index) {
  let floor = null, safe = false;
  const transitions = [];
  const lines = file.lines ?? [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], source = line.source.trim();
    let m = /^地图\s+(\d+)$/.exec(source);
    if (m) { floor = +m[1]; safe = true; continue; }
    m = /^切换地图\s+(\d+)\s+(\d+)$/.exec(source);
    if (m) {
      const next = lines.slice(i+1).find(l => l.source.trim());
      const destination = next && /^地图\s+(\d+)$/.exec(next.source.trim());
      const entry = { line: line.line, source, floor: safe ? floor : null, nextLine: next?.line ?? null, targetFloor: destination ? +destination[1] : null };
      if (!destination) entry.status = 'no-immediate-destination';
      else if (!safe || floor === null) entry.status = 'unknown-source-floor';
      else Object.assign(entry, classify(index, [floor,+m[1],+m[2]], +destination[1]));
      transitions.push(entry);
      safe = false;
      continue;
    }
    if (source && !/^(坐标\s+\d+\s+\d+|延迟\s+\d+|对话\s+.+)$/.test(source)) safe = false;
  }
  return transitions;
}
// A normal coordinate can itself trigger a native warp before the following
// explicit transition. Infer no later floor until a new map declaration.
function auditCoordinateWarps(file, index) {
  let floor = null, safe = false;
  const hits = [];
  const lines = file.lines ?? [];
  for (let i=0; i<lines.length; i++) {
    const line=lines[i], source=line.source.trim();
    let m=/^地图\s+(\d+)$/.exec(source);
    if (m) { floor=+m[1]; safe=true; continue; }
    m=/^坐标\s+(\d+)\s+(\d+)$/.exec(source);
    if (m && safe) {
      const rows=index.get([floor,+m[1],+m[2]].join(','));
      if (rows) {
        const destinations=[...new Set(rows.map(w=>[w.ToFloor,w.ToX,w.ToY].join(',')))].sort();
        const status=rows.some(w=>w.Free) ? 'conditional' : destinations.length!==1 ? 'ambiguous' : 'fixed';
        const next=lines.slice(i+1).find(l=>l.source.trim());
        const nextMatch=next && /^切换地图\s+(\d+)\s+(\d+)$/.exec(next.source.trim());
        hits.push({line:line.line,source,floor,status,destinations,duplicateNextExplicitTransition:!!nextMatch && +nextMatch[1]===+m[1] && +nextMatch[2]===+m[2]});
        safe=false;
      }
      continue;
    }
    if (source && !/^(延迟\s+\d+|对话\s+.+)$/.test(source)) safe=false;
  }
  return hits;
}
// Chebyshev radius permits diagonal steps. These are review leads only: the
// original coordinate is not a warp and terrain/path safety is not proven.
function nearby(index, floor, x, y, target) {
  const found = [];
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
    if (!dx && !dy) continue;
    const from = [floor, x + dx, y + dy];
    const result = classify(index, from, target);
    if (result.status === 'fixed-match') found.push({from, distance: Math.max(Math.abs(dx),Math.abs(dy)), destinations: result.destinations});
  }
  return found.sort((a,b) => a.distance-b.distance || a.from[1]-b.from[1] || a.from[2]-b.from[2]);
}
module.exports = {indexWarps, classify, auditFile, auditCoordinateWarps, nearby};
if (require.main === module) {
  const args = process.argv.slice(2), wantNearby = args[0] === '--nearby';
  if (wantNearby) args.shift();
  if (args.length !== 3) throw Error('Usage: node client/tools/stw-warp-audit.cjs [--nearby] report.json warps.json output.json');
  const [reportPath,warpPath,outPath]=args;
  const reportBytes=fs.readFileSync(reportPath), warpBytes=fs.readFileSync(warpPath);
  const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
  const report=JSON.parse(reportBytes); const warps=JSON.parse(warpBytes); const index=indexWarps(warps);
  const files=report.files.filter(f=>f.group==='stw').map(f=>({path:f.path,sha256:f.sha256,payloadSha256:f.payloadSha256??null,scanStatus:f.status, transitions:auditFile(f,index), coordinateWarpHits:auditCoordinateWarps(f,index)}));
  if (wantNearby) for (const f of files) for (const t of f.transitions) if (t.status === 'missing') {
    const [x,y]=t.source.match(/\d+/g).map(Number);
    t.nearbyReviewLeads = nearby(index,t.floor,x,y,t.targetFloor);
  }
  const counts={}, fileCounts={};
  for (const f of files) for (const t of f.transitions) {counts[t.status]=(counts[t.status]??0)+1;(fileCounts[t.status]??=new Set()).add(f.path);}
  const candidates=files.filter(f=>f.scanStatus==='candidate');
  const coordinateHits=files.flatMap(f=>f.coordinateWarpHits);
  const coordinateWarpSummary={hits:coordinateHits.length,files:files.filter(f=>f.coordinateWarpHits.length).length,candidateFiles:candidates.filter(f=>f.coordinateWarpHits.length).length,duplicateNextExplicitTransition:coordinateHits.filter(h=>h.duplicateNextExplicitTransition).length,byStatus:{}};
  for (const hit of coordinateHits) coordinateWarpSummary.byStatus[hit.status]=(coordinateWarpSummary.byStatus[hit.status]??0)+1;
  const summary={files:files.length,transitions:Object.values(counts).reduce((a,b)=>a+b,0),counts,filesByStatus:Object.fromEntries(Object.entries(fileCounts).map(([k,v])=>[k,v.size])),candidateFiles:candidates.length,candidateWithTransitions:candidates.filter(f=>f.transitions.length).length,candidateAllExplicitTransitionsFixed:candidates.filter(f=>f.transitions.length&&f.transitions.every(t=>t.status==='fixed-match')).length,candidateWithUnresolved:candidates.filter(f=>f.transitions.some(t=>t.status!=='fixed-match')).length};
  fs.writeFileSync(outPath,JSON.stringify({notice:'Static audit only, not a runnable certification. Only explicit 切换地图 followed by 地图 is checked; source floor is inferred from a preceding 地图 in a straight-line segment. A fixed-match has one distinct unconditional loaded destination matching the declared target floor. This does not verify walking, quest logic, other transitions, or runtime. Nearby matches are review leads only. No scripts are modified.',inputs:{reportSha256:hash(reportBytes),warpsSha256:hash(warpBytes)},summary,coordinateWarpSummary,files},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({summary,coordinateWarpSummary},null,2));
}
