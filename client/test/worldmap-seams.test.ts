import assert from "node:assert/strict";
import { test } from "node:test";
import { MapWindow } from "../src/worldmap.ts";
import { settings } from "../src/menus.ts";

// A transparent sprite models the transparent edge of the real ground art.
// Rasterize filled rectangles so the test checks the resulting ground pixels.
class Pixels {
  fillStyle: string | object = "";
  imageSmoothingEnabled = false;
  pixels = Array.from({ length: 60 * 60 }, () => "");
  fillRect(x: number, y: number, w: number, h: number) {
    if (typeof this.fillStyle !== "string") return; // vignette
    for (let py = Math.ceil(y); py < Math.floor(y + h); py++) {
      for (let px = Math.ceil(x); px < Math.floor(x + w); px++) {
        if (px >= 0 && px < 60 && py >= 0 && py < 60) this.pixels[py * 60 + px] = this.fillStyle;
      }
    }
  }
  drawImage() {} // the transparent edge leaves the underlying pixel untouched
  createRadialGradient() { return { addColorStop() {} }; }
  at(x: number, y: number) { return this.pixels[y * 60 + x]; }
}

for (const art of [true, false]) for (const s of [2, 3]) {
  test(`small ${art ? "art" : "color"} map ground has no dark pinholes at ${s}px`, () => {
    const previous = settings.mapArt;
    settings.mapArt = art;
    try {
      const ctx = new Pixels();
      const win = Object.create(MapWindow.prototype) as any;
      win.colors = { sprite: () => ({ c: {}, ox: -32, oy: -24, w: 64, h: 48 }), color: () => [200, 180, 120] };
      win.host = { assets: { footprint: () => [1, 1] } };
      const view = { w: 11, h: 11, seen: new Uint8Array(121).fill(1), walk: new Uint8Array(121).fill(1), tiles: new Uint16Array(121).fill(101), objs: new Uint16Array(121) };
      view.seen[0] = 0;
      win.paint(ctx, view, { requestFloor() {} }, 5, 5, s, 60, 60);
      for (let y = 27; y <= 32; y++) for (let x = 27; x <= 32; x++) {
        assert.equal(ctx.at(x, y), "rgb(200,180,120)", `dark ground pixel at ${x},${y}`);
      }
      assert.equal(ctx.at(0, 0), "#0a0f1c", "outside explored ground stays dark");
    } finally { settings.mapArt = previous; }
  });
}

test("small art map leaves unexplored and blocked regions dark", () => {
  const previous = settings.mapArt;
  settings.mapArt = true;
  try {
    const ctx = new Pixels();
    const win = Object.create(MapWindow.prototype) as any;
    win.colors = { sprite: () => ({ c: {}, ox: -32, oy: -24, w: 64, h: 48 }), color: () => [200, 180, 120] };
    win.host = { assets: { footprint: () => [1, 1] } };
    const view = { w: 11, h: 11, seen: new Uint8Array(121), walk: new Uint8Array(121), tiles: new Uint16Array(121).fill(101), objs: new Uint16Array(121) };
    view.seen[5 * 11 + 5] = 1; view.walk[5 * 11 + 5] = 1;
    view.seen[5 * 11 + 8] = 1; // known obstacle: walk remains zero
    win.paint(ctx, view, { requestFloor() {} }, 5, 5, 2, 60, 60);
    assert.equal(ctx.at(30, 30), "rgb(200,180,120)");
    assert.equal(ctx.at(24, 34), "#0a0f1c", "unexplored ground");
    assert.equal(ctx.at(36, 25), "#0a0f1c", "known obstacle");
  } finally { settings.mapArt = previous; }
});

test("normal zoom art does not receive the small-scale ground underlay", () => {
  const previous = settings.mapArt;
  settings.mapArt = true;
  try {
    const ctx = new Pixels();
    const win = Object.create(MapWindow.prototype) as any;
    win.colors = { sprite: () => ({ c: {}, ox: -32, oy: -24, w: 64, h: 48 }), color: () => [200, 180, 120] };
    win.host = { assets: { footprint: () => [1, 1] } };
    const view = { w: 1, h: 1, seen: new Uint8Array([1]), walk: new Uint8Array([1]), tiles: new Uint16Array([101]), objs: new Uint16Array(1) };
    win.paint(ctx, view, { requestFloor() {} }, 0, 0, 4, 60, 60);
    assert.equal(ctx.at(30, 30), "#0a0f1c"); // transparent art, with no color underneath
  } finally { settings.mapArt = previous; }
});
