import assert from "node:assert/strict";
import test from "node:test";
import { mountFullscreen } from "../src/fullscreen.ts";

function surface() {
  const document = Object.assign(new EventTarget(), {
    fullscreenElement: null as object | null,
    webkitFullscreenElement: null as object | null,
    documentElement: {},
    exitFullscreen: undefined as (() => Promise<void>) | undefined,
    webkitExitFullscreen: undefined as (() => void) | undefined,
  });
  const button = Object.assign(new EventTarget(), { ownerDocument: document, textContent: "" });
  const status = { textContent: "" };
  return { document, button: button as unknown as HTMLButtonElement, status: status as HTMLElement };
}

test("enters the full document and follows browser-initiated exit", async () => {
  const { document, button, status } = surface();
  document.documentElement = {
    async requestFullscreen(options: FullscreenOptions) {
      assert.equal(options.navigationUI,"hide");
      document.fullscreenElement = document.documentElement;
      document.dispatchEvent(new Event("fullscreenchange"));
    },
  };
  document.exitFullscreen = async () => {
    document.fullscreenElement = null;
    document.dispatchEvent(new Event("fullscreenchange"));
  };
  const fullscreen = mountFullscreen(button, status);
  assert.equal(button.textContent, "全屏");
  await fullscreen.toggle();
  assert.equal(document.fullscreenElement, document.documentElement);
  assert.equal(button.textContent, "退出全屏");
  await fullscreen.toggle();
  assert.equal(document.fullscreenElement,null);
  await fullscreen.toggle();
  await document.exitFullscreen();
  assert.equal(button.textContent,"全屏");
});

test("uses older WebKit fullscreen methods when provided", async () => {
  const { document, button, status } = surface();
  document.documentElement = {
    webkitRequestFullscreen() {
      document.webkitFullscreenElement = document.documentElement;
      document.dispatchEvent(new Event("webkitfullscreenchange"));
    },
  };
  document.webkitExitFullscreen = () => {
    document.webkitFullscreenElement = null;
    document.dispatchEvent(new Event("webkitfullscreenchange"));
  };
  const fullscreen = mountFullscreen(button, status);
  await fullscreen.toggle();
  assert.equal(button.textContent,"退出全屏");
  await fullscreen.toggle();
  assert.equal(button.textContent,"全屏");
});

test("reports unsupported and rejected requests without showing an exit control", async () => {
  const { document, button, status } = surface();
  const fullscreen = mountFullscreen(button,status);
  await fullscreen.toggle();
  assert.match(status.textContent!, /不支持/);
  document.documentElement = { async requestFullscreen() { throw new TypeError("permission denied"); } };
  await fullscreen.toggle();
  assert.match(status.textContent!, /未允许/);
  assert.equal(button.textContent,"全屏");
});

test("reports when mobile browser fullscreen leaves the toolbars visible", async () => {
  const { document, button, status } = surface();
  let checkViewport: (() => void) | undefined;
  const view = {
    innerWidth: 1138,
    innerHeight: 519,
    screen: { width: 1138, height: 640 },
    visualViewport: { scale: 1 },
    matchMedia: () => ({ matches: true }),
    clearTimeout() { checkViewport = undefined; },
    setTimeout(callback: () => void) { checkViewport = callback; return 1; },
  };
  Object.assign(document, { defaultView: view });
  document.documentElement = {
    async requestFullscreen() {
      document.fullscreenElement = document.documentElement;
      document.dispatchEvent(new Event("fullscreenchange"));
    },
  };
  const fullscreen = mountFullscreen(button, status);
  await fullscreen.toggle();
  assert.ok(checkViewport);
  checkViewport();
  assert.match(status.textContent!, /保留了工具栏/);
});
