type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};
type FullscreenRoot = HTMLElement & { webkitRequestFullscreen?: () => void };

export function mountFullscreen(button: HTMLButtonElement, message: HTMLElement) {
  const doc = button.ownerDocument as FullscreenDocument;
  const active = () => !!(doc.fullscreenElement || doc.webkitFullscreenElement);
  const view = doc.defaultView;
  let changing = false;
  let viewportCheck = 0;

  function sync() {
    button.textContent = active() ? "退出全屏" : "全屏";
    message.textContent = "";
    if (!view) return;
    view.clearTimeout(viewportCheck);
    if (!active() || !view.matchMedia("(any-pointer: coarse)").matches) return;
    viewportCheck = view.setTimeout(() => {
      if (active() && (view.visualViewport?.scale ?? 1) === 1 &&
        Math.abs(view.screen.width - view.innerWidth) <= 16 &&
        view.screen.height - view.innerHeight >= 48) {
        message.textContent = "当前浏览器保留了工具栏或系统栏，页面未占满屏幕。";
      }
    }, 900);
  }

  function rejected() {
    message.textContent = "浏览器未允许切换全屏，请直接点「全屏」重试。";
  }

  async function toggle() {
    if (changing) return;
    changing = true;
    message.textContent = "";
    try {
      const root = doc.documentElement as FullscreenRoot;
      if (active()) {
        if (doc.fullscreenElement && doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen();
        else rejected();
      } else if (root.requestFullscreen) {
        await root.requestFullscreen({ navigationUI: "hide" });
      } else if (root.webkitRequestFullscreen) {
        root.webkitRequestFullscreen();
      } else {
        message.textContent = "此浏览器不支持网页全屏。";
      }
    } catch {
      rejected();
    } finally {
      changing = false;
    }
  }

  button.addEventListener("click", () => { void toggle(); });
  doc.addEventListener("fullscreenchange", sync);
  doc.addEventListener("webkitfullscreenchange", sync);
  doc.addEventListener("webkitfullscreenerror", rejected);
  sync();
  return { toggle };
}
