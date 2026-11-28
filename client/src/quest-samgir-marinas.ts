// 萨姆吉尔村到玛丽娜丝渔村：按本服实跑的纯交通路线。
export const samgirMarinasStart = { floor: 1000, x: 92, y: 99 } as const;
export const samgirMarinasEnd = { floor: 2000, x: 67, y: 63 } as const;
export const samgirMarinasScript = `waitmap 1000,10
walkpos 92,99
walkpos 89,99
walkpos 82,106
walkpos 81,106
walkpos 79,108
walkpos 79,110
walkpos 74,115
walkpos 74,114
walkpos 66,114
walkpos 62,114
walkpos 58,118
walkpos 50,118
walkpos 49,118
waitmap 100,10
walkpos 636,493
walkpos 633,493
walkpos 625,501
walkpos 617,509
walkpos 609,517
walkpos 601,525
walkpos 593,533
walkpos 583,543
walkpos 575,551
walkpos 567,559
walkpos 559,567
walkpos 551,575
walkpos 543,583
walkpos 535,591
walkpos 529,597
walkpos 537,605
walkpos 538,607
walkpos 538,615
walkpos 530,615
walkpos 522,615
walkpos 518,615
walkpos 513,620
walkpos 505,620
walkpos 497,620
walkpos 489,620
walkpos 481,620
walkpos 473,620
walkpos 470,620
walkpos 462,612
walkpos 458,608
walkpos 454,606
walkpos 446,606
walkpos 438,606
walkpos 431,606
walkpos 431,605
walkpos 423,605
walkpos 415,605
walkpos 414,606
walkpos 408,606
walkpos 400,602
walkpos 392,598
walkpos 384,594
walkpos 376,590
walkpos 366,585
walkpos 358,581
walkpos 350,577
walkpos 346,575
walkpos 338,575
walkpos 330,575
walkpos 320,575
walkpos 316,575
walkpos 308,579
walkpos 300,583
walkpos 292,587
walkpos 289,589
walkpos 288,589
walkpos 280,593
walkpos 272,597
walkpos 264,601
walkpos 256,605
walkpos 248,609
walkpos 240,613
walkpos 232,617
walkpos 224,621
walkpos 216,625
walkpos 212,627
walkpos 204,627
walkpos 196,627
walkpos 188,627
walkpos 180,627
walkpos 172,627
walkpos 164,627
walkpos 156,627
walkpos 156,628
walkpos 154,629
walkpos 151,635
walkpos 143,643
walkpos 135,651
walkpos 127,659
walkpos 125,661
walkpos 117,661
walkpos 113,661
waitmap 2000,10
walkpos 106,80
walkpos 105,81
walkpos 97,81
walkpos 89,81
walkpos 81,81
walkpos 76,81
walkpos 68,73
walkpos 67,72
walkpos 67,64
walkpos 67,63
end
`;

// Candidate order must match QuestRoute's server-side goals.
export const samgirMarinasCandidates = [
  { start: samgirMarinasStart, script: samgirMarinasScript },
  { start: { floor: 100, x: 637, y: 493 }, script: samgirMarinasScript.slice(samgirMarinasScript.indexOf("waitmap 100,10")) },
  { start: { floor: 2000, x: 107, y: 80 }, script: samgirMarinasScript.slice(samgirMarinasScript.indexOf("waitmap 2000,10")) },
] as const;
