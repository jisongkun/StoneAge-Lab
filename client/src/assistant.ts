import type { QuestPreset } from "./quest-panel.ts";

// Web 客户端助手。窗口宽度不足时，侧栏切换为抽屉，保持画布大小。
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
export type AssistantAction = Switch | "battleSettings" | "gameSettings" | "petWindow";
export type AssistantState = Record<Switch, boolean> & { mode: AssistantMode; canAct: boolean };

const MODES: Record<AssistantMode, string> = {
  loading: "正在加载游戏", login: "尚未进入游戏", map: "探索中", battle: "战斗中",
};

export function mountAssistant(run: (action: AssistantAction) => boolean, openKnowledge: () => void = () => {}) {
  const root = document.getElementById("assistant")!;
  const workspace = root.parentElement!;
  const canvas = document.getElementById("view")!;
  const status = document.getElementById("assistant-status")!;
  const opener = document.getElementById("assistant-open")!;
  const closer = document.getElementById("assistant-close")!;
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

  const dock = matchMedia("(min-width: calc(100dvh * 4 / 3 + 240px))");
  let drawerOpen = false;
  function layout() {
    workspace.classList.toggle("assistant-docked", dock.matches);
    root.hidden = !dock.matches && !drawerOpen;
    closer.hidden = dock.matches;
    opener.hidden = dock.matches || drawerOpen;
    opener.setAttribute("aria-expanded", String(drawerOpen));
  }
  function closeDrawer(restoreFocus: boolean) {
    if (!drawerOpen) return;
    drawerOpen = false;
    layout();
    if (restoreFocus) opener.focus();
  }
  opener.addEventListener("click", () => {
    drawerOpen = true;
    layout();
    tabs[activeTab].button.focus();
  });
  closer.addEventListener("click", () => closeDrawer(true));
  root.addEventListener("keydown", e => {
    if (e.key === "Escape" && drawerOpen && !e.defaultPrevented) {
      e.preventDefault();
      closeDrawer(true);
    }
  });
  dock.addEventListener("change", () => {
    const active = document.activeElement;
    const focusMoved = active === opener || active === closer || root.contains(active);
    drawerOpen = false;
    layout();
    if (focusMoved && !dock.matches) opener.focus();
    else if (focusMoved && (active === opener || active === closer)) tabs[activeTab].button.focus();
  });
  layout();

  const controls = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-assistant-action]"), button => {
    const action = button.dataset.assistantAction as AssistantAction;
    const value = button.querySelector(".switch-value");
    button.addEventListener("click", () => {
      if (!run(action)) return;
      if (action === "battleSettings" || action === "gameSettings" || action === "petWindow") {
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
    owns: (target: EventTarget | null) => target instanceof Node && (root.contains(target) || opener.contains(target)) };
}
