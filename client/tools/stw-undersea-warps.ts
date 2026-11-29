import type { StwWarpIndex } from "./stw-warp-index.ts";

// On floor 817 the cursor values identify map tiles. The original route on
// each side and the server warp table distinguish these from window clicks.
const crossings = [
  {pixel:"485,369", from:["144,24","145,25"], following:["144,39","144,38"], enter:[144,25], landing:[143,34]},
  {pixel:"463,338", from:["146,43"], following:["145,55","145,57","148,54"], enter:[146,44], landing:[145,52]},
  {pixel:"484,158", from:["148,63"], following:["148,73"], enter:[149,63], landing:[148,70]},
  {pixel:"316,138", from:["254,75"], following:["264,69","263,69","262,70"], enter:[255,74], landing:[262,72]},
  {pixel:"194,140", from:["264,43"], following:["275,40","274,42"], enter:[264,42], landing:[272,40]},
  {pixel:"477,355", from:["365,127"], following:["355,135"], enter:[365,128], landing:[358,132]},
  {pixel:"445,330", from:["376,203"], following:["366,210"], enter:[376,204], landing:[369,207]},
  {pixel:"97,114", from:["23,125"], following:["22,118"], enter:[23,124], landing:[24,119]},
  {pixel:"61,142", from:["42,133"], following:["38,123","40,124"], enter:[42,132], landing:[41,125]},
  {pixel:"121,125", from:["52,156"], following:["50,146"], enter:[52,155], landing:[52,149]},
  {pixel:"25,212", from:["53,156"], following:["54,150"], enter:[52,155], landing:[52,149]},
];

export function stwUnderseaWarp(from: string, pixel: string, following: string, warps: StwWarpIndex): string | undefined {
  const crossing = crossings.find(c => c.pixel === pixel && c.from.includes(from) && c.following.includes(following));
  if (!crossing) return;
  const native = warps.get(`817,${crossing.enter.join(",")}`);
  if (native?.floor !== 817 || native.x !== crossing.landing[0] || native.y !== crossing.landing[1]) return;
  return `stwtilewarp 817,${from},${crossing.enter.join(",")},${crossing.landing.join(",")}`;
}
