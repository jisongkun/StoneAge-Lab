import assert from "node:assert/strict";
import test from "node:test";
import * as hotel from "../src/quest-hotel-katan.ts";
import * as marinas from "../src/quest-samgir-marinas.ts";
import * as manors from "../src/quest-manors.ts";
import { parseQuestProgram } from "../src/quest-script.ts";

test("traffic route candidates run the original script suffix on the matching landing floor", () => {
  const routes = [
    [(marinas as any).samgirMarinasCandidates, marinas.samgirMarinasScript, [[1000,92,99],[100,637,493],[2000,107,80]], [[92,99],[636,493],[106,80]]],
    [(hotel as any).hotelKatanCandidates, hotel.hotelKatanScript, [[1300,27,23],[100,621,192],[1400,71,115]], [[27,23],[621,192],[71,114]]],
    [(manors as any).samgirManorCandidates, manors.samgirManorScript, [[1000,93,101],[100,637,492],[1040,24,41]], [[93,101],[633,492],[26,41]]],
    [(manors as any).marinasManorCandidates, (manors as any).marinasManorScript, [[2000,61,58],[100,79,614],[2030,63,64]], [[61,58],[80,613],[60,60]]],
    [(manors as any).kakaraManorCandidates, manors.kakaraManorScript, [[4000,67,57],[200,304,600],[4030,61,34]], [[67,57],[306,598],[59,34]]],
  ] as const;
  for (const [candidates, original, positions, firstWalks] of routes) {
    assert.ok(Array.isArray(candidates), "missing traffic candidates");
    assert.equal(candidates.length, positions.length);
    const fullSteps = parseQuestProgram(original).steps;
    for (const [i, [floor,x,y]] of positions.entries()) {
      const candidate = candidates[i];
      assert.deepEqual(candidate.start, {floor,x,y});
      const steps = parseQuestProgram(candidate.script).steps;
      assert.deepEqual(steps[0], {kind:"waitmap", floor, timeout:10000});
      assert.deepEqual((steps[1] as any).kind, "walk");
      assert.deepEqual([(steps[1] as any).x, (steps[1] as any).y], firstWalks[i]);
      assert.deepEqual(steps, fullSteps.slice(fullSteps.length - steps.length));
    }
  }
});

test("a candidate and route endpoint mismatch is rejected before moving", async () => {
  const { mountQuestPanel } = await import("../src/quest-panel.ts");
  class Element {
    textContent = ""; className = ""; disabled = false; children: Element[] = [];
    setAttribute() {} addEventListener() {} append(...children: Element[]) { this.children.push(...children); }
    prepend(child: Element) { this.children.unshift(child); }
    all(): Element[] { return [this, ...this.children.flatMap(child => child.all())]; }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {value: {createElement: () => new Element()}, configurable: true});
  let walks = 0;
  const origin = {floor: 1400, x: 71, y: 115}, endpoint = {floor: 1400, x: 71, y: 114};
  const host = {
    open: () => ({view: () => ({...origin,moving:false,fighting:false,corrected:0,dialog:null}), walk: () => { walks++; return "blocked"; }, stop() {}}),
    adultState: () => ({floor:1400,level:1,items:[],quests:[]}), inParty: () => false,
    route: async () => ({ok:true,candidate:1,origin,segments:[{kind:"walk",from:origin,enter:endpoint,to:endpoint}]}),
  };
  try {
    const root = new Element();
    const panel = mountQuestPanel(root as any, host as any);
    panel.startPreset("hotel-katan");
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(walks, 0);
    assert.match(root.all().find(e => e.className === "assistant-tool-message")!.textContent, /路线.*入口/);
  } finally { if (previous) Object.defineProperty(globalThis,"document",previous); else Reflect.deleteProperty(globalThis,"document"); }
});
