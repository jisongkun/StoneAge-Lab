import test from 'node:test';
import assert from 'node:assert/strict';
import { scanStwScript } from '../tools/stw-script.ts';

const cases = [
  {point:'13 2',direction:'北',click:'237 312',destination:31301,npc:[13,1],text:'这里是通往吉鲁岛的海底通路。'},
  {point:'1 9',direction:'北',click:'236 313',destination:31401,npc:[1,8],text:'这里是通往萨伊那斯岛的海底通路。'},
  {point:'11 18',direction:'东',click:'238 313',destination:31501,npc:[12,18],text:'这里是通往加鲁卡岛的海底通路。'},
] as const;

test('three original map-40 crossings bind an NPC and keep source line attribution', () => {
  for (const c of cases) {
    const result=scanStwScript(`地图 40\n坐标 ${c.point}\n延迟 1000\n人物方向 ${c.direction}\n对话 让开\n延迟 1000\n左按 ${c.click}\n延迟 1000\n地图 ${c.destination}\n结束`);
    assert.ok(result.candidate,JSON.stringify(result));
    assert.deepEqual(result.candidate.steps.map(s=>s.kind),['waitmap','walk','delay','assaTurn','dir','delay','waitdlg','button','delay','waitmap','end']);
    assert.deepEqual(result.candidate.steps[4],{kind:'dir',x:c.npc[0],y:c.npc[1]});
    assert.deepEqual(result.candidate.steps[6],{kind:'waitdlg',match:c.text,timeout:5000});
    assert.deepEqual(result.candidate.steps[7],{kind:'button',choice:'YES'});
    assert.deepEqual(result.candidate.lines,[1,2,3,4,5,6,7,7,8,9,10]);
  }
});

test('map-40 crossing permits no turn and blank or comment lines without swallowing delays', () => {
  const result=scanStwScript('地图 40\n坐标 13 2\n延迟 1000\n对话 让开\n；说明\n延迟 1000\n左按 237 312\n延迟 1000\n地图 31301\n结束');
  assert.ok(result.candidate,JSON.stringify(result));
  assert.deepEqual(result.candidate.lines,[1,2,3,4,6,7,7,8,9,10]);
});

test('unmatched location, dialogue, pixel, destination or intervening branch remain blocked', () => {
  const lines=['地图 40','坐标 13 2','延迟 1000','人物方向 北','对话 让开','延迟 1000','左按 237 312','延迟 1000','地图 31301','结束'];
  for(const [index,replacement] of [[0,'地图 41'],[1,'坐标 13 3'],[3,'人物方向 南'],[4,'对话 你好'],[6,'左按 238 313'],[8,'地图 31501'],[5,'标记 分支'],[7,'跳转 终点'],[9,'错误跳转 终点']] as const){
    const source=[...lines];source[index]=replacement;
    const result=scanStwScript(source.join('\n'));
    assert.equal(result.candidate,undefined,`${index} ${replacement}`);
    assert.equal(result.lines[6].status,'blocked',`${index} ${replacement}`);
  }
});
