import type { RoutePoint } from "./proto.gen.ts";

interface StwWarp {
  from: RoutePoint;
  npc: Pick<RoutePoint, "x" | "y">;
  to: RoutePoint;
  prompt: string;
}

const cavePrompt = "你要继续前进的话，就请进吧。";
const ruriPrompt = "你进入这个洞窟\n应该没问题吧";
const warps: readonly StwWarp[] = [
  {from:{floor:31903,x:39,y:5}, npc:{x:39,y:4}, to:{floor:31904,x:7,y:3}, prompt:"喔！是管理人叫你来的呀！"},
  {from:{floor:300,x:102,y:228}, npc:{x:103,y:228}, to:{floor:300,x:105,y:228}, prompt:cavePrompt},
  {from:{floor:300,x:108,y:226}, npc:{x:108,y:225}, to:{floor:32001,x:29,y:3}, prompt:cavePrompt},
  {from:{floor:200,x:359,y:672}, npc:{x:359,y:671}, to:{floor:21001,x:4,y:3}, prompt:ruriPrompt},
  {from:{floor:200,x:360,y:671}, npc:{x:359,y:671}, to:{floor:21001,x:4,y:3}, prompt:ruriPrompt},
  {from:{floor:21003,x:34,y:11}, npc:{x:34,y:10}, to:{floor:21003,x:34,y:7}, prompt:"你似乎拥有能够继续往前"},
  {from:{floor:20301,x:200,y:38}, npc:{x:200,y:39}, to:{floor:20301,x:200,y:41}, prompt:"你想要继续前进吗？"},
];

export function stwWarp(floor: number, x: number, y: number): StwWarp | undefined {
  return warps.find(({from}) => from.floor === floor && from.x === x && from.y === y);
}
