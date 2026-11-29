/** A verified local warp destination; ambiguous or conditional origins are excluded. */
export type StwWarpIndex = ReadonlyMap<string, {floor:number; x:number; y:number} | null>;

export function indexStwWarps(data: unknown): StwWarpIndex {
  if (!Array.isArray(data)) throw new Error('Invalid native warp export.');
  const result=new Map<string,{floor:number; x:number; y:number}|null>();
  for (const row of data) {
    if (!row || typeof row!=='object' || typeof row.Free!=='string' ||
        !['Floor','X','Y','ToFloor','ToX','ToY'].every(k=>Number.isSafeInteger(row[k]) && row[k]>=0) ||
        row.Floor<1 || row.Floor>65535 || row.ToFloor<1 || row.ToFloor>65535 ||
        [row.X,row.Y,row.ToX,row.ToY].some(n=>n>1499)) throw new Error('Invalid native warp export row.');
    const key=`${row.Floor},${row.X},${row.Y}`, value={floor:row.ToFloor,x:row.ToX,y:row.ToY}, before=result.get(key);
    if (row.Free!=='' || before===null || (before && (before.floor!==value.floor || before.x!==value.x || before.y!==value.y))) result.set(key,null);
    else result.set(key,value);
  }
  return result;
}
