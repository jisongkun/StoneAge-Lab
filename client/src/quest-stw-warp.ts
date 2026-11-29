import type { RoutePoint } from "./proto.gen.ts";

interface StwWarp {
  from: RoutePoint;
  npc: Pick<RoutePoint, "x" | "y">;
  to: RoutePoint;
  prompt: string;
}

const cavePrompt = "你要继续前进的话，就请进吧。";
const warps: readonly StwWarp[] = [
  {from:{floor:31903,x:39,y:5}, npc:{x:39,y:4}, to:{floor:31904,x:7,y:3}, prompt:"喔！是管理人叫你来的呀！"},
  {from:{floor:300,x:102,y:228}, npc:{x:103,y:228}, to:{floor:300,x:105,y:228}, prompt:cavePrompt},
  {from:{floor:300,x:108,y:226}, npc:{x:108,y:225}, to:{floor:32001,x:29,y:3}, prompt:cavePrompt},
];

export function stwWarp(floor: number, x: number, y: number): StwWarp | undefined {
  return warps.find(({from}) => from.floor === floor && from.x === x && from.y === y);
}
