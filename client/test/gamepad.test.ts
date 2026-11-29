import assert from "node:assert/strict";
import test from "node:test";
import { GamepadShortcuts, loadGamepadBindings, rebindGamepad } from "../src/gamepad.ts";

function controller(id = "Xbox Wireless Controller", index = 0) {
  return {
    id, index, connected: true, mapping: "standard",
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
  };
}

test("standard mappings use button positions and trigger shortcuts once per press", () => {
  for (const id of ["Xbox Wireless Controller", "Nintendo Switch Pro Controller", "Android Controller"]) {
    const input = new GamepadShortcuts(), keys = new Set<string>();
    const pad = controller(id, 1), pads = [null, pad];
    input.poll(pads, true, keys);
    const shortcuts = ["PickUp", "Escape", "Ctrl+i", "Ctrl+p", "Ctrl+s", "Ctrl+m", "Ctrl+e", "Ctrl+a", "Ctrl+w", "Ctrl+q"];
    for (const [index, key] of shortcuts.entries()) {
      pad.buttons[index].pressed = true;
      input.poll(pads, true, keys);
      assert.deepEqual([...keys], [key], id);
      keys.clear();
      input.poll(pads, true, keys);
      assert.equal(keys.size, 0, id);
      pad.buttons[index].pressed = false;
      input.poll(pads, true, keys);
    }
  }
});

test("the left stick ignores drift and the D-pad takes precedence", () => {
  const input = new GamepadShortcuts(), pad = controller(), keys = new Set<string>();
  pad.axes[0] = 0.12;
  input.poll([pad], true, keys);
  assert.equal(input.directions.size, 0);
  pad.axes.splice(0, 2, 0.75, -0.65);
  input.poll([pad], true, keys);
  assert.deepEqual([...input.directions], ["ArrowRight", "ArrowUp"]);
  pad.buttons[13].pressed = true;
  pad.buttons[14].pressed = true;
  input.poll([pad], true, keys);
  assert.deepEqual([...input.directions], ["ArrowLeft", "ArrowDown"]);
});

test("focus changes and disconnects clear movement until the controller returns to neutral", () => {
  const input = new GamepadShortcuts(), pad = controller(), keys = new Set<string>();
  input.poll([pad], true, keys);
  pad.buttons[12].pressed = true;
  input.poll([pad], true, keys);
  assert.equal(input.directions.has("ArrowUp"), true);
  input.poll([pad], false, keys);
  assert.equal(input.directions.size, 0);
  pad.buttons[0].pressed = true;
  input.poll([pad], true, keys);
  assert.equal(input.directions.size, 0);
  assert.equal(keys.size, 0);
  input.poll([], true, keys);
  input.poll([pad], true, keys);
  assert.equal(keys.size, 0);
  pad.buttons[12].pressed = pad.buttons[0].pressed = false;
  input.poll([pad], true, keys);
  pad.buttons[0].pressed = true;
  input.poll([pad], true, keys);
  assert.deepEqual([...keys], ["PickUp"]);
});

test("raw layouts cannot trigger a keyboard shortcut or take over the active controller", () => {
  const input = new GamepadShortcuts(), keys = new Set<string>();
  const raw = controller("Unknown USB pad");
  raw.mapping = "";
  raw.buttons[0].pressed = true;
  const standard = controller("Android Controller", 1);
  input.poll([raw, standard], true, keys);
  standard.buttons[5].pressed = true;
  input.poll([raw, standard], true, keys);
  assert.deepEqual([...keys], ["Ctrl+m"]);
});

test("rebinds a button exclusively and preserves cleared bindings when saved", () => {
  const bindings = loadGamepadBindings(null);
  const changed = rebindGamepad(bindings, "Ctrl+i", 5);
  assert.equal(changed["Ctrl+i"], 5);
  assert.equal(changed["Ctrl+m"], undefined);
  assert.equal(bindings["Ctrl+m"], 5);
  assert.deepEqual(loadGamepadBindings(JSON.stringify({ version: 2, bindings: changed })), changed);
  const moved = rebindGamepad(changed, "Ctrl+i", 0);
  assert.equal(moved["Ctrl+i"], 0);
  assert.equal(moved.PickUp, undefined);
  assert.deepEqual(loadGamepadBindings(JSON.stringify({ version: 2, bindings: moved })), moved);
  assert.deepEqual(rebindGamepad(changed, "Ctrl+i", 12), changed);
  assert.equal(loadGamepadBindings(null)["Ctrl+m"], 5);
});

test("older profiles gain pickup without restoring their cleared bindings", () => {
  assert.deepEqual(loadGamepadBindings(JSON.stringify({ "Ctrl+i": 7 })), { "Ctrl+i": 7, PickUp: 0 });
  assert.deepEqual(loadGamepadBindings(JSON.stringify({ version: 2, bindings: {} })), {});
});

test("capturing a remap never emits gameplay input and keeps the captured button released afterward", () => {
  const input = new GamepadShortcuts(), pad = controller(), keys = new Set<string>();
  const captured: number[] = [];
  const bindings = rebindGamepad(loadGamepadBindings(null), "F11", 10);
  input.poll([pad], true, keys, bindings, button => captured.push(button));
  pad.buttons[10].pressed = true;
  input.poll([pad], true, keys, bindings, button => captured.push(button));
  assert.deepEqual(captured, [10]);
  assert.equal(keys.size, 0);
  input.poll([pad], true, keys, bindings);
  assert.equal(keys.size, 0);
  pad.buttons[10].pressed = false;
  input.poll([pad], true, keys, bindings);
  pad.buttons[10].pressed = true;
  input.poll([pad], true, keys, bindings);
  assert.deepEqual([...keys], ["F11"]);
});

test("the verified AYN Thor raw profile recognizes buttons and the left stick", () => {
  const input = new GamepadShortcuts(), keys = new Set<string>();
  const pad = controller("Xbox Wireless Controller (Vendor: 2020 Product: 0112)");
  pad.mapping = "";
  pad.axes = [0, 0, 0, 0, 0, 0];
  input.poll([pad], true, keys);
  pad.buttons[5].pressed = true;
  pad.buttons[12].pressed = true;
  input.poll([pad], true, keys);
  assert.deepEqual([...keys], ["Ctrl+m"]);
  assert.deepEqual([...input.directions], ["ArrowUp"]);
  pad.buttons[12].pressed = false;
  pad.axes[0] = 0.8;
  input.poll([pad], true, keys);
  assert.deepEqual([...input.directions], ["ArrowRight"]);
});

test("each cardinal D-pad button maps to its keyboard direction and clears on release", () => {
  const input = new GamepadShortcuts(), keys = new Set<string>();
  const pad = controller();
  input.poll([pad], true, keys);
  for (const [index, direction] of [[12, "ArrowUp"], [13, "ArrowDown"], [14, "ArrowLeft"], [15, "ArrowRight"]] as const) {
    pad.buttons[index].pressed = true;
    input.poll([pad], true, keys);
    assert.deepEqual([...input.directions], [direction]);
    pad.buttons[index].pressed = false;
    input.poll([pad], true, keys);
    assert.equal(input.directions.size, 0);
  }
});
