import test from 'node:test';
import assert from 'node:assert/strict';
import { scanStwScript } from '../tools/stw-script.ts';
import { indexStwWarps } from '../tools/stw-warp-index.ts';

const mountain = {Floor:7352,X:86,Y:36,ToFloor:7352,ToX:86,ToY:36,Source:'eden3/karo/karo.create',Free:'FREEMORE|CHECKPARTY:TRUE|FREE:LV>89&ENDEV=4&ENDEV=81&NOWEV=112&ITEM=20196|TO:60312,0,18|OVER|FREE:LV>89&ENDEV=4&ENDEV=81&NOWEV=112|TO:60306,0,18|OVER|FREE:LV>89&ENDEV=4&ENDEV=81&ENDEV=112|TO:60343,0,18|OVER'};
const forestry = {Floor:7000,X:27,Y:161,ToFloor:7000,ToX:27,ToY:161,Source:'add80/eden3/lumberjack/lumberjack.create',Free:'FREEMORE|CHECKPARTY:TRUE|FREE:LV>89&ENDEV=4&ENDEV=81&ENDEV=112&ENDEV=113&ENDEV=114&NOWEV=115&ITEM=20214|TO:7024,18,19|OVER|FREE:LV>0|TO:7015,18,19|OVER|'};
const mountainScript = ['地图 7352','标记 5','坐标 85 36','切换地图 86 36','地图 60343','错误跳转 5','坐标 3 18','结束'];
const forestryScript = ['地图 7000','标记 6','坐标 27 166','切换地图 27 161','地图 7024','错误跳转 6','坐标 18 11','结束'];

test('verified conditional native gates preserve retry and exact success landing', () => {
  for (const [script,row,expected] of [
    [mountainScript,mountain,{kind:'stwWarpBranch',floor:7352,x:86,y:36,destination:60343,landingX:0,landingY:18,target:1}],
    [forestryScript,forestry,{kind:'stwWarpBranch',floor:7000,x:27,y:161,destination:7024,landingX:18,landingY:19,target:1}],
  ] as const) {
    const warps=indexStwWarps([row]);
    assert.equal(warps.get(`${row.Floor},${row.X},${row.Y}`),null);
    const result=scanStwScript(script.join('\n'),warps);
    assert.ok(result.candidate,JSON.stringify(result));
    assert.deepEqual(result.candidate.steps[3],expected);
    assert.deepEqual(result.candidate.lines,[1,2,3,5,7,8]);
  }
});

test('changed native claims or additional native claims never prove a conditional gate', () => {
  for (const [script,row] of [[mountainScript,mountain],[forestryScript,forestry]] as const) {
    for (const rows of [[],[{...row,Free:row.Free.replace('LV>89','LV>1')}],[{...row,Source:'other.create'}],[{...row,ToX:row.ToX+1}],[row,{...row,Free:''}]]) {
      assert.equal(scanStwScript(script.join('\n'),indexStwWarps(rows)).candidate,undefined);
    }
  }
});

test('wrong source, target, retry location or unverified warp stay blocked', () => {
  for (const [index,replacement] of [[0,'地图 703'],[3,'切换地图 147 146'],[4,'地图 60306'],[5,'错误跳转 缺失']] as const) {
    const source=[...mountainScript];source[index]=replacement;
    assert.equal(scanStwScript(source.join('\n'),indexStwWarps([mountain])).candidate,undefined,replacement);
  }
  const crossed=[...mountainScript];crossed.splice(3,0,'切换地图 90 36');
  assert.equal(scanStwScript(crossed.join('\n'),indexStwWarps([mountain])).candidate,undefined);
  const wrongFloor=indexStwWarps([{Floor:703,X:147,Y:146,ToFloor:8517,ToX:24,ToY:59,Source:'mapwarp.txt',Free:''}]);
  assert.equal(scanStwScript('地图 703\n标记 5\n坐标 146 146\n切换地图 147 146\n地图 60343\n错误跳转 5\n结束',wrongFloor).candidate,undefined);
});

test('an earlier native warp invalidates the assumed source floor', () => {
  const source=[...mountainScript];source.splice(1,0,'坐标 84 36');
  const earlier={Floor:7352,X:84,Y:36,ToFloor:7000,ToX:5,ToY:5,Source:'mapwarp.txt',Free:''};
  assert.equal(scanStwScript(source.join('\n'),indexStwWarps([mountain,earlier])).candidate,undefined);
});
