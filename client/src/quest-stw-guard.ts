import type { RoutePoint } from "./proto.gen.ts";

export interface StwBattleGuard {
  at: RoutePoint;
  name: string;
  enemy: {name: string; sprite: number};
  prompt: string;
}

const battleGuards: readonly StwBattleGuard[] = [
  {at:{floor:100,x:472,y:297},name:"坏心眼的愿藏",enemy:{name:"坏心眼的愿藏",sprite:100401},prompt:"如果能赢过我的话就让你通过。要决胜负吗？"},
  {at:{floor:200,x:479,y:507},name:"想成为山贼的近藏",enemy:{name:"近藏",sprite:100407},prompt:"如果想通过就先打倒我！"},
];

export function stwBattleGuard(floor: number, x: number, y: number): StwBattleGuard | undefined {
  return battleGuards.find(({at}) => at.floor === floor && at.x === x && Math.abs(at.y - y) === 1);
}
