/** A verified local warp destination; ambiguous or conditional origins are excluded. */
export type StwWarpIndex = ReadonlyMap<string, {floor:number; x:number; y:number} | null>;

type NativeClaim = { floor:number; x:number; y:number; source:unknown; free:string };
const conditionalClaims = new WeakMap<StwWarpIndex, Map<string, NativeClaim[]>>();
// These complete loaded NPC declarations include all ordinary prerequisites
// and alternative landings. Never infer a conditional gate from a null index.
const verifiedConditional = new Map([
  ['7352,86,36', {floor:7352,x:86,y:36,source:'eden3/karo/karo.create',free:'FREEMORE|CHECKPARTY:TRUE|FREE:LV>89&ENDEV=4&ENDEV=81&NOWEV=112&ITEM=20196|TO:60312,0,18|OVER|FREE:LV>89&ENDEV=4&ENDEV=81&NOWEV=112|TO:60306,0,18|OVER|FREE:LV>89&ENDEV=4&ENDEV=81&ENDEV=112|TO:60343,0,18|OVER', destination:{floor:60343,x:0,y:18}}],
  ['7000,27,161', {floor:7000,x:27,y:161,source:'add80/eden3/lumberjack/lumberjack.create',free:'FREEMORE|CHECKPARTY:TRUE|FREE:LV>89&ENDEV=4&ENDEV=81&ENDEV=112&ENDEV=113&ENDEV=114&NOWEV=115&ITEM=20214|TO:7024,18,19|OVER|FREE:LV>0|TO:7015,18,19|OVER|', destination:{floor:7024,x:18,y:19}}],
]);

export function verifiedConditionalStwWarp(index: StwWarpIndex, key: string) {
  const expected=verifiedConditional.get(key), claims=conditionalClaims.get(index)?.get(key);
  if (!expected || !claims?.length || !claims.every(claim =>
    claim.floor===expected.floor && claim.x===expected.x && claim.y===expected.y &&
    claim.source===expected.source && claim.free===expected.free)) return undefined;
  return expected.destination;
}

export function indexStwWarps(data: unknown): StwWarpIndex {
  if (!Array.isArray(data)) throw new Error('Invalid native warp export.');
  const result=new Map<string,{floor:number; x:number; y:number}|null>();
  const claims=new Map<string,NativeClaim[]>();
  for (const row of data) {
    if (!row || typeof row!=='object' || typeof row.Free!=='string' ||
        !['Floor','X','Y','ToFloor','ToX','ToY'].every(k=>Number.isSafeInteger(row[k]) && row[k]>=0) ||
        row.Floor<1 || row.Floor>65535 || row.ToFloor<1 || row.ToFloor>65535 ||
        [row.X,row.Y,row.ToX,row.ToY].some(n=>n>1499)) throw new Error('Invalid native warp export row.');
    const key=`${row.Floor},${row.X},${row.Y}`, value={floor:row.ToFloor,x:row.ToX,y:row.ToY}, before=result.get(key);
    const originClaims=claims.get(key) ?? [];
    originClaims.push({floor:row.ToFloor,x:row.ToX,y:row.ToY,source:row.Source,free:row.Free});
    claims.set(key,originClaims);
    if (row.Free!=='' || before===null || (before && (before.floor!==value.floor || before.x!==value.x || before.y!==value.y))) result.set(key,null);
    else result.set(key,value);
  }
  conditionalClaims.set(result,claims);
  return result;
}
