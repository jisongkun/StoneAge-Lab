// 北岛交通路线，改编自「霍特尔到卡坦」：只保留移动和地图确认。
// 原脚本的 set、nearpos 语义未验证；省略署名发话。第二处传送入口按本服地图改为 (259,170)。
export const hotelKatanStart = { floor: 1300, x: 27, y: 23 } as const;
export const hotelKatanEnd = { floor: 1400, x: 74, y: 102 } as const;
export const hotelKatanScript = `' 改编自北岛※霍特尔到卡坦：仅移动和地图；省略 set、nearpos、署名发话
waitmap 1300,10
walkpos 27,23
walkpos 26,23
walkpos 26,29
walkpos 26,32
walkpos 28,34
walkpos 28,40
walkpos 28,46
walkpos 28,52
walkpos 28,58
walkpos 28,61
walkpos 23,61
waitmap 100,10
walkpos 621,192
walkpos 615,192
walkpos 609,198
walkpos 603,204
walkpos 599,208
walkpos 593,205
walkpos 591,204
walkpos 580,204
walkpos 574,204
walkpos 568,204
walkpos 562,204
walkpos 556,204
walkpos 550,204
walkpos 544,204
walkpos 538,204
walkpos 532,204
walkpos 526,204
walkpos 520,204
walkpos 514,204
walkpos 508,204
walkpos 502,204
walkpos 496,204
walkpos 490,204
walkpos 484,204
walkpos 477,204
walkpos 471,204
walkpos 465,204
walkpos 459,204
walkpos 453,204
walkpos 447,204
walkpos 441,204
walkpos 435,204
walkpos 429,204
walkpos 423,204
walkpos 417,204
walkpos 415,204
walkpos 408,197
walkpos 404,193
walkpos 400,191
walkpos 394,191
walkpos 388,191
walkpos 382,191
walkpos 376,191
walkpos 370,191
walkpos 364,191
walkpos 358,191
walkpos 352,191
walkpos 346,191
walkpos 340,191
walkpos 334,188
walkpos 328,185
walkpos 322,185
walkpos 316,185
walkpos 310,185
walkpos 304,185
walkpos 298,185
walkpos 292,185
walkpos 286,185
walkpos 280,185
walkpos 274,185
walkpos 268,185
walkpos 262,185
walkpos 256,185
walkpos 256,179
walkpos 256,175
walkpos 259,172
walkpos 259,170
waitmap 1400,10
walkpos 71,114
walkpos 71,108
walkpos 71,102
walkpos 74,102
end
`;

// Candidate order must match QuestRoute's server-side goals.
export const hotelKatanCandidates = [
  { start: hotelKatanStart, script: hotelKatanScript },
  { start: { floor: 100, x: 621, y: 192 }, script: hotelKatanScript.slice(hotelKatanScript.indexOf("waitmap 100,10")) },
  { start: { floor: 1400, x: 71, y: 115 }, script: hotelKatanScript.slice(hotelKatanScript.indexOf("waitmap 1400,10")) },
] as const;
