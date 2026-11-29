import assert from "node:assert/strict";
import test from "node:test";
import { mountAssistant } from "../src/assistant.ts";

class Element {
  attributes: Record<string,string> = {}; listeners: Record<string, ((event: any) => void)[]> = {};
  hidden = false; tabIndex = 0; scrollTop = 0; parentElement: Element | null = null;
  children: Element[] = [];
  classes = new Set<string>();
  classList = { toggle: (name: string, on: boolean) => on ? this.classes.add(name) : this.classes.delete(name) };
  dataset: Record<string,string> = {};
  constructor(publicId: string) { this.attributes.id = publicId; }
  getAttribute(name: string) { return this.attributes[name] ?? null; }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  addEventListener(name: string, handler: (event: any) => void) { (this.listeners[name] ??= []).push(handler); }
  fire(name: string, event: any = {}) { for (const handler of this.listeners[name] ?? []) handler(event); }
  querySelector(selector: string) { return selector === ".assistant-scroll" ? scroll : null; }
  querySelectorAll() { return []; }
  focus() { focused = this; }
  get nextElementSibling() {
    return this.parentElement?.children[this.parentElement.children.indexOf(this) + 1] ?? null;
  }
  insertBefore(child: Element, before: Element | null) {
    if (child.parentElement) {
      if (child.contains(focused)) focused = null;
      const siblings = child.parentElement.children;
      siblings.splice(siblings.indexOf(child), 1);
    }
    this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child);
    child.parentElement = this;
  }
  contains(target: Element | null): boolean {
    return target === this || this.children.some(child => child.contains(target));
  }
}
let focused: Element | null = null;
const scroll = new Element("scroll");

class Media {
  matches = false;
  private update = () => {};
  constructor(matches: boolean) { this.matches = matches; }
  addEventListener(_event: string, update: () => void) { this.update = update; }
  set(matches: boolean) { this.matches = matches; this.update(); }
}

const paneNames = ["character", "battle", "pets", "items", "tasks", "knowledge", "records", "settings"];
function withAssistant(portraitMode: boolean, run: (fixture: {
  nodes: Map<string, Element>; workspace: Element; portrait: Media; dock: Media;
}) => void) {
  const ids = ["assistant", "play-area", "view", "assistant-status", "assistant-open", "assistant-close", "assistant-swap",
    ...paneNames.flatMap(name => [`assistant-${name}`, `assistant-tab-${name}`])];
  const nodes = new Map(ids.map(id => [id, new Element(id)]));
  const workspace = new Element("workspace"), root = nodes.get("assistant")!, toolbar = new Element("toolbar");
  for (const id of ["play-area", "assistant"]) workspace.insertBefore(nodes.get(id)!, null);
  for (const id of ["assistant-open", "assistant-close", "assistant-swap"]) toolbar.insertBefore(nodes.get(id)!, null);
  for (const name of paneNames) {
    const pane = nodes.get(`assistant-${name}`)!, tab = nodes.get(`assistant-tab-${name}`)!;
    pane.setAttribute("aria-labelledby", `assistant-tab-${name}`);
    root.insertBefore(tab, null);
    root.insertBefore(pane, null);
  }
  const previousDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const previousMedia = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
  const portrait = new Media(portraitMode), dock = new Media(false);
  Object.defineProperty(globalThis, "document", {value: {
    getElementById: (id: string) => nodes.get(id), get activeElement() { return focused; },
  }, configurable: true});
  Object.defineProperty(globalThis, "matchMedia", {value: (query: string) => query === "(orientation: portrait)" ? portrait : dock, configurable: true});
  try { run({ nodes, workspace, portrait, dock }); }
  finally {
    focused = null;
    if (previousDoc) Object.defineProperty(globalThis, "document", previousDoc); else Reflect.deleteProperty(globalThis, "document");
    if (previousMedia) Object.defineProperty(globalThis, "matchMedia", previousMedia); else Reflect.deleteProperty(globalThis, "matchMedia");
  }
}

test("knowledge tab mounts once through keyboard or touch and exposes records navigation", () => {
  withAssistant(false, ({ nodes }) => {
    let mounts = 0;
    const assistant = mountAssistant(() => true, () => { mounts++; });
    assert.equal(mounts, 0);
    const tasks = nodes.get("assistant-tab-tasks")!, knowledge = nodes.get("assistant-tab-knowledge")!;
    for (const name of paneNames.slice(0, 4)) nodes.get(`assistant-tab-${name}`)!.fire("keydown", {key: "ArrowRight", preventDefault() {}});
    assert.equal(focused, tasks);
    assert.equal(mounts, 0);
    tasks.fire("keydown", {key: "ArrowRight", preventDefault() {}});
    assert.equal(mounts, 1);
    assert.equal(focused, knowledge);
    assert.equal(knowledge.attributes["aria-selected"], "true");
    assert.equal(nodes.get("assistant-knowledge")!.hidden, false);
    assistant.showPane("tasks");
    assert.equal(nodes.get("assistant-tab-tasks")!.attributes["aria-selected"], "true");
    assert.equal(focused, tasks);
    assistant.showPane("records");
    assert.equal(nodes.get("assistant-tab-records")!.attributes["aria-selected"], "true");
    assert.equal(focused, nodes.get("assistant-tab-records"));
    knowledge.fire("click");
    assert.equal(mounts, 1);
  });
});

test("battle, inventory and settings can be opened as independent tool pages", () => {
  withAssistant(true, ({ nodes }) => {
    const assistant = mountAssistant(() => true);
    for (const name of ["battle", "items", "settings"] as const) {
      nodes.get(`assistant-tab-${name}`)!.fire("click");
      assert.equal(nodes.get(`assistant-tab-${name}`)!.attributes["aria-selected"], "true");
      assert.deepEqual(paneNames.filter(pane => !nodes.get(`assistant-${pane}`)!.hidden), [name]);
    }
    assistant.showPane("items");
    assert.equal(focused, nodes.get("assistant-tab-items"));
  });
});

test("portrait keeps both areas visible and swaps their focus order without reopening the drawer", () => {
  withAssistant(true, ({ nodes, workspace, portrait, dock }) => {
    const root = nodes.get("assistant")!, opener = nodes.get("assistant-open")!;
    const closer = nodes.get("assistant-close")!, swap = nodes.get("assistant-swap")!;
    const order = () => workspace.children.map(child => child.attributes.id);
    mountAssistant(() => true);
    assert.equal(root.hidden, false);
    assert.equal(opener.hidden, true);
    assert.equal(closer.hidden, true);
    assert.equal(swap.hidden, false);
    assert.deepEqual(order(), ["play-area", "assistant"]);
    swap.focus();
    swap.fire("click");
    assert.equal(focused, swap);
    assert.deepEqual(order(), ["assistant", "play-area"]);

    portrait.set(false);
    assert.equal(swap.hidden, true);
    assert.equal(root.hidden, true);
    assert.equal(focused, opener);
    assert.deepEqual(order(), ["play-area", "assistant"]);
    opener.fire("click");
    assert.equal(root.hidden, false);
    assert.equal(closer.hidden, false);

    dock.set(true);
    assert.equal(root.hidden, false);
    assert.equal(closer.hidden, true);
    portrait.set(true);
    assert.equal(swap.hidden, false);
    assert.deepEqual(order(), ["assistant", "play-area"]);
    swap.fire("click");
    assert.deepEqual(order(), ["play-area", "assistant"]);
  });
});

test("only verified catalog records resolve to preset runners", async () => {
  const assistant = await import("../src/assistant.ts");
  assert.equal(assistant.verifiedKnowledgePreset("quest-mission-v182-003"), "friendship");
  assert.equal(assistant.verifiedKnowledgePreset("quest-mission-v182-009"), "adult");
  assert.equal(assistant.verifiedKnowledgePreset("quest-mission-v182-001"), "yam");
  assert.equal(assistant.verifiedKnowledgePreset("quest-mission-v182-024"), "herb");
  assert.equal(assistant.verifiedKnowledgePreset("quest-mission-v182-018"), "lumber");
  assert.equal(assistant.verifiedKnowledgePreset("quest-mission-v182-011"), "fishing");
  assert.equal(assistant.verifiedKnowledgePreset("quest-mission-v182-014"), "bandit");
  assert.equal(assistant.verifiedKnowledgePreset("quest-mission-v182-002"), null);
  assert.equal(assistant.verifiedKnowledgePreset("quest-mission-v182-003-extra"), null);
});
