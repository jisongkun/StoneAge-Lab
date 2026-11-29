import type { QuestPreset } from "./quest-panel.ts";

// Web 客户端助手。竖屏上下显示，横屏根据宽度切换侧栏和抽屉。
export interface AssistantPanes {
  character: HTMLElement;
  pets: HTMLElement;
  tasks: HTMLElement;
  knowledge: HTMLElement;
  records: HTMLElement;
}

export function verifiedKnowledgePreset(id: string): QuestPreset | null {
  if (id === "quest-mission-v182-001") return "yam";
  if (id === "quest-mission-v182-024") return "herb";
  if (id === "quest-mission-v182-003") return "friendship";
  if (id === "quest-mission-v182-009") return "adult";
  if (id === "quest-mission-v182-018") return "lumber";
  if (id === "quest-mission-v182-011") return "fishing";
  if (id === "quest-mission-v182-014") return "bandit";
  return null;
}

type AssistantMode = "loading" | "login" | "map" | "battle";
type Switch = "encounter" | "autoBattle" | "quickBattle" | "capture" | "sound";
export type AssistantAction = Switch | "battleSettings" | "gameSettings" | "petWindow" | "mailWindow" | "map" | "pickUp";
export type AssistantState = Record<Switch, boolean> & { mode: AssistantMode; canAct: boolean };

const MODES: Record<AssistantMode, string> = {
  loading: "正在加载游戏", login: "尚未进入游戏", map: "探索中", battle: "战斗中",
};

export function mountAssistant(run: (action: AssistantAction) => boolean, openKnowledge: () => void = () => {}) {
  const root = document.getElementById("assistant")!;
  const workspace = root.parentElement!;
  const playArea = document.getElementById("play-area")!;
  const canvas = document.getElementById("view")!;
  const status = document.getElementById("assistant-status")!;
  const opener = document.getElementById("assistant-open")!;
  const closer = document.getElementById("assistant-close")!;
  const swap = document.getElementById("assistant-swap")!;
  const scroll = root.querySelector<HTMLElement>(".assistant-scroll")!;
  const panes: AssistantPanes = {
    character: document.getElementById("assistant-character")!,
    pets: document.getElementById("assistant-pets")!,
    tasks: document.getElementById("assistant-tasks")!,
    knowledge: document.getElementById("assistant-knowledge")!,
    records: document.getElementById("assistant-records")!,
  };
  const tabs = Object.values(panes).map(pane => ({
    pane, button: document.getElementById(pane.getAttribute("aria-labelledby")!)!,
  }));
  let activeTab = 0;
  let knowledgeMounted = false;
  function selectTab(index: number, focus: boolean) {
    activeTab = index;
    if (tabs[index].pane === panes.knowledge && !knowledgeMounted) {
      knowledgeMounted = true;
      openKnowledge();
    }
    tabs.forEach(({ button, pane }, i) => {
      const selected = i === index;
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
      pane.hidden = !selected;
    });
    scroll.scrollTop = 0;
    if (focus) tabs[index].button.focus();
  }
  tabs.forEach(({ button }, i) => {
    button.addEventListener("click", () => selectTab(i, false));
    button.addEventListener("keydown", e => {
      let next: number;
      if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
      else if (e.key === "ArrowLeft") next = (i + tabs.length - 1) % tabs.length;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = tabs.length - 1;
      else return;
      e.preventDefault();
      selectTab(next, true);
    });
  });

  const dock = matchMedia("(min-width: calc(100dvh * 4 / 3 + 240px)), (min-width: 1100px) and (orientation: landscape) and (any-pointer: coarse)");
  const portrait = matchMedia("(orientation: portrait)");
  const currentMode = () => portrait.matches ? "stacked" : dock.matches ? "docked" : "drawer";
  let mode = currentMode();
  let drawerOpen = false;
  let assistantAbove = false;

  function layout() {
    const stacked = mode === "stacked";
    const inline = mode !== "drawer";
    workspace.classList.toggle("assistant-stacked", stacked);
    workspace.classList.toggle("assistant-docked", mode === "docked");
    root.hidden = !inline && !drawerOpen;
    closer.hidden = inline || !drawerOpen;
    opener.hidden = inline || drawerOpen;
    opener.setAttribute("aria-expanded", String(drawerOpen));
    swap.hidden = !stacked;
    swap.textContent = assistantAbove ? "游戏移到上方" : "游戏移到下方";

    const before = stacked && assistantAbove ? playArea : null;
    if (root.nextElementSibling !== before) {
      const active = document.activeElement as HTMLElement | null;
      workspace.insertBefore(root, before);
      if (!root.hidden && active && root.contains(active)) active.focus({ preventScroll: true });
    }
  }
  function closeDrawer(restoreFocus: boolean) {
    if (!drawerOpen) return;
    drawerOpen = false;
    layout();
    if (restoreFocus) opener.focus();
  }
  opener.addEventListener("click", () => {
    if (mode !== "drawer") return;
    drawerOpen = true;
    layout();
    tabs[activeTab].button.focus();
  });
  closer.addEventListener("click", () => closeDrawer(true));
  swap.addEventListener("click", () => {
    if (mode !== "stacked") return;
    assistantAbove = !assistantAbove;
    layout();
  });
  function handleDrawerEscape(e: KeyboardEvent) {
    if (e.key === "Escape" && drawerOpen && !e.defaultPrevented) {
      e.preventDefault();
      closeDrawer(true);
    }
  }
  root.addEventListener("keydown", handleDrawerEscape);
  closer.addEventListener("keydown", handleDrawerEscape);
  function updateMode() {
    const next = currentMode();
    if (mode === next) return;
    const active = document.activeElement;
    const panelFocused = active === opener || active === closer || active === swap || root.contains(active);
    mode = next;
    drawerOpen = false;
    layout();
    if (panelFocused && mode === "drawer") opener.focus();
    else if (active === opener || active === closer || (active === swap && swap.hidden)) tabs[activeTab].button.focus();
  }
  portrait.addEventListener("change", updateMode);
  dock.addEventListener("change", updateMode);
  layout();

  const controls = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-assistant-action]"), button => {
    const action = button.dataset.assistantAction as AssistantAction;
    const value = button.querySelector(".switch-value");
    button.addEventListener("click", () => {
      if (!run(action)) return;
      if (action === "battleSettings" || action === "gameSettings" || action === "petWindow" || action === "mailWindow" || action === "map") {
        closeDrawer(false);
        canvas.focus({ preventScroll: true });
      }
    });
    return { button, action, value, setting: value ? action as Switch : undefined };
  });
  let previous: AssistantState | undefined;
  function sync(state: AssistantState) {
    if (previous?.mode !== state.mode) {
      status.textContent = MODES[state.mode];
      status.dataset.state = state.mode;
    }
    for (const { button, action, value, setting } of controls) {
      if (action !== "sound" && previous?.canAct !== state.canAct) button.disabled = !state.canAct;
      if (value && setting && previous?.[setting] !== state[setting]) {
        button.setAttribute("aria-pressed", String(state[setting]));
        value.textContent = state[setting] ? "开" : "关";
      }
    }
    previous = state;
  }

  return { panes, sync,
    showPane(name: keyof AssistantPanes) { selectTab(Object.keys(panes).indexOf(name), true); },
    showGame() { closeDrawer(false); canvas.focus({ preventScroll: true }); },
    owns: (target: EventTarget | null) => target instanceof Node
      && (root.contains(target) || opener.contains(target) || closer.contains(target) || swap.contains(target)) };
}
