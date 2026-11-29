import assert from "node:assert/strict";
import test from "node:test";
import { mountAssistant } from "../src/assistant.ts";

class Element {
  attributes: Record<string,string> = {}; listeners: Record<string, ((event: any) => void)[]> = {};
  hidden = false; tabIndex = 0; scrollTop = 0; parentElement: Element | null = null;
  classList = { toggle() {} }; dataset: Record<string,string> = {};
  constructor(publicId: string) { this.attributes.id = publicId; }
  getAttribute(name: string) { return this.attributes[name] ?? null; }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  addEventListener(name: string, handler: (event: any) => void) { (this.listeners[name] ??= []).push(handler); }
  fire(name: string, event: any = {}) { for (const handler of this.listeners[name] ?? []) handler(event); }
  querySelector(selector: string) { return selector === ".assistant-scroll" ? scroll : null; }
  querySelectorAll() { return []; }
  focus() { focused = this; }
  contains() { return false; }
}
let focused: Element | null = null;
const scroll = new Element("scroll");

test("knowledge tab mounts once through keyboard or touch and exposes records navigation", () => {
  const ids = ["assistant", "view", "assistant-status", "assistant-open", "assistant-close", ...["character", "pets", "tasks", "knowledge", "records"].flatMap(name => [`assistant-${name}`, `assistant-tab-${name}`])];
  const nodes = new Map(ids.map(id => [id, new Element(id)]));
  nodes.get("assistant")!.parentElement = new Element("workspace");
  for (const name of ["character", "pets", "tasks", "knowledge", "records"]) nodes.get(`assistant-${name}`)!.setAttribute("aria-labelledby", `assistant-tab-${name}`);
  const previousDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const previousMedia = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
  Object.defineProperty(globalThis, "document", {value: {getElementById: (id: string) => nodes.get(id), activeElement: null}, configurable: true});
  Object.defineProperty(globalThis, "matchMedia", {value: () => ({matches: false, addEventListener() {}}), configurable: true});
  try {
    let mounts = 0;
    const assistant = mountAssistant(() => true, () => { mounts++; });
    assert.equal(mounts, 0);
    const character = nodes.get("assistant-tab-character")!, pets = nodes.get("assistant-tab-pets")!, tasks = nodes.get("assistant-tab-tasks")!, knowledge = nodes.get("assistant-tab-knowledge")!;
    character.fire("keydown", {key: "ArrowRight", preventDefault() {}});
    pets.fire("keydown", {key: "ArrowRight", preventDefault() {}});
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
  } finally {
    if (previousDoc) Object.defineProperty(globalThis, "document", previousDoc); else Reflect.deleteProperty(globalThis, "document");
    if (previousMedia) Object.defineProperty(globalThis, "matchMedia", previousMedia); else Reflect.deleteProperty(globalThis, "matchMedia");
  }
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
