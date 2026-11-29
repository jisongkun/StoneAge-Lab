// 改编自旧包「萨村→萨村庄园」「卡村→卡庄」，仅保留移动与地图确认。
// set、nearpos 的旧版语义未验证，署名发话省略；本服传送格后立即确认地图。
export const marinasManorStart = { floor: 2000, x: 61, y: 58 } as const;
export const marinasManorEnd = { floor: 2030, x: 58, y: 56 } as const;
export const samgirManorStart = { floor: 1000, x: 93, y: 101 } as const;
export const samgirManorEnd = { floor: 1040, x: 28, y: 41 } as const;
export const kakaraManorStart = { floor: 4000, x: 67, y: 57 } as const;
export const kakaraManorEnd = { floor: 4030, x: 49, y: 34 } as const;

export const samgirManorScript = `waitmap 1000,10
walkpos 93,101
walkpos 90,101
walkpos 87,101
walkpos 84,101
walkpos 80,101
walkpos 77,101
walkpos 74,101
walkpos 69,103
walkpos 65,103
walkpos 62,105
walkpos 57,109
walkpos 54,112
walkpos 50,116
walkpos 49,117
waitmap 100,10
walkpos 633,492
walkpos 631,492
walkpos 629,492
walkpos 627,492
walkpos 625,492
walkpos 623,494
walkpos 619,498
walkpos 617,500
walkpos 616,501
walkpos 614,503
walkpos 612,505
walkpos 609,508
walkpos 607,510
walkpos 605,512
walkpos 602,515
walkpos 600,517
walkpos 598,519
walkpos 596,521
walkpos 595,527
walkpos 595,529
walkpos 595,531
walkpos 595,533
walkpos 595,535
walkpos 595,537
walkpos 595,539
walkpos 595,543
walkpos 595,545
walkpos 595,547
walkpos 595,549
walkpos 595,551
walkpos 595,553
walkpos 595,555
walkpos 597,557
walkpos 599,559
walkpos 601,561
walkpos 603,561
walkpos 605,561
walkpos 607,561
waitmap 1040,10
walkpos 26,41
walkpos 28,41
end
`;
export const kakaraManorScript = `waitmap 4000,10
walkpos 67,57
walkpos 69,58
walkpos 71,58
walkpos 73,58
walkpos 75,58
walkpos 77,58
walkpos 79,58
walkpos 81,60
walkpos 83,62
walkpos 85,62
walkpos 87,62
walkpos 89,62
walkpos 91,62
walkpos 93,60
walkpos 95,58
walkpos 95,56
walkpos 97,56
walkpos 99,56
walkpos 101,56
walkpos 103,56
walkpos 104,56
waitmap 200,10
walkpos 306,598
walkpos 306,596
walkpos 306,594
walkpos 306,592
walkpos 306,590
walkpos 306,586
walkpos 306,584
walkpos 306,582
walkpos 304,580
walkpos 302,578
walkpos 300,576
walkpos 298,574
walkpos 296,572
walkpos 296,570
walkpos 296,568
walkpos 296,566
walkpos 296,564
walkpos 296,562
walkpos 296,560
walkpos 296,558
walkpos 296,556
walkpos 296,554
walkpos 296,552
walkpos 296,550
walkpos 296,548
walkpos 296,546
walkpos 294,544
walkpos 292,542
walkpos 290,540
walkpos 288,538
walkpos 286,536
walkpos 284,534
walkpos 282,532
walkpos 280,532
walkpos 276,532
walkpos 274,532
waitmap 4030,10
walkpos 59,34
walkpos 57,34
walkpos 55,34
walkpos 53,34
walkpos 51,34
walkpos 49,34
end
`;

// Candidate order must match QuestRoute's server-side goals.
export const samgirManorCandidates = [
  { start: samgirManorStart, script: samgirManorScript },
  { start: { floor: 100, x: 637, y: 492 }, script: samgirManorScript.slice(samgirManorScript.indexOf("waitmap 100,10")) },
  { start: { floor: 1040, x: 24, y: 41 }, script: samgirManorScript.slice(samgirManorScript.indexOf("waitmap 1040,10")) },
] as const;
export const kakaraManorCandidates = [
  { start: kakaraManorStart, script: kakaraManorScript },
  { start: { floor: 200, x: 304, y: 600 }, script: kakaraManorScript.slice(kakaraManorScript.indexOf("waitmap 200,10")) },
  { start: { floor: 4030, x: 61, y: 34 }, script: kakaraManorScript.slice(kakaraManorScript.indexOf("waitmap 4030,10")) },
] as const;

// 原版「Ⅳ渔村→渔村庄园」的移动路线；在本服传送格后确认地图。
export const marinasManorScript = `waitmap 2000,10
walkpos 61,58
walkpos 61,57
walkpos 61,55
walkpos 63,53
walkpos 64,50
walkpos 65,48
walkpos 65,45
walkpos 67,41
walkpos 69,37
walkpos 73,34
walkpos 74,33
waitmap 100,10
walkpos 80,613
walkpos 80,609
walkpos 80,604
walkpos 77,601
walkpos 75,597
walkpos 72,594
walkpos 73,591
walkpos 72,588
walkpos 71,587
waitmap 2030,10
walkpos 60,60
walkpos 58,56
end
`;
export const marinasManorCandidates = [
  { start: marinasManorStart, script: marinasManorScript },
  { start: { floor: 100, x: 79, y: 614 }, script: marinasManorScript.slice(marinasManorScript.indexOf("waitmap 100,10")) },
  { start: { floor: 2030, x: 63, y: 64 }, script: marinasManorScript.slice(marinasManorScript.indexOf("waitmap 2030,10")) },
] as const;
