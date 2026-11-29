import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Mouse, Ui } from "../src/ui.ts";
import type { Assets } from "../src/assets.ts";

function canvasInput(t: TestContext) {
  const window = new EventTarget();
  const globals = { addEventListener: window.addEventListener.bind(window), location: { search: "" } };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  const canvas = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 20, top: 40, right: 420, bottom: 340, width: 400, height: 300 }),
    setPointerCapture() {},
  });
  const mouse = new Mouse();
  mouse.attach(canvas as unknown as HTMLCanvasElement);
  const ui = new Ui({} as Assets, mouse);
  function pointer(event: string, clientX: number, clientY: number, pointerId = 1) {
    canvas.dispatchEvent(Object.assign(new Event(event, { cancelable: true }), { button: 0, pointerType: "touch", pointerId, clientX, clientY }));
  }
  return { canvas, mouse, ui, pointer };
}

test("a touch tap activates the top canvas control once at scaled coordinates", t => {
  const { mouse, ui, pointer } = canvasInput(t);
  ui.hitBox(100, 100, 200, 200, "lower");
  ui.hitBox(110, 110, 180, 180, "upper");
  ui.end();
  pointer("pointerdown", 80, 100);
  assert.equal(mouse.clicked, false);
  pointer("pointerup", 80, 100);
  ui.begin();
  assert.equal(ui.clicked("upper"), true);
  assert.equal(ui.clicked("lower"), false);
  ui.end();
  ui.begin();
  assert.equal(mouse.x, -1);
  assert.equal(ui.clicked("upper"), false);
});

test("a cancelled, dragged or secondary contact cannot activate the canvas", t => {
  const { mouse, pointer } = canvasInput(t);
  pointer("pointerdown", 80, 100);
  pointer("pointerdown", 80, 100, 2);
  pointer("pointerup", 80, 100, 2);
  assert.equal(mouse.clicked, false);
  pointer("pointercancel", 80, 100);
  pointer("pointerup", 80, 100);
  assert.equal(mouse.clicked, false);
  pointer("pointerdown", 80, 100);
  pointer("pointermove", 120, 100);
  pointer("pointerup", 80, 100);
  assert.equal(mouse.clicked, false);
  pointer("pointerdown", 80, 100);
  pointer("pointerup", 80, 100);
  assert.equal(mouse.clicked, true);
});

test("mouse buttons retain their existing press semantics", t => {
  const { canvas, mouse } = canvasInput(t);
  const press = (button: number) => canvas.dispatchEvent(Object.assign(new Event("mousedown"), { clientX: 80, clientY: 100, button }));
  press(0);
  assert.equal(mouse.down, true);
  assert.equal(mouse.clicked, true);
  press(2);
  assert.equal(mouse.rightClicked, true);
});
