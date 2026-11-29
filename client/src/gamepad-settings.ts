import { GAMEPAD_BUTTONS, GAMEPAD_GROUPS, loadGamepadBindings, rebindGamepad } from "./gamepad.ts";

const STORAGE_KEY = "sa.gamepad.bindings";

export function mountGamepadSettings(root: HTMLDetailsElement, returnToGame: () => void) {
  let saved: string | null = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch { /* Storage can be disabled. */ }
  let bindings = loadGamepadBindings(saved);
  let pending: string | null = null;

  const status = root.querySelector<HTMLElement>("[role=status]")!;
  const cancel = root.querySelector<HTMLButtonElement>("[data-gamepad-cancel]")!;
  const rows = new Map<string, HTMLSelectElement>();
  const groups = root.querySelector<HTMLElement>("[data-gamepad-groups]")!;
  const option = (value: string, label: string) => new Option(label, value);
  const buttonLabel = (index: number) => GAMEPAD_BUTTONS[index] || `按钮 ${index}`;

  GAMEPAD_GROUPS.forEach(({ label, shortcuts }, index) => {
    const group = document.createElement("details");
    const title = document.createElement("summary");
    title.textContent = label;
    group.open = index === 0;
    group.append(title);
    for (const shortcut of shortcuts) {
      const row = document.createElement("label");
      row.className = "gamepad-binding";
      const name = document.createElement("span");
      name.textContent = shortcut.label;
      const choice = document.createElement("select");
      choice.append(option("", "未绑定"), option("capture", "按手柄键…"));
      for (let i = 0; i < GAMEPAD_BUTTONS.length; i++) choice.append(option(String(i), buttonLabel(i)));
      choice.addEventListener("change", () => {
        if (choice.value === "capture") {
          pending = shortcut.key;
          sync(`按一下要绑定到「${shortcut.label}」的手柄按钮。`);
        } else {
          bind(shortcut.key, choice.value === "" ? null : Number(choice.value));
        }
      });
      rows.set(shortcut.key, choice);
      row.append(name, choice);
      group.append(row);
    }
    groups.append(group);
  });

  function sync(message = "") {
    for (const [key, select] of rows) {
      const button = bindings[key];
      const value = pending === key ? "capture" : button === undefined ? "" : String(button);
      if (button !== undefined && !Array.from(select.options).some(item => item.value === String(button))) {
        select.append(option(String(button), buttonLabel(button)));
      }
      select.value = value;
    }
    cancel.hidden = pending === null;
    status.textContent = message;
  }

  function store() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 2, bindings })); } catch { /* Keep changes for this page. */ }
  }

  function bind(key: string, button: number | null) {
    const previous = Object.entries(bindings).find(([other, value]) => other !== key && value === button)?.[0];
    bindings = rebindGamepad(bindings, key, button);
    pending = null;
    store();
    const previousLabel = GAMEPAD_GROUPS.flatMap(group => group.shortcuts).find(shortcut => shortcut.key === previous)?.label;
    sync(previousLabel ? `已改绑。「${previousLabel}」的原绑定已清除。` : button === null ? "已清除绑定。" : "已保存绑定。");
  }

  function cancelBinding() {
    pending = null;
    sync();
  }

  cancel.addEventListener("click", cancelBinding);
  root.querySelector("[data-gamepad-play]")!.addEventListener("click", () => {
    cancelBinding();
    returnToGame();
  });
  root.addEventListener("toggle", () => { if (!root.open && pending) cancelBinding(); });
  root.addEventListener("keydown", event => {
    if (event.key === "Escape" && pending) {
      event.preventDefault();
      event.stopPropagation();
      cancelBinding();
    }
  });
  root.querySelector("[data-gamepad-reset]")!.addEventListener("click", () => {
    bindings = loadGamepadBindings(null);
    pending = null;
    store();
    sync("已恢复默认键位。");
  });
  sync();

  return {
    get bindings() { return bindings; },
    get capture() {
      if (pending && (!root.open || !root.getClientRects().length)) cancelBinding();
      return pending ? (button: number) => { if (pending) bind(pending, button); } : undefined;
    },
  };
}
