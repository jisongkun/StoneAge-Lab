import { simplified } from "./localization.ts";
import type { BattleEvent, BattleFighter, S2CBattleEnd, S2CBattleJoin, S2CBattleStart, S2CBattleTurn } from "./proto.gen.ts";

interface FighterState extends BattleFighter {
  status: number;
  departed?: string;
  dismounted?: boolean;
}

const SIDE_OFFSET = 10;
const PLAYER_SLOTS = 5;
const sideOf = (slot: number) => Math.floor(slot / SIDE_OFFSET);
const elements = ["无", "地", "水", "火", "风"];
const statuses = ["", "中毒", "麻痹", "睡眠", "石化", "酒醉", "混乱", "虚弱", "剧毒", "魔障", "沉默"];
const battleResults: Record<string, string> = {
  win: "战斗胜利", lose: "战斗失败", escape: "已逃离战斗", watch: "观战结束",
};
const actorOnlyStatus = new Set(["guard", "none", "charge", "noguard", "hide", "cure", "stun", "vary", "disobey", "leave", "flee", "escape"]);
const noAttackRideSnapshot = new Set(["dodge", "absorb", "reflect"]);

export class AssistantBattleState {
  info: Pick<S2CBattleStart, "mySlot" | "pvp" | "event" | "watch" | "turnTime" | "surprise" | "speed"> | null = null;
  result: S2CBattleEnd | null = null;
  interrupted = false;
  round = 0;
  element = 0;
  events: string[] = [];
  readonly fighters = new Map<number, FighterState>();

  reset() {
    this.info = this.result = null;
    this.interrupted = false;
    this.round = this.element = 0;
    this.events = [];
    this.fighters.clear();
  }

  start(message: S2CBattleStart) {
    this.reset();
    const { mySlot, pvp, event, watch, turnTime, surprise, speed } = message;
    this.info = { mySlot, pvp, event, watch, turnTime, surprise, speed };
    this.join({ t: "BattleJoin", fighters: message.fighters });
  }

  private get active() { return this.info !== null && !this.result && !this.interrupted; }

  join(message: S2CBattleJoin) {
    if (!this.active || !message.fighters.length) return false;
    for (const fighter of message.fighters) this.fighters.set(fighter.slot, { ...fighter, status: 0 });
    return true;
  }

  turn(message: S2CBattleTurn) {
    if (!this.active || message.turn <= this.round) return false;
    this.round = message.turn;
    this.events = [];
    for (const event of message.events) {
      const description = this.applyEvent(event);
      if (description) this.events.push(simplified(description));
    }
    return true;
  }

  end(message: S2CBattleEnd) {
    if (!this.active) return false;
    this.result = message;
    return true;
  }

  interrupt() {
    if (!this.active) return false;
    this.interrupted = true;
    return true;
  }

  sides() {
    if (!this.info) return [];
    const watch = this.info.watch || this.info.mySlot < 0;
    const first = watch ? 0 : sideOf(this.info.mySlot);
    const fighters = [...this.fighters.values()].sort((a, b) => a.slot - b.slot);
    return [
      { title: watch ? "右下方" : "我方", fighters: fighters.filter(f => sideOf(f.slot) === first) },
      { title: watch ? "左上方" : "敌方", fighters: fighters.filter(f => sideOf(f.slot) !== first) },
    ];
  }

  private applyEvent(e: BattleEvent): string {
    const actor = this.fighters.get(e.actor);
    const targetSlot = e.guardian >= 0 ? e.guardian : e.target;
    const target = this.fighters.get(targetSlot);
    const from = actor?.name ?? (e.actor >= 0 ? `位置 ${e.actor + 1}` : "");
    const to = target?.name ?? (targetSlot >= 0 ? `位置 ${targetSlot + 1}` : "");
    const action = (label: string, effect = "") => [from, e.skill || label, to, effect].filter(Boolean).join(" · ");
    const targetHealth = (fighter: FighterState, rideSnapshot = false) => {
      fighter.hp = e.hp;
      fighter.status = e.status;
      if (e.fly) fighter.departed = "被击飞";
      if (e.fall) fighter.dismounted = true;
      if (rideSnapshot && fighter.rideMaxHp > 0) fighter.rideHp = e.rideHp;
    };
    function changeMp(fighter: FighterState, delta: number) {
      if (fighter.maxMp > 0) fighter.mp = Math.min(fighter.maxMp, Math.max(0, fighter.mp + delta));
    }

    switch (e.kind) {
      case "attack":
      case "counter": {
        if (actor) actor.hp = e.actorHp;
        if (target) {
          targetHealth(target, !noAttackRideSnapshot.has(e.result));
          changeMp(target, -e.mpDamage);
        }
        const outcomes: Record<string, string> = {
          dodge: "闪避",
          miss: "未命中",
          guard: "完全挡下",
          vanish: "伤害无效",
          absorb: `吸收 ${e.damage} 伤害`,
          reflect: `反射 ${e.damage} 伤害`,
          critical: `会心伤害 ${e.damage}`,
        };
        const outcome = outcomes[e.result] ?? `伤害 ${e.damage}`;
        return action(e.kind === "counter" ? "反击" : "攻击", [
          e.guardian >= 0 && "守护代挡", outcome, e.mpDamage > 0 && `气力 -${e.mpDamage}`,
          e.petDamage > 0 && `骑宠耐久 -${e.petDamage}`, e.fly ? "击飞" : e.dead && "倒下", e.fall && "落马",
        ].filter(Boolean).join(" · "));
      }
      case "magic":
      case "item": {
        // 未施放的咒术和无效道具可能省略 actorMp。有效结果中的 0 是真实的剩余气力。
        if (actor && (e.actorMp > 0 || e.target >= 0 || e.kind === "magic" && e.result !== "fail")) actor.mp = e.actorMp;
        if (target) {
          targetHealth(target, true);
          if (target !== actor && (e.result === "heal" || e.result === "revive")) changeMp(target, e.mpDamage);
        }
        const outcomes: Record<string, string> = {
          damage: `伤害 ${e.damage}`, dodge: "闪避", fail: "失败", hit: "生效", revive: "复活",
        };
        const effect = e.result === "heal" ? [
          e.damage > 0 && `耐久 +${e.damage}`, e.mpDamage > 0 && `气力 +${e.mpDamage}`,
          e.petDamage > 0 && `骑宠耐久 +${e.petDamage}`,
        ].filter(Boolean).join(" · ") || "回复" : outcomes[e.result];
        return action(e.kind === "magic" ? "咒术" : "使用道具", effect);
      }
      case "heal":
      case "revive":
        if (target) {
          targetHealth(target);
          if (target.rideMaxHp > 0 && e.petDamage > 0) target.rideHp = Math.min(target.rideMaxHp, target.rideHp + e.petDamage);
        }
        return action(e.kind === "heal" ? "回复" : "复活", `耐久 +${e.damage}`);
      case "poison":
        if (actor) targetHealth(actor, e.rideHp > 0);
        return action("中毒", e.dead ? "倒下" : `耐久 -${e.damage}`);
      case "regen":
        if (actor) { targetHealth(actor, true); actor.mp = e.actorMp; }
        return action("持续效果", [
          e.damage && `耐久 ${e.damage > 0 ? "+" : ""}${e.damage}`,
          e.mpDamage && `气力 ${e.mpDamage > 0 ? "+" : ""}${e.mpDamage}`,
        ].filter(Boolean).join(" · "));
      case "field":
        this.element = e.status;
        if (actor) actor.mp = e.actorMp;
        return action("战场属性变化", elements[e.status] ?? "");
      case "petin":
        this.fighters.delete(e.target);
        return action("收回宠物");
      case "petout":
        this.fighters.set(e.target, {
          slot: e.target, name: e.name, sprite: e.sprite, level: e.level, hp: e.hp, maxHp: e.maxHp, status: e.status,
          mp: 0, maxMp: 0, rideName: "", rideLevel: 0, rideHp: 0, rideMaxHp: 0, fallSprite: 0,
        });
        return [from, "派出宠物", e.name].join(" · ");
      case "capture":
        if (target && e.ok) target.departed = "已捕获";
        return action("捕捉", e.ok ? "成功" : "失败");
    }

    if (actor && actorOnlyStatus.has(e.kind)) {
      actor.hp = e.hp;
      actor.status = e.status;
      if (e.kind === "vary" && e.actorMp > 0) actor.mp = e.actorMp;
      if (e.kind === "escape" && e.ok) {
        actor.departed = "已逃跑";
        const pet = e.actor % SIDE_OFFSET < PLAYER_SLOTS ? this.fighters.get(e.actor + PLAYER_SLOTS) : undefined;
        if (pet) pet.departed = "随主人离场";
      } else if (e.kind === "leave" || e.kind === "flee") {
        actor.departed = "已离场";
      }
    }
    const labels: Record<string, string> = {
      escape: e.ok ? "逃跑成功" : "逃跑失败", leave: "离场", flee: "离场", guard: "防御", charge: "蓄力",
      noguard: "蓄力", hide: "暂离战场", cure: "解除异常", stun: statuses[e.status] || "无法行动",
      vary: "改变形态", disobey: "未听从指令", stat: "能力变化", abduct: "旅程伙伴", steal: "偷窃",
    };
    return labels[e.kind] ? action(labels[e.kind], ["abduct", "steal"].includes(e.kind) ? e.ok ? "成功" : "失败" : "") : "";
  }
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, value = "") {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

export function mountAssistantBattle(parent: HTMLElement) {
  const state = new AssistantBattleState();
  let encounters = 0;
  const card = node("section");
  card.className = "assistant-tool";
  const heading = node("h3", "战斗信息");
  const announce = node("p");
  announce.className = "assistant-tool-message";
  announce.setAttribute("role", "status");
  const roster = node("div");
  const results = node("div");
  const details = node("details");
  details.open = true;
  const roundHeader = node("summary");
  const eventList = node("ul");
  eventList.className = "assistant-tool-rows assistant-tool-chat";
  details.append(roundHeader, eventList);
  card.append(heading, announce, roster, details, results);
  parent.prepend(card);

  function render() {
    const { info, result, round, element, events, interrupted } = state;
    announce.textContent = !info ? "进入战斗后显示对阵与回合结果。" : [
      info.watch ? "观战" : info.pvp ? "决斗" : info.event ? "事件战斗" : "普通战斗",
      !info.watch && `本次登录第 ${encounters} 场`,
      result ? battleResults[result.result] ?? "战斗已结束" : interrupted ? "战斗已中断" : round ? `第 ${round} 回合已结算` : "等待回合结算",
    ].filter(Boolean).join(" · ");
    const openTeams = Array.from(roster.querySelectorAll("details"), team => team.open);
    roster.replaceChildren();
    results.replaceChildren();
    details.hidden = !round;
    if (!info) {
      roundHeader.textContent = "";
      eventList.replaceChildren();
      return;
    }
    const stage = !result && !interrupted ? [
      element > 0 && elements[element] && `战场属性 ${elements[element]}`,
      info.turnTime > 0 && `每回合指令时限 ${info.turnTime / 1000} 秒`,
      info.speed > 0 && `演出 ${info.speed / 100}×`,
      !round && info.surprise && (info.surprise === 2 ? "遭敌偷袭" : "成功偷袭"),
    ].filter(Boolean).join(" · ") : "";
    if (stage) roster.append(node("p", stage));
    state.sides().forEach((side, index) => {
      const list = node("ul");
      list.className = "assistant-tool-rows";
      const team = node("details");
      team.open = openTeams[index] ?? true;
      team.append(node("summary", `${side.title} · ${side.fighters.filter(f => !f.departed && f.hp > 0).length} 存活`), list);
      for (const fighter of side.fighters) {
        const label = [
          simplified(fighter.name || `位置 ${fighter.slot + 1}`),
          fighter.slot === info.mySlot && "自己",
          fighter.level > 0 && `Lv.${fighter.level}`,
        ].filter(Boolean).join(" · ");
        const stats = [
          fighter.maxHp > 0 && `耐久 ${fighter.hp}/${fighter.maxHp}`,
          fighter.maxMp > 0 && `气力 ${fighter.mp}/${fighter.maxMp}`,
          fighter.departed || (fighter.hp <= 0 ? "倒下" : statuses[fighter.status]),
        ].filter(Boolean).join(" · ");
        const row = node("li");
        row.append(node("strong", label), node("div", stats));
        if (fighter.rideMaxHp > 0) {
          const ride = fighter.rideLevel > 0 ? ` Lv.${fighter.rideLevel}` : "";
          row.append(node("div", `骑宠 ${simplified(fighter.rideName)}${ride} · ${fighter.dismounted ? "已落马" : `耐久 ${fighter.rideHp}/${fighter.rideMaxHp}`}`));
        }
        list.append(row);
      }
      if (!list.childElementCount) list.append(node("li", "暂无战斗成员。"));
      roster.append(team);
    });
    roundHeader.textContent = `第 ${round} 回合动作`;
    eventList.replaceChildren(...(events.length ? events : ["本回合没有可显示的动作。"]).map(event => node("li", event)));
    if (!result) return;
    if (result.result === "win" && !info.pvp && !info.watch) {
      results.append(node("p", `角色获得 ${result.exp} 经验${result.levelUp > 0 ? `，升到 ${result.level} 级` : ""}`));
      for (const pet of result.pets) results.append(node("p", `${simplified(pet.name)}获得 ${pet.exp} 经验${pet.levelUp > 0 ? `，升到 ${pet.level} 级` : ""}`));
      if (result.items.length) results.append(node("p", "获得 " + result.items.map(simplified).join("、")));
    }
  }

  render();
  return {
    start(message: S2CBattleStart) { if (!message.watch) encounters++; state.start(message); roster.replaceChildren(); details.open = true; render(); },
    join(message: S2CBattleJoin) { if (state.join(message)) render(); },
    turn(message: S2CBattleTurn) { if (state.turn(message)) { eventList.scrollTop = 0; render(); } },
    end(message: S2CBattleEnd) { if (state.end(message)) render(); },
    interrupt() { if (state.interrupt()) render(); },
    reset() { encounters = 0; state.reset(); render(); },
  };
}
