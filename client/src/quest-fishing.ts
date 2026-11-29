import { EQUIP_SLOTS } from './items.ts';
import type { InvItem } from './proto.gen.ts';
import { runQuestSteps, type QuestPort, type QuestView } from './quest-runner.ts';
import { parseQuestProgram } from './quest-script.ts';

export type FishingRoute = 'fishing-rod' | 'fishing-line' | 'fishing-craft' | 'fishing-elder-marinas' | 'fishing-elder-karu';
export interface FishingHost {
  view(): QuestView | null;
  goto(destination: FishingRoute): Promise<QuestPort>;
  gather(kind: 'rod' | 'line', port: QuestPort, signal: AbortSignal): Promise<void>;
  waitForDay(signal: AbortSignal): Promise<void>;
  verify(predicate: () => boolean): Promise<boolean>;
  notice(message: string): void;
}
const rodStock = [2569,2570,2571], lineStock = [2572,2573,2574], finished = [2434,2433,2432];
const tracked = [...rodStock,...lineStock,...finished];
const bagEnd = EQUIP_SLOTS + 45;
const recipes: readonly [number,number,number][] = [
  [2569,2572,2432], [2569,2573,2432], [2569,2574,2433], [2570,2572,2433],
  [2570,2573,2433], [2571,2572,2433], [2570,2574,2434], [2571,2573,2434], [2571,2574,2434],
];
const rewards: Record<number, readonly number[]> = {2432:[2435,11874,11863],2433:[2436,11873,11863],2434:[2437,11872,11872,11863]};

function items(view: QuestView | null): InvItem[] {
  if (!view?.inventory || !Array.isArray(view.inventory.items ?? []) || !Number.isSafeInteger(view.inventory.gold ?? 0) || (view.inventory.gold ?? 0) < 0) throw new Error('背包数据不可用');
  const all = view.inventory.items ?? [], slots = all.map(item => item.slot ?? 0);
  if (slots.some(slot => !Number.isInteger(slot) || slot < 0 || slot >= bagEnd) || new Set(slots).size !== slots.length ||
      all.some(item => !Number.isSafeInteger(item.id) || item.id <= 0 || !Number.isSafeInteger(item.pile) || item.pile < 1)) throw new Error('背包数据无效');
  if (all.some(item => tracked.includes(item.id) && (item.slot < EQUIP_SLOTS || item.pile !== 1))) throw new Error('钓竿材料或成品状态无效');
  return all;
}
function idle(host: FishingHost): QuestView {
  const view = host.view();
  if (!view || view.moving || view.fighting || view.dialog || view.shop) throw new Error('请等待角色停下并关闭窗口');
  items(view);
  return view;
}
function count(view: QuestView | null, id: number): number { return items(view).filter(item => item.slot >= EQUIP_SLOTS && item.id === id).reduce((n,item) => n + item.pile,0); }
export function hasFishingStock(view: QuestView, kind: 'rod' | 'line'): boolean {
  if (kind !== 'rod' && kind !== 'line') throw new Error('材料类型无效');
  return (kind === 'rod' ? rodStock : lineStock).some(id => count(view,id) > 0);
}
function free(view: QuestView): number { return 45 - items(view).filter(item => item.slot >= EQUIP_SLOTS).length; }
function bestRod(view: QuestView): number | undefined { return finished.find(id => count(view,id) > 0); }
function chooseRecipe(view: QuestView): readonly [number,number,number] | undefined { return recipes.find(([r,l]) => count(view,r) && count(view,l)); }
function hasRing(view: QuestView): boolean { return items(view).some(item => item.id === 2481); }
function requireRoom(view: QuestView, needed: number): void { if (free(view) < needed) throw new Error(`请先腾出 ${needed} 个背包空位`); }

// Battles during travel can award more materials; existing materials, rods and ring must survive.
async function travel(host: FishingHost, route: FishingRoute, signal: AbortSignal): Promise<QuestPort> {
  const initial = idle(host), before = tracked.map(id => count(initial,id)), ring = hasRing(initial);
  const port = await host.goto(route); signal.throwIfAborted();
  const after = idle(host);
  if (tracked.some((id,i) => finished.includes(id) ? count(after,id) !== before[i] : count(after,id) < before[i]) || (ring && !hasRing(after))) throw new Error('途中任务道具已变化');
  return port;
}
async function dialogue(port: QuestPort, x: number, y: number, first: string, second: string, signal: AbortSignal): Promise<void> {
  const {steps,lines} = parseQuestProgram(`dir(${x},${y})\nwaitdlg("${first}")\nbutton("YES")\nwaitdlg("${second}")\nbutton("OK")`);
  await runQuestSteps(steps,port,signal,undefined,lines);
}
function canonical(item: InvItem): string { return JSON.stringify(Object.entries(item).sort(([a],[b]) => a.localeCompare(b))); }
async function exchange(host: FishingHost, signal: AbortSignal, port: QuestPort, x: number, y: number, first: string, second: string, consumed: readonly number[], gained: readonly number[]): Promise<InvItem[]> {
  const before = idle(host), old = items(before), gold = before.inventory!.gold ?? 0;
  const removed: number[] = [];
  for (const id of consumed) {
    const selected = old.filter(item => item.id === id && item.slot >= EQUIP_SLOTS && !removed.includes(item.slot)).sort((a,b) => a.slot-b.slot)[0];
    if (!selected || selected.pile !== 1) throw new Error('交易道具已变化');
    removed.push(selected.slot);
  }
  const kept = old.filter(item => !removed.includes(item.slot)).map(item => ({slot:item.slot, value:canonical(item)}));
  await dialogue(port,x,y,first,second,signal);
  let added: InvItem[] = [];
  const ok = await host.verify(() => {
    try {
      const after = idle(host), next = items(after);
      if ((after.inventory!.gold ?? 0) !== gold || kept.some(k => {const item = next.find(x => x.slot === k.slot); return !item || canonical(item) !== k.value;})) return false;
      added = next.filter(item => !kept.some(k => k.slot === item.slot));
      return added.every(item => item.slot >= EQUIP_SLOTS && item.pile === 1) &&
        JSON.stringify(added.map(item => item.id).sort((a,b) => a-b)) === JSON.stringify([...gained].sort((a,b) => a-b));
    } catch { return false; }
  });
  signal.throwIfAborted();
  if (!ok) throw new Error('服务器尚未确认钓竿交易与背包变化');
  return added;
}

export async function runFishing(host: FishingHost, signal: AbortSignal): Promise<{rod: InvItem; rewards: readonly {item: InvItem; count: number}[]}> {
  signal.throwIfAborted();
  let view = idle(host), rodId = bestRod(view), rod: InvItem | undefined;
  if (rodId === undefined) {
    const missing = Number(!hasFishingStock(view,'rod')) + Number(!hasFishingStock(view,'line'));
    if (!hasFishingStock(view,'rod') && !hasRing(view)) throw new Error('收集钓竿材料需要杉的手环');
    const recipe = chooseRecipe(view);
    requireRoom(view, missing ? missing + 2 : (recipe?.[2] === 2434 ? 2 : 1));
    for (const kind of ['rod','line'] as const) {
      view = idle(host);
      if (hasFishingStock(view,kind)) continue;
      if (kind === 'rod' && !hasRing(view)) throw new Error('收集钓竿材料需要杉的手环');
      host.notice(kind === 'rod' ? '前往收集竿材…' : '前往收集钓线材料…');
      const port = await travel(host,kind === 'rod' ? 'fishing-rod' : 'fishing-line',signal);
      view = idle(host);
      if (kind === 'rod' && !hasRing(view)) throw new Error('收集钓竿材料需要杉的手环');
      if (!hasFishingStock(view,kind)) {
        const before = tracked.map(id => count(view,id)), ring = hasRing(view);
        await host.gather(kind,port,signal); signal.throwIfAborted();
        view = idle(host);
        if (tracked.some((id,i) => finished.includes(id) ? count(view,id) !== before[i] : count(view,id) < before[i]) || (ring && !hasRing(view))) throw new Error('采集期间任务道具已变化');
        if (!hasFishingStock(view,kind)) throw new Error('未收到钓竿材料，采集已停止');
      }
    }
    host.notice('前往钓竿专家并等待白天…');
    const port = await travel(host,'fishing-craft',signal); view = idle(host);
    const coords = view.floor === 2000 ? [77,109] : view.floor === 4000 ? [77,93] : null;
    if (!coords) throw new Error('未到达钓竿专家所在村庄');
    const beforeDay = tracked.map(id => count(view,id)), hadRing = hasRing(view);
    const position = {floor:view.floor, x:view.x, y:view.y, corrected:view.corrected, revision:view.floorRevision};
    await host.waitForDay(signal); signal.throwIfAborted(); view = idle(host);
    if (view.floor !== position.floor || view.x !== position.x || view.y !== position.y || view.corrected !== position.corrected || view.floorRevision !== position.revision ||
        tracked.some((id,i) => finished.includes(id) ? count(view,id) !== beforeDay[i] : count(view,id) < beforeDay[i]) || (hadRing && !hasRing(view))) throw new Error('等待期间任务道具或位置已变化');
    const recipeNow = chooseRecipe(view);
    if (!recipeNow || bestRod(view) !== undefined) throw new Error('钓竿材料状态已变化');
    const [rodMaterial,lineMaterial,product] = recipeNow;
    requireRoom(view, product === 2434 ? 2 : 1);
    const added = await exchange(host,signal,port,coords[0],coords[1],'你拿那个材料来希望我','好了！完成了',[rodMaterial,lineMaterial],[product]);
    rod = {...added[0]}; rodId = product;
  }
  view = idle(host);
  if (rodId === undefined || bestRod(view) !== rodId) throw new Error('钓竿状态已变化');
  if (!rod) rod = {...items(view).filter(item => item.id === rodId && item.slot >= EQUIP_SLOTS).sort((a,b) => a.slot-b.slot)[0]};
  requireRoom(view,rewards[rodId].length - 1);
  if (view.floor !== 2000 && view.floor !== 4000) {
    host.notice('前往最近的钓鱼村庄…');
    await travel(host,'fishing-craft',signal); view = idle(host);
    if ((view.floor !== 2000 && view.floor !== 4000) || bestRod(view) !== rodId) throw new Error('村庄或钓竿状态已变化');
    requireRoom(view,rewards[rodId].length - 1);
  }
  const destination: FishingRoute = view.floor === 4000 ? 'fishing-elder-karu' : 'fishing-elder-marinas';
  host.notice('前往长老交付钓竿…');
  const port = await travel(host,destination,signal); view = idle(host);
  if (bestRod(view) !== rodId) throw new Error('钓竿状态已变化');
  requireRoom(view,rewards[rodId].length - 1);
  const expectedFloor = destination === 'fishing-elder-karu' ? 4000 : 2000;
  if (view.floor !== expectedFloor) throw new Error('未到达钓鱼长老所在村庄');
  const [x,y] = destination === 'fishing-elder-karu' ? [34,62] : [40,63];
  const added = await exchange(host,signal,port,x,y,'这正是我梦想已久的钓竿','在鱼网上抓到的鱼',[rodId],rewards[rodId]);
  return {rod, rewards: [...new Set(rewards[rodId])].map(id => ({item:added.find(item => item.id === id)!, count:rewards[rodId].filter(n => n === id).length}))};
}
