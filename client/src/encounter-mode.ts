import { MOVE } from "./field.ts";

export interface EncounterFrame {
  name: string; floor: number; x: number; y: number; hp: number; maxHp: number;
  manual: boolean; busy: boolean; moving: boolean; target: [number, number] | null;
  now: number; walkable(x: number, y: number): boolean;
}

/** 只发相邻格目标，避免地图寻路绕开墙或踩上其他传送点。 */
export class EncounterMode {
  private pos = 0;
  private outward = true;
  private pending: [number, number] | null = null;
  private lastStep = -Infinity;
  private paused = false;
  readonly name: string; readonly floor: number; readonly x: number; readonly y: number;
  private dir: number; readonly distance: number; readonly intervalMs: number; private autoDirection: boolean;
  constructor(name: string, floor: number, x: number, y: number, dir: number, distance: number, intervalMs: number, autoDirection = false) {
    this.name = name; this.floor = floor; this.x = x; this.y = y; this.dir = dir; this.distance = distance; this.intervalMs = intervalMs; this.autoDirection = autoDirection;
  }

  pause() { this.paused = true; }
  owns(target: [number, number] | null) { return target !== null && target === this.pending; }

  step(f: EncounterFrame): { target?: [number, number]; stop?: string } {
    if (f.name !== this.name) return { stop: "角色已切换" };
    if (f.floor !== this.floor) return { stop: "换了地图" };
    if (f.manual || (f.target !== null && f.target !== this.pending)) return { stop: "手动移动" };
    if (f.maxHp <= 0 || f.hp * 5 < f.maxHp) return { stop: "耐久力太低或状态未知" };
    if (f.busy) { this.paused = true; return {}; }
    if (f.moving || f.target !== null) return {};
    if (this.pending) {
      if (f.x === this.pending[0] && f.y === this.pending[1]) {
        this.pos += this.outward ? 1 : -1;
      } else if (!this.paused || f.x !== this.x + MOVE[this.dir][0] * this.pos || f.y !== this.y + MOVE[this.dir][1] * this.pos) {
        return { stop: "位置发生变化" };
      }
      this.pending = null;
    }
    this.paused = false;
    if (f.x !== this.x + MOVE[this.dir][0] * this.pos || f.y !== this.y + MOVE[this.dir][1] * this.pos) return { stop: "位置发生变化" };
    if (!f.walkable(f.x, f.y)) return { stop: "当前站点不安全" };
    if (f.now - this.lastStep < this.intervalMs) return {};
    if (this.pos === this.distance) this.outward = false;
    else if (this.pos === 0) this.outward = true;
    if (this.autoDirection && this.pos === 0 && this.outward) {
      let found = false;
      for (let k = 0; k < 8; k++) {
        const d = (this.dir + k) & 7;
        if (f.walkable(f.x + MOVE[d][0], f.y + MOVE[d][1])) { this.dir = d; found = true; break; }
      }
      if (!found) return { stop: "旁边没有可以走的格子" };
    }
    const sign = this.outward ? 1 : -1;
    const next: [number, number] = [f.x + MOVE[this.dir][0] * sign, f.y + MOVE[this.dir][1] * sign];
    if (!f.walkable(...next)) return { stop: "路被挡住" };
    this.pending = next;
    this.lastStep = f.now;
    return { target: next };
  }
}

export function driveEncounter(mode: EncounterMode, field: { target: [number, number] | null; plainWalkable(x: number, y: number): boolean }, frame: EncounterFrame): { stop?: string } {
  const result = mode.step({ ...frame, target: field.target, walkable: (x, y) => field.plainWalkable(x, y) });
  if ((result.stop || frame.busy) && mode.owns(field.target)) field.target = null;
  if (result.target) field.target = result.target;
  return result.stop ? { stop: result.stop } : {};
}
