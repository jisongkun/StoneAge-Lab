import { EQUIP_SLOTS } from "./items.ts";
import type { InvItem, QuestEntry } from "./proto.gen.ts";
import { runQuestSteps, type QuestPort, type QuestView } from "./quest-runner.ts";
import { parseQuestProgram } from "./quest-script.ts";

export interface GeyaLetterHost {
  quests(): readonly Pick<QuestEntry, "id" | "state">[];
  view(): QuestView | null;
  goto(destination: "geya-letter" | "geya-flower" | "geya-urimi"): Promise<QuestPort>;
  verify(predicate: () => boolean): Promise<boolean>;
  notice(message: string): void;
}
const shell = 2414, flower = 2424, letter = 2425, reply = 2426, bracelet = 1206;
const bagEnd = EQUIP_SLOTS + 45;

function bag(view: QuestView | null): InvItem[] {
  if (!view?.inventory || !Array.isArray(view.inventory.items ?? [])) throw new Error("背包数据不可用");
  const items = view.inventory.items ?? [];
  const slots = items.map(item => item.slot ?? 0);
  if (slots.some(slot => !Number.isInteger(slot) || slot < 0 || slot >= bagEnd) || new Set(slots).size !== slots.length) throw new Error("背包数据无效");
  return items.filter(item => item.slot >= EQUIP_SLOTS && item.slot < bagEnd);
}
function count(view: QuestView | null, id: number): number {
  return bag(view).filter(item => item.id === id).reduce((sum, item) => sum + (item.pile ?? 1), 0);
}
function idle(host: GeyaLetterHost): QuestView {
  const view = host.view();
  if (!view || view.moving || view.fighting || view.dialog || view.shop) throw new Error("请等待角色停下并关闭窗口");
  bag(view);
  return view;
}
function state(host: GeyaLetterHost): string | undefined { return host.quests().find(entry => entry.id === 7)?.state; }
async function dialogue(port: QuestPort, x: number, y: number, first: string, second: string, signal: AbortSignal): Promise<void> {
  const {steps, lines} = parseQuestProgram(`dir(${x},${y})\nwaitdlg("${first}")\nbutton("YES")\nwaitdlg("${second}")\nbutton("OK")`);
  await runQuestSteps(steps, port, signal, undefined, lines);
}
async function verified(host: GeyaLetterHost, signal: AbortSignal, check: () => boolean, message: string): Promise<void> {
  const ok = await host.verify(check);
  signal.throwIfAborted();
  if (!ok) throw new Error(message);
}

export async function runGeyaLetter(host: GeyaLetterHost, signal: AbortSignal): Promise<InvItem> {
  signal.throwIfAborted();
  const initial = idle(host), progress = state(host);
  if (progress && progress !== "可接" && progress !== "进行中") throw new Error("该角色已完成或无法接取书信任务");
  const shellCount = count(initial, shell);
  if (!shellCount) throw new Error("需要不可思议的贝壳");
  const [l, f, r, b] = [letter, flower, reply, bracelet].map(id => count(initial, id));
  if (b || l > 1 || f > 1 || r > 1 || (f && !l) || (r && (l || f)) || (progress !== "进行中" && (l || f || r))) throw new Error("任务道具状态不明确");
  const needed = progress !== "进行中" ? 2 : l && !f ? 1 : !l && !r ? 1 : 0;
  if (45 - bag(initial).length < needed) throw new Error("请先腾出足够的背包空位");
  const holdsShell = () => { const view = host.view(); return !!view?.inventory && count(view, shell) === shellCount; };
  const has = (id: number) => { const view = host.view(); return !!view?.inventory && count(view, id) === 1; };
  const absent = (id: number) => { const view = host.view(); return !!view?.inventory && count(view, id) === 0; };

  if (progress !== "进行中") {
    host.notice("前往乌力斯凯接取书信…");
    const port = await host.goto("geya-letter"); signal.throwIfAborted();
    await dialogue(port, 14, 10, "乌力乌力乌力乌力乌力乌力力", "谢谢！", signal);
    await verified(host, signal, () => state(host) === "进行中" && has(letter) && holdsShell(), "服务器尚未确认取得书信");
  }
  if (has(letter) && absent(flower)) {
    host.notice("前往乌力花店领取月光花…");
    const port = await host.goto("geya-flower"); signal.throwIfAborted();
    await dialogue(port, 44, 13, "我所卖的花在这洞窟中", "好吧。看在你的面子上", signal);
    await verified(host, signal, () => state(host) === "进行中" && has(letter) && has(flower) && holdsShell(), "服务器尚未确认取得月光花");
  }
  if (absent(reply)) {
    host.notice("前往乌力美交信并领取回信…");
    const port = await host.goto("geya-urimi"); signal.throwIfAborted();
    if (has(letter) && has(flower)) {
      await dialogue(port, 36, 34, "哇！月光花", "还附着一封信", signal);
      await verified(host, signal, () => state(host) === "进行中" && absent(letter) && absent(flower) && holdsShell(), "服务器尚未确认交付花和书信");
    }
    if (!absent(letter) || !absent(flower) || state(host) !== "进行中" || !holdsShell()) throw new Error("任务状态或道具已变化");
    await dialogue(port, 36, 34, "啊，你来了吗？", "那就拜托你了", signal);
    await verified(host, signal, () => state(host) === "进行中" && has(reply) && holdsShell(), "服务器尚未确认取得回信");
  }
  host.notice("返回乌力斯凯交付回信…");
  const port = await host.goto("geya-letter"); signal.throwIfAborted();
  idle(host);
  if (state(host) !== "进行中" || !has(reply) || !absent(bracelet) || !holdsShell()) throw new Error("任务状态或道具已变化");
  await dialogue(port, 14, 10, "上回真是谢谢你", "哇～太高兴了", signal);
  let reward: InvItem | undefined;
  await verified(host, signal, () => {
    const view = host.view();
    if (!view?.inventory || state(host) !== "已完成" || !holdsShell() || !absent(reply) || !has(bracelet)) return false;
    reward = bag(view).find(item => item.id === bracelet);
    return !!reward;
  }, "服务器尚未确认任务完成与红玉手环");
  return reward!;
}
