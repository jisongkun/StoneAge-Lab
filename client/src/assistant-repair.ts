import { EQUIP_SLOTS } from "./items.ts";
import { simplified } from "./localization.ts";
import type { Connection } from "./net.ts";
import type { InvItem, PetInfo, S2CInventory, S2CPets } from "./proto.gen.ts";

interface View { net: Connection; role: number; inventory: S2CInventory; pets: S2CPets; available: boolean }
interface Host {
  view(): View | null;
  run(before: View, pet: number, skill: number, target: InvItem, material: InvItem, signal: AbortSignal): Promise<boolean>;
}

const repairSkill = (pet: PetInfo) => pet.skills.find(skill => skill.id === 540);
const canRepair = (item: InvItem) => !!item.repair && item.repair.durability > 0 && item.repair.durability * 5 < item.repair.maximum * 4;
const matches = (gear: InvItem, material: InvItem) => material.repair?.universal === true ||
  !!material.repair?.material && !!gear.repair?.parts?.includes(material.repair.material);

export function mountAssistantRepair(parent: HTMLElement, host: Host) {
  const doc = parent.ownerDocument;
  const card = doc.createElement("section");
  card.className = "assistant-tool";
  const heading = doc.createElement("h3"), summary = doc.createElement("p"), feedback = doc.createElement("p");
  heading.textContent = "宠物修复";
  feedback.className = "assistant-tool-message";
  feedback.setAttribute("role", "status");
  const select = (label: string) => {
    const node = doc.createElement("select"); node.setAttribute("aria-label", label); return node;
  };
  const pet = select("修复宠物"), gear = select("待修装备"), material = select("修复材料");
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "assistant-tool-button";
  button.textContent = "消耗材料并修复";
  card.append(heading, pet, gear, material, summary, button, feedback);
  parent.append(card);

  let current: View | null = null;
  let active: AbortController | null = null;
  const option = (text: string, value: string) => {
    const node = doc.createElement("option"); node.value = value; node.textContent = text; return node;
  };
  const slot = (item: InvItem) => `第 ${item.slot - EQUIP_SLOTS + 1} 格 · ${simplified(item.name)}`;
  const chosen = (select: HTMLSelectElement) => current?.inventory.items.find(item => String(item.slot) === select.value);

  function renderMaterials() {
    const target = chosen(gear);
    const usable = target ? current?.inventory.items.filter(item => matches(target, item)) ?? [] : [];
    material.replaceChildren(option("选择修复材料", ""), ...usable.map(item => option(`${slot(item)} ×${item.pile}`, String(item.slot))));
    material.hidden = gear.hidden || !target;
  }

  function render() {
    const selectedPet = pet.value;
    const pets = current?.pets.pets.filter(entry => repairSkill(entry)) ?? [];
    const damaged = current?.inventory.items.filter(canRepair) ?? [];
    pet.replaceChildren(...pets.map(entry => option(simplified(entry.freeName || entry.name), String(entry.slot))));
    if (pets.some(entry => String(entry.slot) === selectedPet)) pet.value = selectedPet;
    gear.replaceChildren(option("选择背包装备", ""), ...damaged.map(item => {
      const {durability, maximum} = item.repair!;
      const percent = Math.floor(durability * 1000 / maximum) / 10;
      return option(`${slot(item)} · 耐久 ${percent}%`, String(item.slot));
    }));
    pet.hidden = !pets.length;
    gear.hidden = pet.hidden || !damaged.length;
    renderMaterials();
  }

  function controls() {
    const target = chosen(gear), consumable = chosen(material);
    const text = !current ? "进入角色后可修复背包中的装备。" : pet.hidden ? "需要会修复的宠物。" :
      gear.hidden ? "背包里暂无耐久低于 80% 的可修装备。" : !target ? "请选择一件待修装备。" :
      material.options.length < 2 ? "背包里没有匹配材料或修复之石。" : consumable ?
      `修复将消耗整格材料（${consumable.pile} 件）。` : "请选择一格匹配材料。";
    if (summary.textContent !== text) summary.textContent = text;
    pet.disabled = gear.disabled = material.disabled = !!active;
    button.disabled = !current?.available || !!active || !pet.value || !target || !consumable;
  }

  function refresh() {
    const next = host.view();
    const changed = next?.net !== current?.net || next?.role !== current?.role;
    const redraw = changed || next?.inventory !== current?.inventory || next?.pets !== current?.pets;
    if (changed) {
      active?.abort(new Error("角色已变化"));
      active = null;
      feedback.textContent = "";
    }
    current = next;
    if (redraw) render();
    controls();
  }

  gear.addEventListener("change", () => { renderMaterials(); controls(); });
  material.addEventListener("change", controls);
  button.addEventListener("click", async () => {
    refresh();
    if (button.disabled || !current) return;
    const before = current, target = chosen(gear), consumable = chosen(material);
    const helper = before.pets.pets.find(entry => String(entry.slot) === pet.value);
    const skill = helper && repairSkill(helper);
    if (!helper || !skill || !target || !canRepair(target) || !consumable || !matches(target, consumable)) return;
    const submitted = new AbortController();
    active = submitted;
    feedback.textContent = "正在等待本服修复结果…";
    controls();
    try {
      const ok = await host.run(before, helper.slot, skill.slot, target, consumable, submitted.signal);
      if (active === submitted) feedback.textContent = ok ? "耐久已恢复到 100%。" : "未确认修复，请查看背包。";
    } catch (error) {
      if (active === submitted) feedback.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      if (active === submitted) { active = null; material.value = ""; refresh(); }
    }
  });
  render();
  refresh();
  return {refresh, get running() { return active !== null; }};
}
