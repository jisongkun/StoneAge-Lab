import type {StwWarpIndex} from "./stw-warp-index.ts";

// Archived map clicks around fixed portals. Pixel values identify old route
// shapes only; the resulting action walks to the local server's portal tile.
const crossings = [
  {floors:[30611,30615,30621,30625],from:"8,23",pixel:"89,405",following:"16,4",enter:[7,23],landing:[8,4]},
  {floors:[30612,30616,30622,30626],from:"17,25",pixel:"37,348",following:"7,14",enter:[16,25],landing:[7,13]},
  {floors:[30613,30617,30623,30627],from:"26,28",pixel:"619,290",following:"33,9",enter:[26,29],landing:[34,8]},
  {floors:[30614,30618,30624,30628],from:"42,21",pixel:"177,36",following:"7,43",enter:[43,20],landing:[7,42]},
  {floors:[30618],from:"8,42",pixel:"53,289",following:"40,23",enter:[7,42],landing:[43,20]},
  {floors:[30618],from:"8,23",pixel:"65,247",following:"14,13",enter:[7,23],landing:[10,11]},
  {floors:[30614],from:"8,42",pixel:"68,276",following:"40,23",enter:[7,42],landing:[43,20]},
  {floors:[30614],from:"20,23",pixel:"17,85",following:"8,34",enter:[19,22],landing:[7,32]},
  {floors:[30694],from:"69,57",pixel:"284,213",following:"38,49",enter:[69,56],landing:[38,49]},
];

export function stwMazeWarp(floor: number, from: string, pixel: string, following: string, warps: StwWarpIndex): string | undefined {
  const crossing = crossings.find(c => c.floors.includes(floor) && c.from === from && c.pixel === pixel && c.following === following);
  if (!crossing) return;
  const native = warps.get(`${floor},${crossing.enter.join(",")}`);
  if (native?.floor !== floor || native.x !== crossing.landing[0] || native.y !== crossing.landing[1]) return;
  return `stwtilewarp ${floor},${from},${crossing.enter.join(",")},${crossing.landing.join(",")}`;
}

export function stwMazeExit(floor: number, from: string, pixel: string, warps: StwWarpIndex): string | undefined {
  const destination = floor === 30618 ? 30619 : floor === 30628 ? 30620 : undefined;
  const native = warps.get(`${floor},43,40`);
  if (!destination || from !== "43,41" || pixel !== "161,39" ||
      native?.floor !== destination || native.x !== 34 || native.y !== 20) return;
  return `waitmap(${floor},5000)\nfindpath(43,40)\nwaitmap(${destination},180000)`;
}
