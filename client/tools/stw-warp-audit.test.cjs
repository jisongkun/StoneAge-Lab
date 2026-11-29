const { test } = require('node:test');
const assert = require('node:assert/strict');
const {indexWarps, classify, auditFile, auditCoordinateWarps, nearby} = require('./stw-warp-audit.cjs');
const w=(Floor,X,Y,ToFloor,ToX,ToY,Free='')=>({Floor,X,Y,ToFloor,ToX,ToY,Free,Source:'fixture'});
test('fixed destinations require uniqueness and no conditional entry', () => {
  const idx=indexWarps([w(1,2,3,4,5,6),w(1,2,3,4,5,6),w(1,4,5,7,8,9),w(1,4,5,7,8,10),w(1,6,7,8,9,10,'FREEMORE')]);
  assert.equal(classify(idx,[1,2,3],4).status,'fixed-match');
  assert.equal(classify(idx,[1,2,3],9).status,'conflict');
  assert.equal(classify(idx,[1,4,5],7).status,'ambiguous');
  assert.equal(classify(idx,[1,6,7],8).status,'conditional');
  assert.equal(classify(idx,[1,8,9],8).status,'missing');
});
test('source must follow a declared map without branch or unknown action; destination must follow immediately', () => {
  const idx=indexWarps([w(1,2,3,4,5,6)]);
  const f={lines:['地图 1','坐标 1 1','切换地图 2 3','地图 4','跳转 X','切换地图 2 3','地图 4','切换地图 2 3','标记 X','地图 4'].map((source,i)=>({line:i+1,source}))};
  assert.deepEqual(auditFile(f,idx).map(t=>t.status),['fixed-match','unknown-source-floor','no-immediate-destination']);
});
test('nearby leads exclude conditional and ambiguous sources and preserve multiple choices', () => {
  const idx=indexWarps([w(1,2,3,4,5,6),w(1,3,3,4,5,6),w(1,4,4,4,5,6,'FREEMORE'),w(1,1,3,4,1,1),w(1,1,3,4,1,2)]);
  assert.deepEqual(nearby(idx,1,2,2,4).map(x=>x.from),[[1,2,3],[1,3,3]]);
});

test('ordinary coordinate warp is reported separately and invalidates later inferred floor', () => {
  const idx=indexWarps([w(7203,16,37,7200,18,47)]);
  const f={lines:['地图 7203','坐标 16 37','切换地图 16 37','地图 7200'].map((source,i)=>({line:i+1,source}))};
  assert.deepEqual(auditCoordinateWarps(f,idx),[{line:2,source:'坐标 16 37',floor:7203,status:'fixed',destinations:['7200,18,47'],duplicateNextExplicitTransition:true}]);
});
