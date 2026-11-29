// 移动路线改编自旧版 STW SEC；保留原脚本路径和地图确认，省略署名发话及无关延时。
// 检查点使用本服实际传送落点；候选顺序与服务端 QuestRoute 一致。

// 来源：脚本/【交通脚本】/尼斯大陆交通/南岛交通/【加加出发】/加加到塔姆塔姆村.sec
export const jajaTamtamScript = `waitmap 3000,10
walkpos 89,94
walkpos 87,88
walkpos 85,82
walkpos 85,77
walkpos 86,73
walkpos 86,70
walkpos 86,67
walkpos 85,64
walkpos 83,62
walkpos 79,59
walkpos 77,58
walkpos 73,57
waitmap 200,10
walkpos 579,314
walkpos 571,312
walkpos 570,310
walkpos 569,310
walkpos 564,309
walkpos 559,308
walkpos 555,308
walkpos 552,309
walkpos 549,310
walkpos 547,309
walkpos 543,308
walkpos 540,306
walkpos 537,305
walkpos 535,303
walkpos 533,300
walkpos 533,295
walkpos 534,290
walkpos 538,286
walkpos 541,283
walkpos 541,280
walkpos 541,278
walkpos 544,274
walkpos 546,272
walkpos 546,268
walkpos 544,266
walkpos 543,262
walkpos 543,257
walkpos 541,253
walkpos 540,248
walkpos 538,245
walkpos 536,241
walkpos 533,238
walkpos 530,234
walkpos 527,231
walkpos 524,227
walkpos 521,223
walkpos 517,219
walkpos 515,216
walkpos 512,216
walkpos 510,214
walkpos 507,211
walkpos 506,206
walkpos 505,202
walkpos 503,200
walkpos 500,197
walkpos 497,194
walkpos 493,190
walkpos 491,185
walkpos 488,182
walkpos 486,177
walkpos 485,171
walkpos 485,165
walkpos 484,162
walkpos 483,160
walkpos 480,157
walkpos 477,153
walkpos 473,150
walkpos 470,146
walkpos 466,145
walkpos 463,142
walkpos 462,138
walkpos 461,137
walkpos 461,134
walkpos 462,127
walkpos 465,123
walkpos 468,119
walkpos 472,115
walkpos 474,115
walkpos 474,114
walkpos 474,113
walkpos 475,111
walkpos 476,109
walkpos 478,106
walkpos 481,104
walkpos 484,101
walkpos 485,100
walkpos 487,99
walkpos 486,95
walkpos 483,94
walkpos 480,94
waitmap 3100,10
walkpos 80,77
walkpos 77,77
end
`;
export const jajaTamtamCandidates = [
  { start: { floor: 3000, x: 89, y: 94 }, script: jajaTamtamScript },
  { start: { floor: 200, x: 587, y: 316 }, script: jajaTamtamScript.slice(jajaTamtamScript.indexOf("waitmap 200,10")) },
  { start: { floor: 3100, x: 84, y: 79 }, script: jajaTamtamScript.slice(jajaTamtamScript.indexOf("waitmap 3100,10")) },
  { start: { floor: 3100, x: 77, y: 77 }, script: `waitmap 3100,10\nwalkpos 77,77\nend` },
] as const;

// 来源：脚本/【其他脚本】/【石器观光系列】/〖观光〗※萨村〓》爱情树※.sec
export const samgirLoveTreeScript = `waitmap 1000,10
walkpos 86,100
walkpos 80,101
walkpos 74,100
walkpos 70,103
walkpos 66,104
walkpos 61,106
walkpos 57,110
walkpos 54,113
walkpos 53,116
walkpos 49,116
waitmap 100,10
walkpos 630,492
walkpos 623,492
walkpos 616,492
walkpos 609,492
walkpos 602,492
walkpos 595,492
walkpos 588,493
walkpos 581,493
walkpos 574,493
walkpos 567,493
walkpos 560,493
walkpos 554,495
walkpos 548,498
walkpos 542,500
walkpos 540,500
walkpos 537,501
walkpos 533,502
walkpos 527,503
walkpos 522,505
walkpos 517,508
walkpos 511,509
walkpos 506,511
walkpos 501,514
walkpos 495,516
walkpos 490,519
walkpos 485,522
walkpos 482,527
walkpos 480,532
walkpos 476,535
walkpos 471,536
walkpos 467,539
walkpos 462,542
walkpos 456,543
walkpos 455,549
walkpos 442,540
walkpos 437,535
walkpos 433,531
walkpos 432,524
walkpos 432,516
walkpos 429,513
walkpos 429,508
walkpos 429,503
walkpos 429,499
walkpos 428,494
walkpos 425,490
walkpos 420,487
walkpos 417,484
walkpos 418,479
walkpos 418,475
walkpos 417,471
walkpos 414,469
walkpos 412,466
walkpos 409,465
walkpos 406,467
walkpos 403,467
walkpos 402,463
walkpos 401,462
walkpos 400,461
walkpos 399,460
walkpos 398,461
walkpos 396,462
walkpos 393,464
walkpos 390,467
walkpos 388,468
walkpos 388,473
walkpos 388,478
walkpos 388,483
walkpos 388,489
walkpos 386,490
walkpos 387,495
walkpos 392,498
walkpos 400,505
walkpos 407,523
walkpos 412,532
walkpos 411,537
end
`;
export const samgirLoveTreeCandidates = [
  { start: { floor: 1000, x: 86, y: 100 }, script: samgirLoveTreeScript },
  { start: { floor: 100, x: 637, y: 491 }, script: samgirLoveTreeScript.slice(samgirLoveTreeScript.indexOf("waitmap 100,10")) },
  { start: { floor: 100, x: 411, y: 537 }, script: `waitmap 100,10\nwalkpos 411,537\nend` },
] as const;

// 来源：脚本/【任务脚本】/【石器时代1.82→7.5任务】/【7.0任务】/职业相关/就职地点-白狼勇士(萨村记录点).sec
export const samgirWhiteWolfScript = `waitmap 1000,10
walkpos 87,99
walkpos 82,99
walkpos 80,99
walkpos 76,99
walkpos 73,100
walkpos 71,102
walkpos 69,104
walkpos 65,104
walkpos 61,104
walkpos 58,105
walkpos 56,109
walkpos 55,113
walkpos 52,116
walkpos 51,117
walkpos 50,117
walkpos 49,117
waitmap 100,10
walkpos 634,494
walkpos 633,495
walkpos 631,497
walkpos 629,500
walkpos 628,504
walkpos 625,506
walkpos 623,510
walkpos 620,513
walkpos 616,515
walkpos 611,516
walkpos 607,517
walkpos 604,519
walkpos 600,521
walkpos 597,523
walkpos 595,527
walkpos 592,531
walkpos 590,534
walkpos 589,538
walkpos 589,542
walkpos 589,547
walkpos 587,550
walkpos 587,554
walkpos 589,558
walkpos 593,560
walkpos 597,562
waitmap 100,10
walkpos 597,569
walkpos 597,572
walkpos 597,576
walkpos 597,580
walkpos 601,582
walkpos 605,584
walkpos 610,587
walkpos 615,590
walkpos 619,593
walkpos 624,596
walkpos 628,599
walkpos 632,601
walkpos 637,603
walkpos 642,605
walkpos 647,608
walkpos 649,608
walkpos 652,608
walkpos 653,608
waitmap 8216,10
walkpos 4,22
walkpos 6,22
walkpos 8,22
walkpos 10,22
walkpos 18,22
walkpos 23,22
walkpos 26,23
walkpos 27,23
end
`;
export const samgirWhiteWolfCandidates = [
  { start: { floor: 1000, x: 87, y: 99 }, script: samgirWhiteWolfScript },
  { start: { floor: 100, x: 637, y: 492 }, script: samgirWhiteWolfScript.slice(samgirWhiteWolfScript.indexOf("waitmap 100,10")) },
  { start: { floor: 8216, x: 2, y: 22 }, script: samgirWhiteWolfScript.slice(samgirWhiteWolfScript.indexOf("waitmap 8216,10")) },
  { start: { floor: 8216, x: 27, y: 23 }, script: `waitmap 8216,10\nwalkpos 27,23\nend` },
] as const;

// 来源：脚本/【交通脚本】/庄园交通/【风城、风庄出发】/『交通』风城→风庄（记录点）.sec
export const windManorScript = `waitmap 7407,10
walkpos 27,6
walkpos 21,8
walkpos 16,10
walkpos 11,13
walkpos 4,13
walkpos 3,13
waitmap 7400,10
walkpos 98,74
walkpos 96,69
walkpos 96,65
walkpos 96,61
walkpos 96,55
walkpos 97,48
walkpos 97,46
waitmap 704,10
walkpos 98,102
walkpos 95,98
walkpos 91,94
walkpos 85,92
walkpos 76,92
walkpos 70,94
walkpos 63,93
walkpos 58,95
walkpos 54,98
walkpos 52,105
walkpos 50,117
walkpos 51,125
walkpos 53,132
walkpos 56,139
walkpos 58,146
walkpos 61,153
walkpos 66,157
walkpos 67,165
walkpos 69,173
walkpos 70,181
walkpos 72,188
walkpos 74,195
walkpos 76,202
walkpos 78,210
walkpos 84,219
walkpos 88,224
walkpos 93,229
walkpos 98,233
walkpos 102,238
walkpos 106,244
walkpos 110,249
walkpos 115,254
walkpos 120,259
walkpos 125,264
walkpos 130,269
walkpos 135,274
walkpos 141,278
walkpos 147,281
walkpos 155,283
walkpos 165,288
walkpos 170,293
walkpos 176,296
walkpos 186,301
walkpos 192,304
walkpos 196,308
walkpos 203,307
walkpos 210,308
walkpos 217,309
walkpos 223,308
walkpos 229,306
walkpos 234,302
walkpos 239,298
walkpos 244,295
walkpos 248,291
walkpos 252,287
walkpos 256,283
walkpos 260,279
walkpos 265,274
walkpos 270,269
walkpos 275,264
walkpos 279,259
walkpos 285,262
walkpos 291,262
walkpos 298,262
walkpos 304,263
walkpos 309,264
walkpos 309,273
walkpos 307,273
waitmap 9030,10
end
`;
export const windManorCandidates = [
  { start: { floor: 7407, x: 27, y: 6 }, script: windManorScript },
  { start: { floor: 7400, x: 102, y: 77 }, script: windManorScript.slice(windManorScript.indexOf("waitmap 7400,10")) },
  { start: { floor: 704, x: 103, y: 104 }, script: windManorScript.slice(windManorScript.indexOf("waitmap 704,10")) },
  { start: { floor: 9030, x: 84, y: 18 }, script: windManorScript.slice(windManorScript.indexOf("waitmap 9030,10")) },
] as const;
// 原脚本跳转绕过 60045；保留实际执行的路线与本服传送落点。
// 来源：脚本/【任务脚本】/【石器时代1.82→7.5任务】/【3.0任务】/动物园任务/席格回伊甸园.sec
export const sigEdenScript = `waitmap 60044,10
walkpos 3,6
walkpos 2,6
walkpos 1,6
walkpos 0,6
waitmap 60043,10
walkpos 33,32
walkpos 31,30
walkpos 29,29
walkpos 27,28
walkpos 26,27
walkpos 26,26
walkpos 26,25
walkpos 26,23
walkpos 27,20
walkpos 28,18
walkpos 28,16
walkpos 28,13
walkpos 26,10
walkpos 23,9
walkpos 21,9
walkpos 20,8
walkpos 19,8
walkpos 17,7
walkpos 17,6
walkpos 16,4
walkpos 16,3
waitmap 60042,10
walkpos 32,46
walkpos 31,44
walkpos 30,42
walkpos 28,40
walkpos 25,40
walkpos 24,39
walkpos 22,39
walkpos 21,34
walkpos 20,29
walkpos 20,27
walkpos 19,25
walkpos 19,24
walkpos 19,21
walkpos 18,20
walkpos 16,19
walkpos 14,18
walkpos 11,18
walkpos 2,17
walkpos 1,17
walkpos 0,17
waitmap 60041,10
walkpos 46,34
walkpos 44,34
walkpos 42,34
walkpos 38,32
walkpos 35,29
walkpos 33,27
walkpos 30,26
walkpos 27,26
walkpos 24,26
walkpos 21,26
walkpos 18,26
walkpos 15,26
walkpos 12,26
walkpos 9,27
walkpos 6,28
walkpos 4,28
walkpos 3,29
walkpos 2,29
walkpos 1,29
walkpos 0,29
waitmap 60040,10
walkpos 18,12
walkpos 17,14
walkpos 17,15
walkpos 16,17
walkpos 16,18
walkpos 16,19
waitmap 7000,10
walkpos 21,65
end
`;
export const sigEdenCandidates = [
  { start: { floor: 60044, x: 3, y: 6 }, script: sigEdenScript },
  { start: { floor: 60043, x: 35, y: 34 }, script: sigEdenScript.slice(sigEdenScript.indexOf("waitmap 60043,10")) },
  { start: { floor: 60042, x: 32, y: 49 }, script: sigEdenScript.slice(sigEdenScript.indexOf("waitmap 60042,10")) },
  { start: { floor: 60041, x: 48, y: 34 }, script: sigEdenScript.slice(sigEdenScript.indexOf("waitmap 60041,10")) },
  { start: { floor: 60040, x: 19, y: 10 }, script: sigEdenScript.slice(sigEdenScript.indexOf("waitmap 60040,10")) },
  { start: { floor: 7000, x: 21, y: 63 }, script: sigEdenScript.slice(sigEdenScript.indexOf("waitmap 7000,10")) },
  { start: { floor: 7000, x: 21, y: 65 }, script: `waitmap 7000,10\nwalkpos 21,65\nend` },
] as const;
