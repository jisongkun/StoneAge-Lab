import { test } from "node:test";
import assert from "node:assert/strict";
import { FieldPanel, type PanelHost } from "../src/fieldpanel.ts";

test("native game settings show the build-stamped release and omit it in development", t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  t.after(() => original ? Object.defineProperty(globalThis, "document", original) : Reflect.deleteProperty(globalThis, "document"));
  const document = { title: "石器时代 H5 · v1.2.3" };
  Object.defineProperty(globalThis, "document", { configurable: true, value: document });
  const texts: string[] = [];
  const ui = { window() {}, hitBox: () => false, clicked: () => false, hovered: () => false, image: () => false,
    text(_x: number, _y: number, value: string) { texts.push(value); } };
  const panel = new FieldPanel({ ui, etc: () => 0, hidden: () => true } as unknown as PanelHost);
  panel.toggleEtc();
  panel.frame([]);
  assert.ok(texts.includes("版本 v1.2.3"));
  texts.length = 0;
  document.title = "石器时代 H5";
  panel.frame([]);
  assert.equal(texts.some(value => value.startsWith("版本 ")), false);
});
