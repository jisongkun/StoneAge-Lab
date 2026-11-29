import test from 'node:test';
import assert from 'node:assert/strict';
import { scanStwScript } from '../tools/stw-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';

const cases = [
  {floor:100,point:'278 326',direction:'北',say:'让开',click:'232 310',next:11201,npc:'278,325',text:'你进入这个洞窟',prior:'对话 脚本目标打年代久远的壳，玄黄洞窟7楼54-65龟之盾'},
  {floor:200,point:'73 697',direction:'北',say:'让开',click:'235 310',next:21201,npc:'73,696',text:'看来你进入这个洞窟',prior:'对话 脚本目标打有光晕的红石，碧清洞窟55-65加格'},
  {floor:100,point:'411 339',direction:'东',say:'让开',click:'237 311',next:10601,npc:'412,339',text:'你是不是也想来这大捞一笔啊？',prior:'清屏'},
  {floor:200,point:'73 697',direction:'北',say:'让我进去',dialog:'',click:'248 318',next:21201,npc:'73,696',text:'看来你进入这个洞窟'},
  {floor:100,point:'278 326',direction:'北',say:'我要进去',dialog:'',click:'238 317',next:11201,npc:'278,325',text:'你进入这个洞窟'},
  {floor:30502,point:'44 41',direction:'东',say:'我要进去',dialog:'',click:'235 317',next:30001,npc:'45,41',text:'你进入这个洞窟'},
  {floor:704,point:'309 93',say:'这里以变成很危险的地方',click:'245 315',next:7402,npc:'310,93',text:'这里已变成很危险的地方，不过以你的能力，应该可以应付吧。'},
  {floor:704,point:'309 93',say:'芝麻番茄西瓜~~开门',dialog:'这里已变',click:'238 313',next:7402,npc:'310,93',text:'这里已变成很危险的地方，不过以你的能力，应该可以应付吧。'},
] as const;

test('alternate fixed-guard sequences use native windows with preserved physical lines', () => {
  for (const c of cases) {
    const lines=[`地图 ${c.floor}`,...('prior' in c?[c.prior]:[]),`坐标 ${c.point}`,...('direction' in c?[`人物方向 ${c.direction}`]:[]),`对话 ${c.say}`,...('dialog' in c?[`对话框 ${c.dialog}`]:[]),'延迟 500',`左按 ${c.click}`,`地图 ${c.next}`,'坐标 1 1','结束'];
    const result=scanStwScript(lines.join('\n'));
    assert.ok(result.candidate, JSON.stringify(result));
    const say=lines.findIndex(x=>x===`对话 ${c.say}`)+1, click=lines.findIndex(x=>x.startsWith('左按 '))+1;
    const steps=result.candidate.steps, attribution=result.candidate.lines;
    const dir=steps.findIndex((s,i)=>s.kind==='dir' && attribution[i]===say);
    assert.ok(dir>0,JSON.stringify(c));
    assert.deepEqual(steps[dir-1],{kind:'waitmap',floor:c.floor,timeout:5000});
    assert.equal(attribution[dir-1],say);
    const [x,y]=c.npc.split(',').map(Number);
    assert.deepEqual(steps[dir],{kind:'dir',x,y});
    const window=steps.findIndex((s,i)=>s.kind==='waitdlg' && attribution[i]===click);
    assert.deepEqual(steps[window],{kind:'waitdlg',match:c.text,timeout:5000});
    assert.deepEqual(steps[window+1],{kind:'button',choice:'YES'});
    assert.equal(attribution[window+1],click);
    if('dialog' in c) assert.equal(result.lines[say].status,'supported');
    assert.ok(steps.some(s=>s.kind==='waitmap' && s.floor===c.next && s.timeout===180000));
  }
});

test('rejects changed floors, direction, destination, pixel, inserted control flow and ambiguous dialogue branches', () => {
  const lines=['地图 200','坐标 73 697','人物方向 北','对话 让我进去','对话框','延迟 500','左按 248 318','地图 21201','坐标 61 48','结束'];
  for (const [i,value] of [[0,'地图 100'],[1,'坐标 73 698'],[2,'人物方向 南'],[3,'对话 你好'],[4,'对话框 拒绝'],[5,'标记 中断'],[6,'左按 248 319'],[7,'地图 21202'],[8,'错误跳转 失败']] as const) {
    const variant=[...lines];variant[i]=value;assert.equal(scanStwScript(variant.join('\n')).lines[6].status,'blocked',value);
  }
  const existing=scanStwScript('地图 100\n坐标 278 326\n人物方向 北\n对话 让开\n延迟 500\n左按 232 310\n地图 11201');
  assert.ok(existing.candidate);
  assert.deepEqual(existing.candidate.steps.map(s=>s.kind),['waitmap','walk','assaTurn','dir','delay','waitdlg','button','waitmap']);
  assert.deepEqual(existing.candidate.lines,[1,2,3,4,5,6,6,7]);
});

test('a denied native guard window never receives a YES reply', async () => {
  const result=scanStwScript('地图 200\n坐标 73 697\n人物方向 北\n对话 让我进去\n对话框\n左按 248 318\n地图 21201\n结束');
  assert.ok(result.candidate);
  const steps=result.candidate.steps, start=steps.findIndex(s=>s.kind==='waitmap'&&s.timeout===5000);
  const end=steps.findIndex(s=>s.kind==='button');
  let view:QuestView={floor:200,x:73,y:697,moving:false,fighting:false,corrected:0,floorRevision:1,dialog:null};
  let replies=0;
  const port:QuestPort={
    view:()=>view, walk:()=>"blocked", stop() {},
    interact(x,y) {
      assert.deepEqual([x,y],[73,696]);
      view={...view,dialog:{t:'NpcWindow',id:42,seq:272,kind:'message',buttons:1,text:'这里是有很恐怖的恐龙出没的地方，以你的等级还太危险了。'}};
      return 42;
    },
    reply() { replies++;return true; },
  };
  await assert.rejects(runQuestSteps(steps.slice(start,end+1),port,AbortSignal.timeout(150)));
  assert.equal(replies,0);
});
