import type { AssistantPanes } from "./assistant.ts";
import type { InvItem, PetInfo, S2CBattleEnd, S2CBattleStart, S2CChatMsg, S2CEnterFloor, S2CInventory, S2CPets, S2CStatus } from "./proto.gen.ts";
import { batchPetNicknames, csvCell, levelOneEnemies, petLevelCap, petNickname, projectPet } from "./assistant-data.ts";
import { mountAssistantGuide } from "./assistant-guide.ts";
import { cookingSkill, isCookingMaterial } from "./items.ts";
import { simplified } from "./localization.ts";

interface Position { x: number; y: number }
interface Sight {
  name: string; sprite: number; floor: number; map: string; x: number; y: number;
  count: number; lowHp: number; highHp: number; at: number;
}
interface Progress { at: number; level: number; exp: number; nextExp: number; fame: string }
interface ChatLine { at: number; channel: string; from: string; text: string; role?: string }
interface RoleSummary { name: string; level: number; hp: number; maxHp: number; map: string }
interface Peer extends RoleSummary { at: number }
interface AssistantActions {
  renamePet(slot: number, name: string): boolean;
  renamePets(snapshot: S2CPets, names: readonly { slot: number; name: string }[]): Promise<number>;
  sendChat(channel: string, text: string): boolean;
  cook(petSlot: number, materials: readonly number[]): boolean;
}
type Packet =
  | { id: string; type: "role"; role: RoleSummary }
  | { id: string; type: "chat"; line: ChatLine }
  | { id: string; type: "leave" };

const channelNames = new Map([
  ["near", "附近"], ["party", "队伍"], ["family", "家族"], ["world", "世界"],
  ["allserv", "星球"], ["whisper", "私聊"], ["system", "系统"],
]);
const statNames = ["攻击", "防御", "敏捷", "耐久"];
const timestamp = new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const formatTime = (at: number) => timestamp.format(at);
const twoHours = 2 * 60 * 60 * 1000;

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = ""): HTMLElementTagNameMap[K] {
  const result = document.createElement(tag);
  result.textContent = text;
  if (className) result.className = className;
  return result;
}

function card(title: string, ...children: Node[]): HTMLElement {
  const result = node("section", "", "assistant-tool");
  result.append(node("h3", title), ...children);
  return result;
}

function action(text: string, run: () => void): HTMLButtonElement {
  const button = node("button", text, "assistant-tool-button");
  button.type = "button";
  button.addEventListener("click", run);
  return button;
}

function stats(values: number[], decimals = false): string {
  if (values.length !== 4) return "暂无数据";
  return values.map((value, index) => statNames[index] + " " + (decimals ? (value / 100).toFixed(2) : value)).join(" · ");
}

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch {
    return fallback;
  }
}

function saveLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 浏览器禁用存储时，当前会话仍然可用。
  }
}

function exportRows(name: string, rows: (number | string)[][]) {
  const url = URL.createObjectURL(new Blob(["\ufeff", rows.map(row => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const link = node("a");
  link.href = url;
  link.download = name + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 局域网 HTTP 或剪贴板权限不足时，走浏览器的选中文本复制。
  }
  const box = node("textarea");
  box.value = text;
  box.className = "assistant-copy-source";
  const active = document.activeElement;
  document.body.append(box);
  box.select();
  try {
    return document.execCommand("copy");
  } finally {
    box.remove();
    if (active instanceof HTMLElement) active.focus();
  }
}

export function mountAssistantTools(panes: AssistantPanes, actions: AssistantActions) {
  let characterID = 0;
  let startedAt = 0;
  let currentStatus: S2CStatus | undefined;
  let currentFloor: S2CEnterFloor | undefined;
  let encounters: Sight[] = [];
  let progress: Progress[] = [];
  let chat: ChatLine[] = [];
  let petState: PetInfo[] = [];
  let petSnapshot: S2CPets | undefined;
  let petBatchPending = false;
  let characterGeneration = 0;
  let materials: InvItem[] = [];
  const peers = new Map<string, Peer>();
  const instance = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  const bridge = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("stoneage-assistant-v1");
  const token = (suffix: string) => "sa:assistant:v1:" + characterID + ":" + suffix;

  const role = node("div");
  const roster = node("ul", "", "assistant-tool-rows");
  const share = node("input");
  share.type = "checkbox";
  share.disabled = !bridge;
  share.checked = readLocal("sa:assistant:share-tabs", false);
  const shareLabel = node("label", "", "assistant-tool-check");
  shareLabel.append(share, "合并已开启共享的游戏标签页");
  const roleMount = panes.character.querySelector("#assistant-character-data") ?? panes.character;
  roleMount.append(card("角色概况", role), card("多角色", shareLabel, roster));

  const petList = node("div");
  const petMessage = node("p", "", "assistant-tool-message");
  petMessage.setAttribute("role", "status");
  const petMount = panes.pets.querySelector("#assistant-pets-data") ?? panes.pets;
  petMount.append(card("宠物档案", petList, petMessage));

  const petBatchPreview = node("ul", "", "assistant-tool-rows");
  const petBatchStatus = node("p", "", "assistant-tool-message");
  petBatchStatus.setAttribute("role", "status");
  const petBatchButton = action("应用批量改名", async () => {
    const snapshot = petSnapshot;
    const names = snapshot ? batchPetNicknames(snapshot.pets ?? []) : [];
    if (!snapshot || !names.length || petBatchPending) return;
    const generation = characterGeneration;
    petBatchPending = true;
    petBatchStatus.textContent = "正在等待游戏确认…";
    renderPetBatch();
    try {
      const count = await actions.renamePets(snapshot, names);
      if (generation === characterGeneration) petBatchStatus.textContent = "已确认改名 " + count + " 只宠物。";
    } catch (error) {
      if (generation === characterGeneration) petBatchStatus.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      if (generation === characterGeneration) {
        petBatchPending = false;
        renderPetBatch();
      }
    }
  });
  petMount.append(card("按四围批量改名", petBatchPreview, petBatchButton, petBatchStatus));

  const cookPet = node("select");
  cookPet.setAttribute("aria-label", "料理宠物");
  const cookMaterials = node("div");
  const cookStatus = node("p", "", "assistant-tool-message");
  cookStatus.setAttribute("role", "status");
  const checkedMaterials = () => Array.from(cookMaterials.querySelectorAll<HTMLInputElement>("input:checked"));
  const cookButton = action("消耗选中材料并料理", () => {
    const slots = checkedMaterials().map(input => Number(input.dataset.slot));
    if (actions.cook(Number(cookPet.value), slots)) {
      for (const input of checkedMaterials()) input.checked = false;
      cookStatus.textContent = "料理已开始，请在游戏中查看结果。";
    } else {
      cookStatus.textContent = "当前无法料理，请检查是否仍拥有选中的宠物与材料。";
    }
    updateCookButton();
  });
  cookMaterials.addEventListener("change", updateCookButton);
  petMount.append(card("宠物料理", cookPet, cookMaterials, cookButton, cookStatus));

  const encounterRows = node("ul", "", "assistant-tool-rows");
  const progressRows = node("ul", "", "assistant-tool-rows");
  const currentBattle = node("p", "", "assistant-tool-message");
  const exportEncounters = action("导出遇敌", () => exportRows("一级宠遇敌记录", [
    ["宠物", "地图", "楼层", "X", "Y", "次数", "最低耐久", "最高耐久", "最近遇见"],
    ...encounters.map(row => [row.name, row.map, row.floor, row.x, row.y, row.count, row.lowHp, row.highHp, formatTime(row.at)]),
  ]));
  const exportProgress = action("导出成长", () => exportRows("角色成长记录", [
    ["时间", "等级", "本级经验", "升级所需", "声望"],
    ...progress.map(row => [formatTime(row.at), row.level, row.exp, row.nextExp, row.fame]),
  ]));
  const channel = node("select");
  channel.setAttribute("aria-label", "筛选聊天频道");
  channel.append(makeOption("", "全部频道"), ...Array.from(channelNames, ([key, name]) => makeOption(key, name)));
  const chatRows = node("ul", "", "assistant-tool-rows assistant-tool-chat");
  chatRows.setAttribute("aria-label", "聊天记录");
  const exportChat = action("导出聊天", () => exportRows("聊天记录", [
    ["时间", "频道", "角色标签页", "发送者", "内容"],
    ...filteredChat().map(line => [formatTime(line.at), channelNames.get(line.channel) ?? line.channel, line.role ?? "", simplified(line.from), simplified(line.text)]),
  ]));
  const sender = node("form", "", "assistant-tool-chat-form");
  const sendChannel = node("select");
  sendChannel.setAttribute("aria-label", "发送频道");
  sendChannel.append(...Array.from(channelNames).slice(0, 5).map(([key, name]) => makeOption(key, name)));
  const text = node("input");
  text.placeholder = "输入聊天内容";
  text.setAttribute("aria-label", "聊天内容");
  text.maxLength = 200;
  text.required = true;
  const send = node("button", "发送", "assistant-tool-button");
  const sendStatus = node("p", "", "assistant-tool-message");
  sendStatus.setAttribute("role", "status");
  sender.append(sendChannel, text, send);
  sender.addEventListener("submit", event => {
    event.preventDefault();
    const value = text.value.trim();
    if (!value) return;
    if (actions.sendChat(sendChannel.value, value)) {
      text.value = "";
      sendStatus.textContent = "已发出，结果以游戏聊天为准。";
    } else {
      sendStatus.textContent = "当前角色无法发送此频道的消息。";
    }
  });
  channel.addEventListener("change", renderChat);
  panes.records.append(
    card("一级宠遇敌", encounterRows, exportEncounters),
    card("角色成长记录", currentBattle, progressRows, exportProgress),
    card("聊天记录", channel, chatRows, sender, sendStatus, exportChat),
  );
  mountAssistantGuide(panes.records);

  function makeOption(value: string, text: string) {
    const option = node("option", text);
    option.value = value;
    return option;
  }

  function updateCookButton() {
    cookButton.disabled = !cookPet.value || checkedMaterials().length < 2;
  }

  function renderCooking() {
    const chosenPet = cookPet.value;
    const candidates = petState.filter(pet => cookingSkill(pet));
    cookPet.replaceChildren(...candidates.map(pet => makeOption(String(pet.slot), simplified(pet.freeName || pet.name))));
    if (candidates.some(pet => String(pet.slot) === chosenPet)) cookPet.value = chosenPet;
    cookPet.hidden = candidates.length === 0;
    const selected = new Set(checkedMaterials().map(input => input.value));
    cookMaterials.replaceChildren();
    if (!candidates.length || !materials.length) {
      cookMaterials.append(node("p", !candidates.length ? "需要学会料理的宠物。" : "背包里暂无料理材料。"));
    } else {
      for (const item of materials) {
        const label = node("label", "", "assistant-tool-check");
        const input = node("input");
        input.type = "checkbox";
        input.value = item.slot + ":" + item.id;
        input.dataset.slot = String(item.slot);
        input.checked = selected.has(input.value);
        label.append(input, simplified(item.name) + (item.pile > 1 ? " ×" + item.pile : ""));
        cookMaterials.append(label);
      }
    }
    updateCookButton();
  }

  function renderRole() {
    if (!currentStatus) {
      role.replaceChildren(node("p", "进入角色后显示状态。"));
      return;
    }
    const s = currentStatus;
    const activeMinutes = Math.max(0, Math.floor((Date.now() - startedAt) / 60000));
    const map = currentFloor ? simplified(currentFloor.name) : "地图加载中";
    const known = (s.detail ?? []).filter(detail => /^(声望|魅力|骑乘等级)/.test(simplified(detail)));
    role.replaceChildren(
      node("p", simplified(s.name) + " · " + s.level + " 级 · " + (s.trans ?? 0) + " 转"),
      node("p", map + " · 本次在线 " + activeMinutes + " 分钟"),
      node("p", "耐久 " + (s.hp ?? 0) + "/" + s.maxHp + " · 气力 " + (s.mp ?? 0) + "/" + (s.maxMp ?? 0)),
      node("p", "本级经验 " + (s.exp ?? 0) + "/" + (s.nextExp ?? 0)),
      ...known.map(detail => node("p", simplified(detail))),
    );
  }

  function renderRoster() {
    const limit = Date.now() - 90000;
    for (const [id, peer] of peers) if (peer.at < limit) peers.delete(id);
    roster.replaceChildren(...Array.from(peers.values(), peer => node("li",
      peer.name + " · " + peer.level + " 级 · " + peer.map + " · 耐久 " + peer.hp + "/" + peer.maxHp,
    )));
    if (!peers.size) roster.append(node("li", share.checked ? "暂无其他已开启共享的角色。" : "共享关闭。"));
  }

  function publishRole() {
    if (!share.checked || !bridge || !currentStatus) return;
    bridge.postMessage({ type: "role", id: instance, role: {
      name: simplified(currentStatus.name), level: currentStatus.level, hp: currentStatus.hp ?? 0,
      maxHp: currentStatus.maxHp, map: currentFloor ? simplified(currentFloor.name) : "地图加载中",
    } } satisfies Packet);
  }

  function detach() {
    bridge?.postMessage({ type: "leave", id: instance } satisfies Packet);
  }

  share.addEventListener("change", () => {
    saveLocal("sa:assistant:share-tabs", share.checked);
    if (share.checked) {
      publishRole();
    } else {
      detach();
      peers.clear();
      chat = chat.filter(line => !line.role);
      renderChat();
    }
    renderRoster();
  });
  bridge?.addEventListener("message", (event: MessageEvent<Packet>) => {
    const packet = event.data;
    if (!share.checked || !packet || typeof packet.id !== "string" || packet.id === instance) return;
    if (packet.type === "role" && packet.role) {
      const first = !peers.has(packet.id);
      peers.set(packet.id, { ...packet.role, at: Date.now() });
      renderRoster();
      if (first) publishRole();
    } else if (packet.type === "leave") {
      peers.delete(packet.id);
      renderRoster();
    } else if (packet.type === "chat" && characterID && packet.line?.role) {
      pushChat(packet.line);
    }
  });
  window.setInterval(() => {
    if (characterID) renderRole();
    if (share.checked) {
      renderRoster();
      publishRole();
    }
  }, 10000);
  window.addEventListener("pagehide", detach);

  function renderPets(message?: S2CPets) {
    const open = new Map(Array.from(petList.querySelectorAll<HTMLDetailsElement>("details[open]"), details => [
      details.dataset.petSlot, details.querySelector<HTMLInputElement>("input")?.value,
    ]));
    petList.replaceChildren();
    const list = message?.pets ?? [];
    if (!list.length) {
      petList.append(node("p", characterID ? "当前没有宠物。" : "进入角色后显示宠物。"));
      return;
    }
    for (const pet of list) renderPet(pet, open.has(String(pet.slot)), open.get(String(pet.slot)));
  }

  function renderPetBatch() {
    const names = batchPetNicknames(petSnapshot?.pets ?? []);
    petBatchPreview.replaceChildren(...names.map(({ slot, name }) => {
      const pet = petSnapshot!.pets.find(candidate => candidate.slot === slot)!;
      return node("li", simplified(pet.freeName || pet.name) + " → " + name);
    }));
    if (!names.length) petBatchPreview.append(node("li", characterID ? "暂无符合条件的宠物。" : "进入角色后预览可改名宠物。"));
    petBatchButton.disabled = petBatchPending || !names.length;
  }

  function renderPet(pet: PetInfo, open: boolean, targetLevel?: string) {
    const displayName = simplified(pet.freeName || pet.name);
    const initial = pet.ext?.init ?? [];
    const growth = pet.ext?.grow ?? [];
    const details = node("details");
    details.open = open;
    details.dataset.petSlot = String(pet.slot);
    const summary = node("summary", displayName + " · " + pet.level + " 级");
    details.append(summary,
      node("p", "当前：" + stats([pet.atk, pet.def, pet.agi, pet.maxHp])),
      node("p", "一级推算：" + stats(initial)),
      node("p", "每级预计：" + stats(growth, true)),
      node("p", "每级实际：" + stats(pet.ext?.real ?? [], true)),
    );
    if (initial.length === 4 && growth.length === 4) {
      const level = node("input");
      level.type = "number";
      level.min = String(pet.level);
      level.max = String(petLevelCap);
      level.value = targetLevel ?? String(Math.min(petLevelCap, Math.max(1, pet.level + 10)));
      level.setAttribute("aria-label", displayName + "预测等级");
      const prediction = node("p");
      const showPrediction = () => {
        const projected = level.validity.valid ? projectPet(initial, growth, level.valueAsNumber) : [];
        prediction.textContent = projected.length ? "普通成长估算：" + stats(projected) : "请输入有效预测等级。";
      };
      level.addEventListener("input", showPrediction);
      showPrediction();
      details.append(level, prediction);
    }
    const nickname = petNickname(initial);
    const shareText = displayName + " " + pet.level + "级｜一级推算 " + stats(initial) + "｜每级预计 " + stats(growth, true);
    const copy = action("复制四围", async () => {
      petMessage.textContent = await copyText(shareText) ? "已复制 " + displayName + " 的四围。" : "请手动复制：" + shareText;
    });
    details.append(copy);
    if (nickname && pet.canRename && nickname !== pet.freeName) {
      details.append(action("改名为 " + nickname, () => {
        if (!window.confirm("将 " + displayName + " 改名为 " + nickname + "？")) return;
        petMessage.textContent = actions.renamePet(pet.slot, nickname) ? "已发送改名请求，等待游戏确认。" : "当前无法改名。";
      }));
    }
    petList.append(details);
  }

  function filteredChat() {
    const cutoff = Date.now() - twoHours;
    return chat.filter(line => line.at >= cutoff && (!channel.value || channel.value === line.channel));
  }

  function renderChat() {
    const lines = filteredChat();
    chatRows.replaceChildren(...lines.slice(0, 80).map(line => node("li",
      [formatTime(line.at), line.role, channelNames.get(line.channel) ?? line.channel, line.from].filter(Boolean).join(" · ") + "：" + simplified(line.text),
    )));
    if (!lines.length) chatRows.append(node("li", "这个频道暂无消息。"));
    exportChat.disabled = !lines.length;
  }

  function pushChat(line: ChatLine) {
    chat = [line, ...chat.filter(row => row.at >= Date.now() - twoHours)].slice(0, 500);
    renderChat();
  }

  function renderRecords() {
    encounterRows.replaceChildren(...encounters.slice(0, 12).map(sight => node("li",
      sight.name + " · " + sight.map + " (" + sight.x + ", " + sight.y + ") · " + sight.count + " 次 · 耐久 " + sight.lowHp + "–" + sight.highHp,
    )));
    progressRows.replaceChildren(...progress.slice(0, 12).map(row => node("li",
      formatTime(row.at) + " · " + row.level + " 级 · 经验 " + row.exp + "/" + row.nextExp + (row.fame ? " · 声望 " + row.fame : ""),
    )));
    if (!encounters.length) encounterRows.append(node("li", "暂无普通野外遇敌记录。"));
    if (!progress.length) progressRows.append(node("li", "进入角色后记录等级和经验变化。"));
    exportEncounters.disabled = !encounters.length;
    exportProgress.disabled = !progress.length;
  }

  function clear() {
    characterGeneration++;
    if (characterID) detach();
    characterID = 0;
    currentStatus = undefined;
    currentFloor = undefined;
    encounters = [];
    progress = [];
    chat = [];
    petState = [];
    petSnapshot = undefined;
    petBatchPending = false;
    petBatchStatus.textContent = "";
    materials = [];
    cookStatus.textContent = "";
    petMessage.textContent = currentBattle.textContent = sendStatus.textContent = "";
    send.disabled = text.disabled = true;
    renderRole();
    renderPets();
    renderPetBatch();
    renderCooking();
    renderRecords();
    renderChat();
  }

  clear();
  renderRoster();
  return {
    clear,
    activate(id: number) {
      if (id === characterID) return;
      clear();
      characterID = id;
      startedAt = Date.now();
      encounters = readLocal(token("sightings"), []);
      progress = readLocal(token("progress"), []);
      send.disabled = text.disabled = false;
      renderPets();
      renderPetBatch();
      renderRecords();
    },
    status(status: S2CStatus) {
      if (!characterID) return;
      currentStatus = status;
      renderRole();
      publishRole();
      const fame = (status.detail ?? []).map(simplified).find(line => line.startsWith("声望 "))?.match(/^声望 (-?\d+)/)?.[1] ?? "";
      const row = { at: Date.now(), level: status.level, exp: status.exp ?? 0, nextExp: status.nextExp ?? 0, fame };
      const previous = progress[0];
      if (previous?.level === row.level && previous.exp === row.exp && previous.fame === row.fame) return;
      progress = [row, ...progress].slice(0, 200);
      saveLocal(token("progress"), progress);
      renderRecords();
    },
    pets(message: S2CPets) {
      if (!characterID) return;
      petState = message.pets ?? [];
      petSnapshot = message;
      renderPets(message);
      renderPetBatch();
      renderCooking();
    },
    inventory(message: S2CInventory) {
      if (!characterID) return;
      materials = (message.items ?? []).filter(isCookingMaterial);
      renderCooking();
    },
    floor(floor: S2CEnterFloor) {
      if (!characterID) return;
      currentFloor = floor;
      renderRole();
      publishRole();
    },
    chat(message: S2CChatMsg) {
      if (!characterID) return;
      const from = simplified(message.from || "");
      const localNotice = !from && (!message.channel || message.channel === "near");
      const privateTalk = localNotice && /^(?:你告诉[^：]+|[^：]+告诉你)：/.test(simplified(message.text));
      const kind = privateTalk ? "whisper" : localNotice ? "system" : message.channel;
      const line = { at: Date.now(), channel: kind, from, text: message.text };
      pushChat(line);
      if (share.checked && currentStatus && !localNotice && line.channel !== "whisper") {
        bridge?.postMessage({ type: "chat", id: instance, line: { ...line, role: simplified(currentStatus.name) } } satisfies Packet);
      }
    },
    battle(message: S2CBattleStart, position?: Position) {
      const floor = currentFloor;
      if (!characterID || !floor) return;
      const enemies = levelOneEnemies(message);
      if (!enemies.length) return;
      const { x, y } = position ?? floor;
      for (const enemy of enemies) {
        const name = simplified(enemy.name);
        const previous = encounters.find(row => row.sprite === enemy.sprite && row.name === name && row.floor === floor.floor && row.x === x && row.y === y);
        const next: Sight = previous ? {
          ...previous, count: previous.count + 1, lowHp: Math.min(previous.lowHp, enemy.minHp),
          highHp: Math.max(previous.highHp, enemy.maxHp), at: Date.now(),
        } : {
          name, sprite: enemy.sprite, floor: floor.floor, map: simplified(floor.name),
          x, y, count: 1, lowHp: enemy.minHp, highHp: enemy.maxHp, at: Date.now(),
        };
        encounters = [next, ...encounters.filter(row => row !== previous)].slice(0, 500);
      }
      saveLocal(token("sightings"), encounters);
      renderRecords();
    },
    battleEnd(message: S2CBattleEnd) {
      if (characterID) currentBattle.textContent = "最近战斗获得经验：" + (message.exp ?? 0);
    },
  };
}
