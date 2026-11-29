import { EQUIP_SLOTS } from "./items.ts";
import { simplified } from "./localization.ts";
import type { Connection } from "./net.ts";
import type { InvItem, PetInfo, PetSkill, S2CInventory, S2CPets } from "./proto.gen.ts";

interface View { net: Connection; role: number; inventory: S2CInventory; pets: S2CPets; available: boolean }
interface Host {
  view(): View | null;
  run(before: View, pet: number, skill: number, target: InvItem, gems: InvItem[], limit: number,
    signal: AbortSignal): Promise<number | undefined>;
}

const inlaySkill = (pet: PetInfo) => pet.skills.find(skill => skill.func === "PETSKILL_Inslay");
const inlayLimit = (skill?: PetSkill) => Math.max(3, Math.min(25, Number.parseInt(skill?.option ?? "", 10) || 0));
const isBase = (item: InvItem) => item.inlay?.codes?.length === 25;
const isGem = (item: InvItem) => !!item.inlay?.gem;

export function confirmedInlays(before: InvItem, after: S2CInventory, gems: InvItem[], limit: number): number | undefined {
  const updated = after.items.find(item => item.id === before.id && item.slot === before.slot)?.inlay?.codes;
  const expected = before.inlay?.codes?.slice();
  if (!updated || !expected || updated.length !== 25) return;
  let count = 0;
  for (const gem of gems) {
    if (after.items.some(item => item.slot === gem.slot)) break;
    const slot = expected.indexOf("NULL");
    if (slot < 0 || slot >= limit || !gem.inlay?.gem) return;
    expected[slot] = gem.inlay.gem;
    count++;
  }
  if (gems.slice(count).some(gem => !after.items.some(item => item.slot === gem.slot && item.id === gem.id && item.pile === gem.pile))) return;
  return expected.every((code,index) => updated[index] === code) ? count : undefined;
}

export function mountAssistantInlay(parent: HTMLElement, host: Host) {
  const doc = parent.ownerDocument;
  const card = doc.createElement("section");
  card.className = "assistant-tool";
  const heading = doc.createElement("h3"), summary = doc.createElement("p"), details = doc.createElement("p");
  heading.textContent = "宠物镶宝石";
  const feedback = doc.createElement("p");
  feedback.className = "assistant-tool-message";
  feedback.setAttribute("role", "status");
  const pet = doc.createElement("select"), gear = doc.createElement("select"), list = doc.createElement("div");
  pet.setAttribute("aria-label", "镶宝石宠物");
  gear.setAttribute("aria-label", "精工装备");
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "assistant-tool-button";
  button.textContent = "消耗选中宝石并镶嵌";
  card.append(heading, pet, gear, summary, list, details, button, feedback);
  parent.append(card);

  let current: View | null = null;
  let active: AbortController | null = null;
  let gemRows: { item: InvItem; input: HTMLInputElement }[] = [];
  const option = (text: string, value: string) => {
    const node = doc.createElement("option"); node.value = value; node.textContent = text; return node;
  };
  const slot = (item: InvItem) => `第 ${item.slot - EQUIP_SLOTS + 1} 格 · ${simplified(item.name)}`;
  const selectedGear = () => current?.inventory.items.find(item => String(item.slot) === gear.value);
  const selectedPet = () => current?.pets.pets.find(entry => String(entry.slot) === pet.value);
  const selections = () => gemRows.filter(row => row.input.checked).map(row => row.item);
  const freeSlots = (target?: InvItem, limit = 3) => target?.inlay?.codes?.slice(0,limit).filter(code=>code==="NULL").length ?? 0;

  function renderGems() {
    list.replaceChildren();
    gemRows = [];
    if (!selectedGear() || !current || pet.hidden) return;
    for (const item of current.inventory.items.filter(isGem).sort((a,b)=>a.slot-b.slot)) {
      const label = doc.createElement("label"), input = doc.createElement("input");
      label.className = "assistant-tool-check";
      input.type = "checkbox";
      label.append(input, `${slot(item)} ×${item.pile}`);
      list.append(label);
      gemRows.push({item,input});
    }
  }

  function render() {
    const savedPet = pet.value;
    const pets = current?.pets.pets.filter(entry => inlaySkill(entry)) ?? [];
    const bases = current?.inventory.items.filter(isBase) ?? [];
    pet.replaceChildren(...pets.map(entry=>option(simplified(entry.freeName || entry.name),String(entry.slot))));
    if (pets.some(entry=>String(entry.slot)===savedPet)) pet.value = savedPet;
    gear.replaceChildren(option("选择背包内的精工装备", ""), ...bases.map(item=>option(slot(item),String(item.slot))));
    pet.hidden = !pets.length;
    gear.hidden = pet.hidden || !bases.length;
    renderGems();
  }

  function controls() {
    const target = selectedGear(), helper = selectedPet(), limit = inlayLimit(helper && inlaySkill(helper));
    const available = freeSlots(target,limit), gems = selections();
    const text = !current ? "进入角色后可镶嵌宝石。" : pet.hidden ? "需要会镶宝石的宠物。" :
      gear.hidden ? "背包里暂无精工装备。" : !target ? "请选择一件精工装备。" :
      `已用 ${limit - available}/${limit} 孔，可镶 ${available} 格宝石。`;
    if (summary.textContent !== text) summary.textContent = text;
    const consume = gems.length ? `本次将消耗 ${gems.length} 格（共 ${gems.reduce((sum,item)=>sum+item.pile,0)} 颗）宝石。` +
      (gems.some(item=>item.inlay?.hasMagic) ? "带咒术的宝石会替换装备咒术。" : "") : "每格占一孔，整格消耗。";
    if (details.textContent !== consume) details.textContent = consume;
    pet.disabled = gear.disabled = !!active;
    for (const {input} of gemRows) input.disabled = !!active || (!input.checked && gems.length >= available);
    button.disabled = !current?.available || !!active || !target || !helper || !gems.length || gems.length > available;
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

  const changeSelection = () => { renderGems(); controls(); };
  gear.addEventListener("change", changeSelection);
  pet.addEventListener("change", changeSelection);
  list.addEventListener("change", controls);
  button.addEventListener("click",async () => {
    refresh();
    const before = current, target = selectedGear(), helper = selectedPet(), skill = helper && inlaySkill(helper);
    if (button.disabled || !before || !target || !helper || !skill) return;
    const gems = selections();
    const submitted = new AbortController();
    active = submitted;
    feedback.textContent = "正在等待本服镶嵌结果…";
    controls();
    try {
      const count = await host.run(before,helper.slot,skill.slot,target,gems,inlayLimit(skill),submitted.signal);
      if (active === submitted) feedback.textContent = count === undefined ? "未确认镶嵌结果，请查看背包。" :
        count === gems.length ? `已确认镶嵌 ${count} 格宝石。` : `本服确认镶嵌 ${count} 格，请核对剩余宝石。`;
    } catch (error) {
      if (active === submitted) feedback.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      if (active === submitted) { active = null; renderGems(); refresh(); }
    }
  });
  render();
  refresh();
  return {refresh, get running() { return active !== null; }};
}
