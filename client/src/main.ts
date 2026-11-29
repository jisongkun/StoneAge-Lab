// H5 客户端入口。登录前的画面在 screens.ts，游戏画面在这里（FieldScreen）。

import { Assets } from "./assets.ts";
import { mountAssistant, verifiedKnowledgePreset, type AssistantAction } from "./assistant.ts";
import { mountAssistantKnowledge } from "./assistant-knowledge.ts";
import { resolveRuntimeURLs } from "./runtime-urls.ts";
import { mountAssistantTools } from "./assistant-tools.ts";
import { mountAssistantBattle } from "./assistant-battle.ts";
import { petNickname } from "./assistant-data.ts";
import { adultQuestComplete, type AdultQuestState } from "./quest-adult.ts";
import { runQuestSteps, type QuestPort } from "./quest-runner.ts";
import { shouldSkipGatheringEncounter, type GatheringSpot, type QuestBattleOutcome } from "./quest-farm.ts";
import { banditNpcs, type BanditFight } from "./quest-bandit.ts";
import type { S2CPetSkillResult } from "./proto.gen.ts";
import { friendshipQuest, mountQuestPanel } from "./quest-panel.ts";
import { yamQuestComplete } from "./quest-yam.ts";
import { herbQuestComplete } from "./quest-herb.ts";
import { Sound, setSfx } from "./audio.ts";
import { MAP_BGM } from "./soundtable.ts";
import { Connection, trafficRates } from "./net.ts";
import { Field, MIND_KEEP, MOVE, dirTo, type Label } from "./field.ts";
import { Renderer } from "./renderer.ts";
import { LineScreen, CharSelectScreen, LoginScreen, type App, type Screen, CG } from "./screens.ts";
import { FONT, FONT_FAMILY, FONT_SIZE, InputBox, Mouse, Ui, drawOverlay, fitOverlay, fitView, measure } from "./ui.ts";
import { FONT_PAL, Menus, saveSettings, settings } from "./menus.ts";
import { ACTION_KEYS } from "./actions.ts";
import { ETC, FieldPanel } from "./fieldpanel.ts";
import { BattleScreen } from "./battle.ts";
import { Shop } from "./shop.ts";
import { PetSkillShop, drawPetSelect } from "./petshop.ts";
import { BattlePetRotation } from "./pets.ts";
import { loadAi } from "./ai.ts";
import { EncounterMode, driveEncounter } from "./encounter-mode.ts";
import { AiMemory } from "./aismart.ts";
import type { AddressEntry, CharSummary, GmEntry, GmItem, PartyMember, QuestEntry, S2CBattleEnd, S2CFamilyStatus, S2CGmDetail, S2CInventory, S2CNpcWindow, S2CPets, S2CStatus, ServerGroup } from "./proto.gen.ts";

const params = new URLSearchParams(location.search);
const { assets: ASSETS, socket: WS_URL } = resolveRuntimeURLs(location);


const canvas = document.getElementById("view") as HTMLCanvasElement;
const overlay = document.getElementById("overlay") as HTMLCanvasElement;
const ctx2d = overlay.getContext("2d")!;
const renderer = new Renderer(canvas);
const assets = new Assets(ASSETS, renderer);
const audio = new Sound(ASSETS, () => settings); // 声音（audio.ts）
setSfx((no, x) => audio.se(no, x));
// 界面音效：这一帧放过开关窗口 / 错误等的声音，就不再放点击声 217（原版每个按钮只放一个声音）
let uiSeFrame = false, openPrev = 0;
function uiSe(no: number) { audio.se(no); uiSeFrame = true; }

// 战斗的背景音乐（battleproc.cpp BATTLE_SUBPROC_INIT）：头目 / 事件 / 决斗 6（伊甸 13，8519 楼 14），一般 5（伊甸 12）；
// 泪之海那几层一律 24。伊甸是指被打断的地图音乐是 15..21。
const TEAR_FLOORS = [817, 8007, 8101, 8100, 8027, 8028, 8029, 8015, 8113, 8114];
function battleBgm(boss: boolean, floor: number, fieldBgm: number): number {
  const eden = fieldBgm >= 15 && fieldBgm <= 21;
  if (TEAR_FLOORS.includes(floor)) return 24;
  if (boss) return floor === 8519 ? 14 : eden ? 13 : 6;
  return eden ? 12 : 5;
}
const mouse = new Mouse();
mouse.attach(canvas);
const ui = new Ui(assets, mouse);

// ---------------------------------------------------------------------------
// 游戏内时间与昼夜调色板（handletime.cpp）：一个 SA 日 = 5400 秒，分 1024「时」；
// 早晨 (700,930]、傍晚 (200,300]、夜晚 (300,700]，其余为白天，对应 0..3 号调色板；切换时用 3600 帧渐变。

const SA_ERA = 912766409 + 5400, SA_DAY = 5400;
let serverTimeAt = { server: Math.floor(Date.now() / 1000), local: performance.now() };
function saHour(now: number): number {
  const secs = serverTimeAt.server + (now - serverTimeAt.local) / 1000 - SA_ERA;
  return Math.floor(((secs % SA_DAY) + SA_DAY) % SA_DAY * 1024 / SA_DAY);
}
function timeZone(hour: number): number {
  if (700 < hour && hour <= 930) return 3;   // 早晨
  if (200 < hour && hour <= 300) return 1;   // 傍晚
  if (300 < hour && hour <= 700) return 2;   // 夜晚
  return 0;                                   // 白天
}
const PAL_CHANGE_MS = 3600 * (1000 / 60);
const pal = { from: 0, to: 0, at: -1e9, fixed: false };
function updatePalette(now: number, floorPalette: number) {
  const target = floorPalette >= 0 ? floorPalette : timeZone(saHour(now));
  // 进出固定调色板的楼层（房间）都直接切换：出房间时外面本来就是晚上，不能先亮一下再慢慢变暗；只有户外的昼夜交替才渐变
  const fixed = floorPalette >= 0;
  if (target !== pal.to) { pal.from = pal.to; pal.to = target; pal.at = fixed || pal.fixed ? -1e9 : now; }
  pal.fixed = fixed;
  const t = Math.min(1, (now - pal.at) / PAL_CHANGE_MS);
  renderer.paletteA = pal.from; renderer.paletteB = pal.to; renderer.paletteMix = t;
}

// ---------------------------------------------------------------------------
// 模态窗口：commonMsgWin（宽度随文字、居中、黄色ＯＫ）与 commonYesNoWindow

type Modal = { kind: "msg"; lines: string[]; then?: () => void } | { kind: "yesno"; text: string; then: (yes: boolean) => void }
  | { kind: "npc"; win: S2CNpcWindow; lines: string[] } | { kind: "shop" } | { kind: "petskill" };
let modal: Modal | null = null;

// 道具店（shop.ts）：回传照 NPC 窗口的 NpcWindowReply，data 是原版的字串
const BAG_SLOTS = 45, EQUIP_SLOTS = 9;
addEventListener("pagehide", (e) => { field?.saveSeen(); if (!e.persisted) renderer.dispose(); }); // 真的关掉页面时交还显存
const petSkillShop = new PetSkillShop();
const shop = new Shop({
  reply: (win, data) => app.net?.send({ t: "NpcWindowReply", id: win.id, seq: win.seq, button: 0, data }),
  gold: () => inventory.gold,
  level: () => selfStatus?.level ?? 1,
  freeSlots: () => BAG_SLOTS - inventory.items.filter((it) => it.slot >= EQUIP_SLOTS).length,
});

function wrap(text: string, max = 36): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n/)) {
    let line = "";
    for (const ch of para) {
      if (measure(line + ch) > max * 7) { out.push(line); line = ""; }
      line += ch;
    }
    out.push(line);
  }
  return out;
}

function drawModal() {
  // 输入框是 DOM 元素：窗口关掉（或换成别的窗口）就拿掉
  if (npcInput && !(modal?.kind === "npc" && (modal.win.kind === "wideinput" || modal.win.kind === "input"))) { npcInput.remove(); npcInput = null; }
  if (!modal) return;
  ui.hitBox(0, 0, 800, 600, "modal-block", false); // 挡住下面画面的点击
  if (modal.kind === "msg") {
    const width = Math.max(...modal.lines.map((l) => measure(l)), measure("ＯＫ"));
    const w = Math.floor(width / 64) + 2, h = Math.max(2, Math.ceil((modal.lines.length * 30 + 40) / 48));
    const x = Math.floor((800 - w * 64) / 2), y = Math.floor((600 - h * 48) / 2);
    ui.window(x, y, w, h);
    modal.lines.forEach((l, j) => ui.text(x + (w * 64 - measure(l)) / 2, y + j * 30 + 30, l, FONT.WHITE));
    const okY = y + modal.lines.length * 30 + 26;
    if (ui.textButton(x + (w * 64 - measure("ＯＫ")) / 2, okY, "ＯＫ", FONT.YELLOW, "modal-ok") || keyPressed.has("Enter")) {
      const then = modal.then; modal = null; then?.();
    }
  } else if (modal.kind === "npc") {
    drawNpcWindow(modal.win, modal.lines);
  } else if (modal.kind === "shop") {
    shop.draw(ui, keyPressed.has("Escape"));
    if (!shop.open) modal = null;
  } else if (modal.kind === "petskill") {
    const w = petSkillShop.win!;
    petSkillShop.draw(ui, keyPressed.has("Escape"), inventory.gold, pets?.pets ?? [],
      (data) => app.net?.send({ t: "NpcWindowReply", id: w.id, seq: w.seq, button: 0, data }));
    if (!petSkillShop.open) modal = null;
  } else {
    ui.image(CG.COMMON_WIN_YORO, 400, 300);
    ui.text(400 - measure(modal.text) / 2, 260, modal.text, FONT.WHITE);
    const yes = ui.button(CG.COMMON_YES_BTN, 400, 300, "modal-yes"), no = ui.button(CG.COMMON_NO_BTN, 400, 300, "modal-no");
    if (yes || no) { const then = modal.then; modal = null; then(yes); }
  }
}

/**
 * NPC 对话窗口（login.cpp serverWindowType0 / serverWindowType1），7×5 格居中：
 *   message：每行 20 像素，最多 8 行；select：每行 21 像素，第 selStartLine（没写时为 1）行起可点，回传第几个可选行（从 1 起）
 *   按钮依位元由左到右均分：OK「确  定」、CANCEL「取  消」、YES「确  定」、NO「取  消」；Esc 关闭（选单回传取消）
 */
const NPC_BTN = ["确  定", "取  消", "确  定", "取  消", "上一页", "下一页"];
function npcWindowLines(text: string, maxBytes = 40): string[] {
  // getStrSplit：按换行切开，每行最多 40 个半角宽（全角字算 2）
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "", w = 0;
    for (const ch of para) {
      const cw = ch.charCodeAt(0) > 0xff ? 2 : 1;
      if (w + cw > maxBytes) { out.push(line); line = ""; w = 0; }
      line += ch; w += cw;
    }
    out.push(line);
  }
  return out;
}
/**
 * 文字加输入行（serverWindowType0 mode 1）：input 是 WINDOW_MESSAGETYPE_MESSAGEANDLINEINPUT（7×5 格、每行 40 个半角宽，猜谜写答案），
 * wideinput 是 WIDEMESSAGEANDLINEINPUT（9×9 格、每行 58 个半角宽，传言板）。行距 20，可显示行数 = (高 − 56) ÷ 20，
 * 最后一行放按钮、倒数第二行放输入框；回传的 data 是输入的文字，输入框里按 Enter 等于按"确定"。
 */
let npcInput: InputBox | null = null;
function drawInputWindow(win: S2CNpcWindow, text: string) {
  const wide = win.kind === "wideinput";
  const W = wide ? 9 : 7, H = wide ? 9 : 5, len = wide ? 58 : 40, x = (800 - W * 64) / 2, y = (600 - H * 48) / 2;
  const total = Math.floor((H * 48 - 56) / 20), step = Math.floor((H * 48 - 56) / total), top = (H * 48 - total * 20) / 2;
  const tx = x + (W * 64 - len * 9) / 2, lineY = (i: number) => y + step * i + top;
  ui.window(x, y, W, H, "npc-win");
  const reply = (button: number) => {
    const data = npcInput?.value ?? "";
    modal = null;
    app.net?.send({ t: "NpcWindowReply", id: win.id, seq: win.seq, button, data });
  };
  if (!npcInput) {
    npcInput = new InputBox(canvas, tx, lineY(total - 2), len * 9, 16, { maxLength: len });
    npcInput.el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && win.buttons & 1) { e.stopPropagation(); reply(1); }
    });
    setTimeout(() => npcInput?.focus(), 0);
  }
  npcWindowLines(text, len).slice(0, total - 2).forEach((l, i) => { if (l) ui.text(tx, lineY(i), l, FONT.WHITE); });
  const bits = [0, 1, 2, 3, 4, 5].filter((i) => win.buttons & (1 << i)).slice(0, 4);
  const bw = W * 64 / (bits.length + 1);
  bits.forEach((bit, k) => {
    if (ui.text(x + bw * (k + 1) - 27, lineY(total - 1) + 8, NPC_BTN[bit], FONT.YELLOW, `npc-btn${bit}`)) reply(1 << bit);
  });
  if (keyPressed.has("Escape") && modal) modal = null;
}

/** WIDEMESSAGE（9×9 格、每行 58 个半角宽，强者表）：文字从上往下，最后一行放按钮 */
function drawWideWindow(win: S2CNpcWindow) {
  const W = 9, H = 9, len = 58, x = (800 - W * 64) / 2, y = (600 - H * 48) / 2;
  const total = Math.floor((H * 48 - 56) / 20), top = (H * 48 - total * 20) / 2, tx = x + (W * 64 - len * 9) / 2;
  ui.window(x, y, W, H, "npc-win");
  npcWindowLines(win.text, len).slice(0, total - 1).forEach((l, i) => { if (l) ui.text(tx, y + top + 20 * i, l, FONT.WHITE); });
  const reply = (button: number) => { modal = null; app.net?.send({ t: "NpcWindowReply", id: win.id, seq: win.seq, button, data: "" }); };
  const bits = [0, 1, 2, 3, 4, 5].filter((i) => win.buttons & (1 << i)).slice(0, 4);
  const bw = W * 64 / (bits.length + 1);
  bits.forEach((bit, k) => { if (ui.text(x + bw * (k + 1) - 27, y + top + 20 * (total - 1) + 8, NPC_BTN[bit], FONT.YELLOW, `npc-btn${bit}`)) reply(1 << bit); });
  if (keyPressed.has("Escape") && modal) modal = null;
}

function drawNpcWindow(win: S2CNpcWindow, lines: string[]) {
  if (win.kind === "wideinput" || win.kind === "input") { drawInputWindow(win, win.text); return; }
  if (win.kind === "widemessage") { drawWideWindow(win); return; }
  if (win.kind === "petselect") {
    // 宠物店选宠物（serverWindowType2）：Esc 关掉不回传
    drawPetSelect(ui, win, pets?.pets ?? [], (button, data) => {
      modal = null;
      if (button >= 0) app.net?.send({ t: "NpcWindowReply", id: win.id, seq: win.seq, button, data });
    }, keyPressed.has("Escape"));
    return;
  }
  const W = 7, H = 5, x = (800 - W * 64) / 2, y = (600 - H * 48) / 2;
  ui.window(x, y, W, H, "npc-win");
  const reply = (button: number, data = "") => { modal = null; app.net?.send({ t: "NpcWindowReply", id: win.id, seq: win.seq, button, data }); };
  let start = 1, body = lines;
  if (win.kind === "select" && /^[0-7]$/.test(lines[0] ?? "")) { start = Number(lines[0]); body = lines.slice(1); }
  if (win.kind === "select") {
    body.slice(0, 10).forEach((l, i) => {
      if (!l) return;
      ui.text(x + 44, y + 21 + i * 21, l, FONT.WHITE);
      if (i >= start && ui.hitBox(x + 41, y + 18 + i * 21, x + 41 + 366, y + 18 + i * 21 + 20, `npc-sel${i}`) && ui.clicked(`npc-sel${i}`)) reply(0, String(i - start + 1));
    });
  } else {
    body.slice(0, 8).forEach((l, i) => { if (l) ui.text(x + 44, y + 30 + i * 20, l, FONT.WHITE); });
  }
  const bits = [0, 1, 2, 3, 4, 5].filter((i) => win.buttons & (1 << i)).slice(0, 4);
  const bw = W * 64 / (bits.length + 1), by = win.kind === "select" ? 196 : 198;
  bits.forEach((bit, k) => {
    if (ui.text(x + bw * (k + 1) - 27, y + by, NPC_BTN[bit], FONT.YELLOW, `npc-btn${bit}`)) reply(1 << bit);
  });
  if (keyPressed.has("Escape") && modal) { if (win.kind === "select") reply(2); else modal = null; }
}

// ---------------------------------------------------------------------------

let activeEncounter: EncounterMode | null = null;
let reconnectEncounter: EncounterMode | null = null;

const app: App = {
  ui, canvas, net: null,
  groups: [] as ServerGroup[], lineName: "", chars: [] as CharSummary[], maxChars: 2,
  async connect() {
    if (app.net) return app.net;
    const c = new Connection(WS_URL);
    if (params.has("debug")) c.log = (d, m) => console.debug(d, m);
    c.onClose = (reason) => {
      if (app.net !== c) return;
      app.net = null;
      reconnectEncounter = activeEncounter;
      reconnectEncounter?.pause();
      activeEncounter = null;
      field = null;
      battle = null;
      app.go(new LoginScreen(app));
      app.message(`与服务器的连接中断：${reason}`);
      reloadIfStale();
    };
    c.on("Error", (m) => { if (m.code !== "rate") app.message(m.message); });
    c.on("CharListResult", (m) => { app.chars = m.chars; app.maxChars = m.maxChars; });
    c.on("EnterFloor", (m) => {
      floorRevision++;
      assistantTools.floor(m);
      // 換樓層時若戰鬥仍在進行（例如被打飛傳送回記錄點），不強行中斷戰鬥演出。
      // 地圖資訊已在背景更新，待戰鬥畫面自然播放完畢後由 finish 切回地圖，避免狀態殘留。
      if (!battle && !(screen instanceof FieldScreen)) app.go(new FieldScreen());
      chat(`来到了${m.name}。`, FONT.GREEN);
    });
    // 玩家发言用发言者在聊天设定里选的颜色（原版 TK 协议带 color）
    // 没有发言者的是系统文字（原版 CHAR_talkToCli(..., -1, ...)，如"交出某某。"），只显示内容
    // GM 指令选单：只有 GM 上线时服务端才发（config.yaml 的 gms）
    c.on("GmMenu", (m) => { gmItems = m.items; if (screen instanceof FieldScreen) screen.setGmMenu(m.items); });
    c.on("AccountInfo", (m) => { if (screen instanceof FieldScreen) screen.menus.setAccountInfo(m); });
    c.on("AccountResult", (m) => { chat(m.message, m.ok ? FONT.GREEN : FONT.RED); if (screen instanceof FieldScreen) screen.menus.accountResult(m.ok); });
    c.on("QuestLog", (m) => { questReady = true; questRevision++; questLog = m.quests ?? []; questAvail = m.available ?? []; if (screen instanceof FieldScreen) screen.setQuests(questLog); });
    c.on("GmList", (m) => { if (screen instanceof FieldScreen) screen.gmList(m.kind, m.entries); });
    c.on("GmDetail", (m) => { if (screen instanceof FieldScreen) screen.gmDetail(m); });


    c.on("ChatMsg", (m) => {
      assistantTools.chat(m);
      if (m.from === "GM" && !m.fromId && screen instanceof FieldScreen) screen.gmReply(m.text); // GM 指令的回应也列在 GM 窗口
      if (!m.from) { const tell = /^(.+?)告诉你：/.exec(m.text); if (tell) lastTell = tell[1]; } // 密语：记住对方，Ctrl+R 回话
      chat(m.from ? `${m.channel === "world" ? "[世界]" : m.channel === "family" ? "[族]" : ""}${m.from}：${m.text}` : m.text, FONT_PAL[m.color] ?? FONT.WHITE);
    });

    // 家族（lssproto_FM_recv 与 F 状态）
    const familyWnd = () => screen instanceof FieldScreen ? screen.menus.family : null;
    c.on("FamilyMsg", (m) => familyWnd()?.onMsg(m.text));
    c.on("FamilyStatus", (m) => { familyStatus = m; const w = familyWnd(); if (w) w.status = m; });
    c.on("Status", (m) => { selfStatus = m; assistantTools.status(m); });
    c.on("Inventory", (m) => { inventoryReady = true; inventory = m; if (screen instanceof FieldScreen) screen.setInventory(m); assistantTools.inventory(m); });
    c.on("Pets", (m) => { pets = m; if (screen instanceof FieldScreen) screen.setPets(m); assistantTools.pets(m); });
    c.on("PetSkillResult", (m) => { if (screen instanceof FieldScreen) screen.menus.items.mixResult(m.ok); });
    c.on("Flags", (m) => { etcFlag = m.flags; });
    // lssproto_PR_recv：离开（或被解散）时清掉队伍
    c.on("PartyResult", (m) => { if (m.request === 0 && m.ok) clearParty(); });
    // "N" 字串：空位清掉，只剩一个人时队伍没了
    c.on("PartyMember", (m) => {
      party[m.slot] = m.used ? m : null;
      if (!m.used && party.filter((p) => p).length <= 1) clearParty(); // 空位时才算剩几个人（kubun == 0）
      if (field) field.follower = partyActive() && party[0]?.id !== field.self?.id;
      questPanel.partyChanged();
    });
    c.on("HelpFlag", (m) => battle?.setHelp(m.on));
    // 决斗结束（RD）：回到地图后显示 DP 结果
    c.on("DuelResult", (m) => { pendingDuel = m; });
    // 交易（lssproto_TD_recv）
    const tradeWnd = () => screen instanceof FieldScreen ? screen.menus.trade : null;
    c.on("TradeOpen", (m) => { if (screen instanceof FieldScreen) screen.menus.openTrade(m.name); });
    c.on("TradeItem", (m) => { if (m.items[0]) tradeWnd()?.partnerItem(m.count, m.items[0]); });
    c.on("TradeGold", (m) => tradeWnd()?.partnerGold(m.amount));
    c.on("TradePet", (m) => { if (m.pets[0]) tradeWnd()?.partnerPet(m.pets[0]); });
    c.on("TradeState", (m) => tradeWnd()?.partnerState(m.state));
    c.on("TradeClose", () => tradeWnd()?.close());
    const menusOf = () => screen instanceof FieldScreen ? screen.menus : null;
    c.on("VendorSetup", (m) => menusOf()?.openVendorSetup(m.entries));
    c.on("VendorList", (m) => menusOf()?.openVendorList(m));
    c.on("VendorClose", () => menusOf()?.vendor.close(false));
    c.on("VendorDetail", (m) => menusOf()?.vendor.setDetail(m));
    // 名片匣与邮件（lssproto_AB / ABI / MSG_recv）
    const mailWnd = () => screen instanceof FieldScreen ? screen.menus.mail : null;
    c.on("AddressBook", (m) => { addressBook = m.entries; mailWnd()?.setBook(m.entries); });
    c.on("AddressUpdate", (m) => { for (const e of m.entries) addressBook[e.slot] = e; mailWnd()?.update(m.entries); });
    // 收到邮件：SE 101（netproc.cpp lssproto_MSG_recv）
    c.on("MailRecv", (m) => { audio.se(101); mailWnd()?.receive(m.index, m.date, m.text, m.petSprite >= 0 ? { sprite: m.petSprite, level: m.petLevel, name: m.petName } : null, m.itemImage); });
    c.on("BattleJoin", (m) => { if (battle) { battle.join(m); assistantBattle.join(m); } });
    // 战斗：遇敌时切到战斗画面，打完回到原来的地图画面
    c.on("BattleStart", (m) => {
      if (!(screen instanceof FieldScreen) || !field) return;
      assistantBattle.start(m);
      assistantTools.battle(m, field.self ? { x: field.self.x, y: field.self.y } : undefined);
      const back = screen;
      back.interruptPetRotation();
      back.pauseEncounter();
      field.target = null;
      // 快速战斗：留在地图画面、音乐不换，BattleScreen 只在背后跑（quickFrame）
      const quick = settings.quickBattle && !m.watch && !m.pvp;
      const owner = questBattles;
      const boss = owner?.boss;
      const self = field.self;
      const expectedBoss = m.event && boss && self && field.floor === boss.target.at.floor && self.x === boss.x && self.y === boss.y &&
        m.fighters.some(fighter => fighter.slot >= 10 && fighter.sprite === boss.target.enemy.sprite && fighter.name === boss.target.enemy.name);
      const questFight = owner && !owner.signal.aborted && owner.net === c && owner.field === field && owner.role === field.self?.id
        && !m.watch && !m.pvp && (!m.event || expectedBoss) ? owner : null;
      if (questFight && expectedBoss) boss.started = true;
      const isQuestBattle = () => !!questFight && !questFight.signal.aborted && questBattles === questFight;
      const skipEncounter = !!questFight?.spot && !!field.self
        && shouldSkipGatheringEncounter(questFight.spot, field.floor, field.self.x, field.self.y, m.fighters);
      // 遇敌：SE 215，地图音乐马上停（不淡出），记下来打完再从头播；环境音停掉
      const fieldBgm = audio.currentBgm, bgm = battleBgm(m.pvp || m.event, field.floor, fieldBgm);
      if (!quick) {
        audio.se(215);
        audio.ambientFrame([], 0);
        audio.playBgm(bgm);
      }
      battle = new BattleScreen({
        ui, assets, root: ASSETS,
        send: (kind, target, item = -1) => app.net?.send({ t: "BattleCommand", kind, target, item }),
        sendHelp: (on) => app.net?.send({ t: "BattleHelp", on }),
        // 抓到宠物：放一次 BGM 0，255 帧后战斗音乐从头再播（oft.cpp 8675 / 8732）
        captured: () => { audio.playBgm(0); setTimeout(() => { if (battle) audio.playBgm(bgm); }, 255 * 1000 / 60); },
        sendPet: (skill, target) => app.net?.send({ t: "BattlePetCommand", skill, target }),
        pets: () => pets,
        inventory: () => inventory,
        chat,
        auto: () => settings.autoBattle || quick || isQuestBattle(),
        autoEscape: () => skipEncounter && isQuestBattle(),
        quick: () => quick,
    names: () => settings.names,
        aiSettings: () => {
          const ai = loadAi(selfStatus?.name ?? "");
          return isQuestBattle() && ai.capture ? { ...ai, capture: false } : ai;
        },
        aiMemory: () => aiMemory(selfStatus?.name ?? ""),
        myAtk: () => selfStatus?.atk ?? 10,
        place: () => [field?.floor ?? -1, field?.self?.x ?? 0, field?.self?.y ?? 0],
        finish: (end) => {
          battle = null;
          // 战斗结束淡出，回到地图后原来的地图音乐从头播（之后照地图记号）
          if (!quick) audio.fadeOutBgm(() => audio.playBgm(fieldBgm));
          if (end && (end.levelUp > 0 || end.pets?.some((p) => p.levelUp > 0))) audio.se(211); // 升级（结果窗口）
          // 自动丢肉（AI_OtherSetting[0]）：战斗结束时把道具栏里的肉（图 24000..24044）都丢掉
          if ((settings.autoBattle || quick) && loadAi(selfStatus?.name ?? "").meat) {
            for (const it of inventory.items) if (it.slot >= 9 && it.image >= 24000 && it.image <= 24044) app.net?.send({ t: "ItemDrop", slot: it.slot });
          }
          if (!quick) app.go(back);
          if (pendingDuel) { back.showDuelResult(pendingDuel.delta, pendingDuel.dp); pendingDuel = null; }
          else if (end?.result === "win" && !quick && !isQuestBattle()) back.showResult(end); // 自动采集由任务页显示进度。
        },
      }, m);
      if (questFight) { questFight.screen = battle; questFight.skipped = skipEncounter; }
      const b = battle;
      // 戰鬥畫面物件註冊 leave 鉤子，保證在任何情境下切換離開戰鬥畫面皆會重置戰鬥狀態。
      if (!quick) app.go({
        frame: (now) => { if (field) updatePalette(now, field.palette); b.frame(now); },
        leave: () => { if (battle === b) { battle = null; assistantBattle.interrupt(); } },
      });
    });
    c.on("BattleTurn", (m) => { if (battle) { battle.onTurn(m); assistantBattle.turn(m); } });
    c.on("BattleEnd", (m) => {
      if (battle) assistantBattle.end(m);
      if (battle && questBattles?.screen === battle) questBattles.latest = { result: m.result, skipped: questBattles.skipped };
      assistantTools.battleEnd(m);
      const pvp = battle?.pvp ?? false;
      battle?.onEnd(m);
      // 原版开着"经验显示"时在聊天栏写：得到经验：[自己：N LvUp!]（决斗没有经验，只有 DP 的结果窗口）
      if (m.result === "win" && !pvp && settings.showExp) {
        let s = `得到经验：[自己：${m.exp}${m.levelUp > 0 ? " LvUp!" : ""}] `;
        for (const p of m.pets ?? []) s += `[${p.name}：${p.exp}${p.levelUp > 0 ? " LvUp!" : ""}] `;
        if (m.items?.length) s += `得到物品：[${m.items.map((n) => ` ${n} `).join("")}]`;
        chat(s.trim(), FONT.YELLOW);
      }
    });
    // 村民：说一句话（原版 CHAR_talkToCli，显示在聊天栏并冒头顶气泡）；告示牌：弹窗显示全文
    c.on("NpcWindow", (m) => {
      shop.close();
      if (familyWnd()?.onWindow(m)) { modal = null; return; }
      if (m.kind === "petskillshop") { petSkillShop.show(m); if (petSkillShop.open) modal = { kind: "petskill" }; return; }
      if (m.kind === "petskillslot") { petSkillShop.showSlots(m); modal = { kind: "petskill" }; return; }
      petSkillShop.close();
      npcInput?.remove(); npcInput = null; // 传言板翻页、留言后重发的窗口重新建输入框
      modal = { kind: "npc", win: m, lines: npcWindowLines(m.text) };
    });
    c.on("ShopWindow", (m) => { shop.show(m); modal = { kind: "shop" }; });
    c.on("NpcTalk", (m) => {
      if (m.window) { app.message(m.text); return; }
      chat(`${m.name}：${m.text}`, FONT.AQUA);
      const a = field?.actors.get(m.id);
      if (a) { a.speech = m.text; a.speechUntil = performance.now() + 6000; }
    });
    const hello = await c.once("Hello");
    serverTimeAt = { server: hello.serverTime, local: performance.now() };
    app.net = c;
    return c;
  },
  disconnect() { const c = app.net; app.net = null; c?.close(); },
  go(s: Screen) {
    screen.leave?.(); screen = s; s.enter?.();
    audio.ambientFrame([], 0); // 离开地图画面（登出、断线）：海浪、风声等循环的环境音停掉，不然在选人物画面还一直响
    // 选人物的画面放 BGM 2（login.cpp 1672），回到标题、选线路淡出（原版标题、选线路都没有音乐）
    if (s instanceof CharSelectScreen) { if (audio.currentBgm !== 2) audio.playBgm(2); }
    else if (s instanceof LoginScreen || s instanceof LineScreen) audio.fadeOutBgm();
    if (s instanceof CharSelectScreen || s instanceof LoginScreen || s instanceof LineScreen) {
      assistantTools.clear();
      assistantBattle.reset();
      questPanel.cancel("已离开当前角色，任务停止");
    }
  },
  message(text, then) { modal = { kind: "msg", lines: wrap(text), then }; },
  confirm(text, then) { modal = { kind: "yesno", text, then }; },
  enterGame(id) {
    if (!app.net) return;
    assistantTools.activate(id);
    clearParty();
    field = new Field(assets, app.net);
    field.hideOthers = settings.hideOthers;
    field.showNames = settings.names;
    selfStatus = null;
    pets = null;
    mailPetNo = -1;
    questLog = [];
    questAvail = [];
    questReady = inventoryReady = false;
    inventory = {t:"Inventory", gold:0, items:[]};
    battle = null;
    gmItems = [];
    chatLog.length = 0;
    audio.fadeOutBgm(); // 选好人物：选人物的音乐淡出（PROC_CHAR_LOGIN_START）
    app.net.send({ t: "CharEnter", id });
  },
};

// ---------------------------------------------------------------------------
// 游戏画面

let field: Field | null = null;
let battle: BattleScreen | null = null;
let questBattles: {
  net: Connection; field: Field; role: number; signal: AbortSignal; screen: BattleScreen | null;
  spot: GatheringSpot | null; skipped: boolean; latest: QuestBattleOutcome | null;
  boss: { target: BanditFight; x: number; y: number; started: boolean } | null;
} | null = null;
let selfStatus: S2CStatus | null = null;
let inventory: S2CInventory = { t: "Inventory", gold: 0, items: [] };
let pets: S2CPets | null = null; // 宠物栏（原版 pet[5] 与 pc.battlePetNo）
// 组队（原版 party[5] 与 partyModeFlag）：0 是队长，空位是 null；etcFlag 是 FS 开关
const party: (PartyMember | null)[] = [null, null, null, null, null];
let etcFlag = 0;
let mailLamp = false; // 有没看过的邮件（CG_FIELD_MAIL_LAMP 闪）
let mailPetNo = -1;   // 邮件宠物（pc.mailPetNo，只在客户端）
let pendingDuel: { delta: number; dp: number } | null = null; // RD：决斗打完要显示的 DP
let addressBook: AddressEntry[] = [];
let familyStatus: S2CFamilyStatus | null = null; // F 状态（家族、职位、频道）
let gmItems: GmItem[] = []; // GM 指令选单（不是 GM 时是空的）
let questLog: QuestEntry[] = []; // 任务日志（QuestLog，上线与旗标变动时服务端送）
let questAvail: QuestEntry[] = []; // 可以接的任务（QuestLog.available）
// 智能战斗学到的伤害：每个角色一份（换角色时换）
let aiMem: AiMemory | null = null;
function aiMemory(name: string): AiMemory {
  if (!aiMem || aiMem.name !== name) aiMem = new AiMemory(name);
  return aiMem;
}
function partyActive(): boolean { return party.some((p) => p !== null); }
function clearParty() { party.fill(null); if (field) field.follower = false; }
/** F12 截图（gamemain.cpp snapShot：screenshot\\sa年月日_序号.bmp；浏览器里存成 PNG 下载） */
function snapShot() {
  try {
    const c = document.createElement("canvas");
    c.width = canvas.width; c.height = canvas.height;
    const g = c.getContext("2d")!;
    g.drawImage(canvas, 0, 0);
    g.drawImage(overlay, 0, 0, c.width, c.height);
    const d = new Date(), p = (n: number) => String(n).padStart(2, "0");
    download(`sa${p(d.getFullYear() % 100)}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`, c.toDataURL("image/png"));
  } catch (e) { console.error(e); }
}

function download(name: string, href: string) {
  const a = document.createElement("a");
  a.href = href; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}

/** 对话储存（netproc.cpp SaveChatData）：浏览器里存成一个文字文件下载 */
function saveChatFile() {
  const d = new Date(), p = (n: number) => String(n).padStart(2, "0");
  const blob = new Blob([chatSaved.join("\\n") + "\\n"], { type: "text/plain;charset=utf-8" });
  download(`chat${p(d.getFullYear() % 100)}${p(d.getMonth() + 1)}${p(d.getDate())}.txt`, URL.createObjectURL(blob));
  chatSaved.length = 0;
}

const chatLog: { text: string; color: string }[] = [];
let chatScroll = 0;            // 聊天栏往前翻了几行（新讯息来时回到最新，chat.cpp NowChatLine）
const chatHistory: string[] = []; // 输入历史（MAX_CHAT_HISTORY 64）
const chatSaved: string[] = [];   // 对话储存开着时记下的讯息（netproc.cpp SaveChatData：[时:分:秒]内容），关掉时存成文件
function chat(text: string, color: string = FONT.WHITE) {
  for (const line of wrap(text, 96)) chatLog.push({ text: line, color }); // 聊天栏宽约 680 像素，长句折行
  while (chatLog.length > 200) chatLog.shift(); // MAX_CHAT_LINE
  chatScroll = 0;
  if (etcFlag & ETC.SAVE) { const d = new Date(), p = (n: number) => String(n).padStart(2, "0"); chatSaved.push(`[${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}]${text}`); }
}

/** 断线后（多半是服务端重启换了新版）查 index.html 里 main.js 的版本号，和现在跑的不一样就整页重新载入：
 *  不然回到登录页再登录跑的还是旧代码。版本号由 client/build.mjs 写进 index.html 与各模块的 ?v=。 */
function reloadIfStale() {
  const cur = /[?&]v=([A-Za-z0-9]+)/.exec(import.meta.url)?.[1];
  if (!cur) return;
  fetch("index.html", { cache: "no-store" }).then((r) => r.text()).then((html) => {
    const v = /main\.js\?v=([A-Za-z0-9]+)/.exec(html)?.[1];
    if (v && v !== cur) location.reload();
  }).catch(() => { /* 服务端还没起来：下次断线再查 */ });
}

const keys = new Set<string>();
let wheel = 0; // 这一帧滚轮滚了几格（正数往下）
addEventListener("wheel", (e) => { if (!assistant.owns(e.target)) wheel += Math.sign(e.deltaY); }, { passive: true });
const keyPressed = new Set<string>(); // 本帧刚按下的键
/** 心情图示（oft/sys2.cpp：Alt + 键 → SPR_*）：Q 爱心 W 心碎 E 剪刀 R 石头 T 布 Y 尖叫 U 问号 I 青筋 O 乌云 P 汗 A 沉默 S 睡觉 D 咖啡 F 灯泡 G 强调 H 钱 J PK */
const MIND_KEYS: Record<string, number> = { q: 101296, w: 101297, e: 101300, r: 101301, t: 101302, y: 101299, u: 101289, i: 101292, o: 101293, p: 101298,
  a: 101291, s: 101290, d: 101294, f: 101295, g: 101288, h: 101303, j: 101304 };

addEventListener("keydown", (e) => {
  if (assistant.owns(e.target)) return;
  keyPressed.add(e.ctrlKey ? `Ctrl+${e.key.toLowerCase()}` : e.key);
  if (e.altKey && !e.ctrlKey && screen instanceof FieldScreen && document.activeElement?.tagName !== "INPUT" && MIND_KEYS[e.key.toLowerCase()]) {
    e.preventDefault();
    screen.sendMind(MIND_KEYS[e.key.toLowerCase()]);
  }
  if (e.key === "F11" && screen instanceof FieldScreen) { e.preventDefault(); settings.names = !settings.names; saveSettings(); } // nameOverTheHeadFlag
  if (e.key === "F12" && screen instanceof FieldScreen) { e.preventDefault(); snapShot(); }
  // 游戏里 Ctrl+S 是状态窗口、Ctrl+M 是地图、Ctrl+P 是宠物（原版 JOY_CTRL_S / JOY_CTRL_M / JOY_CTRL_P），不能让浏览器弹出"保存网页""打印"
  if (screen instanceof FieldScreen && e.ctrlKey && ["s", "i", "m", "p", "a", "t", "w", "q", "e", "r", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "-", "=", "\\"].includes(e.key.toLowerCase())) e.preventDefault(); // Ctrl+R 是密语回话，不能让浏览器重载
  if (screen instanceof FieldScreen && document.activeElement?.tagName !== "INPUT" && e.key.startsWith("Arrow")) {
    keys.add(e.key); e.preventDefault();
  }
});
addEventListener("keyup", (e) => keys.delete(e.key));
addEventListener("blur", () => keys.clear());
document.addEventListener("focusin", (e) => { if (assistant.owns(e.target)) keys.clear(); });

function keyDir(): number {
  const u = keys.has("ArrowUp"), d = keys.has("ArrowDown"), l = keys.has("ArrowLeft"), r = keys.has("ArrowRight");
  if (u && r) return 5; if (u && l) return 3; if (d && r) return 7; if (d && l) return 1;
  if (u) return 4; if (d) return 0; if (l) return 2; if (r) return 6;
  return -1;
}

class FieldScreen implements Screen {
  private input: InputBox | null = null;
  private channel: "near" | "party" | "family" | "world" | "allserv" = "near";
  private talkTarget: number | null = null;
  private moveMode = false; // 原版 MOUSE_CURSOR_MODE_MOVE
  private moveTick = 0;
  private turnAt = 0;
  private menus = new Menus(ui, {
    get status() { return selfStatus; },
    party: () => party,
    selfId: () => field?.self?.id ?? -1,
    trade: (cmd, slot, amount) => app.net?.send({ t: "Trade", cmd, slot, amount }),
    vendor: (cmd, title, kinds, slots, prices) => app.net?.send({ t: "Vendor", cmd, title, kinds, slots, prices }),
    partyKick: (slot) => app.net?.send({ t: "PartyKick", slot }),
    accountReq: () => app.net?.send({ t: "AccountInfoReq" }),
    changePassword: (old, password) => app.net?.send({ t: "ChangePassword", old, password }),
    changeSecret: (password, secret) => app.net?.send({ t: "ChangeSecret", password, secret }),
    action: (no) => { const s = field?.self; if (s) { app.net?.send({ t: "Action", x: s.x, y: s.y, action: no }); s.setAct(no); } },
    emote: (spr) => { if (field?.self) field.self.emote = spr; },
    planet: () => app.lineName,
    mailPet: () => mailPetNo,
    setMailPet: (s) => { mailPetNo = s; },
    mailSend: (index, text) => app.net?.send({ t: "MailSend", index, text }),
    petMail: (index, pet, item, text) => app.net?.send({ t: "PetMail", index, pet, item, text }),
    cardDelete: (index) => app.confirm("确定要删除这张名片吗？", (yes) => { if (yes) app.net?.send({ t: "CardDelete", index }); }),
    mailLamp: (on) => { mailLamp = on; },
    chat,
    returnHome: () => app.net?.send({ t: "ReturnHome" }),
    statUp: (stat) => app.net?.send({ t: "StatUp", stat }),
    itemMove: (from, to) => app.net?.send({ t: "ItemMove", from, to }),
    itemUse: (slot, target) => app.net?.send({ t: "ItemUse", slot, target }),
    magicUse: (slot, target) => { audio.se(100); app.net?.send({ t: "MagicUse", slot, target }); },
    dropGold: (amount) => app.net?.send({ t: "GoldDrop", amount }),
    itemDrop: (slot, name) => app.confirm(`要丢掉${name}吗？`, (yes) => { if (yes) app.net?.send({ t: "ItemDrop", slot }); }),
    petItem: (pet, from, to) => app.net?.send({ t: "PetItemEquip", pet, from, to }),
    petSkill: (pet, skill, data) => app.net?.send({ t: "PetSkillUse", pet, skill, data }),
    petState: (slot, state) => app.net?.send({ t: "PetState", slot, state }),
    petRename: sendPetRename,
    petRide: (slot) => app.net?.send({ t: "PetRide", slot }),
    // _DROPPETWND：丢出前先问（原版 CG_DROPWND 上的"确定要丢出你的宠物吗？"），骑着的、绑定的由服务端拒绝；丢出的宠物放在地上
    petDrop: (slot) => app.confirm("确定要丢出你的宠物吗？", (yes) => { if (yes) app.net?.send({ t: "PetDrop", slot }); }),
    canvas,
    logout: () => {
      reconnectEncounter = activeEncounter = null;
      app.net?.send({ t: "Logout" });
      field = null;
      battle = null;
      app.go(new CharSelectScreen(app));
    },
    settingsChanged: applyGameSettings,
    field: () => field,
    assets, root: ASSETS,
    family: (text) => app.net?.send({ t: "Family", text }),
    fmReply: (win, button, data) => app.net?.send({ t: "NpcWindowReply", id: win.id, seq: win.seq, button, data }),
    walking: () => !!field?.self?.moving(performance.now()),
    esc: () => keyPressed.has("Escape"),
    currentBgm: () => audio.currentBgm,
    uiSe,
    autoEncount: () => this.autoEncount,
    setAutoEncount: (on) => this.setAutoEncount(on),
    gmSend: (text) => app.net?.send({ t: "GmCommand", text }),
    gmList: (kind) => app.net?.send({ t: "GmListReq", kind }),
    gmDetail: (kind, id) => app.net?.send({ t: "GmDetailReq", kind, id }),
    questReq: () => app.net?.send({ t: "QuestReq" }),
    place: () => [field?.floor ?? -1, field?.self?.x ?? 0, field?.self?.y ?? 0],
  });
  private seenSavedAt = 0;
  private enc: EncounterMode | null = null;
  private encCorrections = 0;
  private petRotation: BattlePetRotation | null = null;

  get autoEncount() { return this.enc !== null; }
  get autoCapture() { return !!selfStatus && this.menus.ai.captureEnabled(selfStatus.name); }

  canUseAssistantControls() {
    return !!field?.self && !!selfStatus && !battle && !modal && !this.input && !this.chatWnd
      && !this.menus.trade.open && !this.menus.vendor.open && !this.menus.gm.open;
  }

  requestQuestMix(pet: number, skill: number, slots: readonly number[]) {
    return this.menus.items.requestScriptMix(pet, skill, slots);
  }

  finishQuestMix(pet: number, skill: number) {
    this.menus.items.finishScriptMix(pet, skill);
  }

  prepareQuestAutomation() {
    reconnectEncounter = null;
    this.stopEncounter();
    this.talkTarget = null;
    this.moveMode = false;
  }

  assistantAction(action: Exclude<AssistantAction, "sound">) {
    if (!this.canUseAssistantControls()) return false;
    switch (action) {
      case "encounter": this.setAutoEncount(!this.autoEncount); break;
      case "autoBattle": this.menus.toggleAuto(); break;
      case "quickBattle": this.menus.toggleQuick(); break;
      case "capture": this.menus.ai.toggleCapture(selfStatus!.name); break;
      case "gameSettings": this.menus.toggleSystem(); break;
      case "battleSettings":
        this.menus.systemOpen = false;
        this.menus.ai.show(selfStatus?.name ?? "");
        break;
      case "petWindow": this.menus.togglePets(); break;
    }
    return true;
  }

  pauseEncounter() { this.enc?.pause(); }

  interruptPetRotation() {
    if (!this.petRotation?.waiting) return;
    this.menus.petWnd.autoRotate = false;
    this.petRotation = null;
    this.stopEncounter();
    chat("满级换宠停止：操作被中断", FONT.RED);
  }

  private stopEncounter() {
    if (this.petRotation?.waiting) {
      this.menus.petWnd.autoRotate = false;
      this.petRotation = null;
    }
    if (this.enc && field && this.enc.owns(field.target)) field.target = null;
    if (activeEncounter === this.enc) activeEncounter = null;
    this.enc = null;
  }

  private setAutoEncount(on: boolean) {
    this.stopEncounter();
    reconnectEncounter = null;
    const s = field?.self, status = selfStatus;
    if (on && s && field && status && status.name === s.name) {
      const ai = loadAi(status.name), auto = ai.encounterDir === -1;
      this.enc = new EncounterMode(status.name, field.floor, s.x, s.y,
        auto ? (s.dir + 4) & 7 : ai.encounterDir, ai.encounterDistance, ai.encounterIntervalMs, auto);
      this.encCorrections = field.corrections;
      activeEncounter = this.enc;
    }
    chat(this.enc ? "开始自动遇敌！" : "停止自动遇敌！", FONT.RED);
  }

  private encountFrame(f: Field, now: number) {
    const s = f.self, status = selfStatus;
    if (!s || !status) return;
    if (this.menus.petWnd.autoRotate && !this.petRotation) this.petRotation = new BattlePetRotation(status.name);
    else if (!this.menus.petWnd.autoRotate && this.petRotation) {
      if (this.petRotation.waiting) this.stopEncounter();
      this.petRotation = null;
    }
    if (!this.enc && reconnectEncounter) {
      const candidate = reconnectEncounter;
      // 新场景的地图块和角色状态到齐后才尝试恢复，不使用断线前的坐标。
      const view = f.floorView(f.floor);
      const known = view && s.x >= 0 && s.y >= 0 && s.x < view.w && s.y < view.h && view.walk[s.y * view.w + s.x] !== 0;
      if (candidate.name !== status.name || candidate.floor !== f.floor) reconnectEncounter = null;
      else if (known && status.name === s.name) {
        this.enc = candidate; activeEncounter = candidate; reconnectEncounter = null; this.encCorrections = f.corrections;
        chat("正在核对自动遇敌位置。", FONT.RED);
      }
    }
    const e = this.enc;
    if (!e || status.name !== s.name) return;
    if (f.corrections !== this.encCorrections) {
      this.stopEncounter(); chat("自动遇敌停止：位置被服务器修正", FONT.RED); return;
    }
    const manual = f.wantDir >= 0 || (!ui.overUi() && (mouse.clicked || mouse.rightClicked));
    const busy = !!battle || !!modal || !!this.input || !!this.chatWnd || this.openCount() > 0 || f.follower || f.locked || !app.net;
    let pauseForPet = false;
    if (this.petRotation) {
      const next = this.petRotation.step({ owner: status.name, pets, mailPet: mailPetNo,
        busy: busy || manual, moving: s.moving(now) || f.target !== null, now });
      if (next.kind === "stop") {
        this.menus.petWnd.autoRotate = false;
        this.petRotation = null;
        this.stopEncounter();
        chat(`满级换宠停止：${next.reason}`, FONT.RED);
        return;
      }
      pauseForPet = next.kind !== "continue";
      if (next.kind === "switch") app.net?.send({ t: "PetState", slot: next.slot, state: "battle", automatic: true });
    }
    const result = driveEncounter(e, f, {
      name: status.name, floor: f.floor, x: s.x, y: s.y, hp: status.hp, maxHp: status.maxHp,
      manual, busy: busy || pauseForPet,
      moving: s.moving(now), target: f.target, now, walkable: (x, y) => f.plainWalkable(x, y),
    });
    if (result.stop) { this.stopEncounter(); chat(`自动遇敌停止：${result.stop}`, FONT.RED); }
  }

  leave() { this.input?.remove(); this.input = null; this.menus.leave(); }

  /** 心情图示（lssproto_MA_send）：自己先画（setCharMind），服务端广播给看得到的人；上一个还在播就不送 */
  sendMind(icon: number) {
    const s = field?.self;
    if (!s || battle || modal) return;
    if (s.mind && !MIND_KEEP.has(s.mind)) {
      const def = assets.anim(s.mind), act = def?.actions[0];
      if (act && performance.now() - s.mindAt < act.frames.length * Math.max(1, act.ticks) * (1000 / 60)) return;
    }
    s.mind = icon; s.mindAt = performance.now();
    app.net?.send({ t: "Mind", icon });
  }

  /** Tab / 频道钮：附近 → 队伍（组队时）→ 家族（有家族时）→ 世界（开关开着）→ 星球（开关开着）→ 附近（chat.cpp KeyboardTab） */
  private cycleChannel() {
    const inFamily = (familyStatus?.index ?? 0) > 0;
    const order = (["near", "party", "family", "world", "allserv"] as const).filter((c) => c !== "party" || partyActive()).filter((c) => c !== "family" || inFamily)
      .filter((c) => c !== "world" || (etcFlag & ETC.WORLD) !== 0).filter((c) => c !== "allserv" || (etcFlag & ETC.ALL_SERV) !== 0);
    this.channel = order[(order.indexOf(this.channel) + 1) % order.length] ?? "near";
  }

  /** 打开画面下方的聊天输入行，text 是预先填进去的字（密语的 "/tell 名字 "） */
  private openChatInput(text = "") {
    this.input = new InputBox(canvas, 70, 554, 600, 16, { maxLength: 120 });
    this.input.el.style.color = FONT_PAL[settings.chatColor];
    if (text) this.input.el.value = text;
    let histNo = -1; // chat.cpp：↑↓ 翻输入历史（64 条），↓ 到底清空
    this.input.el.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.stopPropagation(); this.sendChat(); }
      if (e.key === "Escape") { e.stopPropagation(); this.input?.remove(); this.input = null; }
      if (e.key === "Tab") { e.preventDefault(); e.stopPropagation(); this.cycleChannel(); }
      if ((e.key === "ArrowUp" || e.key === "ArrowDown") && chatHistory.length && this.input) {
        e.preventDefault(); e.stopPropagation();
        if (e.key === "ArrowUp") histNo = histNo < 0 ? chatHistory.length - 1 : Math.max(0, histNo - 1);
        else if (histNo < 0 || histNo >= chatHistory.length - 1) { histNo = -1; this.input.el.value = ""; return; }
        else histNo++;
        this.input.el.value = chatHistory[histNo];
      }
    });
    setTimeout(() => this.input?.focus(), 0);
  }

  showDuelResult(delta: number, dp: number) { this.menus.showDuelResult(delta, dp); }
  showResult(m: S2CBattleEnd) {
    // 结果窗口列出出战与待命的宠物（menu.cpp：pc.selectPetNo[i]），没有拿到经验的写 +0
    const list = (pets?.pets ?? []).filter((p) => p.state !== "rest").map((p) => {
      const r = m.pets?.find((x) => x.slot === p.slot);
      return { name: p.freeName || p.name, exp: r?.exp ?? 0, lvUp: (r?.levelUp ?? 0) > 0 };
    });
    this.menus.showResult(selfStatus?.name ?? "", m.exp, m.levelUp > 0, m.items ?? [], list);
  }

  setInventory(m: S2CInventory) { this.menus.items.inv = m; }

  setPets(m: S2CPets) { this.menus.setPets(m); }
  setGmMenu(items: GmItem[]) { this.menus.gm.setMenu(items); }
  setQuests(q: QuestEntry[]) { this.menus.quests.set(q, questAvail); }
  gmReply(text: string) { this.menus.gm.reply(text); }
  gmList(kind: string, entries: GmEntry[]) { this.menus.gm.setList(kind, entries); }
  gmDetail(m: S2CGmDetail) { this.menus.gm.setDetail(m); }

  enter() {
    this.menus.items.inv = inventory; if (pets) this.menus.setPets(pets);
    this.menus.mail.load(selfStatus?.name ?? ""); if (addressBook.length) this.menus.mail.setBook(addressBook);
    if (familyStatus) this.menus.family.status = familyStatus;
    this.menus.gm.setMenu(gmItems);
    this.menus.quests.load(selfStatus?.name ?? ""); this.menus.quests.set(questLog, questAvail);
  }

  /** 开着的窗口数（开窗口 SE 202、关窗口 203 用） */
  openCount() { return this.menus.openCount() + (this.panel.etcOpen ? 1 : 0) + (this.chatWnd ? 1 : 0); }

  private chatWnd = false; private chatWndScroll = 0; // 完整聊天记录窗口：往前翻了几行
  /** 完整的聊天记录：(60, 40)..(740, 530) 的半透明窗口，最近 200 行，滚轮或右边的 ▲▼ 翻，Esc 或 ✕ 关 */
  private chatWindow() {
    const x1 = 60, y1 = 40, x2 = 740, y2 = 530, rows = 26, lh = 17;
    this.menus.rects.push([x1, y1, x2, y2]);
    ui.box(x1, y1, x2, y2, "rgba(0,0,0,0.82)", true);
    ui.box(x1, y1, x2, y2, "#c8a060", false);
    ui.hitBox(x1, y1, x2, y2, "chatwnd-bg", false); // 挡住下面的点击
    ui.text(x1 + 12, y1 + 8, `聊天记录（${chatLog.length} 行）`, FONT.YELLOW);
    if (ui.textButton(x2 - 24, y1 + 8, "✕", FONT.WHITE, "chatwnd-close")) { this.chatWnd = false; return; }
    const max = Math.max(0, chatLog.length - rows);
    if (ui.textButton(x2 - 24, y1 + 40, "▲", FONT.WHITE, "chatwnd-up")) this.chatWndScroll += rows - 1;
    if (ui.textButton(x2 - 24, y2 - 30, "▼", FONT.WHITE, "chatwnd-down")) this.chatWndScroll -= rows - 1;
    this.chatWndScroll = Math.max(0, Math.min(max, this.chatWndScroll - wheel * 3));
    const end = chatLog.length - this.chatWndScroll, shown = chatLog.slice(Math.max(0, end - rows), end);
    shown.forEach((l, i) => ui.text(x1 + 12, y1 + 34 + i * lh, l.text, l.color));
    if (max > 0) { // 卷轴位置
      const top = y1 + 62, bottom = y2 - 38, h = Math.max(12, (bottom - top) * rows / chatLog.length);
      const y = top + (bottom - top - h) * (1 - this.chatWndScroll / max);
      ui.box(x2 - 20, y, x2 - 14, y + h, "#c8a060", true);
    }
  }

  private savedBgmTried = false;
  private bgmMarker = -1; // 现在播的背景音乐是哪个记号来的（还看得到它就不换曲）
  frame(now: number) {
    const f = field;
    if (!f) return;
    // 地图的声音记号：背景音乐（40..55）与环境音（20..37）
    const mk = f.soundMarkers(now);
    const bgmKey = `sa.bgm.${selfStatus?.name ?? ""}`;
    // 两个区域的记号同时看得到时（边界附近），原版每走几步就换一次曲子（淡出再从头播）；这里现在播的那个记号还看得到就不换（H5 加的滞后）
    const marker = this.bgmMarker >= 0 && mk.bgms.includes(this.bgmMarker) ? this.bgmMarker : mk.bgm;
    if (marker >= 0) {
      this.bgmMarker = marker;
      audio.mapBgm(MAP_BGM[marker]);
      // 原版把最后看到的记号存在 map\bgm<格位>.dat，进游戏时附近没有记号就用它（只认 40..53）
      if (marker <= 53) try { localStorage.setItem(bgmKey, String(marker)); } catch { /* */ }
    } else if (!this.savedBgmTried && f.floor >= 0) {
      this.savedBgmTried = true;
      let saved = 0;
      try { saved = Number(localStorage.getItem(bgmKey) ?? 0); } catch { /* */ }
      if (saved >= 40 && saved <= 53 && audio.currentBgm < 0 || saved >= 40 && saved <= 53 && audio.currentBgm === 2) audio.mapBgm(MAP_BGM[saved]);
    }
    audio.ambientFrame(mk.env, timeZone(saHour(now)));
    if (now - this.seenSavedAt > 5000) { this.seenSavedAt = now; f.saveSeen(); } // 看过的格子每 5 秒存一次
    // Esc 开关系统窗口、Ctrl+S 开关状态窗口（原版 MenuToggleFlag ^= JOY_ESC / JOY_CTRL_S）
    if (!modal && !this.input) {
      if (keyPressed.has("Escape")) { if (this.chatWnd) this.chatWnd = false; else if (this.menus.ai.open) this.menus.ai.close(); else if (this.menus.mapOpen) this.menus.toggleMap(); else if (!this.menus.gm.open) this.menus.toggleSystem(); }

      // PageUp / PageDown：切换自动战斗（gamemain.cpp，不说话）
      if (keyPressed.has("PageUp") || keyPressed.has("PageDown")) this.menus.toggleAuto(false);
      if (keyPressed.has("Ctrl+s")) this.menus.toggleStatus();
      if (keyPressed.has("Ctrl+i")) this.menus.toggleItems();
      if (keyPressed.has("Ctrl+m")) this.menus.toggleMap();
      if (keyPressed.has("Ctrl+p")) this.menus.togglePets(); // JOY_CTRL_P
      if (keyPressed.has("Ctrl+a")) this.menus.toggleAlbum(); // JOY_CTRL_A：相簿
      if (keyPressed.has("Ctrl+w")) this.menus.actions.toggle(); // JOY_CTRL_W：动作窗口
      if (keyPressed.has("Ctrl+e")) this.menus.toggleMail();     // JOY_CTRL_E：名片匣与邮件
      // actionShortCutKeyProc：站着不动时 Ctrl+数字等做动作
      if (field?.self && !field.self.moving(now)) ACTION_KEYS.forEach((k, no) => { if (keyPressed.has(`Ctrl+${k}`)) this.menus.actions.act(no); });
      // JOY_CTRL_T：交易（组队中不行；面向对方，服务端找面前的人）
      if (keyPressed.has("Ctrl+t") && !partyActive() && !this.menus.trade.open) app.net?.send({ t: "Trade", cmd: "request", slot: 0, amount: 0 });
    }
    // 回车开关聊天输入（原版：聊天输入行在画面下方）
    if (keyPressed.has("Enter") && !modal && !this.input) this.openChatInput();
    // Ctrl+R：把上次密语的对象填进输入行（原版 chat.cpp 的 JOY_CTRL_R）
    if (keyPressed.has("Ctrl+r") && !modal && !this.input && lastTell) this.openChatInput(`/tell ${lastTell} `);
    f.locked = this.menus.vendor.open || !!f.self?.vendor; // 摆着摊 / 看着摊位不能走（iOnStreetVendor）
    f.wantDir = this.input || battle ? -1 : keyDir(); // 快速战斗中留在地图画面，但不能走
    if (!battle && (f.wantDir >= 0 || mouse.clicked || mouse.rightClicked || keyPressed.has("Escape"))) {
      questPanel.cancel("已接管角色操作，任务停止");
    }
    this.encountFrame(f, now);

    // 鼠标操作（原版 map.cpp moveProc / drawGrid / turnAround）
    const onField = mouse.x >= 0 && !modal && !ui.overUi() && f.self !== null && !battle;
    const grid = onField ? f.screenToGrid(mouse.x, mouse.y, 400, 324) : null;
    // 按住左键 1 秒（MOVE_MODE_CHANGE_TIME）进入跟随模式：每 250ms 朝光标所在格重新走，再点一下退出
    if (mouse.down && onField && now - mouse.downAt >= 1000) this.moveMode = true;
    if (this.moveMode) {
      if (mouse.clicked) this.moveMode = false;
      else if (grid && now - this.moveTick >= 250) { this.moveTick = now; this.talkTarget = null; f.target = grid; }
    } else if (mouse.clicked && grid && now - this.moveTick >= 250) {
      // 单击：点到 NPC（或地上的宠物）就走过去说话，点地面就走到那一格（两次点击至少间隔 250ms，MOVE_CLICK_WAIT_TIME）
      this.moveTick = now;
      const npc = f.actorAt(mouse.x, mouse.y);
      if (npc && (npc.kind === "npc" || npc.kind === "pet")) { this.talkTarget = npc.id; f.target = [npc.x, npc.y]; } // 地上的宠物也能点来说话（PET_Talkfunc）
      else { this.talkTarget = null; f.target = grid; }
    }
    // 地上的东西：滑鼠停着时下方显示名字（道具名、"N Stone"、宠物"名字  Lv：N"）
    const hov = f.actorAt(mouse.x, mouse.y);
    if (hov && (hov.kind === "item" || hov.kind === "gold")) ui.bottomLine = hov.name;
    else if (hov && hov.kind === "pet") ui.bottomLine = `${hov.name}  Lv：${hov.level}`;
    else if (hov && hov.kind === "player") ui.bottomLine = `${hov.family ? `{${hov.family}} ` : ""}${hov.name}  Lv：${hov.level}`; // mouse.cpp _MOUSE_SHOW_INFO_FOR_HEAD：别人看不到 HP / MP
    // 右键：点身边一格有地上的东西时捡起来（pc.cpp getItem → lssproto_PI_send），否则朝那格转身；0.5 秒内不重复发送（FIELD_BTN_PUSH_WAIT）
    const groundAt = (x: number, y: number) => [...f.actors.values()].some((a) => a.x === x && a.y === y && (a.kind === "item" || a.kind === "gold" || a.kind === "pet"));
    if (mouse.rightClicked && grid && f.self && !f.self.moving(now) && f.target === null && now - this.turnAt >= 500
      && Math.abs(grid[0] - f.self.x) <= 1 && Math.abs(grid[1] - f.self.y) <= 1 && groundAt(grid[0], grid[1])) {
      const own = grid[0] === f.self.x && grid[1] === f.self.y;
      const d = own ? -1 : dirTo(grid[0] - f.self.x, grid[1] - f.self.y);
      if (d >= 0) f.self.dir = d;
      app.net?.send({ t: "PickUp", dir: d });
      this.turnAt = now;
    }
    if (mouse.rightClicked && grid && f.self && !f.self.moving(now) && f.target === null && now - this.turnAt >= 500) {
      const d = dirTo(grid[0] - f.self.x, grid[1] - f.self.y);
      if ((grid[0] !== f.self.x || grid[1] !== f.self.y) && d !== f.self.dir) {
        f.self.dir = d;
        app.net?.send({ t: "Turn", dir: d });
        this.turnAt = now;
      }
    }
    if (this.talkTarget !== null) {
      const npc = f.actors.get(this.talkTarget), s = f.self;
      if (!npc || !s) this.talkTarget = null;
      else {
        // 走到旁边就说话；NPC 被围住（柜台、石圈）走不到旁边时，路走完停下后只要在 3 格内也送出，
        // 能不能说话由服务端按各种 NPC 的距离判定（记录点、传送员是前方 2 格，原版就能隔着柜台说话）
        const dist = Math.max(Math.abs(npc.x - s.x), Math.abs(npc.y - s.y));
        if (!s.moving(now) && (dist <= 1 || (f.target === null && dist <= 3))) {
          f.target = null;
          app.net?.send({ t: "Talk", id: npc.id });
          this.talkTarget = null;
        } else if (!s.moving(now) && f.target === null) this.talkTarget = null; // 走不过去，放弃
      }
    }
    f.update(now);
    updatePalette(now, f.palette);
    const labels: Label[] = [];
    ui.quads.push(...f.build(now, 800, 600, labels));
    // 格子光标（CG_GRID_CURSOR，DISP_PRIO_GRID：画在地图和角色之上）；跟随模式下不显示
    if (grid && !this.moveMode) { const [gx, gy] = f.gridToScreen(grid[0], grid[1], now, 400, 324); ui.image(CG.GRID_CURSOR, gx, gy); }
    // 名字的范围（画在 (x, y − 14) 置中）碰到窗口就不画，免得一半压在窗口边上
    const covered = (l: Label) => {
      const w = measure(l.text) / 2, top = l.bubble ? l.y - 70 : l.y - 14;
      return this.menus.rects.some(([x1, y1, x2, y2]) => l.x + w > x1 && l.x - w < x2 && l.y > y1 && top < y2);
    };
    for (const l of labels) {
      if (modal || covered(l)) continue; // 对话框和窗口画在名字下面（名字在 2D 覆盖层），打开时先不画名字
      if (l.bubble && (l.x < -40 || l.x > 840 || l.y < -20 || l.y > 660)) continue; // 人走出画面就不画气泡（以前会贴在画面边上）
      if (l.bubble) {
        // 头顶气泡：每行最多约 16 个字，最多 4 行
        const lines = wrap(l.text, 32).slice(0, 4);
        const w = Math.max(...lines.map((t) => measure(t))) + 12, h = lines.length * 16 + 4;
        const x = Math.max(4 + w / 2, Math.min(796 - w / 2, l.x)), top = Math.max(4, l.y - 2 - h);
        ui.box(x - w / 2, top, x + w / 2, top + h, "rgba(0,0,0,0.6)", true);
        lines.forEach((t, i) => ui.texts.push({ x, y: top + 2 + i * 16, text: t, color: l.color, align: "center" }));
      } else ui.texts.push({ x: l.x, y: l.y - 14, text: l.text, color: l.color, align: "center" });
    }
    // 聊天栏：左下角最近几行（行数在系统 → 聊天设定里调）
    const end = chatLog.length - chatScroll, lines = settings.chatLines > 0 && !this.chatWnd ? chatLog.slice(Math.max(0, end - settings.chatLines), end) : []; // 完整记录开着时不画（会叠在一起）
    lines.forEach((l, i) => ui.text(8, 548 - (lines.length - i) * 17, l.text, l.color));
    // 完整的聊天记录（额外新功能）：翻页钮上面的钮打开，列出最近 200 行
    if (chatLog.length > 0 && !this.chatWnd && ui.textButton(778, 473, "◆", FONT.YELLOW, "chat-all")) { this.chatWnd = true; this.chatWndScroll = 0; }
    if (ui.hovered("chat-all")) ui.bottomLine = "打开完整的聊天记录（最近 200 行）。";
    // 聊天信息上拉 / 下拉 / 恢复（menu.cpp _SA_LIAOTIAN_ 的三个钮在 (785, 505 / 530 / 555)；原版的图 55260.. 不在资源里，用文字）
    if (settings.chatLines > 0 && chatLog.length > settings.chatLines) {
      if (ui.textButton(778, 498, "▲", FONT.WHITE, "chat-up") && chatScroll < chatLog.length - settings.chatLines) chatScroll++;
      if (ui.textButton(778, 523, "▼", FONT.WHITE, "chat-down") && chatScroll > 0) chatScroll--;
      if (chatScroll > 0 && ui.textButton(778, 548, "●", FONT.YELLOW, "chat-reset")) chatScroll = 0;
      if (ui.hovered("chat-up")) ui.bottomLine = `聊天信息上拉，当前聊天信息位置 ${chatLog.length - chatScroll}`;
      if (ui.hovered("chat-down")) ui.bottomLine = `聊天信息下拉，当前聊天信息位置 ${chatLog.length - chatScroll}`;
      if (ui.hovered("chat-reset")) ui.bottomLine = "聊天信息正常显示";
    }
    if (this.input) {
      ui.box(4, 550, 680, 574, "rgba(0,0,0,0.55)", true);
      // 频道：附近 → 队伍（组队时，CHAT_MODE）→ 家族（有家族时，TalkMode 3 的 /FM）→ 世界
      const inFamily = (familyStatus?.index ?? 0) > 0;
      if (ui.textButton(8, 554, { near: "[附近]", party: "[队伍]", family: "[家族]", world: "[世界]", allserv: "[星球]" }[this.channel], FONT.YELLOW, "chan")) this.cycleChannel();
      if (this.channel === "party" && !partyActive() || this.channel === "family" && !inFamily) this.channel = "near";
    }
    // 右上角：楼层名与坐标（原版的小地图位置）
    const s = f.self;
    if (s && !this.menus.items.open && !this.menus.mapOpen && !this.menus.actions.open && !this.menus.vendor.open) {
      ui.text(792 - measure(`${f.floorName}  ${s.x},${s.y}`), 68, `${f.floorName}  ${s.x},${s.y}`, FONT.WHITE);
      if (settings.minimap && !this.menus.windowOpen() && !modal) this.menus.mapWnd.miniFrame(792 - 160, 88); // 右上角小地图（地图窗口里开关）
      if (!this.menus.windowOpen() && !modal) this.menus.quests.hud(ui, settings.minimap ? 88 + 112 + 8 : 88); // 追踪中的任务
    }
    ui.bottomLineY = 558; // 任务栏常驻在 576..600
    this.menus.frame();
    this.panel.frame(this.menus.rects);
    if (this.chatWnd) this.chatWindow();
    wheel = 0;
    if (keyPressed.has("Ctrl+q") && !modal && !this.input) this.panel.toggleEtc(); // JOY_CTRL_Q：游戏设定
  }

  // 画面上方的按钮（fieldpanel.ts）
  private panel = new FieldPanel({
    ui, floor: () => field?.floor ?? -1,
    hidden: () => this.menus.windowOpen() || modal !== null,
    inParty: partyActive, isLeader: () => partyActive() && party[0]?.id === field?.self?.id,
    front: () => {
      const s = field?.self;
      if (!s || !field) return null;
      const fx = s.x + MOVE[s.dir][0], fy = s.y + MOVE[s.dir][1];
      for (const a of field.actors.values()) if (a.kind === "player" && a.x === fx && a.y === fy) return { battle: a.battle > 0 };
      return null;
    },
    walking: () => !!field?.self?.moving(performance.now()),
    etc: () => etcFlag,
    setEtc: (flags) => app.net?.send({ t: "SetFlags", flags }),
    setEtcLocal: (flags) => {
      if (etcFlag & ETC.SAVE && !(flags & ETC.SAVE) && chatSaved.length) saveChatFile(); // 关掉对话储存：把记下的对话存成文件（原版 chat\\<类型><年月日>.TXT）
      etcFlag = flags;
    },
    party: (join) => app.net?.send({ t: "Party", request: join ? 1 : 0 }),
    card: () => app.net?.send({ t: "CardExchange" }),
    trade: () => app.net?.send({ t: "Trade", cmd: "request", slot: 0, amount: 0 }),
    vendor: () => app.net?.send({ t: "Vendor", cmd: "open", title: "", kinds: [], slots: [], prices: [] }),
    joinBattle: () => app.net?.send({ t: "JoinBattle" }),
    duel: () => app.net?.send({ t: "Duel" }),
    family: () => this.menus.openFamily(),
    broadcast: () => familyStatus?.channel === 5,
    actions: () => this.menus.actions.toggle(),
    quests: () => this.menus.toggleQuests(),
    mailLamp: () => mailLamp,
    chat,
  });

  private sendChat() {
    if (this.input) sendChatText(this.channel, this.input.value);
    this.input?.remove();
    this.input = null;
  }
}

function sendChatText(channel: string, raw: string) {
  const text = raw.trim().slice(0, 120);
  if (!text || !app.net) return false;
  if (chatHistory[chatHistory.length - 1] !== text && !/^\[.*\]$/.test(text)) {
    chatHistory.push(text);
    while (chatHistory.length > 64) chatHistory.shift();
  }
  app.net.send({ t: "Chat", channel, text, color: settings.chatColor, area: settings.voice });
  return true;
}

function sendPetRename(slot: number, name: string) {
  app.net?.send({ t: "PetRename", slot, name });
}

function applyGameSettings() {
  if (field) { field.hideOthers = settings.hideOthers; field.showNames = settings.names; }
  applyCursor();
  audio.apply();
}

// ---------------------------------------------------------------------------

let screen: Screen = { frame() {} };
let lastTell = ""; // 上次密语我的人（Ctrl+R 回话）
let frames = 0, fps = 0, fpsAt = performance.now(), workMs = 0;
let closePendingAt = 0;       // 窗口数减少的时刻（关窗口的声音等 CLOSE_SE_DELAY 再放）
const CLOSE_SE_DELAY = 250;

function frame(now: number) {
  const workAt = performance.now();
  ui.begin();
  if (!(screen instanceof FieldScreen) && !battle) updatePalette(now, 0); // 登录画面固定用 0 号调色板（PaletteChange(DEF_PAL)）
  try {
    screen.frame(now);
    if (battle?.quick) battle.quickFrame(now); // 快速战斗：画面还是地图，战斗在背后一口气打完
  } catch (e) {

    console.error(e); // 一帧出错不能让整个渲染循环停掉
  }
  drawModal();
  // 开关窗口的声音（202 / 203），这一帧没有别的界面音效时，点到按钮放 217
  const open = (modal ? 1 : 0) + (screen instanceof FieldScreen ? screen.openCount() : 0);
  // 关窗口的声音（203）延后一点再放：回上一页、NPC 换页是"关一个、马上开一个"，那种只放开窗口的 202，不要两声一起响
  if (open > openPrev) { closePendingAt = 0; uiSe(202); } else if (open < openPrev) closePendingAt = now;
  if (closePendingAt && now - closePendingAt >= CLOSE_SE_DELAY) { closePendingAt = 0; uiSe(203); }
  openPrev = open;
  if (ui.clickSound && !uiSeFrame) audio.se(217);
  uiSeFrame = false;
  audio.update(now);
  ui.end();
  fitView(canvas);
  renderer.draw(ui.quads, [0, 0, 0]);
  fitOverlay(overlay, ctx2d);
  ctx2d.clearRect(0, 0, 800, 600);
  drawOverlay(ctx2d, ui);
  InputBox.layoutAll();
  keyPressed.clear();
  assets.tick();
  frames++;
  workMs = workMs * 0.95 + (performance.now() - workAt) * 0.05; // 每帧 JS 的耗时（平滑）：显示器或浏览器限了帧率时，看它才知道还有多少余裕
  if (now - fpsAt >= 1000) { fps = frames; frames = 0; fpsAt = now; }
  const hud = document.getElementById("hud");
  if (hud) hud.textContent = params.has("debug") ? debugText(now) : "";
  updateAssistant();
  requestAnimationFrame(frame);
}

/** ?debug 的两行：画面效能；与服务端的往来（最近 2 分钟平均，KB 是压缩前的 JSON 大小，net.ts trafficRates） */
function debugText(now: number): string {
  const t = trafficRates();
  return `${fps} fps  每帧 ${workMs.toFixed(1)} ms  ${renderer.drawCalls} 次绘制  输出 ${canvas.width}×${canvas.height}  显存 ${assets.pageCount} 页 ${Math.round(assets.gpuBytes / 1048576)} MB  加载中 ${assets.pending}  SA 时 ${saHour(now)}
`
    + `服务端（近 ${Math.round(t.span)} 秒）  收 ${t.inMsg.toFixed(1)} msg/s ${t.inKB.toFixed(2)} KB/s  送 ${t.outMsg.toFixed(1)} msg/s ${t.outKB.toFixed(2)} KB/s（压缩前）`;
}

/** 进登录画面前的加载画面：先读资源索引，再把界面用的核心图集页传进显存（画在 2D 覆盖层上，进度 0..1） */
function drawLoading(text: string, p: number) {
  fitOverlay(overlay, ctx2d);
  ctx2d.clearRect(0, 0, 800, 600);
  ctx2d.font = `${FONT_SIZE}px ${FONT_FAMILY}`;
  ctx2d.textAlign = "center";
  ctx2d.textBaseline = "top";
  ctx2d.fillStyle = "#fff";
  ctx2d.fillText(text, 400, 270);
  ctx2d.strokeStyle = "#a0a0a4";
  ctx2d.strokeRect(200.5, 300.5, 400, 14);
  ctx2d.fillStyle = "#a0f43a";
  ctx2d.fillRect(202, 302, Math.round(396 * Math.max(0, Math.min(1, p))), 10);
  ctx2d.fillStyle = "#fff";
  ctx2d.fillText(`${Math.floor(p * 100)}%`, 400, 324);
  ctx2d.textAlign = "left";
}

const assistant = mountAssistant(action => {
  if (action === "sound") {
    settings.mute = !settings.mute;
    saveSettings();
    applyGameSettings();
  } else if (!(screen instanceof FieldScreen) || !screen.assistantAction(action)) {
    return false;
  }
  updateAssistant();
  return true;
}, () => {
  mountAssistantKnowledge(assistant.panes.knowledge, {
    hasVerifiedPreset: entry => verifiedKnowledgePreset(entry.id) !== null,
    runVerifiedPreset: entry => {
      const preset = verifiedKnowledgePreset(entry.id);
      if (!preset) return;
      assistant.showPane("tasks");
      questPanel.startPreset(preset);
    },
    openQuestLog: () => {
      if (!(screen instanceof FieldScreen) || !screen.canUseAssistantControls()) return;
      if (!screen.menus.quests.open) screen.menus.toggleQuests();
      assistant.showGame();
    },
  });
});
const assistantTools = mountAssistantTools(assistant.panes, {
  renamePet: (slot, name) => {
    if (!(screen instanceof FieldScreen) || !screen.canUseAssistantControls() || !app.net
      || !pets?.pets.some(pet => pet.slot === slot)) return false;
    sendPetRename(slot, name);
    return true;
  },
  async renamePets(snapshot, names) {
    if (pets !== snapshot) throw new Error("宠物资料已更新，请查看最新预览。");
    const port = openQuestPort(false, { manageMovement: false });
    const steps = names.map(({ slot, name }) => ({ kind: "assaRenamePet" as const, slot, name }));
    let confirmed = 0;
    try {
      await runQuestSteps(steps, port, new AbortController().signal, index => {
        confirmed = index;
        const slot = steps[index].slot;
        const initial = snapshot.pets.find(pet => pet.slot === slot);
        const current = port.view()?.pets?.pets.find(pet => pet.slot === slot);
        if (!initial || !current || current.name !== initial.name || current.sprite !== initial.sprite
            || current.freeName !== initial.freeName || petNickname(current.ext?.init ?? []) !== steps[index].name) {
          throw new Error("宠物资料已更新，请查看最新预览。");
        }
      });
    } catch (error) {
      if (!confirmed) throw error;
      throw new Error("已确认改名 " + confirmed + " 只宠物。" + (error instanceof Error ? error.message : String(error)));
    }
    return steps.length;
  },
  sendChat: (channel, text) => !!field?.self && ["near", "party", "family", "world", "allserv"].includes(channel) && sendChatText(channel, text),
  cook: (petSlot, materials) => screen instanceof FieldScreen && screen.canUseAssistantControls()
    && screen.menus.items.cook(petSlot, materials),
});
const assistantBattle = mountAssistantBattle(assistant.panes.character.querySelector<HTMLElement>("#assistant-character-data") ?? assistant.panes.character);
let questRevision = 0;
let questReady = false, inventoryReady = false;
let floorRevision = 0;
let routeRequest = 0;
let nextRouteRequestAt = 0;
let mixPingSeq = 0;
function localQuestState(): AdultQuestState | null {
  if (!field?.self || !selfStatus || !inventoryReady || !questReady) return null;
  return { floor: field.floor, level: selfStatus.level, items: inventory.items, quests: questLog };
}

async function verifyLocalQuest(signal: AbortSignal, completed: () => boolean): Promise<boolean> {
  const net = app.net, f = field;
  if (!net || !f) return false;
  const before = questRevision;
  net.send({ t: "QuestReq" });
  const end = performance.now() + 5000;
  while (performance.now() < end && app.net === net && field === f) {
    signal.throwIfAborted();
    if (questRevision > before && completed()) return true;
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  return false;
}

export function openQuestPort(friendship: boolean, { manageMovement = true, bandit = false } = {}): QuestPort {
  const f = field, net = app.net;
  if (!f?.self || !net || !(screen instanceof FieldScreen) || !screen.canUseAssistantControls() || f.follower || f.questMoving(performance.now())) {
    throw new Error("请先登录角色，并在地图上停下后运行任务");
  }
  if (!selfStatus || !inventoryReady || !questReady) throw new Error("还未收到角色状态、背包与任务记录");
  if (friendship && selfStatus?.hometown !== friendshipQuest.hometown) {
    throw new Error("请用萨姆吉尔村出生的角色");
  }
  if (friendship && questLog.some(quest => quest.id === friendshipQuest.id)) throw new Error("该角色已接取或完成友谊任务");
  if (manageMovement) screen.prepareQuestAutomation();
  const selfId = f.self.id;
  const currentQuestScreen = () => field === f && app.net === net && f.self?.id === selfId && !f.follower
    && !f.locked && !f.questMoving(performance.now()) && screen instanceof FieldScreen && screen.canUseAssistantControls() ? screen : null;
  const ownsShop = (win: import("./proto.gen.ts").S2CShopWindow) =>
    field === f && app.net === net && f.self?.id === selfId && !battle && screen instanceof FieldScreen
    && !f.follower && !f.locked && !f.questMoving(performance.now()) && modal?.kind === "shop" && shop.win === win;
  const currentQuestPet = (expected: S2CPets, slot: number) => {
    if (!currentQuestScreen() || pets !== expected) return undefined;
    const pet = pets.pets.find(entry => entry.slot === slot);
    return pet?.state === "mail" || mailPetNo === slot ? undefined : pet;
  };
  return {
    view() {
      const self = f.self;
      if (field !== f || app.net !== net || self?.id !== selfId) return null;
      return {
        floor: f.floor, x: self.x, y: self.y, moving: f.questMoving(performance.now()),
        fighting: battle !== null, corrected: f.corrections, floorRevision, dialog: modal?.kind === "npc" ? modal.win : null,
        shop: modal?.kind === "shop" && shop.open ? shop.win : null,
        inventory: inventoryReady ? inventory : null,
        pets,
        direction: self.dir,
        quickBattle: settings.quickBattle,
      };
    },
    walk(x, y, direct) { return f.startQuestWalk(x, y, direct); },
    turn(direction) {
      const self = f.self;
      if (!self || !currentQuestScreen() || !Number.isInteger(direction) || direction < 0 || direction >= MOVE.length) return false;
      self.dir = direction;
      net.send({ t: "Turn", dir: direction });
      return true;
    },
    setQuickBattle(enabled) {
      const active = currentQuestScreen();
      if (!active) return false;
      return settings.quickBattle === enabled || (active.assistantAction("quickBattle") && settings.quickBattle === enabled);
    },
    say(text) {
      if (field !== f || app.net !== net || f.self?.id !== selfId || f.follower || f.questMoving(performance.now())
          || !(screen instanceof FieldScreen) || !screen.canUseAssistantControls()) return false;
      return sendChatText("near", text);
    },
    buy(win, index, quantity) { return ownsShop(win) && shop.buyFromScript(win, index, quantity); },
    moveItem(expected, from, to) {
      if (!currentQuestScreen() || !inventoryReady || inventory !== expected ||
          !Number.isInteger(from) || from < 9 || from > 23 || !Number.isInteger(to) || to < 9 || to > 23 ||
          from === to || !inventory.items?.some(item => item.slot === from)) return false;
      net.send({ t: "ItemMove", from, to });
      return true;
    },
    closeShop(win) {
      if (!ownsShop(win) || !shop.closeFromScript(win)) return false;
      modal = null;
      return true;
    },
    useWarpItem(expectedInventory, item) {
      if (field !== f || app.net !== net || f.self?.id !== selfId || partyActive() || f.locked || f.questMoving(performance.now())
          || !(screen instanceof FieldScreen) || !screen.canUseAssistantControls()
          || !inventoryReady || inventory !== expectedInventory || inventory.items.find(entry => entry.slot === item.slot) !== item) {
        return false;
      }
      net.send({ t: "ItemUse", slot: item.slot, target: 0 });
      return true;
    },
    renamePet(expected, slot, name) {
      const pet = currentQuestPet(expected, slot);
      if (!pet?.canRename || pet.guard) return false;
      sendPetRename(slot, name);
      return true;
    },
    setBattlePet(expected, slot) {
      const pet = currentQuestPet(expected, slot);
      if (!pet || pet.hp <= 0 || pet.state === "ride" || expected.ride === slot) return false;
      net.send({ t: "PetState", slot, state: "battle" });
      return true;
    },
    async mix(expectedInventory, expectedPets, petSlot, skillSlot, slots, signal) {
      const active = currentQuestScreen();
      signal.throwIfAborted();
      if (!active || !inventoryReady || inventory !== expectedInventory || pets !== expectedPets) throw new Error("宠物或背包已变化");
      return new Promise<{ result: S2CPetSkillResult; inventory: S2CInventory }>((resolve, reject) => {
        const seq = --mixPingSeq; // 连接的定时心跳使用正数。
        let fenceRetry: ReturnType<typeof setInterval> | undefined;
        const endWait = () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", abort);
        };
        const fail = (reason: unknown) => { endWait(); reject(reason); };
        const abort = () => fail(signal.reason);
        const timer = setTimeout(() => fail(new Error("等待合成回执超时")), 5000);
        const unlisten = () => { offResult(); offPong(); };
        const settleRequest = () => {
          clearInterval(fenceRetry);
          unlisten();
          active.finishQuestMix(petSlot, skillSlot);
        };
        const offResult = net.on("PetSkillResult", result => {
          if (result.pet !== petSlot || result.skill !== skillSlot) return;
          settleRequest();
          endWait();
          if (field !== f || app.net !== net || f.self?.id !== selfId || !inventoryReady) {
            reject(new Error("角色已变化"));
          } else {
            resolve({ result, inventory });
          }
        });
        const offPong = net.on("Pong", pong => {
          if (pong.seq !== seq) return;
          settleRequest();
          fail(new Error("服务器未返回合成结果"));
        });
        signal.addEventListener("abort", abort, { once: true });
        if (!active.requestQuestMix(petSlot, skillSlot, slots)) {
          unlisten();
          fail(new Error("请先结束当前的道具操作或合成"));
          return;
        }
        // 服务端顺序处理这两条消息。限流可能丢掉 Ping，只补发 Ping，绝不重发合成。
        fenceRetry = setInterval(() => {
          if (app.net === net) net.send({ t: "Ping", seq });
          else { settleRequest(); fail(new Error("角色已变化")); }
        }, 1000);
        net.send({ t: "Ping", seq });
      });
    },
    interact(x, y) {
      const self = f.self;
      if (!self || Math.max(Math.abs(self.x - x), Math.abs(self.y - y)) !== 1 || modal) return null;
      const targets = [...f.actors.values()].filter(a => a.kind === "npc" && a.x === x && a.y === y);
      let npc = targets.length === 1 ? targets[0] : undefined;
      const fifth = banditNpcs["bandit-fifth"];
      if (bandit && f.floor === fifth.floor && x === fifth.x && y === fifth.y &&
          targets.every(actor => actor.sprite === 100230 && (actor.name === "疾风的咪雅" || actor.name === "后添疾风的咪雅"))) {
        // 现役数据在同一格放置原版和 8.0 补录的首领，两者使用同一场战斗。
        const original = targets.filter(actor => actor.name === "疾风的咪雅");
        if (original.length === 1) npc = original[0];
      }
      if (!npc) return null;
      self.dir = dirTo(x - self.x, y - self.y);
      net.send({ t: "Turn", dir: self.dir });
      net.send({ t: "Talk", id: npc.id });
      return npc.id;
    },
    reply(window, button, data) {
      if (app.net !== net || battle || modal?.kind !== "npc" || modal.win !== window) return false;
      modal = null;
      net.send({ t: "NpcWindowReply", id: window.id, seq: window.seq, button, data });
      return true;
    },
    stop() { if (manageMovement) f.stopQuestWalk(); },
  };
}

const questPanel = mountQuestPanel(assistant.panes.tasks, {
  open: (friendship, bandit) => openQuestPort(friendship, { bandit }),
  inParty: partyActive,
  adultState: localQuestState,
  async route(quest, port, signal) {
    const net = app.net, f = field;
    const before = port.view();
    if (!net || !f || !before || before.moving || before.fighting) throw new Error("角色状态已变化");
    const request = ++routeRequest;
    let result: import("./proto.gen.ts").S2CQuestRouteResult | null = null;
    const off = net.on("QuestRouteResult", m => { if (m.request === request) result = m; });
    const verifyPosition = () => {
      const current = port.view();
      if (app.net !== net || field !== f || !current || current.floor !== before.floor || current.x !== before.x || current.y !== before.y || current.floorRevision !== before.floorRevision || current.corrected !== before.corrected || current.moving || current.fighting) throw new Error("角色位置或状态已变化");
    };
    try {
      // 路线确认和下一段路线请求共用服务端一秒限流。
      while (performance.now() < nextRouteRequestAt) {
        signal.throwIfAborted();
        verifyPosition();
        await new Promise(resolve => setTimeout(resolve, 40));
      }
      signal.throwIfAborted();
      verifyPosition();
      nextRouteRequestAt = performance.now() + 1100;
      net.send({t:"QuestRouteReq", request, quest});
      const end = performance.now() + 15000;
      while (!result && performance.now() < end) {
        signal.throwIfAborted();
        verifyPosition();
        await new Promise(resolve => setTimeout(resolve, 40));
      }
      signal.throwIfAborted();
      if (!result) throw new Error("路线规划超时");
      verifyPosition();
      return result;
    } finally { off(); }
  },
  verifyAdult: signal => verifyLocalQuest(signal, () => adultQuestComplete(localQuestState())),
  verifyFriendship: signal => verifyLocalQuest(signal, () =>
    questLog.some(quest => quest.id === friendshipQuest.id && quest.state === "已完成")
    && inventory.items.some(item => item.id === friendshipQuest.reward)
    && !inventory.items.some(item => item.id === friendshipQuest.delivery)),
  verifyYam: signal => verifyLocalQuest(signal, () => yamQuestComplete(localQuestState())),
  verifyHerb: signal => verifyLocalQuest(signal, () => herbQuestComplete(localQuestState())),
  verifyTaskState: verifyLocalQuest,
  beginQuestBattles(signal) {
    const net = app.net, currentField = field, self = currentField?.self;
    if (!net || !currentField || !self) throw new Error("角色已离开游戏");
    const owner: NonNullable<typeof questBattles> = { net, field: currentField, role: self.id, signal, screen: null, spot: null, skipped: false, latest: null, boss: null };
    questBattles = owner;
    return {
      latest: () => owner.latest,
      target(spot) { owner.spot = spot; },
      async fight(port, target, start) {
        signal.throwIfAborted();
        const from = port.view();
        if (!from || from.fighting || from.floor !== target.at.floor ||
            Math.max(Math.abs(from.x - target.at.x), Math.abs(from.y - target.at.y)) !== 1) throw new Error("未到达首领面前");
        const boss = { target, x: from.x, y: from.y, started: false };
        const previous = owner.latest;
        owner.boss = boss;
        try {
          await start();
          const deadline = performance.now() + 5000;
          for (;;) {
            signal.throwIfAborted();
            const current = port.view();
            if (!current || app.net !== net || field !== currentField || questBattles !== owner || partyActive() ||
                current.floorRevision !== from.floorRevision || current.corrected !== from.corrected ||
                current.x !== from.x || current.y !== from.y) throw new Error("挑战期间角色状态已变化");
            if (boss.started && owner.latest !== previous && !current.fighting) {
              if (owner.latest?.result !== "win") throw new Error("未打赢首领，任务已停止");
              return;
            }
            if (!boss.started && performance.now() >= deadline) throw new Error("服务器未开始预期的首领战斗");
            await new Promise(resolve => setTimeout(resolve, 40));
          }
        } finally { owner.boss = null; }
      },
      stop() { if (questBattles === owner) questBattles = null; },
    };
  },
  async waitForFishingDay(signal, notice) {
    const net = app.net, currentField = field, role = currentField?.self?.id;
    let hour = saHour(performance.now());
    // 留出两次对话回复的时间，避免专家在交易确认途中进入夜间。
    while (hour >= 297 && hour <= 700) {
      signal.throwIfAborted();
      if (!net || !currentField || app.net !== net || field !== currentField || currentField.self?.id !== role) throw new Error("角色已离开游戏");
      const minutes = Math.ceil((701 - hour) * SA_DAY / (1024 * 60));
      notice(`等待专家白天制竿，预计约 ${minutes} 分钟后天亮…`);
      await new Promise(resolve => setTimeout(resolve, 1000));
      hour = saHour(performance.now());
    }
    signal.throwIfAborted();
  },
});
let assistantLoaded = false;
let assistantFieldScreen: FieldScreen | null = null;
function updateAssistant() {
  const fieldScreen = screen instanceof FieldScreen ? screen : null;
  if (fieldScreen || !battle) assistantFieldScreen = fieldScreen;
  assistant.sync({
    mode: !assistantLoaded ? "loading" : battle ? "battle" : fieldScreen && field?.self ? "map" : "login",
    canAct: fieldScreen?.canUseAssistantControls() ?? false,
    encounter: assistantFieldScreen?.autoEncount ?? false,
    autoBattle: settings.autoBattle,
    quickBattle: settings.quickBattle,
    capture: assistantFieldScreen?.autoCapture ?? false,
    sound: !settings.mute,
  });
}
updateAssistant();

(async () => {
  try {
    fitView(canvas);
    renderer.draw([], [0, 0, 0]);
    drawLoading("正在读取资源索引……", 0);
    await assets.init((p) => drawLoading("正在读取资源索引……", p * 0.15));
    const n = assets.coreCount;
    await assets.preloadCore((p) => drawLoading(`正在加载界面资源（${Math.round(p * n)} / ${n}）……`, 0.15 + p * 0.85));
  } catch (e) {
    ctx2d.fillStyle = "#fff";
    ctx2d.font = `${FONT_SIZE}px ${FONT_FAMILY}`;
    ctx2d.fillText(`资源加载失败：${(e as Error).message}`, 20, 30);
    return;
  }
  assistantLoaded = true;
  app.go(new LoginScreen(app));
  requestAnimationFrame(frame);
  // 原版鼠标光标（CG_MOUSE_CURSOR，原版画在鼠标点 +16,+16 处）。做成 CSS 光标由系统绘制，不随帧率卡顿
  const cur = await assets.imageCanvas(CG.MOUSE_CURSOR);
  if (cur) {
    const [c, ox, oy] = cur;
    const hx = Math.max(0, Math.min(c.width - 1, -(16 + ox))), hy = Math.max(0, Math.min(c.height - 1, -(16 + oy)));
    gameCursor = `url(${c.toDataURL()}) ${hx} ${hy}, auto`;
  }
  applyCursor();
})();

// 滑鼠设定：正常 = 原版光标，平滑 = 系统光标
let gameCursor = "auto";
function applyCursor() { canvas.style.cursor = settings.smoothCursor ? "auto" : gameCursor; }

// 调试与自动化测试入口
(globalThis as any).sa = { app, ui, get field() { return field; }, get battle() { return battle; }, get screen() { return screen; }, assets, renderer, shop, audio };
