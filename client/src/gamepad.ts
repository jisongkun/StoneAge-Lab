import { ACTION_KEYS, ACTION_NAMES } from "./actions.ts";

export const MIND_SHORTCUTS: Record<string, { label: string; icon: number }> = {
  q: { label: "爱心", icon: 101296 }, w: { label: "心碎", icon: 101297 }, e: { label: "剪刀", icon: 101300 },
  r: { label: "石头", icon: 101301 }, t: { label: "布", icon: 101302 }, y: { label: "尖叫", icon: 101299 },
  u: { label: "问号", icon: 101289 }, i: { label: "青筋", icon: 101292 }, o: { label: "乌云", icon: 101293 },
  p: { label: "汗", icon: 101298 }, a: { label: "沉默", icon: 101291 }, s: { label: "睡觉", icon: 101290 },
  d: { label: "咖啡", icon: 101294 }, f: { label: "灯泡", icon: 101295 }, g: { label: "强调", icon: 101288 },
  h: { label: "钱", icon: 101303 }, j: { label: "PK", icon: 101304 },
};

interface Shortcut { key: string; label: string; button?: number }
export const GAMEPAD_GROUPS: { label: string; shortcuts: Shortcut[] }[] = [
  { label: "窗口与操作", shortcuts: [
    { key: "PickUp", label: "拾取附近物品", button: 0 },
    { key: "Escape", label: "返回 / 系统菜单", button: 1 },
    { key: "Ctrl+i", label: "道具", button: 2 },
    { key: "Ctrl+p", label: "宠物", button: 3 },
    { key: "Ctrl+s", label: "角色状态", button: 4 },
    { key: "Ctrl+m", label: "地图", button: 5 },
    { key: "Ctrl+e", label: "名片和邮件", button: 6 },
    { key: "Ctrl+a", label: "相簿", button: 7 },
    { key: "Ctrl+w", label: "动作窗口", button: 8 },
    { key: "Ctrl+q", label: "游戏设定", button: 9 },
    { key: "Ctrl+t", label: "向面前的人发起交易" },
    { key: "PageUp", label: "切换自动战斗" },
    { key: "F11", label: "显示或隐藏头顶名字" },
    { key: "F12", label: "保存游戏截图" },
    { key: "Fullscreen", label: "切换全屏" },
  ] },
  { label: "角色动作", shortcuts: ACTION_KEYS.map((key, i) => ({ key: `Ctrl+${key}`, label: ACTION_NAMES[i] })) },
  { label: "心情图示", shortcuts: Object.entries(MIND_SHORTCUTS).map(([key, { label }]) => ({ key: `Alt+${key}`, label })) },
];

export type GamepadBindings = Partial<Record<string, number>>;
const shortcuts = GAMEPAD_GROUPS.flatMap(group => group.shortcuts);
const shortcutKeys = new Set(shortcuts.map(shortcut => shortcut.key));
const defaults = Object.fromEntries(shortcuts.flatMap(({ key, button }) => button === undefined ? [] : [[key, button]]));
export const GAMEPAD_BUTTONS = ["下方按钮", "右侧按钮", "左侧按钮", "上侧按钮", "左肩键", "右肩键",
  "左扳机", "右扳机", "选择键", "菜单键", "左摇杆按下", "右摇杆按下"];

function remappable(button: unknown): button is number {
  return typeof button === "number" && Number.isSafeInteger(button) && (button >= 0 && button < 12 || button >= 17);
}

export function loadGamepadBindings(saved: string | null): GamepadBindings {
  if (saved !== null) try {
    const profile = JSON.parse(saved) as { version?: unknown; bindings?: unknown } | null;
    const legacy = profile?.version === undefined;
    const data: unknown = legacy ? profile : profile?.version === 2 ? profile.bindings : null;
    if (data && typeof data === "object" && !Array.isArray(data)) {
      const bindings: GamepadBindings = legacy ? { PickUp: 0 } : {};
      const used = new Set<number>(legacy ? [0] : []);
      for (const { key } of shortcuts) {
        if (legacy && key === "PickUp") continue;
        const button = (data as Record<string, unknown>)[key];
        if (remappable(button) && !used.has(button)) {
          bindings[key] = button;
          used.add(button);
        }
      }
      return bindings;
    }
  } catch { /* Read defaults for an invalid saved profile. */ }
  return { ...defaults };
}

export function rebindGamepad(bindings: GamepadBindings, key: string, button: number | null): GamepadBindings {
  if (!shortcutKeys.has(key) || (button !== null && !remappable(button))) return bindings;
  const updated: GamepadBindings = {};
  for (const [other, boundButton] of Object.entries(bindings)) {
    if (other !== key && boundButton !== button) updated[other] = boundButton;
  }
  if (button !== null) updated[key] = button;
  return updated;
}

interface Pad extends Pick<Gamepad, "id" | "index" | "connected" | "mapping" | "axes"> {
  readonly buttons: readonly Pick<GamepadButton, "pressed">[];
}

function supportedPad(pad: Pad | null | undefined): pad is Pad {
  if (!pad?.connected) return false;
  if (pad.mapping === "standard") return true;
  // AYN Thor reports an empty mapping with standard button positions and left-stick axes in Android Chrome.
  return pad.mapping === "" && /\bVendor: 2020 Product: 0112\b/i.test(pad.id)
    && pad.axes.length >= 2 && pad.buttons.length >= 16;
}

export class GamepadShortcuts {
  readonly directions = new Set<string>();
  private active: Pad | null = null;
  private held = new Set<number>();
  private needsNeutral = true;

  suspend() {
    this.directions.clear();
    this.held.clear();
    this.needsNeutral = true;
  }

  poll(pads: readonly (Pad | null)[], enabled: boolean, keys: Set<string>,
    bindings: GamepadBindings = defaults, capture?: (button: number) => void) {
    this.directions.clear();
    const current = this.active && pads[this.active.index];
    const pad = supportedPad(current) && current.id === this.active?.id
      ? current : pads.find(supportedPad) ?? null;
    if (!pad || pad.id !== this.active?.id || pad.index !== this.active?.index) this.suspend();
    this.active = pad;
    if (!pad || !enabled) {
      this.suspend();
      return;
    }

    // Read button states and paired axes from the browser's gamepad snapshot.
    // Reference: https://greggman.github.io/html5-gamepad-test/ (MIT, Gregg Tavares).
    const previous = this.held;
    this.held = new Set<number>();
    pad.buttons.forEach((button, index) => { if (button.pressed) this.held.add(index); });
    const [x = 0, y = 0] = pad.axes;
    const left = this.held.has(14), right = this.held.has(15), up = this.held.has(12), down = this.held.has(13);
    const dpad = left || right || up || down;
    const horizontal = dpad ? Number(right) - Number(left) : x < -0.45 ? -1 : x > 0.45 ? 1 : 0;
    const vertical = dpad ? Number(down) - Number(up) : y < -0.45 ? -1 : y > 0.45 ? 1 : 0;

    if (this.needsNeutral) {
      this.needsNeutral = this.held.size > 0 || horizontal !== 0 || vertical !== 0;
      return;
    }
    if (capture) {
      for (const button of this.held) {
        if (remappable(button) && !previous.has(button)) {
          capture(button);
          break;
        }
      }
      return;
    }
    if (horizontal) this.directions.add(horizontal < 0 ? "ArrowLeft" : "ArrowRight");
    if (vertical) this.directions.add(vertical < 0 ? "ArrowUp" : "ArrowDown");
    for (const [shortcut, button] of Object.entries(bindings)) {
      if (button !== undefined && this.held.has(button) && !previous.has(button)) keys.add(shortcut);
    }
  }
}
