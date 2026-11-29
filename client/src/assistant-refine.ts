import { EQUIP_SLOTS, isRefiningMaterial, refiningSkill } from "./items.ts";
import { simplified } from "./localization.ts";
import type { Connection } from "./net.ts";
import type { InvItem, S2CInventory, S2CPets } from "./proto.gen.ts";

interface View { net: Connection; role: number; inventory: S2CInventory; pets: S2CPets; available: boolean }
interface Host {
  view(): View | null;
  run(before: View, pet: number, skill: number, slots: number[], signal: AbortSignal): Promise<InvItem | undefined>;
}

export function mountAssistantRefine(parent: HTMLElement, host: Host) {
  const doc = parent.ownerDocument;
  const card = doc.createElement("section");
  card.className = "assistant-tool";
  const heading = doc.createElement("h3");
  heading.textContent = "宠物精炼";
  const pet = doc.createElement("select"), material = doc.createElement("select");
  pet.setAttribute("aria-label","精炼宠物");
  material.setAttribute("aria-label","材料成分");
  const list = doc.createElement("div");
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "assistant-tool-button";
  button.textContent = "消耗选中材料并精炼";
  const summary = doc.createElement("p"), feedback = doc.createElement("p");
  feedback.className = "assistant-tool-message";
  feedback.setAttribute("role","status");
  card.append(heading,summary,pet,material,list,button,feedback);
  parent.append(card);

  let current: View | null = null;
  let active: AbortController | null = null;
  let groups = new Map<string, InvItem[]>();
  let hasRoom = false;
  const checked = () => Array.from(list.querySelectorAll<HTMLInputElement>("input:checked"));
  const option = (text: string, value: string) => {
    const node = doc.createElement("option"); node.textContent = text; node.value = value; return node;
  };

  function renderMaterials() {
    list.replaceChildren();
    if (material.hidden) return;
    for (const item of groups.get(material.value) ?? []) {
      const label = doc.createElement("label"), input = doc.createElement("input");
      label.className = "assistant-tool-check";
      input.type = "checkbox";
      input.value = String(item.slot);
      label.append(input, `第 ${item.slot - EQUIP_SLOTS + 1} 格 · ${simplified(item.name)}` + (item.pile > 1 ? ` ×${item.pile}` : ""));
      list.append(label);
    }
  }

  function render() {
    const chosenPet = pet.value, chosenMaterial = material.value;
    const candidates = current?.pets.pets?.filter(entry=>refiningSkill(entry)) ?? [];
    const inventory = current?.inventory.items ?? [];
    hasRoom = inventory.filter(item=>item.slot>=EQUIP_SLOTS).length < 45;
    groups = new Map();
    for (const item of inventory) {
      if (!isRefiningMaterial(item)) continue;
      if (!groups.has(item.alch)) groups.set(item.alch,[]);
      groups.get(item.alch)!.push(item);
    }
    pet.replaceChildren(...candidates.map(entry=>option(simplified(entry.freeName || entry.name),String(entry.slot))));
    if (candidates.some(entry=>String(entry.slot)===chosenPet)) pet.value = chosenPet;
    material.replaceChildren(...Array.from(groups).filter(([,items])=>items.length>=2).map(([name])=>option(simplified(name),name)));
    if (Array.from(material.options).some(entry=>entry.value===chosenMaterial)) material.value = chosenMaterial;
    pet.hidden = !candidates.length;
    material.hidden = pet.hidden || !material.options.length;
    summary.textContent = !current ? "进入角色后可使用宠物精炼。" : pet.hidden ? "需要会精炼的宠物。" :
      !hasRoom ? "请先腾出一格背包空间。" : material.hidden ? "至少准备两格相同成分的可精炼材料。" :
      "选择同一成分的材料。每格消耗一个，结果由本服结算。";
    renderMaterials();
  }

  function controls() {
    button.disabled = !current?.available || !!active || !hasRoom || pet.hidden || checked().length < 2;
    pet.disabled = material.disabled = !!active;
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

  material.addEventListener("change",()=> { renderMaterials(); controls(); });
  list.addEventListener("change",controls);
  button.addEventListener("click",async () => {
    refresh();
    if (button.disabled || !current) return;
    const before = current;
    const refiner = before.pets.pets.find(entry=>String(entry.slot)===pet.value);
    const skill = refiner && refiningSkill(refiner);
    if (!refiner || !skill) return;
    const slots = checked().map(input=>Number(input.value));
    const submitted = new AbortController();
    active = submitted;
    feedback.textContent = "正在等待本服精炼结果…";
    controls();
    try {
      const product = await host.run(before,refiner.slot,skill.slot,slots,submitted.signal);
      if (active === submitted) {
        const returned = product && before.inventory.items.some(item=>slots.includes(item.slot)&&item.id===product.id);
        feedback.textContent = product ? `本服返回 ${simplified(product.name)}${returned ? "（材料）" : ""}。` : "未确认精炼产物，请查看背包。";
      }
    } catch (error) {
      if (active === submitted) feedback.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      if (active === submitted) {
        active = null;
        renderMaterials();
        refresh();
      }
    }
  });
  render();
  refresh();
  return {refresh, get running() { return active !== null; }};
}
