import { EQUIP_SLOTS } from "./items.ts";
import { simplified } from "./localization.ts";
import type { PetInfo, QuestEntry } from "./proto.gen.ts";
import { runQuestSteps, type QuestPort, type QuestView } from "./quest-runner.ts";
import { parseQuestProgram } from "./quest-script.ts";

export interface GeyaShellHost {
  quests(): readonly Pick<QuestEntry, "id" | "state">[];
  view(): QuestView | null;
  goto(destination: "geya-shell" | "geya-merchant"): Promise<QuestPort>;
  verify(predicate: () => boolean): Promise<boolean>;
  notice(message: string): void;
}

const shell = 2414;
const quest = 6;
const bagEnd = EQUIP_SLOTS + 45;

function checkedView(host: GeyaShellHost, requirePets = true): QuestView {
  const view = host.view();
  if (!view?.inventory || (requirePets && !view.pets) || view.moving || view.fighting || view.dialog || view.shop) {
    throw new Error("请等待角色、背包和宠物数据就绪，并关闭窗口");
  }
  const items = view.inventory.items ?? [];
  const pets = view.pets?.pets ?? [];
  if (!Array.isArray(items) || !Array.isArray(pets)) throw new Error("背包或宠物数据无效");
  const itemSlots = items.map(item => item.slot ?? 0), petSlots = pets.map(pet => pet.slot ?? 0);
  if (itemSlots.some(slot => !Number.isInteger(slot) || slot < 0 || slot >= bagEnd) || new Set(itemSlots).size !== itemSlots.length ||
      petSlots.some(slot => !Number.isInteger(slot) || slot < 0 || slot > 4) || new Set(petSlots).size !== petSlots.length) {
    throw new Error("背包或宠物栏数据无效");
  }
  return view;
}

function shells(view: QuestView): number {
  return (view.inventory?.items ?? []).filter(item => item.id === shell && item.slot >= EQUIP_SLOTS && item.slot < bagEnd)
    .reduce((count, item) => count + (item.pile ?? 1), 0);
}
function state(host: GeyaShellHost): string | undefined {
  return host.quests().find(entry => entry.id === quest)?.state;
}
async function dialogue(port: QuestPort, source: string, signal: AbortSignal): Promise<void> {
  const {steps, lines} = parseQuestProgram(source);
  await runQuestSteps(steps, port, signal, undefined, lines);
}

async function receiveShells(host: GeyaShellHost, signal: AbortSignal, check?: () => void): Promise<void> {
  host.notice("前往卡鲁它那村领取贝壳…");
  const port = await host.goto("geya-merchant");
  signal.throwIfAborted();
  check?.();
  await dialogue(port, 'dir(71,97)\nwaitdlg("我从玛丽娜丝来到这加鲁卡")\nbutton("YES")\nwaitdlg("你的癖好还真是与众不同")\nbutton("OK")', signal);
}

export async function runGeyaCollectShells(host: GeyaShellHost, signal: AbortSignal): Promise<number> {
  signal.throwIfAborted();
  const progress = state(host);
  if (progress !== "进行中" && progress !== "已完成") throw new Error("请先接取哥亚山贝壳委托");
  const target = progress === "进行中" ? 2 : 1;
  const check = () => {
    if (state(host) !== progress) throw new Error("贝壳任务状态已变化，请重新启动");
    const view = checkedView(host, false);
    const count = shells(view);
    const used = (view.inventory!.items ?? []).filter(item => item.slot >= EQUIP_SLOTS && item.slot < bagEnd).length;
    if (45 - used < Math.max(0, target - count)) throw new Error(`请先腾出 ${target - count} 个背包空位`);
    return count;
  };
  const before = check();
  if (before >= target) return before;
  await receiveShells(host, signal, () => {
    if (check() >= target) throw new Error("贝壳数量已变化，请重新启动");
  });
  if (!await host.verify(() => {
    const view = host.view();
    return state(host) === progress && !!view && shells(view) >= target;
  })) throw new Error("服务器尚未确认收到贝壳或任务状态已变化");
  signal.throwIfAborted();
  return check();
}

export async function runGeyaShell(host: GeyaShellHost, signal: AbortSignal, continueToLetters = false): Promise<PetInfo> {
  signal.throwIfAborted();
  const start = checkedView(host);
  const progress = state(host);
  if (progress && progress !== "可接" && progress !== "进行中") throw new Error("该角色已完成或无法接取贝壳任务");
  const items = start.inventory!.items ?? [];
  const pets = start.pets!.pets ?? [];
  if (pets.length >= 5) throw new Error("请先腾出一个宠物空位");
  const free = 45 - items.filter(item => item.slot >= EQUIP_SLOTS && item.slot < bagEnd).length;
  const incomingShells = Math.max(0, 2 - shells(start));
  const needed = continueToLetters ? Math.max(2, incomingShells + 1) : incomingShells;
  if (free < needed) throw new Error(`请先腾出 ${needed} 个背包空位`);

  if (progress !== "进行中") {
    host.notice("前往哥亚山接取贝壳任务…");
    const port = await host.goto("geya-shell");
    signal.throwIfAborted();
    await dialogue(port, 'dir(12,13)\nwaitdlg("想请教你一个问题")\nbutton("YES")\nwaitdlg("谢谢，那就麻烦你了")\nbutton("OK")', signal);
    if (!await host.verify(() => state(host) === "进行中")) throw new Error("服务器尚未确认接取贝壳任务");
  }
  signal.throwIfAborted();
  if (shells(checkedView(host)) < 2) {
    await receiveShells(host, signal);
    if (!await host.verify(() => { const view = host.view(); return !!view && shells(view) >= 2; })) throw new Error("服务器尚未确认收到两个贝壳");
  }
  signal.throwIfAborted();
  host.notice("返回哥亚山交付贝壳…");
  const port = await host.goto("geya-shell");
  signal.throwIfAborted();
  const before = checkedView(host);
  if (state(host) !== "进行中" || shells(before) < 2) throw new Error("任务状态或贝壳数量已变化");
  const beforeCount = shells(before);
  const occupied = new Set((before.pets!.pets ?? []).map(pet => pet.slot ?? 0));
  if (occupied.size >= 5) throw new Error("请先腾出一个宠物空位");
  await dialogue(port, 'dir(12,13)\nwaitdlg("上回托你找的贝壳")\nbutton("YES")\nwaitdlg("太感激你了")\nbutton("OK")', signal);
  let reward: PetInfo | undefined;
  const verified = await host.verify(() => {
    const view = host.view();
    if (!view?.inventory || !view.pets || state(host) !== "已完成" || shells(view) !== beforeCount - 1) return false;
    const candidates = (view.pets.pets ?? []).filter(pet => !occupied.has(pet.slot ?? 0) && simplified(pet.name) === "特洛昆" && pet.sprite === 100277 && pet.level === 1);
    reward = candidates.length === 1 ? candidates[0] : undefined;
    return !!reward;
  });
  signal.throwIfAborted();
  if (!verified || !reward) throw new Error("服务器尚未确认任务、贝壳和宠物奖励");
  return reward;
}
