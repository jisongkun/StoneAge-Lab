import test from 'node:test';
import assert from 'node:assert/strict';
import { scanStwScript } from '../tools/stw-script.ts';
import { parseQuestProgram } from '../src/quest-script.ts';
import { runQuestSteps, type QuestPort, type QuestView } from '../src/quest-runner.ts';
import type { InvItem, S2CShopWindow } from '../src/proto.gen.ts';

const source = ['地图 5106','坐标 16 14','坐标 16 13','人物方向 北','对话 买',
  '对话框 巫','左按 184 139','对话框 要','左按 167 266','对话框 确定','左按 251 252',
  '延迟 300','坐标 19 17','结束'];

test('Dana blue dragon route purchases the verified local feather', () => {
  const result = scanStwScript(source.join('\n'));
  assert.ok(result.candidate);
  assert.deepEqual(result.candidate.steps.filter(s => s.kind === 'stwBuy'),
    [{kind:'stwBuy',floor:5106,x:16,y:13,index:1,quantity:1}]);
  assert.equal(result.candidate.lines[result.candidate.steps.findIndex(s => s.kind === 'stwBuy')],5);
  assert.ok(!result.candidate.steps.some(s => s.kind === 'say'));
});

test('Dana purchase leaves changed controls or observed dialog result blocked', () => {
  for (const [index, line] of [[0,'地图 5001'],[2,'坐标 16 14'],[3,'人物方向 南'],[4,'对话 买毛'],
    [5,'对话框 要'],[6,'左按 184 140'],[8,'左按 168 266'],[10,'左按 251 253'],[12,'坐标 17 16']] as const) {
    const modified = [...source]; modified[index] = line;
    assert.equal(scanStwScript(modified.join('\n')).candidate,undefined,line);
  }
  for (const tail of [['错误跳转 fail','标记 fail','结束'],['标记 fail','错误跳转 fail','结束']]) {
    assert.equal(scanStwScript([...source.slice(0,12),...tail].join('\n')).candidate,undefined);
  }
  assert.equal(scanStwScript([...source.slice(0,11),'对话框','左按 336 411',...source.slice(11)].join('\n')).candidate,undefined);
});

test('Dana purchase checks and receives exactly the Dana feather and balance', async () => {
  const item = {id:13067,slot:9,pile:1,name:'精灵的羽毛',image:24076,memo:'可单人瞬间飞行至达那村'} as InvItem;
  const window = {t:'ShopWindow',id:80,mode:'buy',title:'巫女',items:[{name:item.name,image:item.image,price:2000,info:item.memo,fame:-1}]} as S2CShopWindow;
  async function execute(shop: S2CShopWindow, gold = 2000) {
    let view: QuestView = {floor:5106,x:16,y:13,corrected:0,floorRevision:1,moving:false,fighting:false,dialog:null,inventory:{t:'Inventory',items:[],gold}};
    let bought = false, closed = false;
    const port: QuestPort = {view:()=>view,walk:()=> 'blocked',interact:()=>null,reply:()=>false,stop(){},
      openStwShop(x,y,title) { assert.deepEqual([x,y,title],[16,12,'巫女']); view={...view,shop}; return shop.id; },
      buy(current,index,count) { assert.equal(current,shop); assert.deepEqual([index,count],[1,1]); bought=true;
        view={...view,inventory:{t:'Inventory',items:[item],gold:gold-2000},shop:{...shop}}; return true; },
      closeShop() { closed=true; view={...view,shop:null}; return true; }};
    const {steps,lines}=parseQuestProgram('stwbuy(5106,16,13,1,1)');
    return {run:()=>runQuestSteps(steps,port,new AbortController().signal,undefined,lines),state:()=>({bought,closed,view})};
  }
  const good=await execute(window); await good.run();
  assert.equal(good.state().bought,true); assert.equal(good.state().closed,true);
  assert.equal(good.state().view.inventory?.gold,0); assert.equal(good.state().view.inventory?.items?.[0].id,13067);
  for (const bad of [{...window,items:[{...window.items[0],info:'可单人瞬间飞行至福尔德村'}]},
    {...window,items:[{...window.items[0],price:2001}]}]) {
    const attempt=await execute(bad); await assert.rejects(attempt.run(),/商品/); assert.equal(attempt.state().bought,false);
  }
  const poor=await execute(window,1999); await assert.rejects(poor.run(),/金钱/); assert.equal(poor.state().bought,false);
  assert.throws(()=>parseQuestProgram('stwbuy(5106,16,13,2,1)'),/未核对/);
});
