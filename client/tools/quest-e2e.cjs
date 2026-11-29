#!/usr/bin/env node
/* Isolated native browser regression. Archive probes are explicit and use the local scan report. */
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createWriteStream, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } = require('node:fs');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:net');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { planStwProbes } = require('./stw-native-cases.cjs');

// One entry per supported preset/scenario. Archive syntax candidates are a separate inventory.
const CASES = {
  'stw-undersea-clicks': {floor:817,x:145,y:22,kind:'stw-undersea-clicks',relogFloor:817},
  'stw-seal-maze-portal': {floor:30621,x:8,y:23,kind:'stw-maze-click',relogFloor:30621,sourceHash:'da02c11a0c24c44a84a6edafdcf8f12af4d75c135325aa34ef7ee279d55c263c',sourceLines:[11,12],destination:{floor:30621,x:8,y:4}},
  'stw-seal-maze-exit': {floor:30628,x:43,y:41,kind:'stw-maze-click',relogFloor:30620,sourceHash:'da02c11a0c24c44a84a6edafdcf8f12af4d75c135325aa34ef7ee279d55c263c',sourceLines:[240,240],destination:{floor:30620,x:34,y:20}},
  'assa-archive-chat-color': {floor:1400,x:70,y:92,kind:'assa-archive-chat-color'},
  'assa-fight-round': {floor:1400,x:70,y:92,level:80,kind:'assa-fight-round'},
  'assistant-capture-level': {floor:1400,x:70,y:92,level:120,kind:'assistant-capture-level',relogFloor:1400,capture:{name:'昆伊',bounds:[2,3],group:89,eligible:true}},
  'assa-auto-capture': {floor:1400,x:70,y:92,level:120,kind:'assistant-capture-level',relogFloor:1400,capture:{name:'昆伊',bounds:[2,3],group:89,eligible:true,archive:true}},
  'assa-capture-selectors': {floor:1400,x:70,y:92,level:120,kind:'assistant-capture-level',relogFloor:1400,
    capture:{name:'昆伊',bounds:[2,2],group:89,eligible:true,archiveSelectors:true}},
  'assistant-capture-ineligible': {floor:1400,x:70,y:92,level:120,kind:'assistant-capture-level',relogFloor:1400,capture:{name:'木',bounds:[1,1],group:407,eligible:false}},
  'stw-native-game-state': {floor:1400,x:70,y:92,level:80,kind:'assa-fight-round',stwState:true},
  'marinus-sashimi': {floor:2009,x:25,y:16,gold:1000,kind:'marinus-seafood',recipe:'sashimi',relogFloor:2009},
  'marinus-roe': {floor:2009,x:25,y:16,gold:1000,kind:'marinus-seafood',recipe:'roe',relogFloor:2009},
  'marinus-sashimi-poor': {floor:2009,x:25,y:16,gold:689,kind:'marinus-seafood',recipe:'sashimi',rejected:'money'},
  'marinus-roe-no-cook': {floor:2009,x:25,y:16,gold:1000,kind:'marinus-seafood',recipe:'roe',rejected:'cook'},
  'marinus-fruit-repeat': {floor:2009,x:25,y:28,gold:300,kind:'marinus-archive-recipe',recipe:'marinus-fruit-plate',rounds:2,relogFloor:2009},
  'marinus-salad-multishop': {floor:2009,x:25,y:24,gold:300,kind:'marinus-archive-recipe',recipe:'marinus-green-salad',rounds:1,relogFloor:2009},
  'assistant-mail-shortcut': {floor:1400,x:70,y:92,kind:'assistant-mail-shortcut'},
  'native-pet-mail': {floor:1400,x:70,y:92,kind:'native-pet-mail',bag:[[9,2414,1]]},
  'geya-refill-active': {floor:4000,x:69,y:97,kind:'geya-refill',questState:'进行中',relogFloor:4000},
  'geya-refill-completed': {floor:4000,x:70,y:97,kind:'geya-refill',questState:'已完成',relogFloor:4000},
  'geya-refill-no-quest': {floor:4000,x:70,y:97,kind:'geya-refill'},
  'stw-implicit-warp-airline': {floor:5540,x:594,y:467,kind:'stw-implicit-warp-airline',relogFloor:5570},
  'stw-warp-retry': {floor:10004,x:26,y:27,kind:'stw-warp-retry',relogFloor:10005},
  'stw-warp-wrong-floor': {floor:10004,x:25,y:28,kind:'stw-warp-wrong-floor'},
  'stw-warp-wrong-start': {floor:10004,x:25,y:28,kind:'stw-warp-wrong-start'},
  'trial-stw-zoo-flag': {floor:60041,x:7,y:29,kind:'trial',relogFloor:60044,trial:{
    title:'★动物园★拿黑色的旗子(伊甸地下通道7.29)',questId:'trial-9caf91ddce586d4fb83ae10c',noStart:true,entry:{floor:60041,x:7,y:29},destination:{floor:60044,x:6,y:7},
    floors:[60041,60042,60043,60044],arrivals:[{floor:60041,x:7,y:29},{floor:60042,x:0,y:17},{floor:60043,x:16,y:3},{floor:60044,x:0,y:6}],
    chats:['石器就是我的家，大家都要爱护她','此脚本是由飞天御剑流重新整理'],timeout:240000,
  }},
  'abu-water-purchase-probe': {floor:10007,x:38,y:25,level:80,gold:500,kind:'abu-water-purchase-probe'},
  'stw-ab-step-24': {floor:10004,x:26,y:25,kind:'stw-ab-step',relogFloor:10005,stepOperand:24},
  'stw-ab-step-25': {floor:10004,x:26,y:25,kind:'stw-ab-step',relogFloor:10005,stepOperand:25},
  'trial-stw-ab-six': {floor:2000,x:60,y:57,kind:'trial',relogFloor:10006,trial:{
    title:'15-30鱼村→阿布6楼',questId:'trial-3890dadea0ba00ef8779b9de',entry:{floor:2000,x:60,y:57},destination:{floor:10006,x:14,y:93},
    floors:[2000,100,10001,10002,10003,10004,10005,10006],pauseAt:{floor:10001,x:36,y:11},timeout:240000,
    chats:['石器就是我的家，大家都要爱护她','等级10级左右的朋友可以先在这打20左右的乌龟','有朋友带的请继续','直达6楼，中途不停靠了','终途到了下洞就可以买便宜的阿布水哦','目的地到了谢谢使用〖脚指头〗为你制作的脚本'],
  }},
  'trial-stw-ab-seven-pause': {floor:2000,x:65,y:63,kind:'trial',relogFloor:10007,trial:{
    title:'阿布洞（渔村）',entry:{floor:2000,x:65,y:63},destination:{floor:10007,x:29,y:40},
    floors:[2000,100,10001,10002,10003,10004,10005,10006,10007],pauseAt:{floor:10007,x:29,y:40},pauseOnly:true,timeout:240000,
    chats:['石器就是我的家，大家都要爱护她','打过NPC后点继续'],
  }},
  'stw-buy': {floor:5001,x:25,y:13,gold:3000,kind:'stw-buy',relogFloor:5001},
  'stw-buy-poor': {floor:5001,x:25,y:13,gold:1999,kind:'stw-buy',poor:true},
  'stw-count-pile3': {floor:1400,x:70,y:92,kind:'stw-count',countFixture:{pile:3}},
  'stw-count-pile4': {floor:1400,x:70,y:92,kind:'stw-count',countFixture:{pile:4}},
  'stw-count-14': {floor:1400,x:70,y:92,kind:'stw-count',countFixture:{slots:14}},
  'stw-count-15': {floor:1400,x:70,y:92,kind:'stw-count',countFixture:{slots:15}},
  'stw-count-ambiguous': {floor:1400,x:70,y:92,kind:'stw-count',countFixture:{slots:14,ambiguous:true}},
  'stw-warp-ticket': {floor:31903,x:39,y:5,level:80,kind:'stw-fixed-warp',relogFloor:31904,ticket:true},
  'stw-ruri-entry-north': {floor:200,x:359,y:672,level:65,adult:true,kind:'stw-legacy-gate',relogFloor:21001,gate:'north'},
  'stw-ruri-entry-west': {floor:200,x:360,y:671,level:65,adult:true,kind:'stw-legacy-gate',relogFloor:21001,gate:'west'},
  'stw-ruri-entry-denied': {floor:200,x:359,y:672,level:64,adult:true,kind:'stw-legacy-gate',gate:'north',denied:true},
  'stw-ruri-inner': {floor:21003,x:34,y:11,warpEvents:[39],kind:'stw-legacy-gate',relogFloor:21004,gate:'ruri'},
  'stw-latra-inner': {floor:20301,x:200,y:38,warpEvents:[4,40],kind:'stw-legacy-gate',relogFloor:20301,gate:'latra'},
  'stw-wind-sheep': {floor:704,x:309,y:93,level:100,adult:true,gold:500,kind:'stw-legacy-gate',relogFloor:7402,gate:'windSheep'},
  'stw-sbc-clerk': {floor:10918,x:9,y:22,kind:'stw-legacy-gate',relogFloor:10919,gate:'sbc'},
  'stw-karo-ita-gate': {floor:7352,x:85,y:36,level:90,warpEvents:[4,81,112],kind:'stw-conditional-warp',relogFloor:60343,gate:'ita'},
  'stw-lumberjack-director-gate': {floor:7000,x:27,y:166,level:90,warpEvents:[4,81,112,113,114],activeWarpEvent:115,
    bag:[[9,20214,1]],kind:'stw-conditional-warp',relogFloor:7024,gate:'director'},
  'stw-lumberjack-alternate-gate': {floor:7000,x:27,y:166,level:90,warpEvents:[4,81,112,113,114],activeWarpEvent:115,
    kind:'stw-conditional-warp',relogFloor:7015,gate:'director',alternate:true},
  'stw-warp-denied': {floor:31903,x:39,y:5,level:80,kind:'stw-fixed-warp',denied:true},
  'stw-warp-chain': {floor:300,x:102,y:228,level:80,kind:'stw-fixed-warp',relogFloor:32001,warpEvents:[39,40,42,46]},
  'trial-quarry-entire': {floor:5106,x:16,y:17,level:80,gold:500,ticket:true,kind:'trial',relogFloor:31904,trial:{
    title:'抓玛恩摩（达那）',entry:{floor:5106,x:16,y:16},destination:{floor:31904,x:21,y:15},
    floors:[5106,5100,300,30201,30202,30203,30204,30205,300,31901,31903,31904],chats:['石器就是我的家，大家都要爱护她'],fee:0,
  }},
  'stw-ganzo': {floor:100,x:472,y:298,level:140,kind:'stw-guard-battle',relogFloor:100,
    battleGuard:{npc:[472,297],end:[472,296],enemies:[['坏心眼的愿藏',100401],['呼拔吉',100280]]}},
  'stw-kinzo': {floor:200,x:479,y:508,level:140,kind:'stw-guard-battle',relogFloor:200,
    battleGuard:{npc:[479,507],end:[479,506],enemies:[['近藏',100407],['小卡',100323]]}},
  'stw-ganzo-reverse': {floor:100,x:472,y:296,level:140,kind:'stw-guard-battle',relogFloor:100,
    battleGuard:{npc:[472,297],end:[472,298],enemies:[['坏心眼的愿藏',100401],['呼拔吉',100280]]}},
  'stw-kinzo-reverse': {floor:200,x:479,y:506,level:140,kind:'stw-guard-battle',relogFloor:200,
    battleGuard:{npc:[479,507],end:[479,508],enemies:[['近藏',100407],['小卡',100323]]}},
  'stw-kinzo-archive-dialog': {floor:200,x:479,y:506,level:140,kind:'stw-guard-battle',relogFloor:200,
    archiveNearGuard:{name:'35级（加加---拉多拉回廊）.sec',sha256:'3d9cba9ab5f6511660ec95d2dca3dee22b92705e75ea2acc6916438400483aa6',from:62,to:72,talk:'对话 飞掉你'},
    battleGuard:{npc:[479,507],end:[479,508],enemies:[['近藏',100407],['小卡',100323]]}},
  'stw-ganzo-archive-escape': {floor:100,x:472,y:298,level:140,kind:'stw-guard-battle',relogFloor:100,
    archiveNearGuard:{name:'15级（萨村--卡坦）.sec',sha256:'192a8f3149ce40098e06a2f521b80b64aebd0aa16f3ea6215b62273dfe05d19e',from:69,to:83,talk:'对话 看我飞掉你'},
    battleGuard:{npc:[472,297],end:[472,296],enemies:[['坏心眼的愿藏',100401],['呼拔吉',100280]]}},
  'stw-ganzo-glued-delay': {floor:100,x:472,y:299,level:140,kind:'stw-guard-battle',relogFloor:100,archiveGluedGuard:true,
    battleGuard:{npc:[472,297],end:[476,285],enemies:[['坏心眼的愿藏',100401],['呼拔吉',100280]]}},
  'stw-ganzo-deny': {floor:100,x:472,y:298,level:140,kind:'stw-guard-deny',
    battleGuard:{npc:[472,297],end:[472,296],enemies:[['坏心眼的愿藏',100401],['呼拔吉',100280]]}},
  'stw-guard-ford': {floor:40,x:13,y:2,gold:1000,kind:'stw-guard',nativeEncounter:true,relogFloor:31301,guard:{npc:[13,1],direction:'北',pixel:[237,312],destination:{floor:31301,x:10,y:104},source:'奇努伊到福村.sec'}},
  'stw-guard-hotel': {floor:40,x:1,y:9,gold:1000,kind:'stw-guard',nativeEncounter:true,relogFloor:31401,guard:{npc:[1,8],direction:'北',pixel:[236,313],destination:{floor:31401,x:92,y:27},source:'福村到霍特尔.sec'}},
  'stw-guard-sea-lord': {floor:40,x:1,y:9,gold:1000,kind:'stw-guard',relogFloor:31401,guard:{npc:[1,8],direction:'北',pixel:[237,316],destination:{floor:31401,x:92,y:27},source:'40-50福村→海主人.sec',archiveTrigger:'芝麻番茄西瓜~~~~~开',archiveWindow:'这里是通'}},
  'stw-guard-hotel-dialog': {floor:40,x:2,y:8,gold:1000,kind:'stw-guard',relogFloor:31401,guard:{npc:[1,8],direction:'西',pixel:[237,310],destination:{floor:31401,x:92,y:27},source:'金虎@打超级海主人合钓竿（福村）.sec',archiveDialog:true}},
  'stw-guard-tamtam': {floor:40,x:11,y:18,gold:1000,kind:'stw-guard',nativeEncounter:true,relogFloor:31501,guard:{npc:[12,18],direction:'东',pixel:[238,313],destination:{floor:31501,x:32,y:2},source:'福村到塔姆塔姆.sec'}},
  'stw-guard-poor': {floor:40,x:11,y:18,gold:299,kind:'stw-guard',nativeEncounter:true,guard:{npc:[12,18],direction:'东',pixel:[238,313],destination:{floor:31501,x:32,y:2},source:'福村到塔姆塔姆.sec',poor:true}},
  'stw-guard-north-cave': {floor:100,x:278,y:326,level:70,adult:true,gold:500,kind:'stw-guard',relogFloor:11201,
    guard:{npc:[278,325],direction:'北',pixel:[232,310],destination:{floor:11201,x:29,y:79},source:'牙9（卡坦）.sec',fee:0}},
  'stw-guard-magic-cave': {floor:1400,x:99,y:97,gold:500,kind:'stw-guard',relogFloor:10402,
    guard:{npc:[100,97],pixel:[237,310],destination:{floor:10402,x:25,y:19},source:'抓贝洛宝利（萨村）.sec',fee:0}},
  'stw-guard-north-denied': {floor:100,x:278,y:326,level:69,adult:true,gold:500,kind:'stw-guard',
    guard:{npc:[278,325],direction:'北',pixel:[232,310],destination:{floor:11201,x:29,y:79},source:'牙9（卡坦）.sec',denied:true}},
  'stw-guard-south-cave': {floor:200,x:73,y:697,level:65,adult:true,gold:500,kind:'stw-guard',relogFloor:21201,
    guard:{npc:[73,696],direction:'北',pixel:[235,310],destination:{floor:21201,x:61,y:46},source:'牙10（达那）.sec',fee:0}},
  'stw-guard-jilu-cave': {floor:30502,x:44,y:41,level:65,adult:true,gold:500,kind:'stw-guard',relogFloor:30001,
    guard:{npc:[45,41],direction:'东',pixel:[235,310],destination:{floor:30001,x:29,y:14},source:'水晶11（达那）.sec',fee:0}},
  'stw-guard-wind': {floor:704,x:309,y:93,level:100,adult:true,gold:500,kind:'stw-guard',relogFloor:7402,
    guard:{npc:[310,93],direction:'东',pixel:[235,311],destination:{floor:7402,x:16,y:92},source:'抓玛斯贝卡（风城）.sec',fee:0}},
  'stw-guard-mine': {floor:100,x:411,y:339,gold:500,kind:'stw-guard',relogFloor:10601,
    guard:{npc:[412,339],direction:'东',pixel:[237,311],destination:{floor:10601,x:28,y:49},source:'1级防材料（萨村）.sec',fee:0}},
  'trial-assa-consumables': {floor:1400,x:70,y:92,kind:'trial-assa-consumables',relogFloor:1400},
  'nearpos-fish-start': {floor:2000,x:72,y:35,kind:'nearpos-ui',relogFloor:2030,goal:{floor:2000,x:73,y:35},floors:[2000,100,2030]},
  'nearpos-fish-main': {floor:100,x:80,y:611,kind:'nearpos-ui',relogFloor:2030,goal:{floor:100,x:81,y:611},floors:[100,2030]},
  'nearpos-fish-manor': {floor:2030,x:60,y:61,kind:'nearpos-ui',relogFloor:2030,goal:{floor:2030,x:60,y:62},floors:[2030]},
  'nearpos-dana-feather': {floor:1400,x:70,y:92,kind:'nearpos-dana-ui',bag:[[9,13067,1]],useFeather:true},
  'nearpos-dana-local': {floor:5106,x:16,y:17,kind:'nearpos-dana-ui',bag:[[9,13067,1]],useFeather:false},
  'nearpos-dana-missing': {floor:1400,x:70,y:92,kind:'nearpos-dana-ui',bag:[],missingFeather:true},
  'nearpos-dana-entire': {floor:5106,x:16,y:17,kind:'nearpos-dana-ui',bag:[[9,13067,1]],entire:true},
  'nearpos-dodo-after-delay': {floor:3000,x:59,y:117,kind:'nearpos-dodo-after-delay'},
  'nearpos-blue-turtle': {floor:7203,x:16,y:35,kind:'nearpos-blue-turtle',relogFloor:60009},
  'trial-stacking': {floor:1400,x:70,y:92,kind:'trial-stacking',relogFloor:1400},
  'guide-native-progress': {floor:1000,x:56,y:123,kind:'guide-native-progress'},
  'assistant-map-route': {floor:1006,x:15,y:22,kind:'assistant-map-route',goal:{floor:1000,x:98,y:46}},
  'assistant-guide-route': {floor:100,x:33,y:567,kind:'assistant-guide-route',goal:{floor:100,x:32,y:567},relogFloor:100},
  'assistant-role-refresh': {floor:1006,x:15,y:22,kind:'assistant-role-refresh'},
  'assistant-auto-stats': {floor:1006,x:15,y:22,points:4,kind:'assistant-auto-stats'},
  'assistant-auto-stats-timeout': {floor:1006,x:15,y:22,points:2,kind:'assistant-auto-stats-timeout'},
  'archive-shared-commands': {floor:1006,x:15,y:22,bag:[[24,13071,1]],kind:'archive-shared-commands'},
  'stw-explicit-start': {floor:30619,x:18,y:21,kind:'stw-explicit-start'},
  'stw-call': {floor:1000,x:56,y:123,kind:'stw-call'},
  friendship: { title: '运行友谊任务', floor: 1006, x: 15, y: 22, naturalStart: true, kind: 'complete', reward: 2414, consumed: [2415], events: [2], rewardText: '不可思议的贝壳',
    expected: '任务已完成，已收到不可思议的贝壳', minMoves: 640, floorSequence: [1006, 1000, 100, 2000], relogFloor: 2000 },
  'friendship-yayoi': { title: '运行友谊任务', floor: 2006, x: 20, y: 16, hometown: 1, naturalStart: true, kind: 'complete', reward: 2415, consumed: [2414], events: [2], rewardText: '仙尼亚的花',
    expected: '任务已完成，已收到仙尼亚的花', minMoves: 524, floorSequence: [2006, 2000, 100, 1000], relogFloor: 1000 },
  adult: { title: '运行成人仪式', floor: 10202, x: 29, y: 13, level: 30, kind: 'complete', reward: 2418, consumed: [2417], events: [4],
    expected: '成人仪式已完成，已收到仪之兜', minMoves: 200, floorSequence: [10202, 10204], relogFloor: 10204 },
  herb: { title: '运行塔姆塔姆的药草', floor: 3110, x: 15, y: 17, kind: 'complete', reward: 2427, consumed: [2401], events: [1], expected: '任务已完成，已收到老爷爷的护身符', minMoves: 550 },
  'five-brothers': { title: '运行五兄弟任务', alias: '五兄弟任务', floor: 5100, x: 50, y: 38, level: 80, kind: 'native-quest',
    dragon: '浦鲁德', pet: 481, rewards: [2525], consumed: [2507, 2509, 2511, 2513, 2515, 2517], quest: 17,
    guard: {name: '布鲁德', sprite: 100394}, battles: 1, arrival: {floor: 31706, x: 15, y: 16}, relogFloor: 31706,
    expected: /^五兄弟任务已完成，获得/ },
  'five-brothers-resume': { title: '运行五兄弟任务', alias: '五兄弟任务', floor: 31701, x: 29, y: 49, level: 80, kind: 'native-quest',
    dragon: '利诺恩', pet: 54, rewards: [2518], consumed: [2507, 2509, 2511, 2513, 2515, 2517], quest: 17,
    guard: {name: '布鲁德', sprite: 100394}, battles: 1, arrival: {floor: 31706, x: 15, y: 16}, relogFloor: 31706,
    resumeAfter: 2507, expected: /^五兄弟任务已完成，获得/ },
  'dream-cave': { title: '运行沙姆梦幻洞窟', alias: '沙姆梦幻洞窟', floor: 6000, x: 73, y: 56, level: 80, adult: true, kind: 'native-quest',
    rewards: [2606, 2605, 2604], consumed: [2603], quest: 19, guard: {name: '卡卡金宝', sprite: 100346}, battles: 3,
    arrival: {floor: 41, x: 33, y: 39}, relogFloor: 41, expected: /^沙姆梦幻洞窟已完成，获得/ },
  'fire-warrior': { title: '运行火灵勇士', alias: '火灵勇士', floor: 7301, x: 38, y: 75, level: 140, kind: 'native-quest',
    warpEvents: [4, 81, 110], rewards: [20176, 20177], consumed: [], quest: 41, guard: {name: '勇士团员', sprite: 101019}, battles: 1,
    gate: {floor: 60336, x: 10, y: 13}, arrival: {floor: 60342, x: 8, y: 11}, relogFloor: 60313, expected: /^火灵勇士已完成，获得/ },
  'fire-festival': { title: '运行火神祭', alias: '火神祭', floor: 7303, x: 13, y: 11, level: 140, kind: 'native-quest',
    warpEvents: [4, 81], rewards: [20175], consumed: [20173, 20201, 20202, 20203, 20204], quest: 40, battles: 0, relogFloor: 7303,
    expected: /^火神祭已完成，获得/,
    gathering: [
      {prefix:'842,60338,', rectangle:['8','43','9','43'], group:'995', item:20202},
      {prefix:'843,60339,', rectangle:['21','6','22','6'], group:'996', item:20201},
      {prefix:'844,60340,', rectangle:['44','27','45','27'], group:'997', item:20203},
      {prefix:'845,60341,', rectangle:['27','3','27','4'], group:'998', item:20204},
    ] },
  'salt-mine': { title: '运行盐矿任务', alias: '盐矿任务', floor: 7109, x: 14, y: 13, level: 91, kind: 'native-quest',
    warpEvents: [81], bag: [[9, 2401, 1]], supplied: [2401], rewards: [20122], consumed: [2401], quest: 36, battles: 0,
    relogFloor: 7109, expected: /^盐矿任务已完成，获得采盐证$/ },
  john: { title: '运行强恩一族', alias: '强恩一族', floor: 3400, x: 58, y: 66, level: 120, kind: 'native-quest',
    rewards: [2489], rewardPool: [2490, 2491, 2492, 2493, 2494], consumed: [2486, 2487, 2488], quest: 14,
    completedEvents: [20, 21, 22], battles: 1, guard: {name: '玛琼拉', sprite: 100230}, arrival: {floor: 20607, x: 36, y: 31},
    spokenGates: [
      {word:'红色月亮的光芒', floor:20605, x:4, y:71},
      {word:'蓝色山脉即力量', floor:20606, x:64, y:3},
      {word:'白色之风即速度', floor:20607, x:7, y:5},
    ],
    relogFloor: 3406, expected: /^强恩一族已完成，获得.*卡娜的木笛$/ },
  marju: { title: '运行马祖送信', alias: '马祖送信', floor: 1300, x: 69, y: 51, level: 50, kind: 'native-quest', fastWalk: true,
    rewards: [2697], rewardPool: [2688, 2689, 2690], consumed: [2687], quest: 21, completedEvents: [37,38],
    guardRange: [1,2], guard: {name:'坏心眼的愿藏',sprite:100401}, gate: {floor:122,x:6,y:5},
    relogFloor: 1300, expected: /^马祖送信已完成，获得/ },
  'dragon-cave': { title: '运行龙洞任务', alias: '龙洞任务', floor: 20801, x: 12, y: 63, level: 100, kind: 'native-quest',
    caveReward: 2460, rewards: [2460], consumed: [2505, 2457, 2458, 2459], quest: 12, completedEvents: [17], battles: 0,
    gate: {floor:20807,x:13,y:35}, relogFloor: 20807, expected: /^龙洞任务已完成，获得龙之枪$/,
    gathering: [
      {prefix:'261,20804,', rectangle:['32','5','33','5'], group:'404', item:2457},
      {prefix:'262,20805,', rectangle:['35','4','36','4'], group:'405', item:2458},
      {prefix:'263,20806,', rectangle:['45','31','46','31'], group:'406', item:2459},
    ] },
  axe: { title: '运行亚姆亚姆的斧头', floor: 1400, x: 70, y: 92, kind: 'resume', checkpoint: 2416, resumeFloor: 1400, reward: 2448, consumed: [2416, 2423], events: [3, 5], expected: '任务已完成，已收到亚姆亚姆的斧头' },
  letter: { title: '运行亚姆亚姆的斧头', floor: 1400, x: 70, y: 92, kind: 'resume', checkpoint: 2423, resumeFloor: 1300, reward: 2448, consumed: [2416, 2423], events: [3, 5], expected: '任务已完成，已收到亚姆亚姆的斧头' },
  battle: { title: '运行亚姆亚姆的斧头', floor: 1400, x: 70, y: 92, kind: 'battle' },
  'stw-auto-escape': { floor: 1400, x: 70, y: 92, level: 140, kind: 'stw-auto-escape' },
  'stw-auto-escape-stop': { floor: 1400, x: 70, y: 92, level: 140, kind: 'stw-auto-escape-stop' },
  pet: { floor: 1400, x: 70, y: 92, kind: 'pet' },
  'pet-assa': { floor: 1400, x: 70, y: 92, kind: 'pet-assa', relogFloor: 1400 },
  'pet-batch': { floor: 1400, x: 70, y: 92, kind: 'pet-batch', relogFloor: 1400 },
  'turn-assa': { floor: 1400, x: 70, y: 92, kind: 'turn-assa' },
  'moveitem-assa': { floor: 1400, x: 70, y: 92, kind: 'moveitem-assa', relogFloor: 1400 },
  'consumable-assa': { floor: 1400, x: 70, y: 92, kind: 'consumable-assa', relogFloor: 1400 },
  'noenemy-assa': { floor:100, x:637, y:491, level:40, kind:'noenemy-assa', relogFloor:100, nativeEncounter:true },
  'noenemy-low': { floor:100, x:637, y:491, level:1, kind:'noenemy-low', nativeEncounter:true },
  'noenemy-duplicate': { floor:100, x:637, y:491, level:40, kind:'noenemy-duplicate', nativeEncounter:true },
  'noenemy-equipped': { floor:100, x:637, y:491, level:40, kind:'noenemy-equipped', nativeEncounter:true },
  'noenemy-outside': { floor:300, x:170, y:350, level:40, kind:'noenemy-outside', nativeEncounter:true },
  'chat-color-stw': { floor: 1400, x: 70, y: 92, kind: 'chat-color-stw' },
  'shop-say': { floor: 5001, x: 25, y: 13, kind: 'shop-say' },
  'shop-buy': { floor: 5001, x: 25, y: 13, gold: 3000, kind: 'shop-buy' },
  'assistant-loot-meat': {floor:5003,x:12,y:13,gold:1000,kind:'assistant-loot-sale',category:'meat',shop:'福尔德的肉店',relogFloor:5003,
    bag:[[0,1,1],[9,1234,2],[10,1234,1],[11,1235,1],[12,2414,1],[13,12871,1]], sales:[[9,2,14],[10,1,14]], keep:11},
  'assistant-loot-shell': {floor:2035,x:6,y:8,gold:1000,kind:'assistant-loot-sale',category:'shell',shop:'贩卖服务员',relogFloor:2035,
    bag:[[0,1,1],[9,13081,1],[10,11879,1],[11,2414,1]], sales:[[9,1,17000]]},
  'assistant-loot-shell-village': {floor:1009,x:25,y:17,gold:1000,kind:'assistant-loot-sale',category:'shell',shop:'素材屋(石、木)',relogFloor:1009,
    bag:[[0,1,1],[9,11868,1],[10,11878,1],[11,11879,1],[12,2414,1]], sales:[[9,1,9540],[10,1,9540]]},
  'stw-ford-feather-named': {floor:5001,x:20,y:15,gold:3000,kind:'stw-buy',relogFloor:5001,archiveFeather:'named'},
  'stw-ford-feather-click': {floor:5001,x:25,y:13,gold:3000,kind:'stw-buy',relogFloor:5001,archiveFeather:'click'},
  'stw-ford-feather-buy': {floor:5001,x:25,y:13,gold:3000,kind:'stw-buy',relogFloor:5001,archiveFeather:'buy'},
  'stw-ford-feather-capture': {floor:5001,x:15,y:15,gold:3000,kind:'stw-buy',relogFloor:5001,
    archivePurchase:{sha:'03f3198137013a1c0f3ca0c8663b3072780382b3d4f424c4edb9104e2238b3ab', first:9,last:22,end:{floor:5001,x:25,y:15}}},
  'stw-dana-feather-capture': {floor:5106,x:20,y:36,gold:3000,kind:'stw-buy',relogFloor:5106,item:13067,
    archivePurchase:{sha:'a5ea672e72205baf07188967be6d919c78d4e3b3f8dbd85719b9b9838a90fcaa', first:1,last:17,end:{floor:5106,x:19,y:17}}},
  'shop-stone-assa': { floor: 5001, x: 25, y: 13, gold: 100000, kind: 'shop-buy', stoneBranch: true },
  'warp-item': { floor: 5001, x: 25, y: 13, gold: 3000, kind: 'warp-item', relogFloor: 5000 },
  'warp-item-stw': { floor: 5001, x: 25, y: 13, gold: 3000, kind: 'warp-item', relogFloor: 5000, stwItemSyntax:true },
  'npc-assa': { floor: 1000, x: 56, y: 123, kind: 'npc-assa' },
  'npc-pages-assa': { floor: 10408, x: 33, y: 25, kind: 'npc-pages-assa' },
  'npc-empty-archive-assa': {floor:10408,x:33,y:25,kind:'npc-pages-assa',archiveEmpty:true},
  'npc-board-assa': { floor: 1000, x: 93, y: 93, kind: 'npc-board-assa' },
  'npc-yam-assa': { floor: 1400, x: 70, y: 90, kind: 'npc-yam-assa' },
  'npc-lines-assa': { floor: 3000, x: 84, y: 93, kind: 'npc-lines-assa' },
  'cook-assa': { floor: 1400, x: 70, y: 92, kind: 'mix-assa', relogFloor: 1400, mix: {pet:0, skill:1, skillId:201, source:'LL 1,2,1|5|9', materials:[[9,20665],[13,12185],[17,12209]]} },
  'merge-assa': { floor: 1400, x: 70, y: 92, kind: 'mix-assa', relogFloor: 1400, mix: {pet:1, skill:2, skillId:200, source:'LL 2,3,1|2', materials:[[9,11807],[10,11900]]} },
  'assistant-refine': {floor:1400,x:70,y:92,kind:'assistant-refine',mix:{pet:1,skill:2,skillId:202,materials:[[9,12000],[10,12001],[11,11900]]}},
  'assistant-repair': {floor:1400,x:70,y:92,kind:'assistant-repair',mix:{pet:1,skill:2,skillId:540,materials:[[9,1],[10,11807],[11,11900],[12,1638]]}},
  'assistant-inlay': {floor:1400,x:70,y:92,kind:'assistant-inlay',mix:{pet:1,skill:2,skillId:572,materials:[[9,1780],[10,20288],[11,20289],[12,20290],[13,11900]]}},
  'assa-named-slot': {floor:1400,x:70,y:92,kind:'assa-named-slot',bag:[[9,12175,1],[10,12176,1]]},
  'assa-matching-range': {floor:1400,x:70,y:92,kind:'assa-matching-range',bag:[9,10,11,12,13].map(slot=>[slot,13071,1])},
  'assa-archived-gill-herb': {floor:200,x:101,y:1018,kind:'assa-archived-gill-herb',bag:[[9,1721,3]]},
  'assa-joined-walk': {floor:5106,x:16,y:17,kind:'assa-joined-walk'},
  'stw-character-level': {floor:1400,x:70,y:92,level:100,kind:'stw-character-level'},
  'stw-pet-status': {floor:1400,x:70,y:92,kind:'stw-pet-status'},
  'stw-gem-dialog': {floor:2000,x:49,y:48,kind:'stw-gem-dialog',bag:[[9,19624,1],[10,19625,1]],warpEvents:[4,69,70]},
  'stw-inferred-turtle-warp': {floor:100,x:188,y:366,kind:'stw-inferred-turtle-warp'},
  'stw-effective-quarry-warp': {floor:300,x:236,y:102,kind:'stw-effective-quarry-warp'},
  'stw-glued-map-coordinate': {floor:1300,x:25,y:61,kind:'stw-glued-map-coordinate'},
  'assa-convergent-offset': {floor:1006,x:15,y:22,kind:'assa-convergent-offset',bag:[[9,12000,1],[10,12001,1],[11,11900,1],[12,11807,1]]},
  'cucumber-juice': { title: '运行小黄瓜汁采购与料理', floor: 2000, x: 67, y: 63, gold: 3000, kind: 'cucumber-juice', relogFloor: 2009 },
  'cucumber-juice-partial': { title: '运行小黄瓜汁采购与料理', floor: 2009, x: 25, y: 36, gold: 120, stockedCucumber: true, kind: 'cucumber-juice', relogFloor: 2009 },
  geya: { title: '运行哥亚山小猪传情', floor: 20401, x: 11, y: 14, kind: 'geya', relogFloor: 20401 },
  lumber: { title: '运行伐木任务', floor: 3300, x: 58, y: 75, level: 15, kind: 'lumber', relogFloor: 3000 },
  fishing: { title: '运行钓鱼任务', floor: 3000, x: 113, y: 69, level: 140, kind: 'fishing', relogFloor: 4000 },
  bandit: { title: '运行强盗洞窟', floor: 1112, x: 14, y: 15, level: 140, kind: 'bandit', relogFloor: 1112 },
  'bandit-resume': { title: '运行强盗洞窟', floor: 1112, x: 14, y: 15, level: 140, kind: 'bandit', stopAfterFirst: true, relogFloor: 1112 },
  scenic: { title: '运行萨姆吉尔村看风景', alias: '10级MM看风景', floor: 1000, x: 90, y: 100, kind: 'scenic', end: {floor:1000,x:78,y:69}, expected: '已到达萨姆吉尔村（78,69）', minMoves: 39 },
  'hotel-katan': { title: '运行霍特尔村到卡坦村', alias: '霍村到卡村', floor: 1300, x: 27, y: 24, kind: 'travel', end: {floor:1400,x:74,y:102}, expected: '已到达卡坦村（74,102）', minMoves: 440, floorSequence: [1300,100,1400] },
  'hotel-katan-mid': { title: '运行霍特尔村到卡坦村', alias: '霍村到卡村', floor: 100, x: 620, y: 192, kind: 'travel', end: {floor:1400,x:74,y:102}, expected: '已到达卡坦村（74,102）', minMoves: 2, floorSequence: [100,1400], entry: {candidate:1, goal:{floor:100,x:621,y:192}} },
  'samgir-manor': { title: '运行萨村到萨村庄园', alias: '萨村→萨村庄园', floor: 1000, x: 92, y: 100, kind: 'travel', end: {floor:1040,x:28,y:41}, expected: '已到达萨村庄园（28,41）', minMoves: 136, floorSequence: [1000,100,1040] },
  'samgir-manor-mid': { title: '运行萨村到萨村庄园', alias: '萨村→萨村庄园', floor: 100, x: 637, y: 491, kind: 'travel', end: {floor:1040,x:28,y:41}, expected: '已到达萨村庄园（28,41）', minMoves: 2, floorSequence: [100,1040], entry: {candidate:1, goal:{floor:100,x:637,y:492}} },
  'samgir-marinas': { title: '运行萨姆吉尔村到玛丽娜丝渔村', alias: '萨村到渔村', floor: 1000, x: 92, y: 100, kind: 'travel', end: {floor:2000,x:67,y:63}, expected: '已到达玛丽娜丝渔村（67,63）', minMoves: 640, floorSequence: [1000,100,2000], entry: {candidate:0, goal:{floor:1000,x:92,y:99}} },
  'marinas-manor': { title: '运行渔村到渔村庄园', alias: '鱼村到鱼庄', floor: 2000, x: 61, y: 59, kind: 'travel', end: {floor:2030,x:58,y:56}, expected: '已到达渔村庄园（58,56）', minMoves: 55, floorSequence: [2000,100,2030], entry: {candidate:0, goal:{floor:2000,x:61,y:58}} },
  'marinas-manor-mid': { title: '运行渔村到渔村庄园', alias: '渔村到渔村庄园', floor: 100, x: 80, y: 613, kind: 'travel', end: {floor:2030,x:58,y:56}, expected: '已到达渔村庄园（58,56）', minMoves: 30, floorSequence: [100,2030], entry: {candidate:1, goal:{floor:100,x:79,y:614}} },
  'marinas-manor-stw': { floor: 2000, x: 61, y: 58, kind: 'archive-stw' },
  'trial-marinas-manor': { floor: 2000, x: 61, y: 59, kind: 'trial', trial: {
    title:'Ⅳ渔村→渔村庄园', entry:{floor:2000,x:61,y:58}, destination:{floor:2030,x:58,y:56},
    floors:[2000,100,2030], confirmQuest:'marinas-manor', chats:[
      '在此特别鸣谢万宇安琦儿鼎力协助！', '在这里遇敌捉艾蜜，之后回加加把艾蜜交给庄董',
    ],
  } },
  'trial-stw-hero-shelter': {floor:500,x:277,y:366,kind:'trial',relogFloor:5500,trial:{
    title:'Δ黑乌力→避难洞窟Δ',questId:'trial-c53468e8749940b1bed0a622',entry:{floor:500,x:277,y:366},
    destination:{floor:5500,x:11,y:18},floors:[500,5500],arrivals:[{floor:500,x:277,y:366},{floor:5500,x:0,y:19}],chats:['到达目的地'],
  }},
  'trial-stw-katan-blood': {floor:1400,x:70,y:92,gold:500,kind:'trial',relogFloor:10402,trial:{
    title:'2级血材料（卡坦）',questId:'trial-8764a4aa78245f87ed04ccef',topic:'素材与料理',noStart:true,
    entry:{floor:1400,x:70,y:92},destination:{floor:10402,x:25,y:19},floors:[1400,10402],
    chats:['石器就是我的家，大家都要爱护她','让开'],fee:0,
  }},
  'trial-pearl': { floor:5000, x:45, y:49, kind:'trial', relogFloor:31301, trial: {
    title:'珍珠1（福村）', entry:{floor:5000,x:45,y:48}, destination:{floor:31301,x:11,y:16},
    floors:[5000,31301], chats:['石器就是我的家，大家都要爱护她', '脚本目标打珍珠的成份1，海底隧道福村一侧35-38鲨鱼'],
  } },
  'trial-stw-sea-chinuyi': { floor:6000, x:43, y:81, gold:500, kind:'trial', relogFloor:5000, trial: {
    title:'奇努伊到福村', entry:{floor:6000,x:43,y:80}, destination:{floor:5000,x:47,y:30},
    floors:[6000,40,31301,5000], chats:['石器就是我的家，大家都要爱护她'], fee:300,
  } },
  'trial-stw-dodo-guard': {floor:3000,x:90,y:96,level:140,kind:'trial',relogFloor:3200,trial:{
    title:'加加到多多村',entry:{floor:3000,x:90,y:95},destination:{floor:3200,x:37,y:45},
    floors:[3000,200,3200],chats:['石器就是我的家，大家都要爱护她'],guardBattle:'近藏',
  }},
  'trial-stw-ganzo-clearscreen': {floor:1000,x:86,y:98,level:140,kind:'trial',relogFloor:100,trial:{
    title:'抓奇宝（萨村）',entry:{floor:1000,x:86,y:98},destination:{floor:100,x:608,y:206},floors:[1000,100],guardBattle:'坏心眼的愿藏',
    chats:['石器就是我的家，大家都要爱护她'],
  }},
  'trial-stw-kinzo-clearscreen': {floor:3000,x:90,y:96,level:140,kind:'trial',relogFloor:20301,trial:{
    title:'2级敏材料（加加）',entry:{floor:3000,x:90,y:96},destination:{floor:20301,x:274,y:129},floors:[3000,200,20301],guardBattle:'近藏',
    chats:['石器就是我的家，大家都要爱护她'],
  }},
  'trial-gardener': { floor:7000, x:175, y:74, kind:'trial', relogFloor:7000, trial: {
    title:'动物园の菜园到园丁4(伊甸园内175.74)', entry:{floor:7000,x:175,y:74}, destination:{floor:7000,x:184,y:61},
    floors:[7000], chats:['石器就是我的家，大家都要爱护她', '园丁4在吧,换萝卜去'],
    chatAck:'园丁4在吧,换萝卜去',
  } },
  'jaja-tamtam': { title: '运行加加村到塔姆塔姆村', alias: '加加到塔姆塔姆村', floor: 3000, x: 89, y: 95, kind: 'travel', end: {floor:3100,x:77,y:77}, expected: '已到达塔姆塔姆村（77,77）', minMoves: 240, floorSequence: [3000,200,3100], entry: {candidate:0, goal:{floor:3000,x:89,y:94}} },
  'samgir-love-tree': { title: '运行萨姆吉尔村到爱情树', alias: '萨村到爱情树', floor: 1000, x: 86, y: 101, kind: 'travel', end: {floor:100,x:411,y:537}, expected: '已到达爱情树（411,537）', minMoves: 200, floorSequence: [1000,100], entry: {candidate:0, goal:{floor:1000,x:86,y:100}} },
  'samgir-white-wolf': { title: '运行去白狼勇士公会', alias: '白狼就职地点', floor: 1000, x: 87, y: 100, kind: 'travel', end: {floor:8216,x:27,y:23}, expected: '已到达白狼勇士公会（27,23）', minMoves: 120, floorSequence: [1000,100,8216], entry: {candidate:0, goal:{floor:1000,x:87,y:99}} },
  'wind-manor': { title: '运行风城到风城庄园', alias: '风城到风庄', floor: 7407, x: 27, y: 7, kind: 'travel', end: {floor:9030,x:84,y:18}, expected: '已到达风城庄园（84,18）', minMoves: 240, floorSequence: [7407,7400,704,9030], entry: {candidate:0, goal:{floor:7407,x:27,y:6}} },
  'sig-eden': { title: '运行席格回伊甸园', alias: '席格回城', floor: 60044, x: 2, y: 6, kind: 'travel', end: {floor:7000,x:21,y:65}, expected: '已到达伊甸园（21,65）', minMoves: 130, floorSequence: [60044,60043,60042,60041,60040,7000], entry: {candidate:0, goal:{floor:60044,x:3,y:6}} },
  'forest-summit-jaja': { title: '运行森林洞窟顶楼路线', alias: '加加到森林洞窟顶楼', floor: 3000, x: 90, y: 96, kind: 'travel', end: {floor:20105,x:25,y:35}, expected: '已到达森林洞窟顶楼（25,35）', minMoves: 2, floorSequence: [3000,200,20101,20102,20103,20104,20105], entry: {candidate:0, goal:{floor:3000,x:90,y:95}} },
  'forest-summit-tamtam': { title: '运行森林洞窟顶楼路线', alias: '塔姆塔姆到森林洞窟顶楼', floor: 3100, x: 81, y: 71, kind: 'travel', end: {floor:20105,x:25,y:35}, expected: '已到达森林洞窟顶楼（25,35）', minMoves: 2, floorSequence: [3100,200,20101,20102,20103,20104,20105], entry: {candidate:6, goal:{floor:3100,x:81,y:70}} },
  'fire-manor-teleporter': { title: '运行火城到火城庄园', alias: '火城到火庄', floor: 7300, x: 84, y: 99, kind: 'travel', end: {floor:8030,x:50,y:25}, expected: '已到达火城庄园（50,25）', minMoves: 2, floorSequence: [7300,706,705,8030], entry: {candidate:0, goal:{floor:7300,x:83,y:99}} },
  'fire-manor-record': { title: '运行火城到火城庄园', alias: '火城记录点到火庄', floor: 7305, x: 17, y: 13, kind: 'travel', end: {floor:8030,x:50,y:25}, expected: '已到达火城庄园（50,25）', minMoves: 2, floorSequence: [7305,7300,706,705,8030], entry: {candidate:4, goal:{floor:7305,x:17,y:12}} },
  'eden-manor': { title: '运行伊甸园到伊甸庄', alias: '伊甸记录点到伊甸庄', floor: 7012, x: 8, y: 12, kind: 'travel', end: {floor:5030,x:57,y:30}, expected: '已到达伊甸庄（57,30）', minMoves: 2, floorSequence: [7012,7000,700,5030], entry: {candidate:0, goal:{floor:7012,x:8,y:11}}, pauseAt: {floor:5030,x:56,y:43} },
  'jaja-manor': { title: '运行加加村到加加庄', alias: '加加到加加庄', floor: 3000, x: 88, y: 99, kind: 'travel', end: {floor:3030,x:61,y:42}, expected: '已到达加加庄（61,42）', minMoves: 2, floorSequence: [3000,200,3030], entry: {candidate:0, goal:{floor:3000,x:88,y:98}} },
  'water-manor': { title: '运行水城到水庄', alias: '水城到水城庄园', floor: 7200, x: 40, y: 34, kind: 'travel', end: {floor:7030,x:34,y:35}, expected: '已到达水庄（34,35）', minMoves: 2, floorSequence: [7200,702,7030], entry: {candidate:0, goal:{floor:7200,x:40,y:33}} },
  'wind-copper': { title: '运行风城到铜矿地点', alias: '风城打铜地点', floor: 7407, x: 23, y: 8, kind: 'travel', end: {floor:705,x:23,y:208}, expected: '已到达风城铜矿地点（23,208）', minMoves: 2, floorSequence: [7407,7400,704,705], entry: {candidate:0, goal:{floor:7407,x:23,y:7}} },
  'earth-thunder': { title: '运行地庄到雷区二楼', alias: '地庄到雷区2楼', floor: 6030, x: 52, y: 9, kind: 'travel', end: {floor:60050,x:10,y:20}, expected: '已到达雷区二楼（10,20）', minMoves: 2, floorSequence: [6030,708,60049,60050], entry: {candidate:0, goal:{floor:6030,x:52,y:8}} },
  'earth-manor': { title: '运行地城到地城庄园', alias: '地城到地庄', floor: 7112, x: 23, y: 10, kind: 'travel', end: {floor:6030,x:32,y:43}, expected: '已到达地城庄园（32,43）', minMoves: 2, floorSequence: [7112,7100,708,6030], entry: {candidate:0, goal:{floor:7112,x:23,y:9}} },
  'earth-manor-mid': { title: '运行地城到地城庄园', alias: '塔耳塔城区到地庄', floor: 708, x: 143, y: 188, kind: 'travel', end: {floor:6030,x:32,y:43}, expected: '已到达地城庄园（32,43）', minMoves: 2, floorSequence: [708,6030], entry: {candidate:2, goal:{floor:708,x:143,y:187}} },
  'black-boar-material': { title: '运行黑猪素材路线', alias: '4级血材料', floor: 500, x: 269, y: 371, kind: 'travel', end: {floor:500,x:213,y:347}, expected: '已到达黑猪素材点（213,347）', minMoves: 2, floorSequence: [500], entry: {candidate:0, goal:{floor:500,x:269,y:370}} },
  'kakara-manor': { title: '运行卡村到卡庄', alias: '卡村→卡庄', floor: 4000, x: 67, y: 58, kind: 'travel', end: {floor:4030,x:49,y:34}, expected: '已到达卡庄（49,34）', minMoves: 128, floorSequence: [4000,200,4030] },
  'kakara-manor-last': { title: '运行卡村到卡庄', alias: '卡村→卡庄', floor: 4030, x: 60, y: 34, kind: 'travel', end: {floor:4030,x:49,y:34}, expected: '已到达卡庄（49,34）', minMoves: 2, floorSequence: [4030], entry: {candidate:2, goal:{floor:4030,x:61,y:34}} },
};
const DEFAULT_CASES = ['friendship', 'friendship-yayoi', 'adult', 'herb', 'axe', 'letter', 'battle', 'scenic', 'hotel-katan', 'samgir-manor', 'samgir-marinas', 'kakara-manor', 'marinas-manor',
  'jaja-tamtam', 'samgir-love-tree', 'samgir-white-wolf', 'wind-manor', 'sig-eden', 'jaja-manor', 'water-manor', 'wind-copper', 'earth-thunder',
  'forest-summit-jaja', 'fire-manor-teleporter', 'eden-manor', 'cucumber-juice', 'geya', 'lumber', 'fishing', 'bandit', 'five-brothers', 'dream-cave',
  'fire-festival', 'fire-warrior', 'salt-mine', 'john', 'marju', 'dragon-cave'];
const stwBatchCase = 'stw-candidates';
const questStatus = '#assistant-tasks > section:has(input[aria-label="搜索任务"]) > p.assistant-tool-message[role=status]';

function parseArgs(args) {
  const options = {};
  const allowed = new Set(['--source','--client','--server','--go','--playwright','--chrome','--sqlite','--out','--parallel','--cases','--stw-report']);
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i], value = args[i + 1];
    if (!allowed.has(key) || !value || value.startsWith('--') || key in options) throw Error(`Invalid or duplicate option: ${key}`);
    options[key] = value;
  }
  const parallel = Number(options['--parallel'] || 2);
  if (!Number.isInteger(parallel) || parallel < 1 || parallel > 4) throw Error('parallel must be an integer from 1 to 4');
  const cases = options['--cases'] ? options['--cases'].split(',') : DEFAULT_CASES;
  if (!cases.length || cases.some(id => !Object.hasOwn(CASES,id) && id !== stwBatchCase) || new Set(cases).size !== cases.length) throw Error('unknown, empty or duplicate case');
  if (cases.some(id => id === stwBatchCase || id === 'marinas-manor-stw') && !options['--stw-report']) {
    throw Error('Archive probes require --stw-report from the local SEC batch.');
  }
  return { options, parallel, cases };
}
async function runJobs(ids, limit, run) {
  const results = new Array(ids.length); let next = 0;
  await Promise.all(Array.from({length: Math.min(limit, ids.length)}, async () => {
    while (next < ids.length) {
      const i = next++, id = ids[i];
      try { results[i] = await run(id); }
      catch (error) { results[i] = {id, status: 'failed', error: error instanceof Error ? error.message : String(error)}; }
    }
  }));
  return results;
}
module.exports = { parseArgs, runJobs, battleOverlay, narrowEncounterRows, launchGame };

const md5 = value => createHash('md5').update(value).digest('hex');
const password = 'LocalFixture48', secret = 'LocalFixture61';
const user = {account: 'questfixture', name: '测试任务角色'};
const observer = {account: 'questobserver', name: '测试转向观察'};
const mailRecipient = {account: 'questmailrecv', name: '测试宠邮收件'};
async function waitFor(fn, description, limit = 15000) {
  const end = Date.now() + limit;
  while (Date.now() < end) { const result = await fn(); if (result) return result; await delay(40); }
  throw Error(`Timed out waiting for ${description}`);
}
async function freePort() {
  const server = createServer();
  await new Promise((yes, no) => server.once('error', no).listen(0, '127.0.0.1', yes));
  const port = server.address().port;
  await new Promise(yes => server.close(yes));
  return port;
}
function battleOverlay(data, dir, encounter = '2001,1400,69,91,69,91,120,120,1,200,88,,,,,,,,,,100,,,,,,,,,') {
  const target = join(dir, 'encounter-data');
  // Go's WalkDir does not descend through symlinked directories. Copy the
  // data into the fixture before changing the encounter table.
  cpSync(data, target, {recursive:true, dereference:true});
  // One deterministic level-120 encounter on the first step, avoiding modifications to source data.
  writeFileSync(join(target, 'battle', 'encount.txt'), `${encounter}\n`);
  return target;
}
function lumberOverlay(data, dir) {
  const row = readFileSync(join(data, 'battle', 'encount.txt'), 'utf8').split(/\r?\n/).find(line => line.startsWith('88,200,'));
  assert.ok(row);
  const fields = row.split(',');
  fields.splice(2, 4, '543', '398', '544', '398');
  return battleOverlay(data, dir, fields.join(','));
}
function narrowEncounterRows(rows, regions) {
  return regions.map(({ prefix, rectangle, group }) => {
    const original = rows.find(line => line.startsWith(prefix));
    assert.ok(original);
    const fields = original.split(',');
    fields.splice(2,4,...rectangle);
    const index = fields.slice(10,20).indexOf(group);
    assert.ok(index >= 0);
    for (let i=0;i<10;i++) if (i !== index) { fields[10+i] = ''; fields[20+i] = ''; }
    return fields.join(',');
  });
}
function gatheringOverlay(data, dir, regions) {
  const rows = readFileSync(join(data, 'battle', 'encount.txt'), 'utf8').split(/\r?\n/);
  return battleOverlay(data, dir, narrowEncounterRows(rows, regions).join('\n'));
}
const fishingRegions = [
  { prefix:'398,200,', rectangle:['390','273','391','273'], group:'541' },
  { prefix:'335,31501,', rectangle:['10','99','11','100'], group:'468' },
];
async function launchGame(opts, def, dir, port) {
  const lumber = def.kind === 'lumber';
  const regions = def.kind === 'fishing' ? fishingRegions : def.gathering;
  const gather = lumber || !!regions;
  const capture = def.kind === 'assistant-capture-level';
  const encounter = capture || def.kind === 'battle' || def.kind === 'assa-fight-round' || def.kind === 'stw-auto-escape' || def.kind === 'stw-auto-escape-stop';
  const data = lumber ? lumberOverlay(opts.data, dir) : regions ? gatheringOverlay(opts.data, dir, regions) : encounter
    ? battleOverlay(opts.data, dir, capture ? `2001,1400,69,91,69,91,120,120,1,200,${def.capture.group},,,,,,,,,,100,,,,,,,,,` : undefined) : opts.data;
  const yaml = [
    `addr: "127.0.0.1:${port}"`, `data: ${JSON.stringify(data)}`, `assets: ${JSON.stringify(opts.assets)}`,
    `client: ${JSON.stringify(opts.client)}`, 'db: fixture.db', 'gms: []', 'rules:',
    '  battleSpeed: 12', `  walkSpeed: ${gather || def.fastWalk ? 4 : 3}`, '  turnTime: 30',
    `  encounterRate: ${gather ? 120 : encounter || def.nativeEncounter ? 1 : 0}`, ...(gather ? ['  dropRate: 5'] : []), '',
  ].join('\n');
  writeFileSync(join(dir, 'config.yaml'), yaml);
  const log = createWriteStream(join(dir, 'server.log'));
  const env = {...process.env}; delete env.STONEAGE_ADMIN_ADDR;
  const proc = spawn(opts.server, [], {cwd: dir, env});
  let launchError = null; proc.once('error', error => { launchError = error; });
  proc.stdout.pipe(log); proc.stderr.pipe(log);
  const url = `http://127.0.0.1:${port}`;
  try {
    await waitFor(async () => {
      if (launchError) throw Error(`Server failed to start: ${launchError.message}`);
      if (proc.exitCode !== null) throw Error(`Server exited ${proc.exitCode}: ${(await readFile(join(dir, 'server.log'), 'utf8')).slice(-2000)}`);
      try { return (await fetch(url, {signal: AbortSignal.timeout(1000)})).ok; } catch { return false; }
    }, 'local server', 30000);
    return proc;
  } catch (e) { proc.kill('SIGINT'); throw e; }
}
async function stopGame(proc) {
  if (!proc || proc.exitCode !== null) return;
  await new Promise(resolveDone => {
    const timer = setTimeout(() => { proc.kill('SIGKILL'); resolveDone(); }, 5000);
    proc.once('exit', () => { clearTimeout(timer); resolveDone(); }); proc.kill('SIGINT');
  });
}
async function seedCharacter(url, identity = user, hometown = 0) {
  const socket = new WebSocket(url.replace('http:', 'ws:') + '/ws'), messages = [];
  socket.addEventListener('message', event => messages.push(JSON.parse(event.data)));
  const recv = async type => { const m = await waitFor(() => messages.find(m => m.t === type), type); assert.equal(m.ok ?? true, true, m.message); return m; };
  try {
    await recv('Hello'); socket.send(JSON.stringify({t:'Register', account:identity.account, password:md5(password), secret:md5(secret)}));
    await recv('AuthResult'); const list = await recv('ServerList');
    socket.send(JSON.stringify({t:'SelectLine', id:list.groups[0].lines[0].id})); await recv('LineSelected');
    socket.send(JSON.stringify({t:'CharCreate', name:identity.name, sprite:100000, face:30007, vital:10, str:10, tgh:0, dex:0, earth:10, water:0, fire:0, wind:0, hometown}));
    return (await recv('CharCreateResult')).id;
  } finally { socket.close(); }
}
function traceSocket(page, errors, port) {
  const received = [], sent = [], timeline = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error' && !msg.text().includes('404 (Not Found)')) errors.push(msg.text()); });
  page.on('websocket', socket => {
    const u = new URL(socket.url());
    if (u.hostname !== '127.0.0.1' || Number(u.port) !== port) { errors.push('Unexpected WebSocket endpoint'); return; }
    socket.on('framereceived', ({payload}) => { try { const message = JSON.parse(payload); received.push(message); timeline.push({direction:'received',message}); } catch { errors.push('Invalid server frame'); } });
    socket.on('framesent', ({payload}) => { try { const {password,secret,...message} = JSON.parse(payload); sent.push({...message, receivedAt: Date.now()}); timeline.push({direction:'sent',message}); } catch { errors.push('Invalid client frame'); } });
  });
  return { received, sent, timeline, evt: (type, pred = () => true, limit) => waitFor(() => received.find(m => m.t === type && pred(m)), type, limit) };
}
async function clickHit(page, id) {
  await page.waitForFunction(id => window.sa?.ui.hits.some(hit => hit.id === id), id);
  const [x,y] = await page.evaluate(id => { const h = window.sa.ui.hits.find(h => h.id === id), r = document.querySelector('#view').getBoundingClientRect(); return [r.x+(h.x1+h.x2)/1600*r.width, r.y+(h.y1+h.y2)/1200*r.height]; }, id);
  await page.mouse.click(x,y);
}
async function login(page, url, trace, floor, identity = user, step = 87) {
  await page.goto(url); await page.waitForFunction(() => window.sa?.screen.constructor.name === 'LoginScreen');
  await page.locator('.stage input[type=text]').fill(identity.account);
  await page.locator('.stage input[type=password]').fill(password); await page.locator('.stage input[type=password]').press('Enter');
  assert.equal((await trace.evt('AuthResult')).ok, true); await clickHit(page,'item0');
  await page.waitForFunction(() => window.sa?.screen.group === 0); await clickHit(page,'item0');
  await trace.evt('CharListResult', m => m.chars?.some(c => c.name === identity.name)); await clickHit(page,'login0');
  const arrival = await trace.evt('EnterFloor'); assert.equal(arrival.floor, floor); assert.equal(arrival.step, step);
  await trace.evt('Status', m => m.name === identity.name); await trace.evt('Pets'); await trace.evt('QuestLog');
  await page.waitForFunction(() => document.querySelector('#assistant-status')?.dataset.state === 'map');
}
async function checkNativePetMail(page, trace, recipient, recipientTrace) {
  const pets = await trace.evt('Pets', m => m.pets?.length === 5);
  assert.deepEqual(pets.pets.map(p => p.state), ['battle','standby','standby','standby','rest']);
  const mailPet = pets.pets[4];
  assert.equal(mailPet.agi,225);
  const shell = (await trace.evt('Inventory')).items.find(i => i.id === 2414);
  assert.equal(shell.slot,9); assert.ok(shell.flags & 1, '2414 must permit pet mail');
  assert.ok(!((await recipientTrace.evt('Inventory')).items ?? []).some(i => i.id === 2414));

  // The recipient explicitly enables exchanging cards, then the sender faces them.
  await clickHit(recipient,'fp-menu'); await clickHit(recipient,'etc-2');
  await waitFor(() => recipientTrace.sent.some(m => m.t === 'SetFlags' && (m.flags & 8)), 'recipient card permission');
  await clickHit(recipient,'etc-close');
  await executeFixtureScript(page,'W 0,0,东北\nend');
  await waitFor(() => trace.received.some(m => m.t === 'ObjAppear' && m.objs?.some(o => o.name === mailRecipient.name)), 'recipient visible');
  await clickHit(page,'fp-card');
  await waitFor(() => trace.sent.some(m => m.t === 'CardExchange'), 'card exchange request');
  const entry = (await trace.evt('AddressUpdate', m => m.entries?.some(e => e.name === mailRecipient.name))).entries.find(e => e.name === mailRecipient.name);
  const reverse = (await recipientTrace.evt('AddressUpdate', m => m.entries?.some(e => e.name === user.name))).entries.find(e => e.name === user.name);
  assert.ok(entry.online && reverse.online);

  await page.locator('#assistant-tab-pets').click();
  await page.getByRole('button',{name:'打开宠物窗口',exact:true}).click(); await clickHit(page,'pet-st4');
  await waitFor(() => page.evaluate(() => window.sa.screen.menus.petWnd.host.mailPet() === 4), 'mail pet selected', 3000);
  await clickHit(page,'pet-close');
  await page.locator('#assistant-pets [data-assistant-action="mailWindow"]').click(); await clickHit(page,`mail-write${entry.slot ?? 0}`); await clickHit(page,'mail-petsel');
  await clickHit(page,'mail-item'); await clickHit(page,'mail-bag0');
  const text = '本地宠邮测试';
  await page.locator('.stage input').last().fill(text);
  await clickHit(page,'mail-dosend');
  await waitFor(() => trace.sent.some(m => m.t === 'PetMail'), 'pet mail request');
  assert.deepEqual(trace.sent.filter(m => m.t === 'PetMail').map(({index,pet,item,text}) => [index ?? 0,pet ?? 0,item,text]), [[entry.slot ?? 0,4,9,text]]);
  await trace.evt('Inventory', m => !(m.items ?? []).some(i => i.id === 2414));
  const away = await trace.evt('Pets', m => m.pets.some(p => p.slot === 4 && p.state === 'mail'));
  const received = await recipientTrace.evt('MailRecv', m => m.text === text, 15000);
  assert.equal(received.index ?? 0,reverse.slot ?? 0);
  assert.equal(received.petName,mailPet.name); assert.equal(received.petSprite,mailPet.sprite); assert.equal(received.itemImage,shell.image);
  await recipientTrace.evt('Inventory', m => m.items?.some(i => i.id === 2414));
  await waitFor(() => trace.received.slice(trace.received.indexOf(away) + 1).find(m => m.t === 'Pets' && m.pets.some(p => p.slot === 4 && p.state === 'rest')), 'pet returns', 15000);
  return {cardExchange:true, senderSlot:4, recipientSlot:entry.slot ?? 0, item:2414, recipientReceived:true, petReturned:true, agility:mailPet.agi};
}
function hasReward(m, def) { return m.items?.some(i => i.id === def.reward) && !m.items.some(i => def.consumed.includes(i.id)); }
function hasEvents(m, def) { return def.events.every(id => m.quests?.some(q => q.id === id && q.state === '已完成')); }
async function checkComplete(trace, def) { await trace.evt('Inventory', m => hasReward(m,def)); await trace.evt('QuestLog', m => hasEvents(m,def)); }

async function executeFixtureScript(page, source, options) {
  return page.evaluate(async ({text,options}) => {
    const entry = document.querySelector('script[type="module"][src*="dist/main.js"]').src;
    const { openQuestPort } = await import(entry);
    const { parseQuestProgram } = await import(new URL('./quest-script.js', entry));
    const { runQuestSteps } = await import(new URL('./quest-runner.js', entry));
    const { steps, lines } = parseQuestProgram(text,options);
    const visited = [];
    await runQuestSteps(steps, openQuestPort(false), new AbortController().signal, index => visited.push(lines[index]), lines);
    return visited;
  }, {text:source,options});
}

async function checkAssistantLootSale(page, trace, def) {
  const initial = await trace.evt('Inventory');
  const slots = msg => (msg.items ?? []).map(({slot,id,pile}) => [slot??0,id,pile]);
  assert.deepEqual(slots(initial),def.bag);
  const pane = page.locator('#assistant');
  const card = pane.locator('section.assistant-tool').filter({has:page.getByRole('heading',{name:'卖战利品',exact:true})});
  const sale = card.getByRole('button',{name:'出售清单中的战利品',exact:true});
  assert.ok(await sale.isHidden());
  assert.deepEqual(await executeFixtureScript(page,'call 商店\nend\nlabel 商店\nW 0,0,东北\nsay 卖\nreturn',{archiveAssa:true}),[1,3,4,5,6,2]);
  const shop = await trace.evt('ShopWindow',m => m.mode === 'sell' && m.title === def.shop);
  const category = card.getByRole('combobox',{name:'战利品类型'});
  await category.selectOption(def.category);
  for (const [slot,quantity,price] of def.sales) {
    const row = shop.items.find(item => item.slot === slot);
    assert.deepEqual([row.pile,row.price,!!row.sealed],[quantity,price,false]);
  }
  const boxes = card.getByRole('checkbox');
  assert.equal(await boxes.count(),def.sales.length+(def.keep === undefined ? 0 : 1));
  if (def.keep !== undefined) await boxes.last().uncheck();
  assert.equal(trace.sent.filter(m => m.t==='NpcWindowReply').length,0);
  const money = def.sales.reduce((sum,[,quantity,price])=>sum+quantity*price,0);
  const count = def.sales.reduce((sum,[,quantity])=>sum+quantity,0);
  await card.getByText(new RegExp(`收购 ${count} 件，预计 ${money} 石币`)).waitFor();
  await sale.click();
  await card.getByRole('status').filter({hasText:`已出售 ${count} 件，收到 ${money} 石币。`}).waitFor();
  const goldAfter = def.gold+money;
  const final = await trace.evt('Inventory', m => m.gold === goldAfter);
  const remaining = def.bag.filter(([slot]) => !def.sales.some(([sold]) => sold === slot));
  assert.deepEqual(slots(final),remaining);
  const orders = trace.sent.filter(m => m.t==='NpcWindowReply');
  assert.deepEqual(orders.map(m => [m.id,m.seq,m.data]),def.sales.map(([slot,quantity]) => [shop.id,shop.seq,`${slot}|${quantity}`]));
  assert.ok(await sale.isDisabled());
  return {shop:def.shop,category:def.category,orders:orders.map(m=>m.data),goldAfter,remaining};
}

async function checkGuideNativeProgress(page, trace, archive) {
  const initial = await trace.evt('QuestLog');
  assert.ok(!(initial.quests ?? []).some(quest => quest.id === 2));
  const available = (initial.available ?? []).find(event => event.id === 2);
  const beforeState = available?.state || '任务日志暂无记录';
  const startItems = await trace.evt('Inventory');
  assert.ok(!(startItems.items ?? []).some(item => item.slot === 9 || item.slot === 10));
  const empty = 'ifitem 1-2,=,空位,+2\nend\nend';
  const sourcePath = '31级新人脚本/1.82成人-萨.txt';
  const sourceSha = '2285c7da13b3835ebac2aa0d6e519feb8a6ebf24f48a8122117b1e7790146caa';
  const original = archive?.files.find(f => f.group === 'assa' && f.path === sourcePath);
  if (archive?.files.some(f => f.group === 'assa')) assert.equal(original?.sha256,sourceSha);
  const opening = original?.lines.slice(0,4).map(line=>line.source) ??
    ['ifitem 空位,=,15,+3','print 请清空15格道具！','end','delay 1000'];
  assert.equal(opening[0],'ifitem 空位,=,15,+3');
  const oldEmptyCount = [...opening,'end'].join('\n');
  assert.deepEqual(await executeFixtureScript(page,empty),[1,3]);
  assert.deepEqual(await executeFixtureScript(page,oldEmptyCount,{archiveAssa:true}),[1,4,5]);
  await page.locator('#assistant-tab-knowledge').click();
  const wiki = page.locator('#assistant-knowledge');
  await wiki.getByRole('searchbox',{name:'搜索百科'}).fill('quest-mission-v182-003');
  await wiki.getByRole('button',{name:'弥生与日美子',exact:true}).click();
  const progress = wiki.locator('p[aria-live="polite"]');
  await progress.filter({hasText:`当前角色 · ${beforeState}`}).waitFor();
  await executeFixtureScript(page,[
    'dir(57,124)','waitdlg("有些事情想拜托你")','button("YES")','waitdlg("这朵花")','button("OK")','end',
  ].join('\n'));
  await trace.evt('QuestLog',m => m.quests?.some(quest => quest.id === 2 && quest.state === '进行中'));
  await trace.evt('Inventory',m => m.items?.some(item => item.slot === 9 && item.id === 2415));
  await progress.filter({hasText:'当前角色 · 进行中'}).waitFor();
  assert.deepEqual(await executeFixtureScript(page,empty),[1,2]);
  assert.deepEqual(await executeFixtureScript(page,'ifitem 1-2,!=,空位,+2\nend\nend'),[1,2]);
  assert.deepEqual(await executeFixtureScript(page,'ifitem 1-1,!=,空位,+2\nend\nend'),[1,3]);
  assert.deepEqual(await executeFixtureScript(page,oldEmptyCount,{archiveAssa:true}),[1,2,3]);
  await page.evaluate(() => window.sa.app.net.close());
  await page.waitForFunction(() => window.sa?.screen.constructor.name === 'LoginScreen');
  assert.ok(await progress.isHidden());
  return {questLogId:2,beforeState,afterState:'进行中',emptySlotsChecked:true,legacyEmptyCounts:[15,14],
    ...(original ? {legacySource:{path:sourcePath,sha256:sourceSha}} : {}),progressClearedOnDisconnect:true};
}

async function checkAssaFightRound(page, trace, stwProgram) {
  await page.evaluate(async () => {
    const entry = document.querySelector('script[type="module"][src*="dist/main.js"]').src;
    const {openQuestPort} = await import(entry);
    const {parseQuestProgram} = await import(new URL('./quest-script.js', entry));
    const {runQuestSteps} = await import(new URL('./quest-runner.js', entry));
    const port = openQuestPort(false, {manageMovement:false});
    const visit = async ({steps,lines}) => {
      const visited = [];
      await runQuestSteps(steps, port, AbortSignal.timeout(5000), index => visited.push(lines[index]), lines);
      return visited;
    };
    window.checkStwState = visit;
    window.checkAssaFight = async condition => ({
      visited:await visit(parseQuestProgram(`iffight ${condition},+2\nend\nend`, {archiveAssa:true})),
      round:port.view().battleRound,
    });
  });
  const check = condition => page.evaluate(condition => window.checkAssaFight(condition), condition);
  const checkStw = () => page.evaluate(program=>window.checkStwState(program),stwProgram);
  assert.deepEqual(await check('=,0'), {visited:[1,3],round:0});
  if (stwProgram) assert.deepEqual(await checkStw(),[2,3]);
  await page.waitForFunction(() => window.sa.field.startQuestWalk(69,91) === 'started');
  await trace.evt('BattleStart', m => !m.event && !m.watch, 30000);
  if (stwProgram) assert.deepEqual(await checkStw(),[2,4,5]);
  assert.deepEqual(await check('!=,0'), {visited:[1,3],round:1});
  assert.deepEqual(await check('>,1'), {visited:[1,2],round:1});
  const command = kind => page.evaluate(kind => window.sa.app.net.send({t:'BattleCommand',kind,target:-1,item:-1}), kind);
  await command('guard');
  const first = await trace.evt('BattleTurn', m => m.turn === 1);
  assert.equal(first.turn, 1);
  assert.deepEqual(await check('>,1'), {visited:[1,3],round:2});
  for (let i=0; i<4 && !trace.received.some(m => m.t === 'BattleEnd'); i++) {
    await command('escape');
    await delay(1000);
  }
  assert.equal((await trace.evt('BattleEnd')).result, 'escape');
  await page.waitForFunction(() => !window.sa.battle);
  assert.equal(trace.sent.filter(message => message.t === 'Move').length, 1);
  assert.deepEqual(await check('=,0'), {visited:[1,3],round:0});
  if (stwProgram) assert.deepEqual(await checkStw(),[2,3]);
  return {rounds:[0,1,2,0], battleEnd:'escape', ...(stwProgram ? {stwStateTransitions:['平时','战斗','平时']} : {})};
}

async function checkNativeCaptureLevel(page, trace, {name,bounds,eligible,archive,archiveSelectors}, report) {
  const battle = page.getByRole('tabpanel',{name:'战斗',exact:true});
  await page.getByRole('tab',{name:'战斗',exact:true}).click();
  await battle.getByRole('button',{name:'战斗设置',exact:true}).click();
  await clickHit(page,'ai-tab-抓宠');
  const range = ['等级下限','等级上限'].map(name => page.getByLabel(name,{exact:true}));
  for (const [index,bound] of range.entries()) {
    assert.equal(await bound.inputValue(),'1');
    await bound.fill(String(bounds[index]));
  }
  await page.getByLabel('目标宠名',{exact:true}).fill(name);
  if (archiveSelectors) await page.getByLabel('最大耐久上限',{exact:true}).fill('300');
  await clickHit(page,'ai-filter-save');
  await page.waitForFunction(({character,name,bounds}) => {
    const settings = JSON.parse(localStorage.getItem(`sa.ai.${character}`));
    return settings?.captureName === name && settings.captureMinLevel === bounds[0] && settings.captureMaxLevel === bounds[1];
  },{character:user.name,name,bounds});
  await clickHit(page,'ai-close');
  let source;
  if (archiveSelectors) {
    const sha256 = 'f4be33a8f00f81703d55ce00e529511abde566808e28d7b66c37143b420b87b0';
    const original = report?.files.find(file => file.group==='assa' && file.sha256===sha256);
    const lines = original?.lines.filter(row=>row.line===189||row.line===190).map(row=>row.source);
    assert.deepEqual(lines,['set 捉宠等级,1','set 捉宠名称,西斯达']);
    const settings = () => page.evaluate(name=>JSON.parse(localStorage.getItem(`sa.ai.${name}`)),user.name);
    const before = await settings();
    assert.equal(before.captureMaxHp,300);
    assert.deepEqual(await executeFixtureScript(page,[...lines,'end'].join('\n'),{archiveAssa:true}),[1,2,3]);
    assert.deepEqual(await settings(),{...before,captureName:'西斯达',captureMinLevel:1,captureMaxLevel:1});
    assert.deepEqual(await executeFixtureScript(page,`set 捉宠名称,${name}\nset 捉宠等级,${bounds[0]}\nend`,{archiveAssa:true}),[1,2,3]);
    assert.deepEqual(await settings(),before);
    source = {archive:original.path,sha256,lines:[189,190],filtersPreserved:true};
  }
  if (archive) {
    const sha256 = '3c6729ec77fc785b1ff70e398ef5e8a7022d606eff7639e460911aa793be9494';
    const original = report?.files.find(file => file.group === 'assa' && file.sha256 === sha256);
    const line = original?.lines.find(row => row.line === 188)?.source;
    assert.equal(line,'set 自动捉宠,1');
    const settings = () => page.evaluate(name => JSON.parse(localStorage.getItem(`sa.ai.${name}`)),user.name);
    const before = await settings();
    const toggle = battle.getByRole('button',{name:'自动抓宠',exact:true});
    const apply = async (command,enabled) => {
      assert.deepEqual(await executeFixtureScript(page,command+'\nend',{archiveAssa:true}),[1,2]);
      await page.waitForFunction(enabled => document.querySelector('[data-assistant-action="capture"]')?.getAttribute('aria-pressed') === String(enabled),enabled);
      assert.equal(await toggle.getAttribute('aria-pressed'),String(enabled));
      assert.deepEqual(await settings(),{...before,capture:enabled});
    };
    await apply(line,true);
    await apply(line,true);
    await apply('set 自动捉宠,0',false);
    await apply(line,true);
    source = {archive:original.path,sha256,line:188,filtersPreserved:true};
  }
  for (const name of ['自动战斗','自动抓宠']) {
    const toggle = battle.getByRole('button',{name,exact:true});
    if (await toggle.getAttribute('aria-pressed') !== 'true') await toggle.click();
    assert.equal(await toggle.getAttribute('aria-pressed'),'true');
  }
  await page.waitForFunction(() => window.sa.field.startQuestWalk(69,91) === 'started');
  const start = await trace.evt('BattleStart', message => !message.event && !message.pvp && !message.watch,30000);
  const target = start.fighters.find(fighter => fighter.name === name && fighter.level >= bounds[0] && fighter.level <= bounds[1]);
  assert.ok(target);
  assert.equal(target.captureEligibility,eligible ? 'eligible' : 'ineligible');
  if (!eligible) {
    await trace.evt('BattleEnd',message => message.result==='escape',30000);
    const commands = trace.sent.filter(message => message.t === 'BattleCommand');
    assert.ok(commands.length && commands.every(message => message.kind === 'escape'));
    return {name,level:target.level,eligible,action:'escape'};
  }
  const caught = await trace.evt('BattleTurn', message => message.events.some(event =>
    event.kind === 'capture' && (event.actor ?? 0) === (start.mySlot ?? 0) && event.target === target.slot && event.ok),30000);
  const pets = await trace.evt('Pets', message => message.pets?.some(pet => pet.name === target.name && pet.level === target.level));
  const pet = pets.pets.find(pet => pet.name === target.name && pet.level === target.level);
  const commands = trace.sent.filter(message => message.t === 'BattleCommand');
  assert.ok(commands.some(message => message.kind === 'capture' && message.target === target.slot));
  assert.ok(!commands.some(message => message.kind === 'attack' && message.target === target.slot));
  await trace.evt('BattleEnd');
  return {name:pet.name,level:pet.level,eligible,slot:pet.slot ?? 0,turn:caught.turn,...(source ? {source} : {})};
}

async function checkArchiveSharedCommands(page, trace, archive) {
  const stw = archive?.files.find(file => file.group === 'stw' && file.path.endsWith('/抓培罗多(乌鲁).sec'));
  const assa = archive?.files.find(file => file.group === 'assa' && file.path === '『任务』脚本/6.0泪之石.txt');
  assert.equal(stw?.sha256,'524bfe6db326f9cc0c16e93cdb5ffdda193fddf5de90737769be40ee82c8f6b6');
  assert.equal(assa?.sha256,'fad0b213d55080a647a05eb80e3230a535e366cdb4f66b64de732aed6e06daf6');
  const stwLine = index => stw.lines.find(line=>line.line===index)?.source;
  const {scanStwScript} = require('./stw-script.ts');
  const {candidate} = scanStwScript([stwLine(3),stwLine(4),'延迟 1','结束',stwLine(782),'延迟 1',stwLine(790)].join('\n'));
  assert.ok(candidate);
  const absent = await executeCompiledArchive(page,candidate);
  assert.ok(absent.includes(6) && absent.indexOf(6) < absent.indexOf(3));
  await page.evaluate(() => window.sa.app.net.send({t:'ItemMove',from:24,to:9}));
  await trace.evt('Inventory',m=>m.items?.some(item=>item.slot===9&&item.id===13071));
  const present = await executeCompiledArchive(page,candidate);
  assert.ok(!present.includes(6) && present.includes(3));

  const prints = [2,76].map(number=>assa.lines.find(line=>line.line===number)?.source);
  assert.deepEqual(prints,['print 请带上不可思议的贝壳,4','print 你已经过这任务了,10']);
  await page.evaluate(texts => {
    window.archivePrintColors = {};
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text,...args) {
      if (texts.includes(text)) window.archivePrintColors[text] = this.fillStyle;
      return fill.call(this,text,...args);
    };
  },['请带上不可思议的贝壳','你已经过这任务了']);
  assert.deepEqual(await executeFixtureScript(page,[...prints,'end'].join('\n'),{archiveAssa:true}),[1,2,3]);
  await page.waitForFunction(()=>Object.keys(window.archivePrintColors).length===2);
  const colors = await page.evaluate(()=>window.archivePrintColors);
  assert.deepEqual(colors,{'请带上不可思议的贝壳':'#ffea39','你已经过这任务了':'#000000'});
  assert.ok(!trace.sent.some(m=>m.t==='Chat'));
  return {conditionalCall:{archive:stw.path,sha256:stw.sha256,absent,present},print:{archive:assa.path,sha256:assa.sha256,colors}};
}

async function executeCompiledArchive(page, program, pauses = 0, trace) {
  const running = page.evaluate(async ({program, pauses}) => {
    const entry = document.querySelector('script[type="module"][src*="dist/main.js"]').src;
    const {openQuestPort} = await import(entry);
    const {runQuestSteps} = await import(new URL('./quest-runner.js', entry));
    const visited = [];
    let pauseNumber = 0;
    const resume = pauses ? signal => new Promise((resolve, reject) => {
      const button = document.createElement('button');
      button.textContent = `继续验证 ${++pauseNumber}`;
      button.style.cssText = 'position:fixed;bottom:0;right:0;z-index:9999';
      const cleanup = () => { button.remove(); signal.removeEventListener('abort', abort); };
      const abort = () => { cleanup(); reject(signal.reason); };
      button.addEventListener('click', () => { cleanup(); resolve(); }, {once:true});
      signal.addEventListener('abort', abort, {once:true});
      document.body.append(button);
    }) : undefined;
    const timeout = Math.max(150000, program.steps.length * 1000);
    await runQuestSteps(program.steps, openQuestPort(false), AbortSignal.timeout(timeout), index => visited.push(program.lines[index]), program.lines, resume);
    return visited;
  }, {program, pauses});
  for (let index = 1; index <= pauses; index++) {
    const button = page.getByRole('button',{name:`继续验证 ${index}`, exact:true});
    await Promise.race([
      button.waitFor({timeout:Math.max(150000, program.steps.length * 1000)}),
      running.then(() => { throw Error('Archive completed before requesting the expected pause.'); }),
    ]);
    const sent = trace.sent.length;
    await delay(150);
    assert.ok(!trace.sent.slice(sent).some(message => message.t === 'Move'));
    await button.click();
  }
  return running;
}

async function checkStwChatColor(page, trace) {
  const {scanStwScript} = require('./stw-script.ts');
  const {candidate} = scanStwScript('地图 1400\n对话 遗留脚本彩色发话 6\n对话 遗留脚本默认发话\n对话 遗留脚本白色发话 0\n结束');
  assert.ok(candidate);
  assert.deepEqual(await executeCompiledArchive(page, candidate), [1,2,3,4,5]);
  const expected = [['遗留脚本彩色发话',6],['遗留脚本默认发话',4],['遗留脚本白色发话',0]];
  for (const [text,color] of expected) {
    const echo = await trace.evt('ChatMsg', m => m.channel === 'near' && m.text === text);
    assert.equal(echo.color ?? 0,color,text);
  }
  assert.deepEqual(trace.sent.filter(m => m.t === 'Chat').map(m => [m.channel,m.text,m.color]),
    expected.map(([text,color]) => ['near',text,color]));
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('sa.settings')).chatColor),4);
  return {sentColors:expected.map(([,color]) => color), defaultColor:4};
}

async function startStwFixture(page, program) {
  await page.evaluate(async program => {
    const entry = document.querySelector('script[type="module"][src*="dist/main.js"]').src;
    const {openQuestPort} = await import(entry);
    const {runQuestSteps} = await import(new URL('./quest-runner.js', entry));
    window.stwFixtureAbort = new AbortController();
    window.stwFixtureRun = runQuestSteps(program.steps, openQuestPort(false), window.stwFixtureAbort.signal, undefined, program.lines)
      .then(() => 'completed', () => 'aborted');
  }, program);
}
async function stopStwFixture(page) {
  return page.evaluate(async () => { window.stwFixtureAbort.abort(); return window.stwFixtureRun; });
}

async function checkStwAutoEscape(page, trace) {
  const {scanStwScript} = require('./stw-script.ts');
  const source = '地图 1400\n设定 自动逃跑\n坐标 69 91\n坐标 70 92\n结束';
  const {candidate, lines} = scanStwScript(source);
  assert.ok(candidate, `STW fixture did not compile: ${JSON.stringify(lines)}`);
  assert.deepEqual(await executeCompiledArchive(page, candidate), [1,2,3,4,5]);

  const battleStart = trace.timeline.findIndex(e => e.direction === 'received' && e.message.t === 'BattleStart' && !e.message.event && !e.message.watch);
  const battleEnd = trace.timeline.findIndex((e,i) => i > battleStart && e.direction === 'received' && e.message.t === 'BattleEnd');
  assert.ok(battleStart >= 0 && battleEnd > battleStart, 'Missing native encounter and battle end');
  const battle = trace.timeline.slice(battleStart + 1, battleEnd);
  assert.ok(battle.some(e => e.direction === 'sent' && e.message.t === 'BattleCommand' && e.message.kind === 'escape'));
  assert.ok(!battle.some(e => e.direction === 'sent' && e.message.t === 'Move'), 'Route moved before battle ended');
  assert.equal(trace.timeline[battleEnd].message.result, 'escape');
  assert.ok(trace.timeline.slice(battleEnd + 1).some(e => e.direction === 'sent' && e.message.t === 'Move'));

  await page.evaluate(() => window.sa.app.net.send({t:'QuestRouteReq',quest:'marinas-manor',request:32023}));
  const route = await trace.evt('QuestRouteResult', m => m.request === 32023);
  assert.deepEqual(route.origin, {floor:1400,x:70,y:92});

  // Trigger a second native encounter with a script that does not opt in. Hold
  // the script in battle, then abort it, so no manual battle input is needed.
  const second = scanStwScript('地图 1400\n坐标 69 91\n结束').candidate;
  assert.ok(second);
  const starts = trace.received.filter(m => m.t === 'BattleStart').length;
  const sent = trace.sent.length;
  await startStwFixture(page, second);
  await waitFor(() => trace.received.filter(m => m.t === 'BattleStart').length > starts, 'second encounter', 30000);
  await delay(1800);
  assert.ok(!trace.sent.slice(sent).some(m => m.t === 'BattleCommand'), 'Auto escape leaked into the next script');
  assert.equal(await stopStwFixture(page), 'aborted');
  return {visitedLines:[1,2,3,4,5], destination:route.origin, result:'escape', verifiedNoLeak:true};
}

async function checkStwAutoEscapeStop(page, trace) {
  const {scanStwScript} = require('./stw-script.ts');
  const {candidate,lines} = scanStwScript('地图 1400\n设定 自动逃跑\n坐标 69 91\n结束');
  assert.ok(candidate, `STW fixture did not compile: ${JSON.stringify(lines)}`);
  await startStwFixture(page, candidate);
  await trace.evt('BattleStart', m => !m.event && !m.watch, 30000);
  assert.ok(!trace.received.some(m => m.t === 'BattleEnd'), 'Battle ended before stopping');
  assert.ok(!trace.sent.some(m => m.t === 'BattleCommand'), 'Battle command preceded stop');
  assert.equal(await stopStwFixture(page), 'aborted');
  const sent = trace.sent.length;
  await delay(1800);
  assert.ok(!trace.sent.slice(sent).some(m => m.t === 'BattleCommand'), 'Auto escape continued after stopping during battle');
  return {stoppedDuringBattle:true, verifiedNoCommandsAfterStop:true};
}

async function checkMarinasArchive(page, trace, knownProgram) {
  const lines = await executeCompiledArchive(page, knownProgram);
  assert.deepEqual(lines, knownProgram.lines);
  await page.evaluate(() => window.sa.app.net.send({t:'QuestRouteReq',quest:'marinas-manor',request:32022}));
  const result = await trace.evt('QuestRouteResult', m => m.request === 32022 && m.ok);
  assert.deepEqual(result.origin, {floor:2030,x:58,y:56});
  assert.deepEqual(trace.received.filter(m => m.t === 'EnterFloor').map(m => m.floor), [2000,100,2030]);
  const chats = trace.sent.filter(m => m.t === 'Chat');
  assert.deepEqual(chats.map(m => m.text), knownProgram.steps.filter(step => step.kind === 'say').map(step => step.text));
  return {archiveSteps:lines.length, moves:trace.sent.filter(m => m.t === 'Move').length,
    destination:result.origin, chatLines:chats.length};
}

async function checkTrial(page, trace, def) {
  const {title,entry:goal,destination,floors,arrivals,confirmQuest,chats,chatAck,fee,guardBattle,pauseAt,pauseOnly,questId,noStart,topic,timeout=120000} = def.trial;
  await page.locator('#assistant-tab-tasks').click();
  await page.getByRole('button', {name:'试运行', exact:true}).click();
  if (topic) {
    const filter = page.getByRole('navigation',{name:'试运行分类',exact:true}).getByRole('button',{name:topic,exact:true});
    await filter.click();
    assert.equal(await filter.getAttribute('aria-pressed'),'true');
  }
  await page.getByRole('searchbox', {name:'搜索任务', exact:true}).fill(title);
  const run = page.getByRole('button', {name:`试运行${title}`, exact:true});
  await run.waitFor();
  await run.click();
  let request,entry;
  if(noStart) {
    assert.deepEqual(coordinates(await trace.evt('EnterFloor')),goal);
  } else {
    request = await waitFor(() => trace.sent.find(m => m.t === 'QuestRouteReq' && /^trial-/.test(m.quest)), 'trial route request');
    if (questId) assert.equal(request.quest,questId);
    entry = await trace.evt('QuestRouteResult', m => m.request === request.request);
    assert.equal(entry.ok, true, entry.message);
    assert.deepEqual(entry.origin, {floor:def.floor,x:def.x,y:def.y});
    assert.deepEqual(entry.segments?.at(-1)?.to ?? entry.origin, goal);
  }
  if (pauseAt) {
    const resume=page.getByRole('button',{name:'继续任务',exact:true});
    await resume.waitFor({timeout});
    assert.deepEqual(await page.evaluate(()=>({floor:window.sa.field.floor,x:window.sa.field.self.x,y:window.sa.field.self.y})),pauseAt);
    const sent=trace.sent.length;
    await delay(150);
    assert.ok(!trace.sent.slice(sent).some(m=>m.t==='Move'));
    if(pauseOnly) await page.getByRole('button',{name:'停止任务',exact:true}).click();
    else { await resume.click(); await resume.waitFor({state:'hidden'}); }
  }
  if (!pauseOnly) {
    const outcome = page.locator(questStatus).filter({hasText:/ · 地图 \d+（/});
    await outcome.waitFor({timeout});
    assert.equal(await outcome.textContent(), `脚本执行结束 · 地图 ${destination.floor}（${destination.x},${destination.y}）`);
  }
  const position = await page.evaluate(() => ({floor:window.sa.field.floor,x:window.sa.field.self.x,y:window.sa.field.self.y}));
  assert.deepEqual(position, destination);
  if (confirmQuest) {
    await page.evaluate(quest => window.sa.app.net.send({t:'QuestRouteReq',quest,request:32022}),confirmQuest);
    const confirmed = await trace.evt('QuestRouteResult', m => m.request === 32022 && m.ok);
    assert.deepEqual(confirmed.origin,position);
  }
  assert.deepEqual(trace.received.filter(m => m.t === 'EnterFloor').map(m => m.floor), floors);
  if(arrivals) assert.deepEqual(trace.received.filter(m=>m.t==='EnterFloor').map(coordinates),arrivals);
  if(noStart) assert.ok(!trace.sent.some(m=>m.t==='QuestRouteReq'),'A startless trial unexpectedly requested an entry route');
  assert.ok(trace.sent.filter(m => m.t === 'Move').length > 0, 'The trial did not move the character');
  assert.deepEqual(trace.sent.filter(m => m.t === 'Chat').map(m => m.text), chats);
  if (chatAck) await trace.evt('ChatMsg', message => message.text === chatAck);
  if (fee !== undefined) {
    assert.equal(trace.sent.filter(m => m.t === 'Talk').length, 1);
    assert.deepEqual(trace.sent.filter(m => m.t === 'NpcWindowReply').map(m => m.button), [4]);
    await trace.evt('Inventory', m => m.gold === def.gold - fee);
    assert.ok(!trace.received.some(m => m.t === 'PosCorrect') && !trace.sent.some(m => m.t === 'GmCommand'));
  }
  if (guardBattle) {
    await trace.evt('BattleStart', m => m.event && m.fighters.some(f => f.slot >= 10 && f.name === guardBattle));
    await trace.evt('BattleEnd', m => m.result === 'win');
    assert.deepEqual(trace.sent.filter(m => m.t === 'NpcWindowReply').map(m => m.button), [4]);
    assert.ok(trace.sent.some(m => m.t === 'BattleCommand' && m.kind === 'attack'));
    assert.ok(!trace.sent.some(m => m.t === 'GmCommand') && !trace.received.some(m => m.t === 'PosCorrect'));
  }
  return {title, quest:request?.quest ?? questId, entry:entry?.origin ?? goal, destination:position,
    moves:trace.sent.filter(m => m.t === 'Move').length, ...(fee === undefined ? {} : { fee }), ...(guardBattle ? {guardBattle} : {}),
    ...(pauseAt ? {pauseAt,pauseOnly:!!pauseOnly} : {})};
}

const coordinates = floor => ({floor:floor.floor,x:floor.x ?? 0,y:floor.y ?? 0});

async function checkImplicitAirlineWarp(page,trace,opts) {
  const source=['地图 5540','标记 1','坐标 594 467','坐标 598 468','延迟 300','坐标 599 469',
    '设定等待 地图,8000','地图 5570','错误跳转 1','结束'].join('\n');
  const expected='NONE:NULL:5540,599,469:5570,0,55:NULL';
  assert.ok(readFileSync(join(opts.data,'map','mapwarp.txt'),'utf8').split(/\r?\n/).some(line=>line.trim()===expected));
  const {indexStwWarps}=require('./stw-warp-index.ts'), {scanStwScript}=require('./stw-script.ts');
  const warps=indexStwWarps([{Floor:5540,X:599,Y:469,ToFloor:5570,ToX:0,ToY:55,Free:''}]);
  const scan=scanStwScript(source,warps);
  assert.ok(scan.candidate,`Original airline fragment is blocked: ${JSON.stringify(scan.blockers)}`);
  const branches=scan.candidate.steps.filter(step=>step.kind==='stwWarpBranch');
  assert.equal(branches.length,1);
  const {floor,x,y,destination,landingX,landingY}=branches[0];
  assert.deepEqual({floor,x,y,destination,landingX,landingY},{floor:5540,x:599,y:469,destination:5570,landingX:0,landingY:55});
  const visited=await executeCompiledArchive(page,scan.candidate);
  assert.equal(visited.filter(line=>line===2).length,1,'The success path unexpectedly retried');
  assert.deepEqual(trace.received.filter(m=>m.t==='EnterFloor').map(coordinates),[{floor:5540,x:594,y:467},{floor:5570,x:0,y:55}]);
  assert.ok(trace.sent.some(m=>m.t==='Move'),'Original airline fragment did not move');
  assert.ok(!trace.sent.some(m=>['GmCommand','Talk','NpcWindowReply','ItemUse'].includes(m.t)));
  assert.ok(!trace.received.some(m=>['PosCorrect','GmMenu','BattleStart'].includes(m.t)));
  return {source:'§金飞航空—PC团老大§.sec lines 84–91',nativeWarp:expected,retried:false,
    moves:trace.sent.filter(m=>m.t==='Move').length,destination:{floor:5570,x:0,y:55}};
}

async function checkUnderseaClicks(page, trace, opts) {
  const source = opts.archive?.files.find(f => f.group === 'stw' && f.sha256 === 'bf926dcebe2c0cccb7699e891a50c433897c251427f714ad20acc39eb90a0190');
  assert.ok(source?.candidate, 'Provide the compiled undersea archive with --stw-report');
  const stopAt = source.candidate.lines.indexOf(173) + 1;
  assert.ok(stopAt > 0);
  const program = {steps:source.candidate.steps.slice(0,stopAt), lines:source.candidate.lines.slice(0,stopAt)};
  assert.deepEqual(await executeCompiledArchive(page,program),program.lines);
  const arrivals = trace.received.filter(m=>m.t==='EnterFloor').map(coordinates);
  assert.deepEqual(arrivals, [[145,22],[143,34],[145,52],[148,70],[262,72],[272,40],[358,132],[369,207]]
    .map(([x,y])=>({floor:817,x,y})));
  const destination = await page.evaluate(()=>({floor:window.sa.field.floor,x:window.sa.field.self.x,y:window.sa.field.self.y}));
  assert.deepEqual(destination,{floor:817,x:366,y:210});
  assert.ok(!trace.sent.some(m=>['Talk','NpcWindowReply','GmCommand'].includes(m.t)));
  return {archiveSteps:program.lines.length, destination, arrivals, source:source.path, sha256:source.sha256};
}

async function checkMazeClick(page, trace, opts, def) {
  const source = opts.archive?.files.find(file => file.group === 'stw' && file.sha256 === def.sourceHash);
  assert.ok(source?.candidate, 'Provide the compiled maze archive with --stw-report');
  const [first, last] = def.sourceLines;
  const from = source.candidate.lines.indexOf(first), to = source.candidate.lines.lastIndexOf(last);
  assert.ok(from >= 0 && to >= from, 'Original maze lines are missing from the compiled program');
  const program = {steps:source.candidate.steps.slice(from,to+1), lines:source.candidate.lines.slice(from,to+1)};
  assert.deepEqual(await executeCompiledArchive(page,program),program.lines);
  const origin = {floor:def.floor,x:def.x,y:def.y};
  assert.deepEqual(trace.received.filter(message => message.t === 'EnterFloor').map(coordinates), [origin,def.destination]);
  assert.ok(trace.sent.some(message => message.t === 'Move'));
  assert.ok(!trace.sent.some(message => ['Talk','NpcWindowReply','GmCommand','ItemUse'].includes(message.t)));
  return {source:source.path, sha256:source.sha256, lines:program.lines, destination:def.destination};
}

async function checkAssaArchiveChatColor(page, trace, opts) {
  const source = opts.archive?.files.find(f=>f.group==='assa' && f.sha256==='07853d2de1e317c0a9a4b94daf5542984c95542c7ae6d97a36357cd64bbce2c1');
  assert.ok(source, 'Provide the combined archive scan with --stw-report');
  const original = source.lines.find(line=>line.line===65);
  assert.equal(original?.status,'supported');
  const {parseQuestProgram}=require('../src/quest-script.ts');
  assert.deepEqual(await executeCompiledArchive(page,parseQuestProgram(original.source,{archiveAssa:true})),[1]);
  const text='老爷爷，我要下海，请给我鱼腮草';
  const chat=await trace.evt('ChatMsg',m=>m.channel==='near' && m.text===text);
  assert.equal(chat.color,4);
  assert.deepEqual(trace.sent.filter(m=>m.t==='Chat').map(m=>[m.text,m.color]),[[text,4]]);
  return {source:source.path,line:65,echo:chat.text,color:chat.color};
}

async function checkWarpRetry(page,trace,def) {
  const retry=def.kind==='stw-warp-retry', wrongFloor=def.kind==='stw-warp-wrong-floor';
  const branch=retry ? 'stwwarpbranch 10004,25,28,10005,47,23,retry'
    : wrongFloor ? 'stwwarpbranch 10004,26,25,10005,47,23,retry' : 'stwwarpbranch 10003,25,28,10005,47,23,retry';
  const source=[`stwmapwait ${retry ? 1000 : 2000}`,branch,'end','label retry',
    ...(retry ? ['findpath(24,33)','waitmap 10005,2','end'] : ['say 准备重试','end'])].join('\n');
  const {parseQuestProgram}=require('../src/quest-script.ts');
  const program=parseQuestProgram(source,{archiveStw:true});
  if(retry) {
    assert.deepEqual(await executeCompiledArchive(page,program),[1,2,4,5,6,7]);
    const arrivals=trace.received.filter(m=>m.t==='EnterFloor').map(coordinates);
    assert.deepEqual(arrivals,[{floor:10004,x:26,y:27},{floor:10005,x:47,y:23}]);
    assert.ok(trace.sent.some(m=>m.t==='Move'&&m.x===25&&m.y===28),'Retry did not walk from the non-warp timeout tile');
    return {fixture:'synthetic non-warp target; native map and server',timeoutBranch:true,destination:arrivals[1],moves:trace.sent.filter(m=>m.t==='Move').length};
  }
  await assert.rejects(executeCompiledArchive(page,program),/地图|楼层|位置/);
  assert.ok(!trace.sent.some(m=>m.t==='Chat'),'Wrong-floor/start unexpectedly entered the retry branch');
  if(wrongFloor) {
    await trace.evt('EnterFloor',m=>m.floor===10003&&m.x===36&&m.y===3);
    assert.ok(trace.sent.some(m=>m.t==='Move'));
  } else assert.ok(!trace.sent.some(m=>m.t==='Move'));
  return {fixture:'synthetic wrong floor declaration; native map and server',wrongFloor,stoppedWithoutRetry:true};
}

async function checkAbStep(page,trace,def) {
  const original=def.stepOperand===24
    ? ['地图 10004','坐标 26 27','坐标 25 28','延迟 500','二步 24 29 西南','延迟 300','坐标 23 33','切换地图 24 33','地图 10005','结束']
    : ['地图 10004','坐标 25 28','二步 25 28 西南','坐标 21 31','坐标 22 33','切换地图 24 33','地图 10005','结束'];
  const {scanStwScript}=require('./stw-script.ts'), scan=scanStwScript(original.join('\n'));
  assert.ok(scan.candidate,`Original Ab cave fragment is blocked: ${JSON.stringify(scan.blockers)}`);
  await executeCompiledArchive(page,scan.candidate);
  const arrivals=trace.received.filter(m=>m.t==='EnterFloor').map(coordinates);
  assert.deepEqual(arrivals,[{floor:10004,x:26,y:25},{floor:10005,x:47,y:23}]);
  const position=await page.evaluate(()=>({floor:window.sa.field.floor,x:window.sa.field.self.x,y:window.sa.field.self.y}));
  assert.deepEqual(position,arrivals[1]);
  const moves=trace.sent.filter(m=>m.t==='Move');
  assert.ok(moves.some(m=>m.x===25&&m.y===28),'Missing ordinary movement from the original approach');
  assert.ok(!trace.sent.some(m=>['GmCommand','Talk','NpcWindowReply','ItemUse'].includes(m.t)));
  assert.ok(!trace.received.some(m=>['PosCorrect','GmMenu','BattleStart'].includes(m.t)));
  return {originalStep:`二步 ${def.stepOperand} ${def.stepOperand===24?29:28} 西南`,moves:moves.length,destination:position};
}

async function checkStwProbe(page, trace, probe) {
  assert.deepEqual(coordinates(await trace.evt('EnterFloor')), probe.start);
  const lines = await executeCompiledArchive(page, probe.program, probe.pauses, trace);
  assert.deepEqual(lines, probe.visitedLines);
  const arrivals = trace.received.filter(m => m.t === 'EnterFloor');
  const floors = arrivals.map(m => m.floor);
  assert.deepEqual(floors.filter((floor,i) => floor !== floors[i-1]), probe.floorSequence);
  assert.ok(!trace.received.some(m => ['PosCorrect','GmMenu','BattleStart'].includes(m.t)));
  assert.ok(!trace.sent.some(m => ['GmCommand','ItemMove','ItemUse','Talk','NpcWindowReply'].includes(m.t)));
  const moves = trace.sent.filter(m => m.t === 'Move').length;
  assert.ok(moves > 0,'The archived route did not move the character.');
  const destination = probe.end.x === undefined ? coordinates(arrivals.at(-1)) : probe.end;
  assert.equal(destination.floor,probe.end.floor);
  return {archiveSteps:lines.length,moves,destination,floors,...(probe.pauses ? {pauses:probe.pauses} : {})};
}

const movedSlots = inventory => (inventory.items ?? []).map(item => [item.slot,item.id]).sort((a,b) => a[0]-b[0]);
const consumableSlots = inventory => (inventory.items ?? []).map(item => [item.slot,item.id,item.pile]).sort((a,b) => a[0]-b[0]);
const consumableRemaining = [[9,20579,1],[11,1723,1]];
const trialConsumableItems = [[9,20579,1],[10,20580,1],[11,1721,1]];

async function checkTrialConsumables(page, trace) {
  assert.deepEqual(consumableSlots(await trace.evt('Inventory')), trialConsumableItems);
  await page.locator('#assistant-tab-tasks').click();
  await page.getByRole('button',{name:'试运行',exact:true}).click();
  await page.getByRole('searchbox',{name:'搜索任务',exact:true}).fill('吃东西');
  await page.getByRole('button',{name:'试运行吃东西',exact:true}).click();
  await trace.evt('ChatMsg', message => /水中呼吸时间增加60分/.test(message.text));
  await page.locator(questStatus).filter({hasText:'第 3 行：背包中没有唯一匹配的道具'}).waitFor({timeout:12000});
  assert.deepEqual(trace.sent.filter(message => message.t === 'ItemUse').map(message => [message.slot,message.target ?? 0]), [[9,0],[10,0],[11,0]]);
  assert.equal(trace.received.filter(message => message.t === 'ChatMsg' && /学习经验的能力提升了/.test(message.text)).length, 2);
  assert.deepEqual(consumableSlots(trace.received.findLast(message => message.t === 'Inventory')), []);
  assert.ok(!trace.sent.some(message => message.t === 'Move' || message.t === 'GmCommand'));
  return {usedItems:trialConsumableItems.map(([,id])=>id), stoppedOnEmptyBag:true};
}

async function checkAssaConsumables(page, trace) {
  assert.deepEqual(consumableSlots(await trace.evt('Inventory')), [[9,20579,2],[10,1721,3],[11,1723,1]]);
  const script = 'useitem ?智慧之果2\nuseitem ?鱼鳃草\nend';
  assert.deepEqual(await executeFixtureScript(page, script), [1,2,3]);
  await trace.evt('ChatMsg', m => /学习经验的能力提升了100％/.test(m.text));
  await trace.evt('ChatMsg', m => /水中呼吸时间增加60分/.test(m.text));
  const confirmed = await trace.evt('Inventory', m => JSON.stringify(consumableSlots(m)) === JSON.stringify(consumableRemaining));
  assert.deepEqual(consumableSlots(confirmed), consumableRemaining);
  await assert.rejects(executeFixtureScript(page,'useitem ?氧气草\nuseitem ?智慧之果2'), /等待道具消耗结果超时/);
  await trace.evt('ChatMsg', m => m.text.includes('水中呼吸时间不得累积'));
  assert.deepEqual(trace.sent.filter(m => m.t === 'ItemUse').map(m => [m.slot,m.target ?? 0]), [[9,0],[10,0],[11,0]]);
  assert.deepEqual(consumableSlots(trace.received.findLast(m => m.t === 'Inventory')), consumableRemaining);
  return {fruit:20579, herb:1721, consumed:[1,3], stoppedAfterRejectedHerb:true};
}

const movedItemResult = [[10,11863],[22,11807],[23,13065]];
async function checkAssaMoveItem(page, trace) {
  assert.deepEqual(movedSlots(await trace.evt('Inventory')), [[9,13065],[10,11807],[22,11863]]);
  const script = 'moveitem 1,15\nmoveitem 2,14\nmoveitem 1,4\nmoveitem 15,15\nend';
  assert.deepEqual(await executeFixtureScript(page, script), [1,2,3,4,5]);
  const inventory = await trace.evt('Inventory', m => JSON.stringify(movedSlots(m)) === JSON.stringify(movedItemResult));
  assert.equal(inventory.gold ?? 0, 0);
  assert.deepEqual(trace.sent.filter(m => m.t === 'ItemMove').map(m => [m.from,m.to]), [[9,23],[10,22]]);
  return {moves:2, finalSlots:movedSlots(inventory)};
}

async function checkNoEnemyAmulet(page, trace, def) {
  const amulets = inventory => (inventory.items ?? []).filter(item => item.id === 18546).map(item => item.slot).sort((a,b)=>a-b);
  const before = await trace.evt('Inventory');
  const input = 'useitem ?不遇到敌人\nend';
  if (def.kind === 'noenemy-duplicate') {
    assert.deepEqual(amulets(before),[9,10]);
    await assert.rejects(executeFixtureScript(page,input),/唯一匹配/);
    assert.equal(trace.sent.filter(m=>m.t==='ItemUse').length,0);
    return {case:'ambiguous',sent:0};
  }
  if (def.kind === 'noenemy-low') {
    assert.deepEqual(amulets(before),[9]);
    await assert.rejects(executeFixtureScript(page,input),/等待.*超时|等级/);
    await delay(500);
    assert.deepEqual(trace.sent.filter(m=>m.t==='ItemUse').map(({slot,target})=>({slot,target:target ?? 0})),[{slot:9,target:0}]);
    assert.deepEqual(amulets(trace.received.findLast(m=>m.t==='Inventory')), [9]);
    return {case:'level-rejected',sent:1,slot:9};
  }
  if (def.kind === 'noenemy-equipped') {
    assert.deepEqual(amulets(before),[3]);
    assert.deepEqual(await executeFixtureScript(page,input),[1,2]);
    await delay(500);
    assert.equal(trace.sent.filter(m=>m.t==='ItemUse').length,0);
    return {case:'already-equipped',sent:0,slot:3};
  }
  assert.deepEqual(amulets(before),[9]);
  assert.deepEqual(await executeFixtureScript(page,input),[1,2]);
  await trace.evt('Inventory',m=>JSON.stringify(amulets(m))==='[3]');
  assert.deepEqual(await executeFixtureScript(page,input),[1,2]);
  await delay(100);
  assert.deepEqual(trace.sent.filter(m=>m.t==='ItemUse').map(({slot,target})=>({slot,target:target ?? 0})),[{slot:9,target:0}]);
  const startMoves = trace.sent.filter(m=>m.t==='Move').length;
  const walking = def.floor===100
    ? Array.from({length:20},(_,i)=>`walkpos ${i%2 ? '637,491' : '632,492'}`).join('\n')
    : Array.from({length:80},(_,i)=>`walkpos ${i%2 ? '170,350' : '175,350'}`).join('\n');
  let walkingError;
  try { await executeFixtureScript(page,walking); } catch(error) { walkingError=error; }
  if (def.floor === 100) {
    if (walkingError) throw walkingError;
    assert.ok(!trace.received.some(m=>m.t==='BattleStart'),'Encounter occurred on a protected floor');
  } else {
    if (!walkingError) throw Error('No natural encounter observed on unprotected floor during bounded walk');
    await trace.evt('BattleStart',()=>true,5000);
  }
  const moves=trace.sent.filter(m=>m.t==='Move').length-startMoves;
  assert.ok(moves>0);
  return {case:def.floor===100 ? 'protected-floor' : 'unprotected-floor',item:18546,equippedSlot:3,
    repeatedUseSent:false,nativeEncounterRate:1,walkMoves:moves,battles:trace.received.filter(m=>m.t==='BattleStart').length};
}

async function checkStwGuard(page, trace, def) {
  const {scanStwScript} = require('./stw-script.ts');
  const guard = def.guard, [px,py] = guard.pixel, fee = guard.fee ?? 300;
  // Exact contiguous guard lines from the named legacy source, wrapped by a
  // map check and end to run the original fragment in an isolated account.
  const source = guard.archiveTrigger
    ? [`地图 ${def.floor}`,`坐标 ${def.x} ${def.y}`,`人物方向 ${guard.direction}`,`对话 ${guard.archiveTrigger}`,
        `对话框 ${guard.archiveWindow}`,`左按 ${px} ${py}`,`地图 ${guard.destination.floor}`,'结束'].join('\n')
    : guard.archiveDialog
    ? [`地图 ${def.floor}`,`坐标 ${def.x} ${def.y}`,`人物方向 ${guard.direction}`,'对话 我要过去 9',
        '延迟 300','对话框','延迟 300',`左按 ${px} ${py}`,'延迟 300',`地图 ${guard.destination.floor}`,'结束'].join('\n')
    : [`地图 ${def.floor}`,`坐标 ${def.x} ${def.y}`,'延迟 1000',...(guard.direction ? [`人物方向 ${guard.direction}`] : []),
        '对话 让开','延迟 1000',`左按 ${px} ${py}`,'延迟 1000',`地图 ${guard.destination.floor}`,'结束'].join('\n');
  const scanned = scanStwScript(source);
  assert.ok(scanned.candidate,JSON.stringify(scanned.lines.filter(line=>line.status==='blocked')));
  const before = await trace.evt('Inventory');
  assert.equal(before.gold,def.gold);
  await page.waitForFunction(([x,y])=>[...window.sa.field.actors.values()].some(a=>a.kind==='npc'&&a.x===x&&a.y===y),guard.npc,{timeout:8000});
  const guardId=await page.evaluate(([x,y])=>[...window.sa.field.actors.values()].find(a=>a.kind==='npc'&&a.x===x&&a.y===y).id,guard.npc);
  if (guard.denied) {
    await assert.rejects(executeCompiledArchive(page, scanned.candidate), /未收到匹配的 NPC 对话/);
    await trace.evt('NpcWindow', m => m.id === guardId && m.buttons === 1 && /太危险/.test(m.text));
    assert.equal(trace.sent.filter(m => m.t === 'Talk').length, 1);
    assert.equal(trace.sent.filter(m => m.t === 'NpcWindowReply').length, 0);
    assert.deepEqual(trace.received.filter(m => m.t === 'EnterFloor').map(m => m.floor), [def.floor]);
    return {source:guard.source,npc:guard.npc,goldBefore:def.gold,goldAfter:def.gold,confirmations:0,denied:true};
  }
  let running;
  if (guard.poor) {
    running=page.evaluate(async program=>{
      const entry=document.querySelector('script[type="module"][src*="dist/main.js"]').src;
      const {openQuestPort}=await import(entry), {runQuestSteps}=await import(new URL('./quest-runner.js',entry));
      const controller=new AbortController(); window.__guardFixtureAbort=controller;
      try { await runQuestSteps(program.steps,openQuestPort(false),controller.signal,undefined,program.lines); return {ok:true}; }
      catch(error) { return {ok:false,message:String(error)}; }
      finally { delete window.__guardFixtureAbort; }
    },scanned.candidate);
  } else {
    running=executeCompiledArchive(page,scanned.candidate);
  }
  const offered=await trace.evt('NpcWindow',m=>m.buttons===12 && (fee === 0 || /300/.test(m.text)),15000);
  assert.equal(offered.id,guardId);
  const reply=await waitFor(()=>trace.sent.find(m=>m.t==='NpcWindowReply'&&m.id===offered.id),'native guard confirmation',15000);
  assert.equal(reply.button,4);
  if (guard.poor) {
    const denied=await trace.evt('NpcWindow',m=>m.id===offered.id && /钱不够/.test(m.text),15000);
    assert.equal(denied.buttons,1);
    assert.ok(!trace.received.some(m=>m.t==='EnterFloor'&&m.floor!==40));
    assert.equal(trace.received.findLast(m=>m.t==='Inventory').gold,299);
    await page.evaluate(()=>window.__guardFixtureAbort.abort(new Error('test stopped after insufficient funds')));
    const result=await running;
    assert.equal(result.ok,false);
    assert.match(result.message,/test stopped after insufficient funds/);
  } else {
    const visited=await running;
    assert.ok(visited.length>0);
    const arrival=await trace.evt('EnterFloor',m=>m.floor===guard.destination.floor,15000);
    assert.deepEqual(coordinates(arrival),guard.destination);
    await trace.evt('Inventory',m=>m.gold===def.gold-fee,15000);
  }
  await delay(150);
  assert.equal(trace.sent.filter(m=>m.t==='Talk').length,1);
  assert.equal(trace.sent.filter(m=>m.t==='NpcWindowReply').length,1);
  assert.ok(!trace.sent.some(m=>m.t==='GmCommand'));
  assert.ok(!trace.received.some(m=>m.t==='PosCorrect'||m.t==='GmMenu'));
  return {source:guard.source, npc:guard.npc, goldBefore:def.gold, goldAfter:guard.poor ? def.gold : def.gold-fee,
    confirmations:1, ...(guard.poor ? {denied:true} : {destination:guard.destination})};
}

async function checkBattleGuard(page, trace, def, opts) {
  const {npc,end,enemies}=def.battleGuard;
  await page.waitForFunction(([x,y])=>[...window.sa.field.actors.values()].some(a=>a.kind==='npc'&&a.x===x&&a.y===y),npc,{timeout:10000});
  const guardId=await page.evaluate(([x,y])=>[...window.sa.field.actors.values()].find(a=>a.kind==='npc'&&a.x===x&&a.y===y).id,npc);
  if (def.kind==='stw-guard-deny') {
    const source=`dir(${npc[0]},${npc[1]})\nwaitdlg("如果能赢过我的话就让你通过。要决胜负吗？",5000)\nbutton("NO")\nend`;
    assert.deepEqual(await executeFixtureScript(page,source),[1,2,3,4]);
    await waitFor(()=>trace.sent.some(m=>m.t==='NpcWindowReply'&&m.id===guardId),'guard refusal');
    const replies=trace.sent.filter(m=>m.t==='NpcWindowReply');
    assert.equal(replies.length,1); assert.equal(replies[0].button,8);
    await delay(500);
    assert.ok(!trace.received.some(m=>m.t==='BattleStart'||m.t==='ObjDisappear'&&m.ids?.includes(guardId)));
    assert.ok(!trace.sent.some(m=>m.t==='BattleCommand'||m.t==='Move'||m.t==='GmCommand'));
    assert.ok(await page.evaluate(id=>window.sa.field.actors.has(id),guardId));
    return {guardId,npc,declined:true,dialogReplies:1};
  }
  let archive;
  if(def.archiveNearGuard) {
    const {name,sha256,from,to,talk}=def.archiveNearGuard;
    const file=opts.archive?.files.find(entry=>entry.group==='stw'&&entry.path.endsWith('/'+name)&&entry.sha256===sha256);
    assert.ok(file,'Provide the matching original batch report with --stw-report');
    const lines=file.lines.filter(line=>line.line>=from&&line.line<=to);
    assert.equal(lines.length,to-from+1);
    assert.ok(lines.some(line=>line.source===talk));
    const {scanStwScript}=require('./stw-script.ts');
    const compiled=scanStwScript([`地图 ${def.floor}`,...lines.map(line=>line.source),'结束'].join('\n'));
    assert.ok(compiled.candidate,JSON.stringify(compiled.lines.filter(line=>line.status==='blocked')));
    assert.deepEqual(await executeCompiledArchive(page,compiled.candidate),compiled.candidate.lines);
    archive={path:file.path,sha256,sourceLines:[from,to]};
  } else if(def.archiveGluedGuard) {
    const sha256='3b854ea9810818124326ee7d7bca3e9e8d7d59a669171c50c7eef481c1a2a4a0';
    const file=opts.archive?.files.find(entry=>entry.group==='stw'&&entry.sha256===sha256);
    assert.ok(file?.candidate,'Provide the new STW scan with --stw-report');
    const selected=file.candidate.lines.flatMap((line,index)=>line>=64&&line<=68?[index]:[]);
    const program={steps:[...selected.map(index=>file.candidate.steps[index]),{kind:'end'}],lines:[...selected.map(index=>file.candidate.lines[index]),69]};
    assert.deepEqual(program.lines,[64,65,66,67,67,68,69]);
    assert.deepEqual(program.steps.filter((_,index)=>program.lines[index]===67).map(step=>step.kind),['delay','walk']);
    assert.deepEqual(await executeCompiledArchive(page,program),program.lines);
    archive={path:file.path,sha256,visited:program.lines};
  } else {
    const source=`stwguard(${def.floor},${def.x},${def.y})\nwalkpos ${npc[0]},${npc[1]}\nwalkpos ${end[0]},${end[1]}\nend`;
    assert.deepEqual(await executeFixtureScript(page,source),[1,2,3,4]);
  }
  const battle=await trace.evt('BattleStart',m=>m.event && !m.watch,30000);
  for (const [name,sprite] of enemies) assert.ok(battle.fighters.some(f=>f.slot>=10&&f.name===name&&f.sprite===sprite),`Missing enemy ${name} (${sprite})`);
  const ended=await trace.evt('BattleEnd',m=>m.result==='win',30000);
  assert.equal(ended.result,'win');
  await trace.evt('ObjDisappear',m=>m.ids?.includes(guardId),10000);
  assert.ok(!await page.evaluate(id=>window.sa.field.actors.has(id),guardId));
  const attacks=trace.sent.filter(m=>m.t==='BattleCommand'&&m.kind==='attack');
  assert.ok(attacks.length>0,'The guard battle received no ordinary player attacks');
  assert.equal(trace.sent.filter(m=>m.t==='NpcWindowReply'&&m.id===guardId&&m.button===4).length,1);
  const moves=trace.sent.filter(m=>m.t==='Move');
  assert.ok(moves.some(m=>m.x===def.x&&m.y===def.y),'No ordinary step from guard approach');
  if(def.archiveNearGuard||def.archiveGluedGuard) assert.ok(moves.length>=2,'No ordinary walking after the guard battle');
  else assert.ok(moves.some(m=>m.x===npc[0]&&m.y===npc[1]),'No ordinary step across guard tile');
  assert.ok(!trace.sent.some(m=>m.t==='GmCommand'));
  assert.ok(!trace.received.some(m=>m.t==='PosCorrect'||m.t==='GmMenu'));
  const position=await page.evaluate(()=>({floor:window.sa.field.floor,x:window.sa.field.self.x,y:window.sa.field.self.y}));
  assert.deepEqual(position,{floor:def.floor,x:end[0],y:end[1]});
  return {guardId,npc,enemies,attacks:attacks.length,battle:'win',guardDisappeared:true,moves:moves.length,destination:position,...(archive?{archive}:{})};
}

async function checkFixedWarp(page, trace, def) {
  const chain=def.floor===300;
  const npc=chain ? [103,228] : [39,4];
  await page.waitForFunction(([x,y])=>[...window.sa.field.actors.values()].some(a=>a.kind==='npc'&&a.x===x&&a.y===y),npc,{timeout:10000});
  const guardId=await page.evaluate(([x,y])=>[...window.sa.field.actors.values()].find(a=>a.kind==='npc'&&a.x===x&&a.y===y).id,npc);
  const start=`stwwarp(${def.floor},${def.x},${def.y})`;
  if (def.denied) {
    await assert.rejects(executeFixtureScript(page,`${start}\nend`),/守卫未允许通行/);
    const denial=await trace.evt('NpcWindow',m=>m.id===guardId && m.seq===271 && m.buttons===1,10000);
    assert.ok(denial);
    assert.ok(!trace.sent.some(m=>m.t==='NpcWindowReply'&&m.id===guardId&&m.button===4));
    assert.equal(trace.received.filter(m=>m.t==='EnterFloor').length,1);
    return {denied:true,npc,guardId};
  }
  const script=chain ? `${start}\nwalkpos 108,226\nstwwarp(300,108,226)\nend` : `${start}\nend`;
  assert.deepEqual(await executeFixtureScript(page,script),chain ? [1,2,3,4] : [1,2]);
  const expected=chain ? [{floor:300,x:105,y:228},{floor:32001,x:29,y:3}] : [{floor:31904,x:7,y:3}];
  const arrivals=trace.received.filter(m=>m.t==='EnterFloor').slice(1).map(coordinates);
  assert.deepEqual(arrivals,expected);
  const replies=trace.sent.filter(m=>m.t==='NpcWindowReply'&&m.button===4);
  assert.equal(replies.length,expected.length);
  assert.equal(replies[0].id,guardId);
  if(chain) {
    assert.notEqual(replies[1].id,guardId);
    assert.ok(trace.sent.some(m=>m.t==='Move'&&m.x===105&&m.y===228),'No ordinary walking after same-floor teleport');
  }
  assert.ok(!trace.sent.some(m=>m.t==='GmCommand'));
  assert.ok(!trace.received.some(m=>m.t==='PosCorrect'||m.t==='GmMenu'));
  const destination=expected.at(-1);
  assert.deepEqual(await page.evaluate(()=>({floor:window.sa.field.floor,x:window.sa.field.self.x,y:window.sa.field.self.y})),destination);
  return {npc,guardId,arrivals,confirmations:replies.length,destination};
}

async function checkStwLegacyGate(page, trace, def, opts) {
  const cases={
    north:{suffix:'/抓利则诺顿（加加）.sec',sha:'e281e0bd66f31ef9ce164d8c0869f610d11e8c432a1c230368cbdacc89febe85',first:99,last:108,npc:[359,671],prompt:'你进入这个洞窟',end:{floor:21001,x:7,y:8}},
    west:{suffix:'/鳞9（加加）.sec',sha:'e08d4508f140c517db2455a7607bfde6a41fa94a95826126f5e3cb635807059d',first:67,last:75,npc:[359,671],prompt:'你进入这个洞窟',end:{floor:21001,x:7,y:8}},
    ruri:{suffix:'/抓利则诺顿（加加）.sec',sha:'e281e0bd66f31ef9ce164d8c0869f610d11e8c432a1c230368cbdacc89febe85',first:182,last:191,npc:[34,10],prompt:'你似乎拥有能够继续往前',end:{floor:21004,x:29,y:9}},
    latra:{suffix:'/抓加斯（加加）.sec',sha:'b43fd7275b9015bc2cf2d25661a5c8467763868fcf666f70ff2c60ef0ad149a3',first:152,last:158,npc:[200,39],prompt:'你想要继续前进吗？',end:{floor:20301,x:205,y:41}},
    windSheep:{suffix:'/【寄前准备】捉土羊(风城).sec',sha:'52b6f439e1f35da0885487dddfc4d37a55d9526bc0f338a80ed2448406495646',first:94,last:102,npc:[310,93],prompt:'不过以你的能力',end:{floor:7402,x:22,y:92}},
    sbc:{suffix:'/鱼村→SBC本部（MX免费版）●.sec',sha:'1c472571f85bafb72e34e645eaa3223cb0ac606cbc73e0dac3965b7fae10f504',
      first:376,last:384,npc:[10,23],prompt:'欢迎来到萨伊那斯饲育员委员会。',end:{floor:10919,x:15,y:10},say:'我要进去教训一下他'},
  };
  const expected=cases[def.gate], file=opts.archive?.files.find(f=>f.group==='stw'&&f.path.endsWith(expected.suffix)&&f.sha256===expected.sha);
  assert.ok(file,'Provide the matching original batch report with --stw-report');
  const rows=file.lines.filter(line=>line.line>=expected.first&&line.line<=expected.last);
  assert.equal(rows.length,expected.last-expected.first+1);
  const {scanStwScript}=require('./stw-script.ts');
  const scanned=scanStwScript([`地图 ${def.floor}`,...rows.map(row=>row.source),'结束'].join('\n'));
  assert.ok(scanned.candidate,JSON.stringify(scanned.lines.filter(line=>line.status==='blocked')));
  await page.waitForFunction(([x,y])=>[...window.sa.field.actors.values()].some(a=>a.kind==='npc'&&a.x===x&&a.y===y),expected.npc);
  const guardId=await page.evaluate(([x,y])=>[...window.sa.field.actors.values()].find(a=>a.kind==='npc'&&a.x===x&&a.y===y).id,expected.npc);
  if(def.denied) {
    await assert.rejects(executeCompiledArchive(page,scanned.candidate),/守卫未允许通行/);
    assert.ok(!trace.sent.some(m=>m.t==='NpcWindowReply'&&m.id===guardId));
    return {source:file.path,denied:true,npc:expected.npc,confirmations:0};
  }
  await executeCompiledArchive(page,scanned.candidate);
  const window=await trace.evt('NpcWindow',m=>m.id===guardId&&m.text.includes(expected.prompt));
  assert.equal(window.buttons,12);
  if (expected.say) await trace.evt('ChatMsg',m=>m.text===expected.say);
  assert.deepEqual(trace.sent.filter(m=>m.t==='NpcWindowReply'&&m.id===guardId).map(m=>m.button),[4]);
  const destination=await page.evaluate(()=>({floor:window.sa.field.floor,x:window.sa.field.self.x,y:window.sa.field.self.y}));
  assert.deepEqual(destination,expected.end);
  assert.ok(trace.sent.some(m=>m.t==='Move'));
  assert.ok(!trace.sent.some(m=>m.t==='GmCommand'));
  assert.ok(!trace.received.some(m=>m.t==='PosCorrect'||m.t==='GmMenu'));
  return {source:file.path,sourceLines:[expected.first,expected.last],npc:expected.npc,guardId,destination,confirmations:1};
}

async function checkStwConditionalWarp(page, trace, def, report) {
  const gates = {
    ita: {sha256:'3f878c6628ac67a7935366d96b3ad5171da85502ea83d82ddee9a893b13fdfc0',from:278,map:281,to:283,
      landing:{floor:60343,x:0,y:18},end:{floor:60343,x:3,y:18}},
    director: {sha256:'5dfd2155d8356469bdbbda2fecdbf8b34fe9c03601467feae0e895cced4b803d',from:177,map:180,to:182,
      landing:{floor:7024,x:18,y:19},end:{floor:7024,x:18,y:11},alternate:{floor:7015,x:18,y:19}},
  };
  const gate = gates[def.gate];
  const file = report?.files.find(file => file.group==='stw' && file.sha256===gate.sha256);
  assert.ok(file?.candidate,'Provide the compiled STW archive with --stw-report');
  const {steps,lines} = file.candidate;
  const first = lines.indexOf(gate.from), last = lines.lastIndexOf(gate.to);
  assert.ok(first>=0 && last>first);
  const warp = steps[lines.indexOf(gate.map)];
  assert.equal(warp.kind,'stwWarpBranch');
  assert.equal(warp.target,first);
  assert.deepEqual({floor:warp.destination,x:warp.landingX,y:warp.landingY},gate.landing);
  const program = {
    steps:[{kind:'stwMapWait',milliseconds:3000},...steps.slice(first,last+1).map(step=>
      step === warp ? {...step,target:1} : step),{kind:'end'}],
    lines:[gate.from,...lines.slice(first,last+1),gate.to+1],
  };
  const landing = def.alternate ? gate.alternate : gate.landing;
  const end = def.alternate ? landing : gate.end;
  if (def.alternate) {
    await assert.rejects(executeCompiledArchive(page,program),error => {
      assert.ok(error.message.includes(`第 ${gate.map} 行`));
      assert.ok(error.message.includes(`实际到达地图 ${landing.floor}（${landing.x},${landing.y}）`));
      assert.ok(error.message.includes(`原脚本需要到达地图 ${gate.landing.floor}（${gate.landing.x},${gate.landing.y}）`));
      return true;
    });
  } else {
    assert.deepEqual(await executeCompiledArchive(page,program),program.lines);
  }
  assert.deepEqual(coordinates(await trace.evt('EnterFloor',message=>message.floor===landing.floor)),landing);
  assert.deepEqual(await page.evaluate(()=>({floor:window.sa.field.floor,x:window.sa.field.self.x,y:window.sa.field.self.y})),end);
  assert.deepEqual(trace.received.filter(message=>message.t==='EnterFloor').map(message=>message.floor),[def.floor,landing.floor]);
  const arrival = trace.timeline.findIndex(frame=>frame.direction==='received' && frame.message.t==='EnterFloor' && frame.message.floor===landing.floor);
  const moved = frame=>frame.direction==='sent' && frame.message.t==='Move';
  assert.ok(arrival>0 && trace.timeline.slice(0,arrival).some(moved));
  assert.equal(trace.timeline.slice(arrival+1).some(moved),!def.alternate);
  assert.ok(!trace.sent.some(message=>message.t==='GmCommand'||message.t==='Talk'||message.t==='ItemUse'));
  return {source:file.path,sourceLines:[gate.from,gate.to],landing,destination:end,alternate:!!def.alternate};
}

async function checkItemBranch(page, text, expected) {
  const visited = await executeFixtureScript(page, `ifitem ?,=,${text},+2\nend\nend`);
  assert.deepEqual(visited, expected ? [1,3] : [1,2], text);
}

async function checkShopSay(page, trace) {
  const visitedLines = await executeFixtureScript(page,
    'waitmap 5001,2\nsay buy\nwaitdlg 巫女,1,5,missing_shop\nend\nlabel missing_shop\nend');
  assert.deepEqual(visitedLines, [1,2,3,4], 'The runner must match the new shop window without taking the timeout branch');
  const purchaseList = await trace.evt('ShopWindow', m => m.mode === 'buy');
  assert.equal(purchaseList.title, '巫女');
  assert.ok(purchaseList.items.some(item => /^精[灵靈]的羽毛$/.test(item.name) && item.price === 2000));
  await page.waitForFunction(() => window.sa?.shop.open && window.sa.shop.win?.mode === 'buy');
  assert.equal(trace.sent.filter(m => m.t === 'Chat' && m.channel === 'near' && m.text === 'buy').length, 1);
  assert.ok(!trace.sent.some(m => m.t === 'Talk' || m.t === 'NpcWindowReply'));
  return {shop:purchaseList.title, mode:purchaseList.mode, matched:true};
}

async function checkStwBuy(page,trace,def,opts) {
  const itemId = def.item ?? 13065;
  const before=await trace.evt('Inventory');
  assert.equal(before.gold,def.gold);
  assert.ok(!before.items?.some(item=>item.id===itemId));
  const script='stwbuy(5001,25,13,1,1)\nend';
  if(def.poor) {
    await assert.rejects(executeFixtureScript(page,script),/金钱或背包空间不足/);
    assert.ok(!trace.sent.some(m=>m.t==='NpcWindowReply'));
    assert.equal(trace.received.findLast(m=>m.t==='Inventory').gold,def.gold);
    return {denied:true,goldBefore:def.gold,goldAfter:def.gold,purchases:0};
  }
  let archive;
  if (def.archivePurchase) {
    const {sha,first,last,end:destination}=def.archivePurchase;
    const original=opts.archive?.files.find(file=>file.group==='stw' && file.sha256===sha);
    assert.ok(original?.candidate,'Provide the matching compiled STW archive with --stw-report');
    const indices=original.candidate.lines.flatMap((line,index)=>line>=first&&line<=last?[index]:[]);
    const fragment={steps:indices.map(index=>original.candidate.steps[index]),lines:indices.map(index=>original.candidate.lines[index])};
    assert.ok(fragment.steps.some(step=>step.kind==='stwBuy'));
    assert.deepEqual(await executeCompiledArchive(page,fragment),fragment.lines);
    assert.deepEqual(await page.evaluate(()=>({floor:window.sa.field.floor,x:window.sa.field.self.x,y:window.sa.field.self.y})),destination);
    assert.ok(trace.sent.some(m=>m.t==='Move'));
    archive={path:original.path,sha256:original.sha256,physicalSourceLines:fragment.lines,destination};
  } else if (def.archiveFeather === 'named') {
    const original=opts.archive?.files.find(f=>f.group==='stw' && f.path.endsWith('/65级（福村--门的洞窟）.sec') &&
      f.sha256==='78d8a53e0652bdedd45270da5e0566a67a768a67a68f118c980848d167ddd0cc');
    assert.ok(original,'Provide the matching original batch report with --stw-report');
    const source=original.lines.slice(9,21).map(line=>line.source);
    assert.equal(source[7],'购买道具 精灵的羽毛');
    const {scanStwScript}=require('./stw-script.ts');
    const scanned=scanStwScript([...source,'结束'].join('\n'));
    assert.ok(scanned.candidate,JSON.stringify(scanned.lines.filter(line=>line.status==='blocked')));
    await executeCompiledArchive(page,scanned.candidate);
    assert.deepEqual(await page.evaluate(()=>({floor:window.sa.field.floor,x:window.sa.field.self.x,y:window.sa.field.self.y})),{floor:5001,x:25,y:15});
    archive={path:original.path,sha256:original.sha256,physicalSourceLines:original.lines.slice(9,21).map(line=>line.line),destination:{floor:5001,x:25,y:15}};
  } else if (def.archiveFeather) {
    const expected = def.archiveFeather === 'click'
      ? {suffix:'/〖观光〗§福村→没落的矿坑§.sec',sha:'c4432ba7b7b1844e6c7f81bf98d91ae63a12eafc95de968ef951dbea62fef32e',length:6}
      : {suffix:'/就职地点-暗灵法师(福村记录点).sec',sha:'0ac2da4d52ab92318a55ad6701ff46dbaaa8099e41c6c97df515a4d01efb660f',length:2};
    const original=opts.archive?.files.find(f=>f.group==='stw'&&f.path.endsWith(expected.suffix)&&f.sha256===expected.sha);
    assert.ok(original, 'Provide the matching original batch report with --stw-report');
    const index=original.lines.findIndex(l=>l.source==='对话 小姐我想买精灵的羽毛 9');
    assert.ok(index>=2);
    const source=original.lines.slice(index-2,index+expected.length+2).map(l=>l.source);
    assert.equal(source[0],'坐标 25 13');
    assert.equal(source.at(-1),'坐标 25 15');
    const {scanStwScript}=require('./stw-script.ts');
    const scanned=scanStwScript(['地图 5001',...source,'结束'].join('\n'));
    assert.ok(scanned.candidate,JSON.stringify(scanned.lines.filter(l=>l.status==='blocked')));
    const visited=await executeCompiledArchive(page,scanned.candidate);
    assert.deepEqual(visited,scanned.candidate.lines);
    assert.deepEqual(await page.evaluate(()=>({floor:window.sa.field.floor,x:window.sa.field.self.x,y:window.sa.field.self.y})),{floor:5001,x:25,y:15});
    assert.ok(trace.sent.some(m=>m.t==='Move'));
    archive={path:original.path,sha256:original.sha256,physicalSourceLines:original.lines.slice(index-2,index+expected.length+2).map(l=>l.line),destination:{floor:5001,x:25,y:15}};
  } else {
    assert.deepEqual(await executeFixtureScript(page,script),[1,2]);
  }
  const list=await trace.evt('ShopWindow',m=>m.mode==='buy'&&m.title==='巫女');
  const after=await trace.evt('Inventory',m=>m.items?.some(item=>item.id===itemId));
  assert.equal(after.gold,def.gold-2000);
  assert.deepEqual(after.items.filter(item=>item.id===itemId).map(item=>item.pile),[1]);
  assert.deepEqual(trace.sent.filter(m=>m.t==='NpcWindowReply'&&m.button===0).map(({id,seq,button,data})=>({id,seq,button,data})),
    [{id:list.id,seq:list.seq,button:0,data:'1|1'}]);
  return {shop:list.title,item:itemId,goldBefore:def.gold,goldAfter:after.gold,purchases:1,...(archive?{archive}:{})};
}

async function checkStwCount(page,trace,def) {
  const {pile,slots,ambiguous}=def.countFixture, before=await trace.evt('Inventory');
  const items=(before.items??[]).filter(item=>item.slot>=9&&item.slot<=23);
  if(pile) assert.deepEqual(items.map(item=>[item.slot,item.id,item.pile]),[[17,1721,pile]]);
  else {
    assert.equal(items.length,slots);
    assert.deepEqual(items.map(item=>item.slot),Array.from({length:slots},(_,i)=>9+i));
    assert.deepEqual(items.map(item=>item.pile),Array.from({length:slots},(_,i)=>ambiguous&&i===0?2:1));
  }
  const source=[pile?'道具数 9,>=,4':'道具数 1-15,==,15','正确跳转 满足','结束','标记 满足','结束'].join('\n');
  const {scanStwScript}=require('./stw-script.ts'), scan=scanStwScript(source);
  assert.ok(scan.candidate,'Original STW condition could not be compiled');
  if(ambiguous) await assert.rejects(executeCompiledArchive(page,scan.candidate),/范围内有堆叠道具/);
  else assert.deepEqual(await executeCompiledArchive(page,scan.candidate),pile ? pile>=4?[2,4,5]:[2,3] : slots===15?[2,4,5]:[2,3]);
  assert.ok(!trace.sent.some(m=>['ItemUse','ItemMove','GmCommand'].includes(m.t)));
  return {original:source.split('\n')[0],items:items.map(item=>[item.slot,item.id,item.pile]),
    ...(pile ? {fixture:'seeded pile; not evidence of naturally obtainable stack'} : {}),
    ...(ambiguous ? {rejectedAmbiguous:true} : {conditionMet:pile ? pile>=4 : slots===15})};
}

async function checkShopBuy(page, trace, gold, stoneBranch) {
  const before = await trace.evt('Inventory');
  assert.equal(before.gold,gold);
  assert.ok(!before.items?.some(item => item.id === 13065));
  await checkItemBranch(page, '飞行至福尔德村', false);
  const {scanStwScript} = require('./stw-script.ts');
  const stwBagCheck = scanStwScript([
    '设定等待 地图,100', '地图 5001', '道具有 *,飞行至福尔德村', '正确跳转 找到',
    '清屏', '结束', '标记 找到', '清屏', '结束',
  ].join('\n')).candidate;
  assert.ok(stwBagCheck);
  assert.deepEqual(await executeCompiledArchive(page,stwBagCheck),[1,2,4,5,6]);
  const stoneCheck = 'ifstone >=,100000,+4\nend\nend\nend\nend';
  let stwStoneCheck;
  if (stoneBranch) {
    stwStoneCheck = scanStwScript('人物状态 石币,>=,100000\n正确跳转 余额够\n结束\n标记 余额够\n结束').candidate;
    assert.ok(stwStoneCheck);
    assert.deepEqual(await executeFixtureScript(page,stoneCheck),[1,5]);
    assert.deepEqual(await executeCompiledArchive(page,stwStoneCheck),[2,4,5]);
  }
  const visited = await executeFixtureScript(page, [
    'waitmap 5001,2', 'say buy', 'waitdlg 巫女,1,5,missing_shop', 'buy 1,1', 'walkpos 22,15', 'end', 'label missing_shop', 'end',
  ].join('\n'));
  assert.deepEqual(visited,[1,2,3,4,5,6]);
  const list = await trace.evt('ShopWindow', m => m.mode === 'buy' && m.title === '巫女');
  const after = await trace.evt('Inventory', m => m.items?.some(item => item.id === 13065));
  assert.equal(after.gold,gold - 2000);
  assert.equal(after.items.filter(item => item.id === 13065).reduce((count,item) => count + Math.max(1,item.pile ?? 1),0),1);
  assert.deepEqual(trace.sent.filter(m => m.t === 'NpcWindowReply' && m.button===0).map(({id,seq,button,data}) => ({id,seq,button,data})),
    [{id:list.id,seq:list.seq,button:0,data:'1|1'}]);
  await page.waitForFunction(() => !window.sa.shop.open && window.sa.field.self.x === 22 && window.sa.field.self.y === 15);
  await checkItemBranch(page, '飛行至福爾德村', true);
  assert.deepEqual(await executeCompiledArchive(page,stwBagCheck),[1,2,4,7,8,9]);
  if (stoneBranch) {
    assert.deepEqual(await executeFixtureScript(page,stoneCheck),[1,2]);
    assert.deepEqual(await executeCompiledArchive(page,stwStoneCheck),[2,3]);
  }
  return {shop:list.title, item:13065, goldBefore:before.gold, goldAfter:after.gold, continuedTo:{x:22,y:15},
    verifiedDescriptionBranch:true,...(stoneBranch ? {verifiedStoneBranch:true} : {})};
}

async function checkWarpItem(page, trace, stwItemSyntax) {
  const feather = (await trace.evt('Inventory', m => m.items?.some(item => item.id === 13065)))
    .items.find(item => item.id === 13065);
  const before = trace.received.length;
  let lines;
  if (stwItemSyntax) {
    const {scanStwScript} = require('./stw-script.ts');
    const {candidate} = scanStwScript('使用道具 可单人瞬间飞行至福尔德村,0,1\n地图 5000\n结束');
    assert.ok(candidate, 'The STW converter did not recognize the supported feather');
    lines = await executeCompiledArchive(page, candidate);
  } else {
    lines = await executeFixtureScript(page, 'useitem ?福爾德村\nwaitmap 5000,4\nend');
  }
  assert.deepEqual(lines,[1,2,3]);
  const arrival = trace.received.slice(before).find(m => m.t === 'EnterFloor');
  assert.ok(arrival);
  assert.deepEqual({floor:arrival.floor,x:arrival.x,y:arrival.y},{floor:5000,x:45,y:53});
  assert.ok(trace.received.slice(before).some(m => m.t === 'Inventory' && !m.items?.some(item => item.id === 13065)));
  await assert.rejects(executeFixtureScript(page, 'useitem ?福爾德村\nend'), /背包|道具|羽毛/);
  const requests = trace.sent.filter(m => m.t === 'ItemUse').map(({slot,target}) => ({slot,target:target ?? 0}));
  assert.deepEqual(requests,[{slot:feather.slot,target:0}]);
  return {slot:feather.slot,floor:arrival.floor,x:arrival.x,y:arrival.y,consumed:true};
}

async function checkNpcAssa(page, trace) {
  await page.waitForFunction(() => [...window.sa.field.actors.values()]
    .some(actor => actor.kind === 'npc' && actor.x === 57 && actor.y === 124));
  const lines = await executeFixtureScript(page, [
    'waitmap 1000,2', 'dir(57,124)', 'waitdlg ?,0,4', 'button 确定', 'waitdlg("这朵花")', 'button("OK")', 'end',
  ].join('\n'));
  assert.deepEqual(lines,[1,2,3,4,5,6,7]);
  await trace.evt('Inventory', m => m.items?.some(item => item.id === 2415));
  await page.evaluate(() => window.sa.app.net.send({t:'QuestReq'}));
  await trace.evt('QuestLog', m => m.quests?.some(q => q.id === 2 && q.state === '进行中'));
  const replies = trace.sent.filter(m => m.t === 'NpcWindowReply');
  assert.deepEqual(replies.map(m => m.button), [4,1]);
  const talk = trace.sent.find(m => m.t === 'Talk');
  assert.ok(talk && replies.every(reply => reply.id === talk.id));
  return {quest:2, receivedItem:2415, replies:replies.map(reply => reply.button)};
}

async function checkNpcLinesAssa(page, trace) {
  await page.waitForFunction(() => [...window.sa.field.actors.values()]
    .some(actor => actor.kind === 'npc' && actor.x === 85 && actor.y === 93));
  const exchanges = ['waitmap 3000,2', 'dir(85,93)', 'waitdlg 就是在这个加鲁卡全岛上,2,5', 'button 确定', 'waitdlg 巡回活动。,3,5', 'button OK', 'end'];
  assert.deepEqual(await executeFixtureScript(page, exchanges.join('\n')), exchanges.map((_,i) => i + 1));
  await trace.evt('Inventory', m => m.items?.some(item => item.id === 2552));
  await waitFor(() => trace.sent.filter(m => m.t === 'NpcWindowReply').length === 2, 'JOT final native reply');
  const windows = trace.received.filter(m => m.t === 'NpcWindow');
  const replies = trace.sent.filter(m => m.t === 'NpcWindowReply').slice(-2);
  assert.deepEqual(replies.map(reply => [reply.id,reply.seq,reply.button]), windows.slice(-2).map((win,i) => [win.id,win.seq,i === 0 ? 4 : 1]));
  return {receivedItem:2552, replyButtons:replies.map(reply => reply.button), windowLines:windows.slice(-2).map(win => win.text.split('\n').slice(0,5))};
}

async function checkNpcPagesAssa(page, trace, archiveEmpty) {
  const pages = [
    '你是完全没有迷路直接走到这里的吗？', '我们是专门研究生长在那里的迷幻花。', '在很久很久以前，在卡坦周围的砂漠中发生',
    '有的人会将砂漠中的砂子，误以为是绿洲中的', '整个调查的过程是非常的困难。没错就像你所',
    '然后有一次，前去调查的人之中，有一个人', '被带回村里的那朵花，因为不论是药师或者是',
    '可是因为危险性实在太高了，即使是要调查', '因此，负责研究那朵花的人就借用精灵的力', '就是因为这个原因，今天这个研究还是一直',
  ];
  await page.waitForFunction(() => [...window.sa.field.actors.values()]
    .some(actor => actor.kind === 'npc' && actor.x === 34 && actor.y === 24));
  const script = ['waitmap 10408,2', 'dir(34,24)', ...pages.flatMap((line, index) => [
    archiveEmpty && (index === 1 || index === 2) ? archiveEmpty : `waitdlg ${line},1,5`,
    `button ${index === 0 ? '确定' : index === pages.length - 1 ? 'OK' : '下一页'}`,
  ]), 'end'];
  assert.deepEqual(await executeFixtureScript(page, script.join('\n')), script.map((_, i) => i + 1));
  await waitFor(() => trace.sent.filter(m => m.t === 'NpcWindowReply').length >= pages.length, 'last dialog reply');
  const talk = trace.sent.find(m => m.t === 'Talk');
  const windows = trace.received.filter(m => m.t === 'NpcWindow' && m.id === talk.id);
  const sends = trace.sent.filter(m => m.t === 'NpcWindowReply');
  assert.equal(windows.length, pages.length);
  assert.equal(new Set(windows.map(m => m.seq)).size, pages.length);
  assert.deepEqual(sends.map(m => [m.id,m.seq,m.button]), windows.map((m,i) => [m.id,m.seq,i === 0 ? 4 : i === pages.length - 1 ? 1 : 32]));
  await assert.rejects(executeFixtureScript(page, `dir(34,24)\nwaitdlg ${pages[0]},1,5\nbutton 上一页`), /按钮|不可用/);
  assert.equal(trace.sent.filter(m => m.t === 'NpcWindowReply').length, pages.length);
  return {pages:windows.length, replies:sends.map(reply => reply.button), ...(archiveEmpty ? {emptyWaitPages:[2,3]} : {}), rejectedUnavailablePrevious:true};
}

async function checkNpcBoardAssa(page, trace) {
  await page.waitForFunction(() => [...window.sa.field.actors.values()]
    .some(actor => actor.kind === 'npc' && actor.x === 94 && actor.y === 93));
  const script = ['dir(94,93)', 'waitdlg 传言板,1,5', 'delay 600', 'button 上一页',
    'waitdlg 传言板,1,5', 'button CANCEL', 'end'];
  assert.deepEqual(await executeFixtureScript(page, script.join('\n')), script.map((_,i) => i+1));
  await waitFor(() => trace.sent.filter(m => m.t === 'NpcWindowReply').length >= 2, 'board cancel reply');
  const talk = trace.sent.find(m => m.t === 'Talk');
  const windows = trace.received.filter(m => m.t === 'NpcWindow' && m.id === talk.id);
  assert.equal(windows.length,2);
  assert.equal(windows[0].seq,windows[1].seq);
  assert.equal(windows[0].text,windows[1].text);
  assert.ok(windows[0].buttons & 16);
  assert.ok(windows[1].buttons & 2 && windows[1].buttons & 32);
  const sends = trace.sent.filter(m => m.t === 'NpcWindowReply');
  assert.deepEqual(sends.map(m => [m.id,m.seq,m.button,m.data ?? '']), [[talk.id,windows[0].seq,16,''],[talk.id,windows[1].seq,2,'']]);
  return {pages:windows.length, replies:[16,2], sameSequence:true};
}

async function checkNpcYamAssa(page, trace) {
  await page.waitForFunction(() => [...window.sa.field.actors.values()]
    .some(actor => actor.kind === 'npc' && actor.x === 69 && actor.y === 89));
  const script = [
    'waitmap 1400,2', 'dir(69,89)', 'waitdlg 你能不能听听我的请求呢？,1,5', 'button 确定',
    'waitdlg 这把我所做的一松手就消失，不可思议的斧头,1,5', 'button OK', 'end',
  ];
  assert.deepEqual(await executeFixtureScript(page, script.join('\n')), script.map((_,i) => i+1));
  await trace.evt('Inventory', m => m.items?.some(item => item.id === 2416));
  await page.evaluate(() => window.sa.app.net.send({t:'QuestReq'}));
  await trace.evt('QuestLog', m => m.quests?.some(q => q.id === 3 && q.state === '进行中'));
  const talk = trace.sent.find(m => m.t === 'Talk');
  const windows = trace.received.filter(m => m.t === 'NpcWindow' && m.id === talk.id);
  const sends = trace.sent.filter(m => m.t === 'NpcWindowReply');
  assert.equal(windows.length,2);
  assert.deepEqual(sends.map(m => [m.id,m.seq,m.button]), [[talk.id,windows[0].seq,4], [talk.id,windows[1].seq,1]]);
  return {quest:3, receivedItem:2416, replies:sends.map(reply => reply.button)};
}

async function checkPetAssa(page, trace) {
  const before = await trace.evt('Pets');
  assert.equal(before.pets.find(pet => (pet.slot ?? 0) === 0)?.freeName,'玛蕾菲雅');
  assert.equal(before.battle ?? 0,0);
  const lines = await executeFixtureScript(page, [
    'ifpet 3,=,空位,+2', 'end', 'ifpet 1,=,瑪蕾菲雅,+2', 'end',
    'chname 宠物1,二转MM', 'chpet 2', 'chpet 2', 'end',
  ].join('\n'));
  assert.deepEqual(lines,[1,3,5,6,7,8]);
  const after = await trace.evt('Pets', m => m.battle === 1 && m.pets.some(pet => (pet.slot ?? 0) === 0 && pet.freeName === '二转MM'));
  assert.equal(after.pets.find(pet => pet.slot === 1)?.state,'battle');
  const {scanStwScript} = require('./stw-script.ts');
  const conditions = scanStwScript([
    '宠物数 *,==,2', '正确跳转 总数', '结束', '标记 总数',
    '宠物有 1,出战乌力', '正确跳转 原名', '结束', '标记 原名',
    '宠物有 2-5,二转MM', '错误跳转 区间', '结束', '标记 区间',
    '宠物数 二转,>=,1', '正确跳转 昵称', '结束', '标记 昵称', '结束',
  ].join('\n'));
  assert.ok(conditions.candidate);
  const stwBranches = await executeCompiledArchive(page, conditions.candidate);
  assert.deepEqual(stwBranches, [2,4,6,8,10,12,14,16,17]);
  const requests = trace.sent.filter(m => m.t === 'PetRename' || m.t === 'PetState');
  assert.deepEqual(requests.map(({t,slot,name,state,automatic}) => ({t,slot:slot ?? 0,name,state,automatic})), [
    {t:'PetRename',slot:0,name:'二转MM',state:undefined,automatic:undefined},
    {t:'PetState',slot:1,name:undefined,state:'battle',automatic:undefined},
  ]);
  return {renamedSlot:0,name:'二转MM',battleSlot:1,stwBranches,requests:requests.map(request => request.t)};
}

async function checkPetBatch(page, trace) {
  const before = await trace.evt('Pets', m => m.pets?.length === 2);
  const names = before.pets.map(pet => {
    const [atk,def,agi,hp] = pet.ext.init;
    const name = [hp,atk,def,agi].join('.');
    assert.match(name,/^\d+\.\d+\.\d+\.\d+$/);
    return {slot:pet.slot ?? 0,name};
  });
  await page.locator('#assistant-tab-pets').click();
  const pane = page.locator('#assistant-pets');
  const button = pane.getByRole('button',{name:'应用批量改名',exact:true});
  await button.waitFor({timeout:5000});
  for (const {name} of names) assert.ok((await pane.innerText()).includes(name));
  assert.ok(!trace.sent.some(message => message.t === 'PetRename'));
  await button.click();
  await pane.getByRole('status').filter({hasText:'已确认改名 2 只宠物。'}).waitFor({timeout:12000});
  assert.deepEqual(trace.sent.filter(message => message.t === 'PetRename').map(({slot,name}) => ({slot:slot ?? 0,name})),names);
  await trace.evt('Pets', m => names.every(({slot,name}) => m.pets?.some(pet => (pet.slot ?? 0) === slot && pet.freeName === name)));
  assert.equal(await button.isDisabled(), true);
  return names;
}

async function checkAssaTurnAndQuick(page, trace, observerTrace) {
  const id = await page.evaluate(() => window.sa.field.self.id);
  const script = 'W 0,0,北\nW 0,0,東\nW 0,0,北\nset 快速战斗,1\nset 快速战斗,1\nend';
  assert.deepEqual(await executeFixtureScript(page,script),[1,2,3,4,5,6]);
  const want = [4,6,4];
  const updates = () => observerTrace.received.filter(m => m.t === 'ObjTurn' && m.id === id).map(m => m.dir ?? 0);
  await waitFor(() => updates().length >= want.length, 'server turn broadcasts');
  assert.deepEqual(updates(),want);
  assert.deepEqual(trace.sent.filter(m => m.t === 'Turn').map(m => m.dir ?? 0),want);
  assert.ok(!trace.sent.some(m => m.t === 'Move' || m.t === 'Talk' || m.t === 'NpcWindowReply'));
  const quick = () => page.evaluate(() => JSON.parse(localStorage.getItem('sa.settings')).quickBattle);
  assert.equal(await quick(), true);
  await executeFixtureScript(page,'set 快速战斗,0\nset 快速战斗,0\nend');
  assert.equal(await quick(), false);
  return {directions:want,observerConfirmed:true,quickBattleOnOff:true};
}

async function checkAssaMix(page, trace, fixture) {
  const loadout = await trace.evt('Pets', m => m.pets?.some(p => (p.slot ?? 0) === fixture.pet));
  const selected = loadout.pets.find(p => (p.slot ?? 0) === fixture.pet);
  assert.ok(selected.skills.some(skill => (skill.slot ?? 0) === fixture.skill && skill.id === fixture.skillId));
  const operand = `宠物${fixture.pet + 1},技能${fixture.skill + 1},=`;
  for (const [condition, target] of [
    [operand + (fixture.skillId === 201 ? ',料理' : ',加工'), 3],
    [operand + (fixture.skillId === 201 ? ',加工' : ',料理'), 2],
    ['宠物5,技能1,=,料理', 2],
  ]) {
    assert.deepEqual(await executeFixtureScript(page, `check ${condition},+2\nend\nend`), [1,target]);
    assert.equal(trace.sent.filter(message => message.t === 'PetSkillUse').length, 0);
  }
  const before = await trace.evt('Inventory', m => m.items?.length === fixture.materials.length);
  assert.deepEqual(before.items.map(({slot,id}) => [slot,id]),fixture.materials);
  const first = trace.received.length;
  assert.deepEqual(await executeFixtureScript(page,fixture.source + '\nend'),[1,2]);
  const receipt = await trace.evt('PetSkillResult', m => (m.pet ?? 0) === fixture.pet && (m.skill ?? 0) === fixture.skill);
  assert.equal(receipt.ok,true);
  const index = trace.received.indexOf(receipt);
  const after = trace.received.slice(first,index).find(m => m.t === 'Inventory' && m.items?.length === 1 && m.items[0].merged);
  assert.ok(after, 'Native inventory must record the remaining item before the result frame');
  const item = after.items[0];
  assert.equal(item.pile ?? 1,1);
  assert.equal(after.gold ?? 0,before.gold ?? 0);
  const requests = trace.sent.filter(m => m.t === 'PetSkillUse').map(({pet,skill,data}) => ({pet:pet ?? 0,skill:skill ?? 0,data}));
  assert.deepEqual(requests,[{pet:fixture.pet,skill:fixture.skill,data:fixture.materials.map(([slot]) => slot).join('|')}]);
  assert.ok(!trace.sent.some(m => m.t === 'GmCommand' || m.t === 'Move' || m.t === 'ItemMove'));
  return {used:fixture.materials.map(([slot,id]) => ({slot,id})), output:{slot:item.slot,id:item.id,name:item.name}, refundedMaterial:fixture.materials.some(([,id]) => id === item.id), verifiedSkillBranches:true};
}

async function checkCucumberJuice(page, trace, def) {
  const expectedItems = def.stockedCucumber ? [12141] : [];
  const expectedGold = def.gold - (def.stockedCucumber ? 120 : 220);
  const initial = await trace.evt('Inventory');
  assert.equal(initial.gold, def.gold);
  assert.deepEqual((initial.items ?? []).map(item => item.id), expectedItems);
  const pet = (await trace.evt('Pets')).pets.find(item => (item.slot ?? 0) === 0);
  assert.ok(pet.skills.some(skill => skill.slot === 1 && skill.id === 201));

  await page.locator('#assistant-tab-tasks').click();
  const pane = page.locator('#assistant-tasks');
  await pane.getByRole('searchbox', {name:'搜索任务'}).fill('多多的小黄瓜汁');
  await pane.getByRole('button', {name:def.title, exact:true}).click();
  await trace.evt('QuestRouteResult', message => message.ok && message.segments?.at(-1)?.to?.floor === 2009);
  const confirmed = await trace.evt('QuestRouteResult', message => message.ok && message.request === 2);
  assert.deepEqual(confirmed.origin, {floor:2009,x:25,y:37});
  const receipt = await trace.evt('PetSkillResult', message => message.ok);
  const updates = trace.received.slice(0, trace.received.indexOf(receipt));
  const purchased = updates.find(message => message.t === 'Inventory' && [12141,12209].every(id => message.items?.some(item => item.id === id)));
  assert.ok(purchased);
  assert.equal(purchased.gold ?? 0, expectedGold);
  const final = updates.findLast(message => message.t === 'Inventory');
  assert.equal(final.gold ?? 0, expectedGold);
  assert.equal(final.items.length, 1);
  const [output] = final.items;
  assert.equal(output.merged, true);
  await waitFor(() => pane.getByRole('button', {name:'停止任务'}).isDisabled(), 'one-click recipe finish');
  const result = await page.locator(questStatus).textContent();
  const prefix = output.id === 12871 ? '料理完成，获得' : [12141,12209].includes(output.id) ? '本次料理返还材料：' : '本次料理产出：';
  assert.equal(result, prefix + output.name);
  const purchases = trace.sent.filter(message => message.t === 'NpcWindowReply' && message.button===0).map(message => message.data);
  assert.deepEqual(purchases, def.stockedCucumber ? ['28|1'] : ['27|1','28|1']);
  const skillCalls = trace.sent.filter(message => message.t === 'PetSkillUse');
  assert.deepEqual(skillCalls.map(({pet,skill,data}) => [pet ?? 0,skill,data]), [[0,1,def.stockedCucumber ? '9|13' : '9|10']]);
  assert.ok(!trace.received.some(message => message.t === 'PosCorrect' || message.t === 'GmMenu'));
  assert.ok(!trace.sent.some(message => message.t === 'GmCommand'));
  return {output:{slot:output.slot,id:output.id,name:output.name}, nativePurchases:def.stockedCucumber ? [12209] : [12141,12209],
    goldBefore:initial.gold, goldAfter:final.gold ?? 0, result};
}

async function checkMarinasSeafood(page,trace,def) {
  const recipes={
    sashimi:{title:'运行豪华船生鱼片采购与料理',search:'豪华船生鱼片',cost:690,
      items:[[12065,'高级鱼',4,150],[12069,'毛蟹',8,150],[12073,'大王花枝',12,120],[12077,'活跳跳章鱼',16,120],[12081,'高级玛丽娜丝虾',20,150]]},
    roe:{title:'运行青鱼子采购与料理',search:'青鱼子',cost:175,
      items:[[12065,'高级鱼',4,150],[12053,'高级的蛋',8,25]]},
  };
  const recipe=recipes[def.recipe], initial=await trace.evt('Inventory');
  assert.equal(initial.gold,def.gold);
  assert.deepEqual(initial.items??[],[]);
  const pet=(await trace.evt('Pets')).pets.find(item=>(item.slot??0)===0);
  assert.equal(pet.skills.some(skill=>skill.slot===1&&skill.id===201),def.rejected!=='cook');
  await page.locator('#assistant-tab-tasks').click();
  const pane=page.locator('#assistant-tasks');
  await pane.getByRole('searchbox',{name:'搜索任务'}).fill(recipe.search);
  await pane.getByRole('button',{name:recipe.title,exact:true}).click();
  const status=page.locator(questStatus);
  if(def.rejected) {
    await status.filter({hasText:def.rejected==='cook'?/需要.*料理.*宠物/:/需要.*690.*石币|石币不足/}).waitFor({timeout:10000});
    assert.ok(!trace.sent.some(m=>['QuestRouteReq','Move','Talk','Chat','NpcWindowReply','PetSkillUse','GmCommand'].includes(m.t)));
    return {rejected:def.rejected,goldBefore:def.gold,goldAfter:def.gold};
  }
  const receipt=await waitFor(async()=>{
    const result=trace.received.find(m=>m.t==='PetSkillResult'&&m.ok);
    if(result) return result;
    const current=await status.textContent();
    if(/第\s*\d+\s*行：|失败|超时/.test(current??'')) throw Error(`Seafood recipe stopped: ${current}`);
    return undefined;
  },'native seafood cooking result',60000);
  const beforeReceipt=trace.received.slice(0,trace.received.indexOf(receipt));
  const purchased=beforeReceipt.find(m=>m.t==='Inventory'&&recipe.items.every(([id])=>m.items?.some(item=>item.id===id)));
  assert.ok(purchased,'Missing native inventory containing every purchased ingredient');
  assert.equal(purchased.gold??0,def.gold-recipe.cost);
  assert.deepEqual(recipe.items.map(([id])=>purchased.items.find(item=>item.id===id).slot),recipe.items.map((_,i)=>9+i));
  const openedShops = [...new Set(beforeReceipt.filter(m=>m.t==='ShopWindow').map(m=>m.title))];
  assert.deepEqual(openedShops, def.recipe==='roe' ? ['超商的鱼店','超商的肉店'] : ['超商的鱼店']);
  const fish=trace.received.find(m=>m.t==='ShopWindow'&&m.mode==='buy'&&m.title==='超商的鱼店');
  assert.ok(fish);
  for(const [,name,index,price] of recipe.items.filter(([id])=>id!==12053)) {
    assert.equal(fish.items[index-1]?.name,name); assert.equal(fish.items[index-1]?.price,price);
  }
  if(def.recipe==='roe') {
    const meat=trace.received.find(m=>m.t==='ShopWindow'&&m.mode==='buy'&&m.title==='超商的肉店');
    assert.ok(meat); assert.equal(meat.items[7]?.name,'高级的蛋'); assert.equal(meat.items[7]?.price,25);
  }
  assert.deepEqual(trace.sent.filter(m=>m.t==='NpcWindowReply'&&m.button===0).map(m=>m.data),recipe.items.map(([, ,index])=>`${index}|1`));
  const closes=trace.sent.filter(m=>m.t==='NpcWindowReply'&&m.button===2);
  assert.equal(closes.length,def.recipe==='roe'?2:1);
  assert.ok(closes.every(m=>(m.data??'')===''));
  const slots=recipe.items.map((_,i)=>9+i).join('|');
  assert.deepEqual(trace.sent.filter(m=>m.t==='PetSkillUse').map(({pet,skill,data})=>[pet??0,skill,data]),[[0,1,slots]]);
  const final=beforeReceipt.findLast(m=>m.t==='Inventory');
  assert.equal(final.gold??0,def.gold-recipe.cost); assert.equal(final.items.length,1);
  const [output]=final.items; assert.equal(output.merged,true);
  await waitFor(()=>pane.getByRole('button',{name:'停止任务'}).isDisabled(),'seafood recipe finish');
  const result=await status.textContent(); assert.ok(result.includes(output.name),`Output differs from the native receipt: ${result}`);
  assert.ok(!trace.received.some(m=>m.t==='PosCorrect'||m.t==='GmMenu'));
  assert.ok(!trace.sent.some(m=>m.t==='GmCommand'));
  return {recipe:def.recipe,ingredients:recipe.items.map(([id])=>id),output:{slot:output.slot,id:output.id,name:output.name},
    returnedMaterial:recipe.items.some(([id])=>id===output.id),goldBefore:def.gold,goldAfter:final.gold??0,result};
}

async function checkMarinasArchiveRecipe(page,trace,def) {
  const { marinusCookingRecipes, marinusCookingShops } = require('../src/quest-marinus-recipes.ts');
  const { confirmedMixProduct } = require('../src/quest-runner.ts');
  const { isCookingMaterial } = require('../src/items.ts');
  const { simplified } = require('../src/localization.ts');
  const recipe = marinusCookingRecipes[def.recipe];
  let inventory = await trace.evt('Inventory');
  assert.equal(inventory.gold,def.gold);
  assert.deepEqual(inventory.items??[],[]);
  await page.locator('#assistant-tab-tasks').click();
  const pane = page.locator('#assistant-tasks');
  const status = page.locator(questStatus);
  const resume = pane.getByRole('button',{name:'继续做一份',exact:true});
  await pane.getByRole('searchbox',{name:'搜索任务'}).fill(recipe.title);
  const start = pane.getByRole('button',{name:`运行${recipe.title}采购与料理`,exact:true});
  const portions = [];
  for (let round = 0; round < def.rounds; round++) {
    const sentAt = trace.sent.length, receivedAt = trace.received.length;
    const missing = recipe.ingredients.filter(ingredient => !(inventory.items ?? []).some(item => item.id === ingredient.id && isCookingMaterial(item)));
    const shops = [...new Set(missing.map(ingredient => ingredient.shop))];
    const orders = shops.flatMap(shop => missing.filter(ingredient => ingredient.shop === shop).map(ingredient => `${ingredient.index}|1`));
    const expectedGold = inventory.gold - missing.reduce((cost, ingredient) => cost + ingredient.price,0);
    await (round === 0 ? start : resume).click();
    await waitFor(async () => {
      if (await resume.isVisible()) return true;
      const current = await status.textContent();
      if (/第\s*\d+\s*行：|失败|超时/.test(current??'')) throw Error(`Archive recipe stopped: ${current}`);
      return false;
    },'archive recipe reached its manual pause',60000);
    const sent = trace.sent.slice(sentAt), received = trace.received.slice(receivedAt);
    const receipts = received.filter(m => m.t === 'PetSkillResult');
    assert.equal(receipts.length,1);
    assert.equal(receipts[0].ok,true);
    const mixCalls = sent.filter(m => m.t === 'PetSkillUse');
    assert.equal(mixCalls.length,1);
    const [mix] = mixCalls;
    assert.equal(mix.pet??0,0);
    assert.equal(mix.skill,1);
    const updates = received.filter(m => m.t === 'Inventory');
    const beforeMix = updates.at(-2) ?? inventory;
    const after = updates.at(-1);
    const slots = mix.data.split('|').map(Number);
    const selectedIngredients = slots.map(slot => beforeMix.items.find(item => item.slot === slot)?.id).sort();
    assert.deepEqual(selectedIngredients,recipe.ingredients.map(ingredient => ingredient.id).sort());
    const output = confirmedMixProduct(beforeMix,after,slots);
    assert.ok(output,'Missing native cooking output');
    assert.ok((await status.textContent()).includes(simplified(output.name)));
    assert.equal(after.gold,expectedGold);
    assert.deepEqual(sent.filter(m => m.t === 'NpcWindowReply' && m.button === 0).map(m => m.data),orders);
    assert.deepEqual([...new Set(received.filter(m => m.t === 'ShopWindow').map(m => m.title))],shops.map(shop => marinusCookingShops[shop].title));
    assert.equal(sent.filter(m => m.t === 'NpcWindowReply' && m.button === 2).length,shops.length);
    const firstShop = marinusCookingShops[shops[0]];
    assert.equal(sent.find(m => m.t === 'QuestRouteReq')?.quest,`marinus-kitchen-${firstShop.y}`);
    await delay(250);
    assert.equal(trace.sent.filter(m => m.t === 'PetSkillUse').length,round+1);
    inventory = after;
    portions.push({output:output.id,shops,gold:inventory.gold});
  }
  await pane.getByRole('button',{name:'停止任务'}).click();
  await status.filter({hasText:'已手动停止任务'}).waitFor();
  assert.ok(!trace.received.some(m => m.t === 'PosCorrect' || m.t === 'GmMenu'));
  assert.ok(!trace.sent.some(m => m.t === 'GmCommand'));
  return {recipe:def.recipe,portions,goldAfter:inventory.gold,finalSlots:movedSlots(inventory)};
}

const shellCount = message => (message.items ?? []).filter(item => item.id === 2414).reduce((sum,item) => sum + (item.pile ?? 1),0);
const isGeyaReward = pet => pet.name === '特洛昆' && pet.sprite === 100277 && pet.level === 1;
async function checkGeyaRefill(page,trace,def) {
  assert.equal(shellCount(await trace.evt('Inventory')),0);
  assert.equal((await trace.evt('QuestLog')).quests?.find(q=>q.id===6)?.state,def.questState);
  await page.locator('#assistant-tab-tasks').click();
  const pane=page.locator('#assistant-tasks');
  await pane.getByRole('searchbox',{name:'搜索任务'}).fill('卡鲁它那领贝壳');
  await pane.getByRole('button',{name:'运行卡鲁它那领贝壳',exact:true}).click();
  const status=page.locator(questStatus);
  if(!def.questState) {
    await status.filter({hasText:'请先接取哥亚山贝壳委托'}).waitFor({timeout:10000});
    assert.ok(!trace.sent.some(m=>['Move','Talk','NpcWindowReply','QuestRouteReq'].includes(m.t)));
    return {blockedWithoutQuest:true,shells:0};
  }
  const expected=def.questState==='进行中'?2:1;
  await status.filter({hasText:`当前持有不可思议的贝壳 ×${expected}`}).waitFor({timeout:30000});
  const inventory=await trace.evt('Inventory',m=>shellCount(m)===expected);
  assert.equal(shellCount(inventory),expected);
  const request=trace.sent.find(m=>m.t==='QuestRouteReq'&&m.quest==='geya-merchant');
  assert.ok(request,'Missing merchant route request');
  const route=await trace.evt('QuestRouteResult',m=>m.request===request.request);
  assert.equal(route.ok,true,route.message);
  assert.deepEqual(route.origin,{floor:def.floor,x:def.x,y:def.y});
  assert.deepEqual(route.segments?.at(-1)?.to??route.origin,{floor:4000,x:70,y:97});
  if(def.x!==70||def.y!==97) assert.ok(trace.sent.some(m=>m.t==='Move'),'The role did not walk to the merchant');
  assert.equal(trace.received.findLast(m=>m.t==='QuestLog')?.quests?.find(q=>q.id===6)?.state,def.questState);
  assert.deepEqual(trace.sent.filter(m=>m.t==='NpcWindowReply').map(m=>m.button),[4,1]);
  assert.ok(!trace.sent.some(m=>['GmCommand','PetMail','MailSend'].includes(m.t)));
  return {state:def.questState,shells:expected};
}

async function checkGeya(page, trace, def) {
  assert.equal(shellCount(await trace.evt('Inventory')),0);
  assert.ok(!(await trace.evt('QuestLog')).quests?.some(quest => quest.id === 6));
  const initialSlots = new Set((await trace.evt('Pets')).pets?.map(pet => pet.slot ?? 0));
  await page.locator('#assistant-tab-tasks').click();
  const pane = page.locator('#assistant-tasks');
  await pane.getByRole('searchbox',{name:'搜索任务'}).fill('哥亚山小猪传情');
  const launch = pane.getByRole('button',{name:def.title,exact:true});
  const status = page.locator(questStatus);
  await launch.click();
  await waitForPreset(pane.getByRole('button',{name:'停止任务',exact:true}), status, '哥亚山小猪传情已完成，获得红玉的手环', 240000);

  const accepted = await trace.evt('QuestLog', m => m.quests?.some(quest => quest.id === 6 && quest.state === '进行中'));
  const received = await trace.evt('Inventory', m => shellCount(m) === 2);
  const completed = await trace.evt('QuestLog', m => m.quests?.some(quest => quest.id === 6 && quest.state === '已完成'));
  const after = trace.received.findLast(m => m.t === 'Inventory');
  assert.ok(trace.received.indexOf(accepted) < trace.received.indexOf(received));
  assert.ok(trace.received.indexOf(received) < trace.received.indexOf(completed));
  const story = await trace.evt('QuestLog', m => m.quests?.some(quest => quest.id === 7 && quest.state === '已完成'));
  assert.ok(trace.received.indexOf(completed) < trace.received.indexOf(story));
  assert.ok(after.items.some(item => item.id === 1206));
  assert.ok(!after.items.some(item => [2424,2425,2426].includes(item.id)));
  assert.equal(shellCount(after), 1);
  const reward = trace.received.findLast(m => m.t === 'Pets')?.pets.find(isGeyaReward);
  assert.ok(reward && !initialSlots.has(reward.slot ?? 0));
  assert.deepEqual(trace.sent.filter(m => m.t === 'NpcWindowReply').map(m => m.button),Array.from({length:8}, () => [4,1]).flat());
  const visits = trace.sent.filter(m => m.t === 'QuestRouteReq').map(m => m.quest);
  assert.deepEqual(visits, ['geya-shell','geya-merchant','geya-shell','geya-letter','geya-flower','geya-urimi','geya-letter'].flatMap(key => [key,key]));
  const floorSequence = trace.received.filter(m => m.t === 'EnterFloor').map(m => m.floor);
  assert.deepEqual(floorSequence.slice(0,5),[20401,200,4000,200,20401]);
  assert.ok(floorSequence.indexOf(20404) > 4 && floorSequence.indexOf(20406) > floorSequence.indexOf(20404));
  assert.equal(floorSequence.at(-1), 20401);
  assert.ok(!trace.received.some(m => m.t === 'PosCorrect' || m.t === 'GmMenu'));
  assert.ok(!trace.sent.some(m => m.t === 'GmCommand'));
  const moveCount = trace.sent.filter(m => m.t === 'Move').length;
  const talkCount = trace.sent.filter(m => m.t === 'Talk').length;
  assert.ok(moveCount > 1000);
  await launch.click();
  await waitFor(async () => /该角色已完成哥亚山小猪传情/.test(await status.textContent()), 'replay rejection');
  assert.equal(trace.sent.filter(m => m.t === 'Move').length, moveCount);
  assert.equal(trace.sent.filter(m => m.t === 'Talk').length, talkCount);
  return {floorSequence, moveCount, shells:1, bracelet:1206, pet:{slot:reward.slot ?? 0,name:reward.name,sprite:reward.sprite,level:reward.level}};
}

const lumberItems = [2463,2464,2465,2466,2467,2468,2478,2481,2484];
const woodCount = inventory => (inventory.items ?? []).filter(item => item.id === 2468).length;
function checkLumberReward(inventory, initialGold) {
  assert.deepEqual(inventory.items.filter(item => lumberItems.includes(item.id)).map(item => item.id).sort(), [2481,2484]);
  assert.equal(inventory.gold ?? 0, initialGold + 20000);
}
async function checkLumber(page, trace, def) {
  const initial = await trace.evt('Inventory');
  assert.ok(!(initial.items ?? []).some(item => lumberItems.includes(item.id)));
  assert.ok(!(await trace.evt('QuestLog')).quests?.some(quest => quest.id === 13 && quest.state !== '可接'));
  await page.locator('#assistant-tab-tasks').click();
  const pane = page.locator('#assistant-tasks');
  await pane.getByRole('searchbox',{name:'搜索任务'}).fill('杉之手环');
  const launch = pane.getByRole('button',{name:def.title,exact:true});
  const status = page.locator(questStatus);
  await launch.click();
  const stop = pane.getByRole('button',{name:'停止任务',exact:true});
  await waitFor(() => stop.isEnabled(), 'lumber start', 10000);
  await waitFor(() => stop.isDisabled(), 'lumber finish', 720000);
  assert.match(await status.textContent(), /^伐木任务已完成，获得.*和 20,000 石币$/);
  const permit = await trace.evt('Inventory', m => m.items?.some(item => item.id === 2478));
  const woods = await trace.evt('Inventory', m => woodCount(m) >= 14);
  const reward = await trace.evt('Inventory', m => m.items?.some(item => item.id === 2481));
  assert.ok(trace.received.indexOf(permit) < trace.received.indexOf(woods));
  assert.ok(trace.received.indexOf(woods) < trace.received.indexOf(reward));
  checkLumberReward(reward, initial.gold ?? 0);
  const battles = trace.received.filter(m => m.t === 'BattleEnd' && m.result === 'win');
  assert.ok(battles.flatMap(m => m.items ?? []).filter(name => name === '良质的木材').length >= 14);
  assert.ok(trace.sent.some(m => m.t === 'BattleCommand' && m.kind === 'attack'));
  assert.ok(!trace.sent.some(m => m.t === 'GmCommand') && !trace.received.some(m => m.t === 'PosCorrect'));
  const moveCount = trace.sent.filter(m => m.t === 'Move').length;
  const talkCount = trace.sent.filter(m => m.t === 'Talk').length;
  assert.ok(moveCount >= 4000);
  assert.equal(talkCount, 7);
  await launch.click();
  await status.filter({hasText:'该角色已完成伐木任务'}).waitFor();
  assert.equal(trace.sent.filter(m => m.t === 'Move').length, moveCount);
  assert.equal(trace.sent.filter(m => m.t === 'Talk').length, talkCount);
  return {moveCount, battlesWon:battles.length, gathered:woodCount(woods), bracelet:2481, initialGold:initial.gold ?? 0};
}

const fishCount = (inventory, id) => (inventory.items ?? []).filter(item => item.id === id).reduce((sum,item) => sum + item.pile,0);
function checkFishingReward(inventory) {
  for (const [id,count] of [[2481,1],[2437,1],[11872,2],[11863,1],[2571,0],[2434,0]]) assert.equal(fishCount(inventory,id),count,`item ${id}`);
  assert.equal(inventory.gold ?? 0,0);
}
async function checkFishing(page, trace, def) {
  const initial = await trace.evt('Inventory');
  assert.deepEqual(initial.items.map(item => item.id),[2481]);
  await page.locator('#assistant-tab-tasks').click();
  const pane = page.locator('#assistant-tasks');
  await pane.getByRole('searchbox',{name:'搜索任务'}).fill('超级加克拉');
  const launch = pane.getByRole('button',{name:def.title,exact:true});
  const status = page.locator(questStatus);
  const stop = pane.getByRole('button',{name:'停止任务',exact:true});
  await launch.click();
  await waitFor(() => stop.isEnabled(),'fishing start',10000);
  await waitFor(() => stop.isDisabled(),'fishing finish including game nighttime',2550000);
  assert.match(await status.textContent(),/^已交付名人的钓竿，获得/);
  const blank = await trace.evt('Inventory',m => fishCount(m,2571) === 1);
  const line = await trace.evt('Inventory',m => fishCount(m,2574) > 0);
  const crafted = await trace.evt('Inventory',m => fishCount(m,2434) === 1);
  const reward = await trace.evt('Inventory',m => fishCount(m,2437) === 1);
  assert.ok(trace.received.indexOf(blank) < trace.received.indexOf(line));
  assert.ok(trace.received.indexOf(line) < trace.received.indexOf(crafted));
  assert.ok(trace.received.indexOf(crafted) < trace.received.indexOf(reward));
  const beforeCraft = trace.received.slice(0,trace.received.indexOf(crafted)).findLast(m => m.t === 'Inventory');
  assert.equal(fishCount(crafted,2574),fishCount(beforeCraft,2574)-1);
  checkFishingReward(reward);
  const actualLoot = trace.received.filter(m => m.t === 'BattleEnd' && m.result === 'win').flatMap(m => m.items ?? []);
  assert.ok(actualLoot.includes('卡库尔竿') && actualLoot.includes('超级加克拉'));
  assert.deepEqual(trace.received.filter(m => m.t === 'EnterFloor').map(m => m.floor),[3000,200,31501,200,4000]);
  assert.deepEqual(trace.sent.filter(m => m.t === 'NpcWindowReply').map(m => m.button),[4,1,4,1]);
  assert.ok(!trace.sent.some(m => m.t === 'GmCommand') && !trace.received.some(m => m.t === 'PosCorrect'));
  const moveCount = trace.sent.filter(m => m.t === 'Move').length;
  assert.ok(moveCount >= 1300);
  return {moveCount, materialDrops:[2571,2574], crafted:2434, rewards:[[2437,1],[11872,2],[11863,1]], remainderLines:fishCount(reward,2574)};
}

const banditTrophies = [2428,2429,2430], banditItems = [...banditTrophies,2431,2450];
const banditEnemies = [[100405,'怪力的小马'],[100436,'铁壁的小玛摩'],[100230,'疾风的小秒']];
const banditBag = inventory => (inventory.items ?? []).filter(item => banditItems.includes(item.id)).map(item => item.id).sort();
const banditDefeated = trace => trace.received.filter(m => m.t === 'BattleStart' && m.event).map(m =>
  banditEnemies.find(([sprite,name]) => m.fighters.some(fighter => fighter.slot >= 10 && fighter.sprite === sprite && fighter.name === name))?.[0]);

async function beginBandit(page, def) {
  await page.locator('#assistant-tab-tasks').click();
  const pane = page.locator('#assistant-tasks');
  await pane.getByRole('searchbox',{name:'搜索任务'}).fill('萨顿家的秘药');
  const launch = pane.getByRole('button',{name:def.title,exact:true});
  const stop = pane.getByRole('button',{name:'停止任务',exact:true});
  const status = page.locator(questStatus);
  await launch.click();
  return {launch,stop,status};
}

async function checkBanditResult(trace, enemies) {
  const reward = await trace.evt('Inventory', m => banditBag(m).includes(2450));
  assert.deepEqual(banditBag(reward), [2450]);
  await trace.evt('QuestLog', m => m.quests?.some(q => q.id === 9 && q.state === '已完成'));
  assert.deepEqual(banditDefeated(trace), enemies);
  const wins = trace.received.filter(m => m.t === 'BattleEnd' && m.result === 'win');
  assert.equal(wins.length,enemies.length);
  assert.ok(wins.every(m => m.items.length >= 1));
  assert.ok(trace.sent.some(m => m.t === 'BattleCommand' && m.kind === 'attack'));
  for (const id of banditTrophies.slice(-enemies.length)) {
    await trace.evt('Inventory', m => banditBag(m).includes(id));
  }
  assert.ok(!trace.received.some(m => m.t === 'PosCorrect' || m.t === 'GmMenu'));
  assert.ok(!trace.sent.some(m => m.t === 'GmCommand'));
}

async function waitForPreset(stop, status, expected, limit) {
  await waitFor(() => stop.isEnabled(), 'preset start', 10000);
  await waitFor(() => stop.isDisabled(), 'preset finish', limit);
  const actual = await status.textContent();
  if (expected instanceof RegExp) assert.match(actual, expected, `Preset stopped: ${actual}`);
  else assert.equal(actual, expected, `Preset stopped: ${actual}`);
}

async function checkNativeQuestRewards(trace, def) {
  const inventory = await trace.evt('Inventory', m => def.rewards.every(id => m.items?.some(i => i.id === id)) &&
    !m.items.some(i => def.consumed.includes(i.id)) &&
    (!def.rewardPool || m.items.filter(i => def.rewardPool.includes(i.id)).length === 1));
  await trace.evt('QuestLog', m => m.quests?.some(q => q.id === def.quest && q.state === '已完成'));
  if (def.pet) await trace.evt('Pets', m => m.pets?.some(p => p.ext?.enemyId === def.pet));
  return inventory.items.find(i => def.rewardPool?.includes(i.id))?.id;
}

async function beginNativeQuest(page, def) {
  await page.locator('#assistant-tab-tasks').click();
  const tasks = page.locator('#assistant-tasks');
  await tasks.getByRole('searchbox',{name:'搜索任务'}).fill(def.alias);
  if (def.dragon) await tasks.getByRole('combobox',{name:'五兄弟奖励'}).selectOption(def.dragon);
  if (def.caveReward) await tasks.getByRole('combobox',{name:'龙洞奖励'}).selectOption(String(def.caveReward));
  await tasks.getByRole('button',{name:def.title,exact:true}).click();
  return {stop:tasks.getByRole('button',{name:'停止任务',exact:true}), status:page.locator(questStatus)};
}

async function runCase(id, opts) {
  const probe = opts.stwProbes.get(id);
  if (probe?.reason) return {id,status:'skipped',reason:probe.reason};
  const def = probe ? {...probe.start,kind:'archive-stw-probe',relogFloor:probe.end.floor} : CASES[id];
  const dir = join(opts.runDir, id); mkdirSync(dir, {recursive:true});
  const started = Date.now(), port = await freePort(), url = `http://127.0.0.1:${port}`, errors = [];
  let proc, browser, page, trace, shop, npc, purchase, petScript, petBatch, petMail, turn, mix, geya, geyaRefill, lumber, fishing, bandit, nativeQuest, inventoryMove, consumable, noEnemy, guardRun, fightGuard, fixedWarp, itemCount, archiveStw, trial, chatColor, stwAutoEscape, captureRun, initialMoves = null, resumedMoves = null;
  try {
    proc = await launchGame(opts, def, dir, port);
    const charId = await seedCharacter(url,user,def.hometown);
    let petSql = '', itemSql = '';
    if (def.kind === 'native-pet-mail') {
      const pets = Array.from({length:5}, (_,i) => ({temp:1,enemy:1,name:i === 4 ? '邮件乌力' : `伙伴乌力${i}`,owner:charId,sprite:100001,lv:1,hp:80,vit:1000,str:1000,tgh:1000,dex:i === 4 ? 22500 : 1000,skills:[0,-1,-1,-1,-1,-1,-1],slot:1}));
      petSql = `,pets='${JSON.stringify({pets,battle:0,standby:14,ride:-1})}'`;
    }
    if (def.bag) {
      const bag = Array(54).fill(null);
      for (const [slot,id,n] of def.bag) bag[slot] = {id,n};
      itemSql = `,items='${JSON.stringify(bag)}'`;
    }
    if (def.countFixture) {
      const bag=Array(54).fill(null), {pile,slots,ambiguous}=def.countFixture;
      if (pile) bag[17]={id:1721,n:pile};
      else for(let i=0;i<slots;i++) bag[9+i]={id:1721,n:ambiguous && i===0 ? 2 : 1};
      itemSql=`,items='${JSON.stringify(bag)}'`;
    }
    if (def.ticket) {
      const bag=Array(54).fill(null); bag[9]={id:2549,n:1};
      itemSql=`,items='${JSON.stringify(bag)}'`;
    }
    if (def.kind.startsWith('noenemy-')) {
      const bag = Array(54).fill(null);
      bag[def.kind==='noenemy-equipped' ? 3 : 9] = {id:18546,n:1};
      if (def.kind==='noenemy-duplicate') bag[10] = {id:18546,n:1};
      itemSql = `,items='${JSON.stringify(bag)}'`;
    }
    if (def.kind === 'trial-stacking') {
      const bag = Array(54).fill(null);
      bag[19] = {id:1721,n:1}; bag[20] = {id:1721,n:1};
      itemSql = `,items='${JSON.stringify(bag)}'`;
    }
    if (def.kind === 'moveitem-assa') {
      const bag = Array(54).fill(null);
      for (const [slot,id] of [[9,13065],[10,11807],[22,11863]]) bag[slot] = {id,n:1};
      itemSql = `,items='${JSON.stringify(bag)}'`;
    }
    if (def.kind === 'consumable-assa' || def.kind === 'trial-assa-consumables') {
      const bag = Array(54).fill(null);
      const items = def.kind === 'trial-assa-consumables' ? trialConsumableItems : [[9,20579,2],[10,1721,3],[11,1723,1]];
      for (const [slot,id,n] of items) bag[slot] = {id,n};
      itemSql = `,items='${JSON.stringify(bag)}'`;
    }
    if (['cucumber-juice','marinus-seafood','marinus-archive-recipe'].includes(def.kind)) {
      const pet = {temp:1, enemy:9, name:'乌力', owner:charId, sprite:100250, lv:1, hp:20,
        vit:1000, str:1000, tgh:1000, dex:1000, skills:[0,def.rejected==='cook'?-1:201,-1,-1,-1,-1,-1], slot:6, limit:140};
      petSql = `,pets='${JSON.stringify({pets:[pet],battle:-1,standby:1,ride:-1})}'`;
      const items = Array(54).fill(null);
      if (def.stockedCucumber) items[13] = {id:12141,n:1};
      itemSql = `,items='${JSON.stringify(items)}'`;
    }
    if (def.kind === 'pet' || def.kind === 'pet-assa' || def.kind === 'pet-batch' || def.kind === 'stw-pet-status' || def.mix) {
      const pets = [140,10].map((lv,slot) => ({temp:1, enemy:1, name:slot ? '待命乌力' : '出战乌力', owner:charId, sprite:100001, lv, hp:80, vit:1000, str:1000, tgh:1000, dex:1000, skills:[0,-1,-1,-1,-1,-1,-1], slot:1, limit:140}));
      if (def.kind === 'pet-assa') pets[0].free = '玛蕾菲雅';
      if (def.mix) {
        const {pet,skill,skillId,materials} = def.mix;
        pets[pet].skills[skill] = skillId;
        const items = Array(54).fill(null);
        for (const [slot,id] of materials) items[slot] = {id,n:1};
        if (def.kind === 'assistant-repair') {
          pets.forEach(pet => { pet.skills[0] = 664; });
          items[9].dur = 100000;
          items[9].crush = 1;
          items[10].n = 2;
        }
        if (def.kind === 'assistant-inlay') {
          items[9].inlay = 'Aa|NULL|NULL';
          items[10].n = 2;
        }
        itemSql = ",items='" + JSON.stringify(items) + "'";
      }
      petSql = `,pets='${JSON.stringify({pets,battle:0,standby:2,ride:-1})}'`;
    }
    if (def.kind === 'fishing') {
      const bag = Array(54).fill(null);
      bag[9] = {id:2481,n:1};
      itemSql = `,items='${JSON.stringify(bag)}'`;
    }
    if (!def.naturalStart) {
      const levelSql = def.level === undefined ? '' : `,level=${def.level}`;
      const goldSql = def.gold === undefined ? '' : `,gold=${def.gold}${def.kind === 'abu-water-purchase-probe' ? ',mp=0' : ''}`;
      const eventSql = (def.warpEvents ? `,endevent='${def.warpEvents.join(',')}'` : def.adult ? ",endevent='4'" : '') +
        (def.activeWarpEvent ? `,nowevent='${def.activeWarpEvent}'` : '');
      const geyaEventSql = def.questState==='进行中' ? ",nowevent='6'" : def.questState==='已完成' ? ",endevent='6'" : '';
      const statsSql = def.trial?.guardBattle ? ',vital=500,str=500,tgh=500,dex=500' : def.kind === 'lumber' ? ',vital=31,str=31'
        : def.title === '运行火灵勇士' || def.gathering ? ',hp=6500,vital=1150,str=1200,tgh=850,dex=800'
        : def.kind === 'native-quest' ? ',hp=2000,vital=300,str=330,tgh=260,dex=180'
        : def.kind === 'assistant-capture-level' ? ',vital=100,tgh=90,dex=400,charm=100'
        : def.kind === 'fishing' || def.kind === 'bandit' || def.kind === 'assa-fight-round' || def.kind.startsWith('stw-auto-escape') || def.kind.startsWith('stw-guard-battle') ? ',vital=100,str=180,tgh=90,dex=67' : '';
      const pointsSql = def.points === undefined ? '' : `,points=${def.points}`;
      execFileSync(opts.sqlite, [join(dir,'fixture.db'), `UPDATE characters SET floor=${def.floor},x=${def.x},y=${def.y}${levelSql}${goldSql}${eventSql}${geyaEventSql}${petSql}${itemSql}${statsSql}${pointsSql} WHERE id=${Number(charId)}`]);
    }
    if (def.kind === 'turn-assa') {
      const observerId = await seedCharacter(url,observer);
      const position = [def.floor,def.x + 1,def.y,Number(observerId)];
      execFileSync(opts.sqlite, [join(dir,'fixture.db'), 'UPDATE characters SET floor=' + position[0] + ',x=' + position[1] + ',y=' + position[2] + ' WHERE id=' + position[3]]);
    }
    if (def.kind === 'native-pet-mail') {
      const id = await seedCharacter(url,mailRecipient);
      execFileSync(opts.sqlite,[join(dir,'fixture.db'),`UPDATE characters SET floor=${def.floor},x=${def.x + 1},y=${def.y} WHERE id=${Number(id)}`]);
    }
    browser = await opts.chromium.launch({executablePath:opts.chrome, headless:true, args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    const context = await browser.newContext(def.kind === 'assistant-guide-route' ?
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true} : {viewport:{width:1440,height:900}});
    const gather = def.kind === 'lumber' || def.kind === 'fishing' || !!def.gathering;
    const walkMs = gather || def.fastWalk ? 65 : 87;
    if (gather) await context.addInitScript(() => localStorage.setItem('sa.settings', '{"quickBattle":true}'));
    if (def.kind === 'chat-color-stw') await context.addInitScript(() => localStorage.setItem('sa.settings', '{"chatColor":4}'));
    if (def.kind === 'fishing' || def.kind === 'bandit' || def.kind === 'native-quest') await context.addInitScript(name => {
      localStorage.setItem(`sa.ai.${name}`, '{"v":2,"escape":false}');
    }, user.name);
    await context.route('**/*', route => { const u = new URL(route.request().url()); return u.hostname === '127.0.0.1' && Number(u.port) === port ? route.continue() : route.abort(); });
    await context.routeWebSocket(u => u.hostname !== '127.0.0.1' || Number(u.port) !== port, ws => ws.close());
    page = await context.newPage(); trace = traceSocket(page, errors, port);
    if(def.kind==='assistant-mail-shortcut') {
      await page.setViewportSize({width:900,height:600});
      await page.goto(url);
      await page.waitForFunction(()=>window.sa?.screen.constructor.name==='LoginScreen');
      assert.ok(await page.locator('#assistant-pets [data-assistant-action="mailWindow"]').isDisabled());
    }
    await login(page,url,trace,def.floor,user,walkMs);
    const initial = await trace.evt('Status'); assert.equal(initial.level,def.level ?? 1);
    assert.ok(!trace.received.some(m => m.t === 'GmMenu'));
    if (def.rewardText) await checkItemBranch(page, def.rewardText, false);
    if (def.kind === 'native-pet-mail') {
      const recipient = await context.newPage(), recipientTrace = traceSocket(recipient,errors,port);
      await login(recipient,url,recipientTrace,def.floor,mailRecipient);
      petMail = await checkNativePetMail(page,trace,recipient,recipientTrace);
      assert.ok(!recipientTrace.sent.some(m => m.t === 'PetMail' || m.t === 'MailSend'));
    } else if (def.kind === 'assa-fight-round') {
      let stwProgram;
      if (def.stwState) {
        const sha256 = '1ce34016ff9a94a374ac1f4c1671d940feef92e6a350a2407da6d1d1eb0d3a53';
        const original = opts.archive?.files.find(f=>f.group==='stw' && f.sha256===sha256);
        const source = original?.lines.filter(l=>[708,710,711].includes(l.line)).map(l=>l.source);
        assert.deepEqual(source,['标记 战斗延迟','游戏状态 平时','错误跳转 战斗延迟']);
        const {scanStwScript}=require('./stw-script.ts');
        stwProgram=scanStwScript([...source.slice(1),'结束',source[0],'结束'].join('\n')).candidate;
        assert.ok(stwProgram);
      }
      turn = await checkAssaFightRound(page, trace, stwProgram);
    } else if (def.kind === 'assistant-capture-level') {
      captureRun = await checkNativeCaptureLevel(page,trace,def.capture,opts.archive);
      initialMoves = trace.sent.filter(message => message.t === 'Move').length;
      await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
      await login(page,url,trace,def.relogFloor);
      const roster = await trace.evt('Pets');
      assert.equal((roster.pets ?? []).some(pet => pet.name === captureRun.name && pet.level === captureRun.level &&
        (!captureRun.eligible || (pet.slot ?? 0) === captureRun.slot)),captureRun.eligible);
      if (def.capture.archive) {
        await page.getByRole('tab',{name:'战斗',exact:true}).click();
        const toggle = page.getByRole('tabpanel',{name:'战斗',exact:true}).getByRole('button',{name:'自动抓宠',exact:true});
        assert.equal(await toggle.getAttribute('aria-pressed'),'true');
      }
      captureRun.verifiedRelog = true;
    } else if (def.kind === 'assistant-loot-sale') {
      purchase = await checkAssistantLootSale(page,trace,def);
      await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
      await login(page,url,trace,def.relogFloor);
      const saved = await trace.evt('Inventory');
      assert.equal(saved.gold,purchase.goldAfter);
      assert.deepEqual((saved.items ?? []).map(({slot,id,pile}) => [slot??0,id,pile]),purchase.remaining);
      purchase.verifiedRelog = true;
    } else if (def.kind === 'stw-explicit-start') {
      const sha256 = '8de2e007ed78504329886f6b743ebed98ac32c6074a93c72eaa03c51622ad5a8';
      const original = opts.archive?.files.find(f => f.group === 'stw' && f.sha256 === sha256 && f.candidate);
      assert.ok(original,'Provide the new full STW scan with --stw-report');
      await assert.rejects(executeCompiledArchive(page,original.candidate),/第 1 行.*起点必须在/);
      assert.ok(!trace.sent.some(m => m.t === 'Move' || m.t === 'Chat'));
      const title = '☆练魔法抗性-必读☆（封印之间黑暗精灵王）';
      await page.locator('#assistant-tab-tasks').click();
      const tasks = page.locator('#assistant-tasks');
      await tasks.getByRole('button',{name:'试运行',exact:true}).click();
      await tasks.getByRole('searchbox',{name:'搜索任务'}).fill('练魔法抗性-必读');
      await tasks.getByRole('button',{name:'试运行'+title,exact:true}).click();
      await page.locator(questStatus).filter({hasText:'若有不清楚的请重新运行脚本再看一次'}).waitFor();
      await tasks.getByRole('button',{name:'继续任务',exact:true}).click();
      await page.locator(questStatus).filter({hasText:'脚本执行结束 · 地图 30619（19,21）'}).waitFor();
      const destination = {floor:30619,x:19,y:21};
      const route = await trace.evt('QuestRouteResult',m => m.ok);
      assert.deepEqual(route.origin,{floor:def.floor,x:def.x,y:def.y});
      assert.deepEqual(route.segments.at(-1).to,destination);
      assert.ok(trace.sent.some(m => m.t === 'Move'));
      assert.ok(trace.sent.some(m => m.t === 'Chat' && m.text.includes('练魔法抗性')));
      npc = {destination,sha256,sourcePaths:opts.archive.files.filter(f=>f.group==='stw'&&f.sha256===sha256).map(f=>f.path),wrongPointRejected:true};
    } else if (def.kind === 'stw-glued-map-coordinate') {
      const original = opts.archive?.files.find(f=>f.group==='stw'&&f.path.endsWith('⑼找里奥（霍村）.sec'));
      assert.equal(original?.sha256,'def4d576aa6acb1c582440a4bc430a2f72b7b195b5c9525e0ebf77dd0ae88209');
      const selected = original.candidate.lines.flatMap((line,index)=>line>=17&&line<=19?[index]:[]);
      const program = {steps:[...selected.map(i=>original.candidate.steps[i]),{kind:'end'}],lines:[...selected.map(i=>original.candidate.lines[i]),20]};
      assert.deepEqual(program.lines,[17,18,18,19,20]);
      const visited = await executeCompiledArchive(page,program);
      assert.deepEqual(visited,program.lines);
      const landing = coordinates(await trace.evt('EnterFloor',m=>m.floor===100));
      assert.deepEqual(landing,{floor:100,x:621,y:192});
      const destination = {floor:100,x:612,y:195};
      await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
      await login(page,url,trace,destination.floor);
      assert.deepEqual(coordinates(await trace.evt('EnterFloor')),destination);
      npc = {source:original.path,sha256:original.sha256,visited,landing,destination,verifiedRelog:true};
    } else if (def.kind === 'assa-convergent-offset') {
      const original = opts.archive?.files.find(f=>f.group==='assa'&&f.path==='『料理』脚本/杰哥南瓜汤料理.txt');
      assert.equal(original?.sha256,'6b88395d360f4b11292c3f501c9ee14b1d35c7e8c7871f3a260975d445ec2a49');
      const opening = original.lines.filter(l=>l.line>=10&&l.line<=14).map(l=>l.source);
      assert.deepEqual(opening,['ifitem 空位,>=,12,+3','print 清空道具栏1-12格,4','end','','label 做南瓜汤']);
      const fragment = [...opening,'delay 1','end'].join('\n');
      const visitedWith11 = await executeFixtureScript(page,fragment,{archiveAssa:true});
      assert.deepEqual(visitedWith11,[1,2,3]);
      await page.evaluate(()=>window.sa.app.net.send({t:'ItemMove',from:12,to:24}));
      await trace.evt('Inventory',m=>m.items?.some(i=>i.slot===24&&i.id===11807));
      const visitedWith12 = await executeFixtureScript(page,fragment,{archiveAssa:true});
      assert.deepEqual(visitedWith12,[1,5,6,7]);
      assert.ok(!trace.sent.some(m=>m.t==='NpcWindowReply'||m.t==='PetSkillUse'));
      npc = {source:original.path,sha256:original.sha256,visitedWith11,visitedWith12};
    } else if (def.kind === 'assa-named-slot') {
      const original=opts.archive?.files.find(f=>f.group==='assa'&&f.path.endsWith('/杰哥英雄祝福自动料理.txt'));
      assert.equal(original?.sha256,'80e39dd98521609fd410f99d4485ff00e8af1d082de90e0bd5b90243fd023555');
      const opening=[...original.lines.filter(l=>l.line>=5&&l.line<=10).map(l=>l.source),'end'].join('\n');
      const absent=[original.lines.find(l=>l.line===43).source,'end','label 合成完毕','end'].join('\n');
      const run=source=>executeFixtureScript(page,source,{archiveAssa:true});
      assert.deepEqual(await run(opening),[1,4,7]);
      assert.deepEqual(await run(absent),[1,2]);
      await page.evaluate(()=>window.sa.app.net.send({t:'ItemMove',from:9,to:24}));
      await trace.evt('Inventory',m=>m.items?.some(i=>i.slot===24&&i.id===12175));
      assert.deepEqual(await run(opening),[1,2,3]);
      assert.deepEqual(await run(absent),[1,3,4]);
      npc={source:original.path,sha256:original.sha256,matchedItem:12175,emptySlotMismatch:true};
    } else if (def.kind === 'stw-gem-dialog') {
      const sha256 = '82a79750f225715141b4f8f3c69ce4fcbd2a54672d6041a0980f861b8674b5b9';
      const original = opts.archive?.files.find(f=>f.group==='stw' && f.sha256===sha256);
      const selected = original?.lines.filter(line=>line.line===866 || (line.line>=869 && line.line<=880)).map(line=>line.source);
      assert.equal(selected?.[0],'坐标 49 48');
      const {scanStwScript} = require('./stw-script.ts');
      const {candidate} = scanStwScript(['地图 2000',...selected,'结束'].join('\n'));
      assert.ok(candidate);
      await page.waitForFunction(()=> [...window.sa.field.actors.values()].some(a=>a.kind==='npc'&&a.x===49&&a.y===47));
      const visited = await executeCompiledArchive(page,candidate);
      assert.deepEqual(visited,candidate.lines);
      const talk = trace.sent.find(m=>m.t==='Talk');
      const windows = trace.received.filter(m=>m.t==='NpcWindow'&&m.id===talk?.id);
      assert.equal(windows.length,2);
      await waitFor(()=>trace.sent.filter(m=>m.t==='NpcWindowReply').length>=2,'both gemstone dialog replies');
      const replies=trace.sent.filter(m=>m.t==='NpcWindowReply');
      assert.deepEqual(replies.map(m=>[m.id,m.seq,m.button]),windows.map((w,i)=>[w.id,w.seq,i===0?4:1]));
      const necklaceIds = [19629,19672,19673,19674,19675];
      const bag = await trace.evt('Inventory',m=>m.items?.some(i=>necklaceIds.includes(i.id)));
      assert.ok(!bag.items.some(i=>i.id===19625));
      npc = {source:original.path,sha256,usedGem:19625,reward:bag.items.find(i=>necklaceIds.includes(i.id)).id,buttons:replies.map(m=>m.button)};
    } else if (def.kind === 'stw-pet-status') {
      const sha256 = 'e27cb571adeb9527f856313d55b9c0f989899b2ce653c3bd351821af8858ea11';
      const original = opts.archive?.files.find(f=>f.group==='stw' && f.sha256===sha256);
      const source = original?.lines.filter(line=>[150,151,155,156].includes(line.line)).map(line=>line.source);
      assert.deepEqual(source,['宠物状态 1,LV,<=,18','正确跳转 回去','宠物状态 2,LV,<=,18','正确跳转 回去']);
      const native = await trace.evt('Pets');
      assert.deepEqual(native.pets.map(p=>[p.slot??0,p.level]),[[0,140],[1,10]]);
      const {scanStwScript} = require('./stw-script.ts');
      const {candidate} = scanStwScript([...source,'结束','标记 回去','结束'].join('\n'));
      assert.ok(candidate);
      assert.deepEqual(await executeCompiledArchive(page,candidate),[2,4,6,7]);
      assert.ok(!trace.sent.some(m=>m.t==='PetSkillUse' || m.t==='PetState' || m.t==='Move'));
      npc = {sha256,source:original.path,physicalConditions:[150,155],matchedPetSlot:2};
    } else if (def.kind === 'assa-joined-walk') {
      const original = opts.archive?.files.find(f=>f.group==='assa' && f.path==='『找机暴』/找机暴—达那.txt' && f.candidate);
      const line = original?.lines.find(l=>l.line===12)?.source;
      assert.equal(line,'walkpos17,16');
      const visited = await executeFixtureScript(page,`${line}\nend`,{archiveAssa:true});
      assert.deepEqual(visited,[1,2]);
      await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
      await login(page,url,trace,5106);
      const destination = coordinates(await trace.evt('EnterFloor'));
      assert.deepEqual(destination,{floor:5106,x:17,y:16});
      npc={source:original.path,sha256:original.sha256,destination,verifiedRelog:true};
    } else if (def.kind === 'assa-archived-gill-herb') {
      const sha256 = '07853d2de1e317c0a9a4b94daf5542984c95542c7ae6d97a36357cd64bbce2c1';
      const original = opts.archive?.files.find(f=>f.group==='assa' && f.sha256===sha256);
      const use = original?.lines.find(line=>line.line===75)?.source;
      assert.equal(use, 'useitem ?鱼腮草');
      assert.deepEqual(consumableSlots(await trace.evt('Inventory')), [[9,1721,3]]);
      const visited = await executeFixtureScript(page,[use,'walkpos 101,1021','waitmap 817,5','end'].join('\n'),{archiveAssa:true});
      assert.deepEqual(visited,[1,2,3,4]);
      await trace.evt('ChatMsg',m=>/水中呼吸时间增加60分/.test(m.text));
      assert.deepEqual(trace.sent.filter(m=>m.t==='ItemUse').map(m=>[m.slot,m.target??0]),[[9,0]]);
      assert.deepEqual(consumableSlots(trace.received.findLast(m=>m.t==='Inventory')),[]);
      const destination = coordinates(await trace.evt('EnterFloor',m=>m.floor===817));
      assert.deepEqual(destination,{floor:817,x:146,y:19});
      npc = {sha256,source:original.path,visited,consumed:3,destination};
    } else if (def.kind === 'stw-character-level') {
      const sha256 = '52b6f439e1f35da0885487dddfc4d37a55d9526bc0f338a80ed2448406495646';
      const original = opts.archive?.files.find(f=>f.group==='stw' && f.sha256===sha256);
      const source = original?.lines.filter(line=>line.line>=20 && line.line<=24).map(line=>line.source);
      assert.equal(source?.[0],'人物状态 等级,>=,100');
      const {scanStwScript} = require('./stw-script.ts');
      const {candidate} = scanStwScript([...source,'结束'].join('\n'));
      assert.ok(candidate);
      const visited = await executeCompiledArchive(page,candidate);
      assert.deepEqual(visited,[2,5,6]);
      assert.ok(!trace.sent.some(m=>m.t==='Chat' || m.t==='Move'));
      npc = {sha256,source:original.path,level:initial.level,visited:visited.map(line=>line+19)};
    } else if (def.kind === 'stw-effective-quarry-warp') {
      const sha256 = '92fced458dff70bf8773c9a7cfca590fb2e8c883288cc3524474194bee299e85';
      const original = opts.archive?.files.find(f=>f.group==='stw' && f.sha256===sha256 && f.candidate);
      assert.ok(original);
      const {lines,steps}=original.candidate;
      const start=lines.indexOf(400), end=lines.indexOf(409)+1;
      assert.ok(start>=0 && end>start);
      const fragment = {steps:[...steps.slice(start,end).map(step=>step.kind==='stwWarpBranch'?{...step,target:step.target-start}:step),{kind:'end'}],lines:[...lines.slice(start,end),410]};
      const warp = fragment.steps.find(step=>step.kind==='stwWarpBranch');
      assert.deepEqual(warp,{kind:'stwWarpBranch',floor:300,x:239,y:98,destination:31901,landingX:0,landingY:44,target:0});
      const visited = await executeCompiledArchive(page,fragment);
      assert.deepEqual(visited,fragment.lines);
      const landing = coordinates(await trace.evt('EnterFloor',m=>m.floor===31901));
      assert.deepEqual(landing,{floor:31901,x:0,y:44});
      await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
      await login(page,url,trace,31901);
      const destination = coordinates(await trace.evt('EnterFloor'));
      assert.deepEqual(destination,{floor:31901,x:8,y:43});
      npc = {sha256,source:original.path,landing,destination,verifiedRelog:true};
    } else if (def.kind === 'stw-inferred-turtle-warp') {
      const sha256 = '7dc5ab1837561223af22e34164eaec38fcfe120a58049d35e7b4207bd284c48b';
      const original = opts.archive?.files.find(f=>f.group==='stw' && f.sha256===sha256 && f.candidate);
      assert.ok(original);
      const {steps,lines} = original.candidate;
      const selected = lines.flatMap((line,i)=>line>=236 && line<=240 ? [i] : []);
      const fragment = {steps:[...selected.map(i=>steps[i]),{kind:'end'}],lines:[...selected.map(i=>lines[i]),241]};
      assert.deepEqual(fragment.lines,[236,237,237,237,238,239,240,241]);
      const visited = await executeCompiledArchive(page,fragment);
      assert.deepEqual(visited,fragment.lines);
      const landing = coordinates(await trace.evt('EnterFloor',m=>m.floor===10001));
      assert.deepEqual(landing,{floor:10001,x:40,y:3});
      await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
      await login(page,url,trace,10001);
      const destination = coordinates(await trace.evt('EnterFloor'));
      assert.deepEqual(destination,{floor:10001,x:38,y:9});
      npc = {sha256,source:original.path,visited,landing,destination,verifiedRelog:true};
    } else if (def.kind === 'assa-matching-range') {
      const sha256 = '3794daac8c45a1ec47f2997e3972ba3d5155d0b575bd4bcdef63ab84d01f121b';
      const original = opts.archive?.files.find(f=>f.group==='assa'&&f.sha256===sha256);
      assert.ok(original,'Provide the full archive scan with --stw-report');
      const opening = original.lines.filter(l=>l.line>=24&&l.line<=26).map(l=>l.source);
      assert.deepEqual(opening,['ifitem 1-5,=,羽毛,+3','say 第一到第五格放上羽毛,4','end']);
      const script = [...opening,'end'].join('\n');
      const filled = await executeFixtureScript(page,script,{archiveAssa:true});
      assert.deepEqual(filled,[1,4]);
      await page.evaluate(()=>window.sa.app.net.send({t:'ItemMove',from:11,to:24}));
      await trace.evt('Inventory',m=>m.items?.some(i=>i.slot===24&&i.id===13071));
      const missingOne = await executeFixtureScript(page,script,{archiveAssa:true});
      assert.deepEqual(missingOne,[1,2,3]);
      npc = {source:original.path,sha256,filled,missingOne};
    } else if (def.kind === 'assistant-inlay') {
      const tab = page.locator('#assistant-tab-items');
      await (await tab.count() ? tab : page.locator('#assistant-tab-character')).click();
      const card = page.locator('.assistant-tool').filter({has:page.getByRole('heading',{name:'宠物镶宝石',exact:true})});
      await card.getByLabel('精工装备').selectOption('9');
      assert.equal(await card.getByRole('checkbox').count(),3);
      await card.getByText('已用 1/3 孔，可镶 2 格宝石。',{exact:true}).waitFor();
      await card.getByRole('checkbox',{name:/红宝石/}).check();
      await card.getByRole('checkbox',{name:/蓝宝石/}).check();
      assert.ok(await card.getByRole('checkbox',{name:/绿宝石/}).isDisabled());
      await card.getByText('本次将消耗 2 格（共 3 颗）宝石。',{exact:true}).waitFor();
      assert.ok(!trace.sent.some(m=>m.t==='PetSkillUse'));
      await card.getByRole('button',{name:'消耗选中宝石并镶嵌',exact:true}).click();
      await card.getByRole('status').filter({hasText:'已确认镶嵌 2 格宝石。'}).waitFor();
      assert.deepEqual(trace.sent.filter(m=>m.t==='PetSkillUse').map(m=>[m.pet,m.skill,m.data]),[[1,2,'9|10|11']]);
      assert.ok(trace.sent.find(m=>m.t==='PetSkillUse').inventoryRevision>0);
      const after = await trace.evt('Inventory',m=>m.items?.some(i=>i.slot===9&&i.inlay?.codes?.slice(0,3).join('|')==='Aa|Aa|Ab'));
      assert.deepEqual(after.items.map(i=>[i.slot,i.id]),[[9,1780],[12,20290],[13,11900]]);
      await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
      await login(page,url,trace,def.floor);
      const saved = await trace.evt('Inventory');
      assert.deepEqual(saved.items?.map(i=>[i.slot,i.id,i.inlay?.codes]),after.items.map(i=>[i.slot,i.id,i.inlay?.codes]));
      npc = {equipment:1780,consumed:[20288,20289],pileConsumed:3,kept:[20290,11900],codes:['Aa','Aa','Ab'],verifiedRelog:true};
    } else if (def.kind === 'assistant-repair') {
      const tab = page.locator('#assistant-tab-items');
      await (await tab.count() ? tab : page.locator('#assistant-tab-character')).click();
      const card = page.locator('.assistant-tool').filter({has:page.getByRole('heading',{name:'宠物修复',exact:true})});
      await card.getByLabel('待修装备').selectOption('9');
      assert.deepEqual(await card.getByLabel('修复宠物').locator('option').evaluateAll(rows=>rows.map(row=>row.value)),['1']);
      assert.match(await card.getByLabel('待修装备').locator('option[value="9"]').textContent(),/耐久 50%/);
      const materials = card.getByLabel('修复材料');
      const choices = await materials.locator('option').evaluateAll(options=>options.map(option=>option.value));
      assert.deepEqual(choices.filter(Boolean),['10','12']);
      await materials.selectOption('10');
      await card.getByText(/消耗整格材料.*2/).waitFor();
      assert.ok(!trace.sent.some(m=>m.t==='PetSkillUse'));
      await card.getByRole('button',{name:'消耗材料并修复',exact:true}).click();
      await card.getByRole('status').filter({hasText:'耐久已恢复到 100%'}).waitFor();
      const requests = trace.sent.filter(m=>m.t==='PetSkillUse');
      assert.deepEqual(requests.map(m=>[m.pet,m.skill,m.data]),[[1,2,'9|10']]);
      const after = await trace.evt('Inventory',m=>m.items?.some(i=>i.slot===9&&i.id===1&&i.repair?.durability===200000));
      assert.deepEqual(after.items.map(i=>[i.slot,i.id]),[[9,1],[11,11900],[12,1638]]);
      await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
      await login(page,url,trace,def.floor);
      const saved = await trace.evt('Inventory');
      assert.deepEqual(saved.items?.map(i=>[i.slot,i.id,i.repair?.durability]),after.items.map(i=>[i.slot,i.id,i.repair?.durability]));
      npc = {repaired:1,material:11807,consumedPile:2,kept:[11900,1638],durability:200000,verifiedRelog:true};
    } else if (def.kind === 'assistant-refine') {
      const tab = page.locator('#assistant-tab-items');
      await (await tab.count() ? tab : page.locator('#assistant-tab-character')).click();
      const card = page.locator('.assistant-tool').filter({has:page.getByRole('heading',{name:'宠物精炼',exact:true})});
      await card.getByLabel('材料成分').selectOption('水晶');
      assert.equal(await card.getByRole('checkbox').count(),2);
      await card.getByRole('checkbox').nth(0).check();
      const begin = card.getByRole('button',{name:'消耗选中材料并精炼',exact:true});
      assert.ok(await begin.isDisabled());
      await card.getByRole('checkbox').nth(1).check();
      assert.ok(!trace.sent.some(m=>m.t==='PetSkillUse'));
      await begin.click();
      await card.getByRole('status').filter({hasText:'本服返回'}).waitFor();
      const request = trace.sent.filter(m=>m.t==='PetSkillUse');
      assert.deepEqual(request.map(m=>[m.pet,m.skill,m.data]),[[1,2,'9|10']]);
      const result = await trace.evt('PetSkillResult',m=>m.pet===1&&m.skill===2);
      assert.equal(result.ok,true);
      const after = await trace.evt('Inventory',m=>m.items?.length===2&&m.items.some(i=>i.merged));
      assert.equal(after.items.find(i=>i.slot===11)?.id,11900);
      const product = after.items.find(i=>i.merged);
      await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
      await login(page,url,trace,def.floor);
      const saved = await trace.evt('Inventory');
      assert.deepEqual(saved.items?.map(i=>[i.slot,i.id,i.pile??1,!!i.merged]),after.items.map(i=>[i.slot,i.id,i.pile??1,!!i.merged]));
      npc = {materials:[12000,12001],product:{id:product.id,slot:product.slot},kept:11900,verifiedRelog:true};
    } else if (def.kind === 'archive-shared-commands') {
      npc = await checkArchiveSharedCommands(page,trace,opts.archive);
    } else if (def.kind === 'assistant-auto-stats-timeout') {
      await page.locator('#assistant-tab-character').click();
      const card = page.locator('.assistant-tool').filter({has:page.getByRole('heading',{name:'自动加点',exact:true})});
      const enabled = card.getByRole('button',{name:'启用自动加点',exact:true});
      await card.getByLabel('体力目标').fill(String(initial.vital+1));
      await page.evaluate(() => {
        const net = window.sa.app.net;
        const send = net.send.bind(net);
        let pending;
        net.send = message => { if (message.t === 'StatUp') pending = message; else send(message); };
        window.deliverDelayedStat = () => { net.send = send; send(pending); };
      });
      await enabled.click();
      await card.getByRole('status').filter({hasText:'未收到加点回执，请先刷新角色资料。'}).waitFor();
      await page.evaluate(() => window.sa.app.net.send({t:'RoleRefreshReq',request:5001}));
      assert.ok((await trace.evt('RoleRefreshResult',m=>m.request===5001)).ok);
      await page.evaluate(() => window.deliverDelayedStat());
      await trace.evt('Status',m=>m.points===1&&m.vital===initial.vital+1);
      assert.ok(await enabled.isDisabled());
      await delay(1100);
      await page.getByRole('button',{name:'刷新角色资料',exact:true}).click();
      await page.getByText('角色、背包、宠物和任务记录已更新。',{exact:true}).waitFor();
      await enabled.click();
      await card.getByRole('status').filter({hasText:'已达到加点目标。'}).waitFor();
      assert.equal(trace.sent.filter(m=>m.t==='StatUp').length,1);
      npc = {delayedReceipt:true,correlatedRefresh:true,spent:1};
    } else if (def.kind === 'assistant-auto-stats') {
      const open = async () => {
        await page.locator('#assistant-tab-character').click();
        return page.locator('.assistant-tool').filter({has:page.getByRole('heading',{name:'自动加点',exact:true})});
      };
      const attributes = ['vital','str','tgh','dex'];
      const labels = ['体力目标','腕力目标','耐力目标','敏捷目标'];
      const first = await trace.evt('Status');
      assert.equal(first.points,4);
      const target = attributes.map(key => (first[key] ?? 0) + 1);
      const card = await open();
      for (const [i,label] of labels.entries()) await card.getByLabel(label).fill(String(target[i]));
      await card.getByRole('button',{name:'保存目标',exact:true}).click();
      assert.ok(!trace.sent.some(m => m.t === 'StatUp'));
      await card.getByRole('button',{name:'启用自动加点',exact:true}).click();
      await card.getByRole('status').filter({hasText:'已达到加点目标。'}).waitFor();
      const spent = trace.sent.filter(m => m.t === 'StatUp').map(m => m.stat ?? 0);
      assert.deepEqual(spent,[0,1,2,3]);
      const replies = trace.received.filter(m => m.t === 'Status').slice(1);
      assert.deepEqual(replies.map(m => m.points ?? 0),[3,2,1,0]);
      assert.deepEqual(attributes.map(key => replies.at(-1)[key] ?? 0),target);
      await card.getByLabel(labels[3]).fill(String(target[3]+1));
      await card.getByRole('button',{name:'启用自动加点',exact:true}).click();
      await card.getByRole('status').filter({hasText:'等待可用的升级点数。'}).waitFor();
      assert.deepEqual(trace.sent.filter(m=>m.t==='StatUp').map(m=>m.stat??0),spent);
      await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
      await login(page,url,trace,def.floor);
      const saved = await trace.evt('Status');
      assert.deepEqual(attributes.map(key => saved[key] ?? 0),target);
      const reopened = await open();
      for (const [i,label] of labels.entries()) assert.equal(await reopened.getByLabel(label).inputValue(),String(target[i]+Number(i===3)));
      assert.ok(await reopened.getByRole('button',{name:'启用自动加点',exact:true}).isEnabled());
      assert.ok(!trace.sent.some(m => m.t === 'StatUp'));
      npc = {spent,target,waitedWithNoPoints:true,verifiedRelog:true};
    } else if (def.kind === 'assistant-role-refresh') {
      await page.locator('#assistant-tab-character').click();
      const card = page.locator('.assistant-tool').filter({has:page.getByRole('heading',{name:'角色同步',exact:true})});
      const before = trace.received.length;
      const sent = trace.sent.length;
      await card.getByRole('button',{name:'刷新角色资料',exact:true}).click();
      await card.getByRole('status').filter({hasText:'角色、背包、宠物和任务记录已更新。'}).waitFor();
      const types = ['Status','Inventory','Pets','QuestLog','RoleRefreshResult'];
      assert.deepEqual(trace.received.slice(before).filter(m => types.includes(m.t)).map(m => m.t),types);
      const refresh = trace.sent.slice(sent).filter(m => m.t !== 'Ping');
      assert.deepEqual(refresh.map(m => m.t),['RoleRefreshReq']);
      const response = await trace.evt('RoleRefreshResult');
      assert.ok(response.ok);
      assert.equal(response.request,refresh[0].request);
      await page.evaluate(() => {
        window.sa.app.net.send({t:'RoleRefreshReq',request:1001});
        window.sa.app.net.send({t:'RoleRefreshReq',request:1002});
      });
      const limited = await trace.evt('RoleRefreshResult', m => m.request === 1002);
      assert.equal(Boolean(limited.ok),false);
      assert.equal(limited.message,'刷新太频繁，请稍后重试');
      npc = {requests:refresh.map(m => m.t),snapshots:types.slice(0,-1),rateLimitVerified:true};
    } else if (def.kind === 'assistant-guide-route') {
      await page.getByRole('tab',{name:'道具',exact:true}).click();
      const guide = page.locator('.assistant-tool').filter({has:page.getByRole('heading',{name:'宠物与道具来源',exact:true})});
      await guide.getByRole('searchbox',{name:'宠物或道具名称'}).fill('乌力');
      await guide.getByRole('button',{name:'查询',exact:true}).click();
      const {goal} = def;
      const row = guide.getByRole('listitem').filter({hasText:`参考点 (${goal.x}, ${goal.y})`});
      await row.getByRole('button',{name:'前往参考点',exact:true}).tap();
      const character = page.getByRole('tabpanel',{name:'角色',exact:true});
      const route = character.locator('.assistant-tool').filter({has:page.getByRole('heading',{name:'地图寻路',exact:true})});
      await route.getByRole('status').filter({hasText:'已到达目标。'}).waitFor();
      assert.equal(await route.getByLabel('地图号').inputValue(),String(goal.floor));
      const requests = trace.sent.filter(message => message.t==='QuestRouteReq');
      assert.deepEqual(requests.map(message => message.goal),[goal,goal]);
      const arrival = await trace.evt('QuestRouteResult',message => message.request===requests.at(-1).request);
      assert.deepEqual(arrival.origin,goal);
      initialMoves = trace.sent.filter(message => message.t==='Move').length;
      assert.ok(initialMoves > 0);
      await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
      await login(page,url,trace,def.relogFloor);
      assert.deepEqual(coordinates(await trace.evt('EnterFloor')),goal);
      npc = {source:'乌力',goal,initialMoves,verifiedRelog:true};
    } else if (def.kind === 'assistant-map-route') {
      const open = async () => {
        await page.locator('#assistant-tab-character').click();
        return page.locator('.assistant-tool').filter({has:page.getByRole('heading',{name:'地图寻路',exact:true})});
      };
      const card = await open();
      const {goal} = def;
      await card.getByText(/地图 1006 \(15, 22\)/).waitFor();
      await card.getByLabel('地图号').fill(String(goal.floor));
      await card.getByLabel('目标 X').fill(String(goal.x));
      await card.getByLabel('目标 Y').fill(String(goal.y));
      await card.getByLabel('收藏名称').fill('萨村入口');
      await card.getByRole('button',{name:'保存收藏',exact:true}).click();
      await card.getByRole('button',{name:'开始寻路',exact:true}).click();
      await card.getByRole('status').filter({hasText:'已到达目标。'}).waitFor();
      const requests = trace.sent.filter(m => m.t === 'QuestRouteReq');
      assert.deepEqual(requests.map(m => [m.quest ?? '',m.goal]), [['',goal],['',goal]]);
      const confirmed = trace.received.find(m => m.t === 'QuestRouteResult' && m.request === requests.at(-1).request);
      assert.equal(confirmed?.ok,true);
      assert.deepEqual(confirmed?.origin,goal);
      assert.equal((confirmed?.segments ?? []).length,0);
      initialMoves = trace.sent.filter(m => m.t === 'Move').length;
      assert.ok(initialMoves > 0);
      await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
      await login(page,url,trace,goal.floor);
      assert.deepEqual(coordinates(await trace.evt('EnterFloor')),goal);
      const reopened = await open();
      await reopened.getByLabel('路线收藏').selectOption({label:`萨村入口 · ${goal.floor} (${goal.x}, ${goal.y})`});
      assert.equal(await reopened.getByLabel('地图号').inputValue(),String(goal.floor));
      assert.equal(await reopened.getByLabel('目标 X').inputValue(),String(goal.x));
      assert.equal(await reopened.getByLabel('目标 Y').inputValue(),String(goal.y));
      npc = {goal,initialMoves,bookmark:'萨村入口',verifiedRelog:true};
    } else if (def.kind === 'stw-call') {
      const {scanStwScript} = require('./stw-script.ts');
      const {candidate} = scanStwScript('调用 宣传语\n调用 宣传语\n结束\n标记 宣传语\n对话 桥头集合 2\n返回');
      assert.ok(candidate);
      const visited = await executeCompiledArchive(page,candidate);
      assert.deepEqual(visited,[1,4,5,6,2,4,5,6,3]);
      await trace.evt('ChatMsg',m => m.text==='桥头集合' && m.color===2);
      const chats = trace.sent.filter(m => m.t === 'Chat');
      assert.deepEqual(chats.map(m => [m.text,m.color]),[['桥头集合',2],['桥头集合',2]]);
      npc = {visited,chatCount:chats.length};
    } else if (def.kind === 'guide-native-progress') {
      npc = await checkGuideNativeProgress(page,trace,opts.archive);
    } else if (def.kind==='assistant-mail-shortcut') {
      await page.locator('#assistant-open').click();
      await page.locator('#assistant-tab-pets').click();
      const shortcut=page.getByRole('button',{name:'名片与宠物邮件',exact:true});
      assert.ok(await shortcut.isEnabled());
      await shortcut.click();
      await page.waitForFunction(()=>window.sa?.screen?.menus?.mail?.open===true);
      assert.equal(await page.locator('#assistant').isHidden(),true);
      assert.ok(!trace.sent.some(m=>['PetMail','MailSend','CardExchange','CardDelete'].includes(m.t)));
      npc={shortcut:'名片与宠物邮件',disabledBeforeLogin:true,opened:true,drawerClosed:true,noOutboundMail:true};
    } else if (def.kind==='geya-refill') {
      geyaRefill=await checkGeyaRefill(page,trace,def);
      initialMoves=trace.sent.filter(m=>m.t==='Move').length;
      if(def.relogFloor !== undefined) {
        await page.close(); page=await context.newPage(); trace=traceSocket(page,errors,port);
        await login(page,url,trace,def.relogFloor);
        assert.equal(shellCount(await trace.evt('Inventory')),geyaRefill.shells);
        assert.equal((await trace.evt('QuestLog')).quests?.find(q=>q.id===6)?.state,def.questState);
        geyaRefill.verifiedRelog=true;
      }
    } else if (def.kind === 'stw-undersea-clicks' || def.kind === 'stw-maze-click') {
      fixedWarp=await (def.kind === 'stw-maze-click' ? checkMazeClick(page,trace,opts,def) : checkUnderseaClicks(page,trace,opts));
      initialMoves=trace.sent.filter(m=>m.t==='Move').length;
      await page.close(); page=await context.newPage(); trace=traceSocket(page,errors,port);
      await login(page,url,trace,def.relogFloor);
      assert.deepEqual(coordinates(await trace.evt('EnterFloor')),fixedWarp.destination);
      fixedWarp.verifiedRelog=true;
    } else if (def.kind === 'assa-archive-chat-color') {
      chatColor=await checkAssaArchiveChatColor(page,trace,opts);
    } else if (def.kind==='stw-implicit-warp-airline') {
      archiveStw=await checkImplicitAirlineWarp(page,trace,opts);
      initialMoves=archiveStw.moves;
      await page.close(); page=await context.newPage(); trace=traceSocket(page,errors,port);
      await login(page,url,trace,def.relogFloor);
      assert.deepEqual(coordinates(await trace.evt('EnterFloor')),archiveStw.destination);
      archiveStw.verifiedRelog=true;
    } else if (def.kind.startsWith('stw-warp-retry') || def.kind==='stw-warp-wrong-floor' || def.kind==='stw-warp-wrong-start') {
      archiveStw=await checkWarpRetry(page,trace,def);
      initialMoves=trace.sent.filter(m=>m.t==='Move').length;
      if(def.relogFloor !== undefined) {
        await page.close(); page=await context.newPage(); trace=traceSocket(page,errors,port);
        await login(page,url,trace,def.relogFloor);
        assert.deepEqual(coordinates(await trace.evt('EnterFloor')),archiveStw.destination);
        archiveStw.verifiedRelog=true;
      }
    } else if (def.kind === 'abu-water-purchase-probe') {
      const initialInventory=await trace.evt('Inventory'), initialStatus=await trace.evt('Status');
      assert.equal(initialInventory.gold,500);
      assert.equal(initialStatus.mp??0,0);
      const phrase='给我力量吧神圣之水啊发出耀眼的光芒吧', seller='阿布之泉的卖水人';
      assert.deepEqual(await executeFixtureScript(page,`say ${phrase}\nwaitdlg ${seller},1,5\nbuy 1,1\nend`),[1,2,3,4]);
      const shop=await trace.evt('ShopWindow',m=>m.title===seller&&m.mode==='buy');
      assert.deepEqual(shop.items.map(({name,price})=>[name,price]),[['阿布的水',100]]);
      const bought=await trace.evt('Inventory',m=>m.gold===400&&m.items?.some(item=>item.id===2400));
      assert.deepEqual(trace.sent.filter(m=>m.t==='NpcWindowReply').map(({data})=>data),['1|1']);
      const slot=bought.items.find(item=>item.id===2400).slot;
      await page.evaluate(slot=>window.sa.app.net.send({t:'ItemUse',slot,target:0}),slot);
      const recovered=await trace.evt('Status',m=>m.mp>=90&&m.mp<=110);
      await trace.evt('Inventory',m=>m.gold===400&&!m.items?.some(item=>item.id===2400));
      purchase={shop:shop.title,item:2400,goldBefore:500,goldAfter:400,mpBefore:0,mpAfter:recovered.mp,consumed:1};
    } else if (def.kind === 'stw-ab-step') {
      archiveStw=await checkAbStep(page,trace,def);
      initialMoves=archiveStw.moves;
      await page.close(); page=await context.newPage(); trace=traceSocket(page,errors,port);
      await login(page,url,trace,def.relogFloor);
      assert.deepEqual(coordinates(await trace.evt('EnterFloor')),archiveStw.destination);
      archiveStw.verifiedRelog=true;
    } else if (def.kind === 'stw-buy') {
      purchase=await checkStwBuy(page,trace,def,opts);
      if(def.relogFloor !== undefined) {
        await page.close(); page=await context.newPage(); trace=traceSocket(page,errors,port);
        await login(page,url,trace,def.relogFloor);
        const saved=await trace.evt('Inventory');
        assert.equal(saved.gold,purchase.goldAfter);
        assert.deepEqual(saved.items.filter(item=>item.id===purchase.item).map(item=>item.pile),[1]);
        if (purchase.archive?.destination) assert.deepEqual(coordinates(await trace.evt('EnterFloor')),purchase.archive.destination);
        purchase.verifiedRelog=true;
      }
    } else if (def.kind === 'stw-count') {
      itemCount=await checkStwCount(page,trace,def);
    } else if (def.kind === 'stw-conditional-warp') {
      archiveStw=await checkStwConditionalWarp(page,trace,def,opts.archive);
      initialMoves=trace.sent.filter(m=>m.t==='Move').length;
      await page.close(); page=await context.newPage(); trace=traceSocket(page,errors,port);
      await login(page,url,trace,def.relogFloor);
      assert.deepEqual(coordinates(await trace.evt('EnterFloor')),archiveStw.destination);
    } else if (def.kind === 'stw-legacy-gate') {
      archiveStw=await checkStwLegacyGate(page,trace,def,opts);
      initialMoves=trace.sent.filter(m=>m.t==='Move').length;
      if(def.relogFloor !== undefined) {
        await page.close(); page=await context.newPage(); trace=traceSocket(page,errors,port);
        await login(page,url,trace,def.relogFloor);
        assert.deepEqual(coordinates(await trace.evt('EnterFloor')),archiveStw.destination);
        archiveStw.verifiedRelog=true;
      }
    } else if (def.kind === 'stw-fixed-warp') {
      if(def.ticket) assert.ok((await trace.evt('Inventory')).items.some(i=>i.id===2549));
      fixedWarp=await checkFixedWarp(page,trace,def);
      initialMoves=trace.sent.filter(m=>m.t==='Move').length;
      if(def.relogFloor !== undefined) {
        await page.close();
        page=await context.newPage(); trace=traceSocket(page,errors,port);
        await login(page,url,trace,def.relogFloor);
        assert.deepEqual(coordinates(await trace.evt('EnterFloor')),fixedWarp.destination);
        if(def.ticket) assert.ok((await trace.evt('Inventory')).items.some(i=>i.id===2549));
        fixedWarp.verifiedRelog=true;
      }
    } else if (def.kind === 'stw-guard-battle' || def.kind === 'stw-guard-deny') {
      fightGuard=await checkBattleGuard(page,trace,def,opts);
      initialMoves=trace.sent.filter(m=>m.t==='Move').length;
      if (def.kind === 'stw-guard-battle') {
        await page.close();
        page=await context.newPage(); trace=traceSocket(page,errors,port);
        await login(page,url,trace,def.relogFloor);
        assert.deepEqual(coordinates(await trace.evt('EnterFloor')),fightGuard.destination);
        fightGuard.verifiedRelog=true;
      }
    } else if (def.kind === 'stw-guard') {
      guardRun=await checkStwGuard(page,trace,def);
      initialMoves=trace.sent.filter(m=>m.t==='Move').length;
      if (def.relogFloor !== undefined) {
        await page.close();
        page=await context.newPage(); trace=traceSocket(page,errors,port);
        await login(page,url,trace,def.relogFloor);
        assert.deepEqual(coordinates(await trace.evt('EnterFloor')),def.guard.destination);
        assert.equal((await trace.evt('Inventory')).gold,guardRun.goldAfter);
        guardRun.verifiedRelog=true;
      }
    } else if (def.kind.startsWith('noenemy-')) {
      noEnemy = await checkNoEnemyAmulet(page,trace,def);
      initialMoves=trace.sent.filter(m=>m.t==='Move').length;
      assert.ok(!trace.sent.some(m=>m.t==='GmCommand'));
      assert.ok(!trace.received.some(m=>m.t==='PosCorrect' || m.t==='GmMenu'));
      if (def.kind === 'noenemy-assa') {
        await page.close();
        page = await context.newPage(); trace = traceSocket(page,errors,port);
        await login(page,url,trace,def.relogFloor);
        assert.deepEqual((await trace.evt('Inventory')).items.filter(item=>item.id===18546).map(item=>item.slot),[3]);
        await trace.evt('ChatMsg',m=>/一道奇异的光芒隐藏了你的行踪/.test(m.text));
        assert.deepEqual(await executeFixtureScript(page,'useitem ?不遇到敌人\nend'),[1,2]);
        await delay(100);
        assert.ok(!trace.sent.some(m=>m.t==='ItemUse'));
        assert.ok(!trace.sent.some(m=>m.t==='GmCommand'));
        noEnemy.verifiedRelogAndIdempotence=true;
      }
    } else if (def.kind === 'trial-stacking') {
      const slots = m => (m.items ?? []).map(i=>[i.slot,i.id,i.pile]).sort((a,b)=>a[0]-b[0]);
      const exact = want => m => JSON.stringify(slots(m)) === JSON.stringify(want);
      const clickGame = async id => {
        await page.waitForFunction(id => window.sa?.ui.hits.some(hit => hit.id === id), id, {timeout:5000});
        await clickHit(page,id);
      };
      assert.deepEqual(slots(await trace.evt('Inventory')), [[19,1721,1],[20,1721,1]]);
      await page.locator('#assistant-tab-tasks').click();
      await page.getByRole('button',{name:'试运行',exact:true}).click();
      const search = page.getByRole('searchbox',{name:'搜索任务',exact:true});
      await search.fill('叠加3个-10格');
      await page.getByRole('button',{name:'试运行叠加3个-10格',exact:true}).click();
      const status=page.locator(questStatus), resume=page.getByRole('button',{name:'继续任务',exact:true}), stop=page.getByRole('button',{name:'停止任务',exact:true});
      await status.filter({hasText:'空出道具栏1-10位'}).waitFor({timeout:8000});
      await resume.waitFor({state:'visible',timeout:5000});
      assert.ok(await stop.isEnabled());
      const msgText=await status.textContent();
      assert.equal(trace.sent.filter(m=>m.t==='ItemMove').length,0);
      await resume.click();
      await delay(1700);
      assert.ok(await stop.isEnabled(),'Script did not remain running on empty slot 1');
      assert.equal(trace.sent.filter(m=>m.t==='ItemMove').length,0,'Script moved an item while slot 1 was empty');
      await search.evaluate(el=>el.blur());
      await clickGame('tb-item');
      await page.waitForFunction(()=>window.sa?.screen?.menus?.items?.open===true,null,{timeout:5000});
      await clickGame('inv-19'); await delay(100); await clickGame('inv-9');
      await trace.evt('Inventory',exact([[9,1721,1],[20,1721,1]]),8000);
      await trace.evt('Inventory',exact([[10,1721,1],[20,1721,1]]),8000);
      await clickGame('inv-20'); await delay(100); await clickGame('inv-9');
      await trace.evt('Inventory',exact([[9,1721,1],[10,1721,1]]),8000);
      await trace.evt('Inventory',exact([[10,1721,1],[11,1721,1]]),8000);
      const moveFrames=trace.sent.filter(m=>m.t==='ItemMove').map(m=>[m.from,m.to]);
      assert.deepEqual(moveFrames.slice(0,3),[[19,9],[9,10],[20,9]]);
      assert.ok(moveFrames.slice(3).every(([from,to])=>from===9 && (to===10 || to===11)));
      assert.deepEqual(moveFrames.at(-1),[9,11]);
      await stop.click();
      await waitFor(()=>stop.isDisabled(),'trial stop',5000);
      const count=trace.sent.filter(m=>m.t==='ItemMove').length;
      await delay(1100);
      assert.equal(trace.sent.filter(m=>m.t==='ItemMove').length,count,'Item movement continued after stop');
      assert.ok(!trace.sent.some(m=>m.t==='GmCommand'));
      trial={title:'叠加3个-10格',msgText,waitedEmptyMs:1700,itemId:1721,moveFrames,finalSlots:[[10,1721,1],[11,1721,1]],stopped:true};
      await page.close(); page=await context.newPage(); trace=traceSocket(page,errors,port);
      await login(page,url,trace,def.relogFloor);
      assert.deepEqual(slots(await trace.evt('Inventory')),[[10,1721,1],[11,1721,1]]);
    } else if (def.kind === 'nearpos-dodo-after-delay' || def.kind === 'nearpos-blue-turtle') {
      const blueTurtle = def.kind === 'nearpos-blue-turtle';
      const title = blueTurtle ? '蓝龟-水城' : '找机暴—多多(加加出发)';
      const quest = blueTurtle ? 'trial-28de238de0f7593fd7834eef' : 'trial-a55eea7220fedb233fc068f6';
      const destination = blueTurtle ? {floor:7200,x:18,y:47} : {floor:200,x:570,y:378};
      await page.locator('#assistant-tab-tasks').click();
      const tasks=page.locator('#assistant-tasks');
      await tasks.getByRole('button',{name:'试运行',exact:true}).click();
      await tasks.getByRole('searchbox',{name:'搜索任务',exact:true}).fill(title);
      if (blueTurtle) await tasks.getByText(/开跑前请在战斗设置里选好捕捉目标/).waitFor();
      const startedAt=Date.now();
      await tasks.getByRole('button',{name:'试运行'+title,exact:true}).click();
      const request=await waitFor(()=>trace.sent.find(message=>message.t==='QuestRouteReq'&&message.quest===quest),'route checkpoint request',10000);
      if (!blueTurtle) assert.ok(request.receivedAt-startedAt>=900,'The original opening delay was skipped');
      const route=await trace.evt('QuestRouteResult',message=>message.request===request.request);
      const origin={floor:def.floor,x:def.x,y:def.y};
      assert.ok(route.ok,route.message);
      assert.deepEqual(route.origin,origin);
      assert.deepEqual(route.segments?.at(-1)?.to??route.origin,origin);
      const landing=coordinates(await trace.evt('EnterFloor',message=>message.floor===destination.floor,30000));
      assert.deepEqual(landing,destination);
      const stop=tasks.getByRole('button',{name:'停止任务',exact:true});
      if (blueTurtle) {
        const end = {floor:60009,x:33,y:71};
        await waitForPreset(stop,page.locator(questStatus),'脚本执行结束 · 地图 60009（33,71）',240000);
        assert.deepEqual(trace.received.filter(m=>m.t==='EnterFloor').map(m=>m.floor),[7203,7200,702,60009]);
        await page.getByRole('tab',{name:'战斗',exact:true}).click();
        assert.equal(await page.getByRole('button',{name:'自动抓宠',exact:true}).getAttribute('aria-pressed'),'true');
        initialMoves=trace.sent.filter(m=>m.t==='Move').length;
        assert.ok(!trace.received.some(m=>m.t==='PosCorrect'));
        await page.close();
        page=await context.newPage(); trace=traceSocket(page,errors,port);
        await login(page,url,trace,end.floor);
        assert.deepEqual(coordinates(await trace.evt('EnterFloor')),end);
        trial={title,origin,checkpoint:origin,landing,destination:end,completedRoute:true};
      } else {
        await stop.click();
        await waitFor(()=>stop.isDisabled(),'route stopped after the first exit');
        trial={title,origin,checkpoint:origin,landing,stoppedAfterExit:true};
      }
    } else if (def.kind === 'nearpos-dana-ui') {
      const title = '找机暴—达那';
      await page.locator('#assistant-tab-tasks').click();
      const tasks = page.locator('#assistant-tasks');
      await tasks.getByRole('button',{name:'试运行',exact:true}).click();
      await tasks.getByRole('searchbox',{name:'搜索任务',exact:true}).fill(title);
      await tasks.locator('.assistant-quest-card').filter({has:page.getByRole('heading',{name:title,exact:true})})
        .getByRole('button',{name:'查看攻略',exact:true}).waitFor();
      await tasks.getByRole('button',{name:'试运行'+title,exact:true}).click();
      if (def.missingFeather) {
        await page.locator(questStatus).filter({hasText:/背包中没有唯一匹配的道具/}).waitFor({timeout:10000});
        assert.ok(!trace.sent.some(m=>['ItemUse','QuestRouteReq','Move'].includes(m.t)));
        trial={title,missingFeatherStopped:true};
      } else {
        const request = await waitFor(()=>trace.sent.find(m=>m.t==='QuestRouteReq' && m.quest.startsWith('trial-')),'Dana checkpoint request',15000);
        const route = await trace.evt('QuestRouteResult',m=>m.request===request.request,10000);
        assert.equal(route.ok,true,route.message);
        const target = route.segments.at(-1)?.to ?? route.origin;
        assert.deepEqual(route.origin,def.useFeather?{floor:5106,x:20,y:36}:{floor:5106,x:def.x,y:def.y});
        assert.equal(target.floor,5106);
        assert.ok(route.segments.every(s=>s.kind==='walk' && s.from.floor===5106 && s.to.floor===5106));
        const following = coordinates(await trace.evt('EnterFloor',m=>m.floor===5100,45000));
        assert.deepEqual(following,{floor:5100,x:22,y:31});
        const uses = trace.sent.filter(m=>m.t==='ItemUse');
        assert.deepEqual(uses.map(m=>m.slot),def.useFeather?[9]:[]);
        if (def.useFeather) {
          const inventory = await trace.evt('Inventory',m=>!(m.items ?? []).some(i=>i.id===13067));
          assert.ok(!inventory.items?.some(i=>i.slot===9));
          const routeIndex=trace.timeline.findIndex(frame=>frame.direction==='sent' && frame.message.t==='QuestRouteReq' && frame.message.request===request.request);
          const arrivalIndex=trace.timeline.findIndex(frame=>frame.direction==='received' && frame.message.t==='EnterFloor' && frame.message.floor===5106);
          assert.ok(arrivalIndex>=0 && routeIndex>arrivalIndex);
        } else {
          assert.ok(trace.received.findLast(m=>m.t==='Inventory').items.some(i=>i.id===13067));
        }
        const stop=tasks.getByRole('button',{name:'停止任务',exact:true});
        trial={title,origin:route.origin,checkpoint:target,following,feathersUsed:uses.length};
        if (def.entire) {
          await waitForPreset(stop,page.locator(questStatus),'脚本执行结束 · 地图 300（212,63）',240000);
          assert.deepEqual(trace.received.filter(m=>m.t==='EnterFloor').map(m=>m.floor),[5106,5100,300,30201,30202,30203,30204,30205,300]);
          await page.close(); page=await context.newPage(); trace=traceSocket(page,errors,port);
          await login(page,url,trace,300);
          const destination=coordinates(await trace.evt('EnterFloor'));
          assert.deepEqual(destination,{floor:300,x:212,y:63});
          trial={...trial,destination,verifiedRelog:true};
        } else {
          await stop.click();
        }
      }
    } else if (def.kind === 'nearpos-ui') {
      await page.locator('#assistant-tab-tasks').click();
      await page.getByRole('button',{name:'试运行',exact:true}).click();
      await page.getByRole('searchbox',{name:'搜索任务',exact:true}).fill('找机暴—鱼村');
      await page.getByRole('button',{name:'试运行找机暴—鱼村',exact:true}).click();
      const req=await waitFor(()=>trace.sent.find(m=>m.t==='QuestRouteReq' && m.quest==='trial-e7c26f1dffd7e8a583929ae0'),'nearpos request',8000);
      const route=await trace.evt('QuestRouteResult',m=>m.request===req.request,8000);
      assert.equal(route.ok,true,route.message);
      const checkpoint=await page.evaluate(async ({quest,candidate}) => {
        const entry=document.querySelector('script[type="module"][src*="dist/main.js"]').src;
        const {trialScripts}=await import(new URL('./quest-trial-catalog.js',entry));
        return trialScripts.find(t=>t.id===quest)?.nearpos?.checkpoints[candidate];
      },{quest:req.quest,candidate:route.candidate});
      assert.ok(checkpoint,'Server candidate must reference the compiled trial checkpoint');
      assert.deepEqual({floor:checkpoint.floor,x:checkpoint.x,y:checkpoint.y},def.goal);
      assert.deepEqual(route.origin,{floor:def.floor,x:def.x,y:def.y});
      assert.deepEqual(route.segments.at(-1)?.to ?? route.origin,def.goal);
      await page.locator(questStatus).filter({hasText:'脚本执行结束 · 地图 2030（64,16）'}).waitFor({timeout:120000});
      const destination=await page.evaluate(()=>({floor:window.sa.field.floor,x:window.sa.field.self.x,y:window.sa.field.self.y}));
      assert.deepEqual(destination,{floor:2030,x:64,y:16});
      assert.deepEqual(trace.received.filter(m=>m.t==='EnterFloor').map(m=>m.floor),def.floors);
      assert.ok(!trace.received.some(m=>m.t==='PosCorrect'||m.t==='GmMenu'||m.t==='BattleStart'));
      assert.ok(!trace.sent.some(m=>m.t==='GmCommand'||m.t==='Talk'||m.t==='Chat'||m.t==='ItemMove'));
      initialMoves=trace.sent.filter(m=>m.t==='Move').length;
      trial={title:'找机暴—鱼村',entry:route.origin,candidate:route.candidate,checkpoint:def.goal,destination,floors:def.floors,moves:initialMoves};
      await page.close();page=await context.newPage();trace=traceSocket(page,errors,port);
      await login(page,url,trace,2030);assert.deepEqual(coordinates(await trace.evt('EnterFloor')),destination);
    } else if (def.kind === 'trial') {
      trial = await checkTrial(page, trace, def);
      initialMoves = trial.moves;
      if (def.relogFloor !== undefined) {
        await page.close();
        page = await context.newPage(); trace = traceSocket(page, errors, port);
        await login(page,url,trace,def.relogFloor);
        assert.deepEqual(coordinates(await trace.evt('EnterFloor')), trial.destination);
      }
    } else if (def.kind === 'archive-stw-probe') {
      archiveStw = await checkStwProbe(page, trace, probe);
      initialMoves = archiveStw.moves;
      await page.close();
      page = await context.newPage(); trace = traceSocket(page, errors, port);
      await login(page,url,trace,def.relogFloor);
      assert.deepEqual(coordinates(await trace.evt('EnterFloor')), archiveStw.destination);
    } else if (def.kind === 'stw-auto-escape') {
      stwAutoEscape = await checkStwAutoEscape(page, trace);
    } else if (def.kind === 'stw-auto-escape-stop') {
      stwAutoEscape = await checkStwAutoEscapeStop(page, trace);
    } else if (def.kind === 'archive-stw') {
      archiveStw = await checkMarinasArchive(page, trace, opts.stwProgram);
    } else if (def.kind === 'moveitem-assa') {
      inventoryMove = await checkAssaMoveItem(page, trace);
      await page.close();
      page = await context.newPage(); trace = traceSocket(page, errors, port);
      await login(page, url, trace, def.relogFloor);
      assert.deepEqual(movedSlots(await trace.evt('Inventory')), movedItemResult);
    } else if (def.kind === 'trial-assa-consumables') {
      consumable = await checkTrialConsumables(page, trace);
      await page.close();
      page = await context.newPage(); trace = traceSocket(page, errors, port);
      await login(page, url, trace, def.relogFloor);
      assert.deepEqual(consumableSlots(await trace.evt('Inventory')), []);
    } else if (def.kind === 'consumable-assa') {
      consumable = await checkAssaConsumables(page, trace);
      await page.close();
      page = await context.newPage(); trace = traceSocket(page, errors, port);
      await login(page, url, trace, def.relogFloor);
      assert.deepEqual(consumableSlots(await trace.evt('Inventory')), consumableRemaining);
    } else if (def.kind === 'chat-color-stw') {
      chatColor = await checkStwChatColor(page, trace);
    } else if (def.kind === 'shop-say') {
      shop = await checkShopSay(page, trace);
    } else if (def.kind === 'shop-buy' || def.kind === 'warp-item') {
      purchase = await checkShopBuy(page, trace, def.gold, def.stoneBranch);
      if (def.kind === 'warp-item') {
        purchase.warp = await checkWarpItem(page, trace, def.stwItemSyntax);
        initialMoves = trace.sent.filter(m => m.t === 'Move').length;
        assert.ok(!trace.received.some(m => m.t === 'PosCorrect' || m.t === 'GmMenu'));
        assert.ok(!trace.sent.some(m => m.t === 'GmCommand'));
        await page.close();
        page = await context.newPage(); trace = traceSocket(page, errors, port);
        await login(page,url,trace,def.relogFloor);
        const arrival = await trace.evt('EnterFloor', m => m.floor === def.relogFloor);
        assert.deepEqual({x:arrival.x,y:arrival.y},{x:45,y:53});
        assert.ok(!(await trace.evt('Inventory')).items?.some(item => item.id === 13065));
      }
    } else if (def.kind === 'npc-assa') {
      npc = await checkNpcAssa(page, trace);
    } else if (def.kind === 'npc-lines-assa') {
      npc = await checkNpcLinesAssa(page, trace);
    } else if (def.kind === 'npc-pages-assa') {
      let empty;
      if (def.archiveEmpty) {
        const sha256 = '916f8c7906ced2f3cccae7df61165920f799d7d3d42e422bbd29e4bfb62fea99';
        const original = opts.archive?.files.find(f=>f.group==='assa' && f.sha256===sha256);
        empty = original?.lines.find(line=>line.line===61)?.source;
        assert.equal(empty,'waitdlg ,1,5');
      }
      npc = await checkNpcPagesAssa(page, trace, empty);
    } else if (def.kind === 'npc-board-assa') {
      npc = await checkNpcBoardAssa(page, trace);
    } else if (def.kind === 'npc-yam-assa') {
      npc = await checkNpcYamAssa(page, trace);
    } else if (def.kind === 'pet-assa') {
      petScript = await checkPetAssa(page, trace);
      assert.ok(!trace.sent.some(m => m.t === 'GmCommand'));
      await page.close();
      page = await context.newPage(); trace = traceSocket(page, errors, port);
      await login(page,url,trace,def.relogFloor);
      const confirmed = await trace.evt('Pets');
      assert.equal(confirmed.pets.find(pet => (pet.slot ?? 0) === petScript.renamedSlot)?.freeName,petScript.name);
      assert.equal(confirmed.battle,petScript.battleSlot);
    } else if (def.kind === 'pet-batch') {
      petBatch = await checkPetBatch(page, trace);
      await page.close();
      page = await context.newPage(); trace = traceSocket(page, errors, port);
      await login(page,url,trace,def.relogFloor);
      const confirmed = await trace.evt('Pets');
      assert.ok(petBatch.every(({slot,name}) => confirmed.pets.some(pet => (pet.slot ?? 0) === slot && pet.freeName === name)));
    } else if (def.kind === 'turn-assa') {
      const watcher = await context.newPage(), observerTrace = traceSocket(watcher, errors, port);
      await login(watcher,url,observerTrace,def.floor,observer);
      turn = await checkAssaTurnAndQuick(page, trace, observerTrace);
    } else if (def.kind === 'mix-assa') {
      mix = await checkAssaMix(page, trace, def.mix);
      await page.close();
      page = await context.newPage(); trace = traceSocket(page, errors, port);
      await login(page,url,trace,def.relogFloor);
      const persisted = await trace.evt('Inventory', m => m.items?.length === 1 && m.items[0].id === mix.output.id);
      assert.equal(persisted.items[0].slot,mix.output.slot);
      assert.equal(persisted.items[0].merged,true);
    } else if (def.kind === 'marinus-seafood') {
      mix=await checkMarinasSeafood(page,trace,def);
      initialMoves=trace.sent.filter(m=>m.t==='Move').length;
      if(def.relogFloor !== undefined) {
        await page.close(); page=await context.newPage(); trace=traceSocket(page,errors,port);
        await login(page,url,trace,def.relogFloor);
        const saved=await trace.evt('Inventory');
        assert.equal(saved.gold??0,mix.goldAfter); assert.equal(saved.items.length,1);
        assert.equal(saved.items[0].id,mix.output.id); assert.equal(saved.items[0].merged,true);
        mix.verifiedRelog=true;
      }
    } else if (def.kind === 'marinus-archive-recipe') {
      mix = await checkMarinasArchiveRecipe(page,trace,def);
      initialMoves = trace.sent.filter(m => m.t === 'Move').length;
      await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
      await login(page,url,trace,def.relogFloor);
      const saved = await trace.evt('Inventory');
      assert.equal(saved.gold,mix.goldAfter);
      assert.deepEqual(movedSlots(saved),mix.finalSlots);
      mix.verifiedRelog = true;
    } else if (def.kind === 'cucumber-juice') {
      mix = await checkCucumberJuice(page, trace, def);
      initialMoves = trace.sent.filter(message => message.t === 'Move').length;
      assert.ok(initialMoves > 0);
      await page.close();
      page = await context.newPage(); trace = traceSocket(page, errors, port);
      await login(page, url, trace, def.relogFloor);
      const saved = await trace.evt('Inventory');
      assert.equal(saved.gold ?? 0, mix.goldAfter);
      assert.equal(saved.items.length, 1);
      assert.equal(saved.items[0].id, mix.output.id);
      assert.equal(saved.items[0].merged, true);
    } else if (def.kind === 'geya') {
      geya = await checkGeya(page, trace, def);
      initialMoves = geya.moveCount;
      await page.close();
      page = await context.newPage(); trace = traceSocket(page, errors, port);
      await login(page, url, trace, def.relogFloor);
      const saved = await trace.evt('Inventory');
      assert.equal(shellCount(saved),1);
      assert.ok(saved.items.some(item => item.id === 1206));
      assert.ok((await trace.evt('Pets')).pets.some(pet => (pet.slot ?? 0) === geya.pet.slot && isGeyaReward(pet)));
      assert.deepEqual((await trace.evt('QuestLog')).quests.filter(quest => [6,7].includes(quest.id)).map(quest => quest.state), ['已完成','已完成']);
    } else if (def.kind === 'lumber') {
      lumber = await checkLumber(page, trace, def);
      initialMoves = lumber.moveCount;
      await page.close();
      page = await context.newPage(); trace = traceSocket(page, errors, port);
      await login(page, url, trace, def.relogFloor, user, 65);
      checkLumberReward(await trace.evt('Inventory'), lumber.initialGold);
      assert.ok((await trace.evt('QuestLog')).quests.some(quest => quest.id === 13 && quest.state === '已完成'));
    } else if (def.kind === 'fishing') {
      fishing = await checkFishing(page, trace, def);
      initialMoves = fishing.moveCount;
      await page.close();
      page = await context.newPage(); trace = traceSocket(page, errors, port);
      await login(page, url, trace, def.relogFloor, user, 65);
      const saved = await trace.evt('Inventory');
      checkFishingReward(saved);
      assert.equal(fishCount(saved,2574),fishing.remainderLines);
    } else if (def.kind === 'native-quest') {
      assert.ok(!(await trace.evt('QuestLog')).quests?.some(q => q.id === def.quest));
      const startBag = (await trace.evt('Inventory')).items ?? [];
      assert.ok(!startBag.some(i => def.rewards.includes(i.id)));
      assert.deepEqual(startBag.filter(i => def.consumed.includes(i.id)).map(i => i.id), def.supplied ?? []);
      if (def.pet) assert.ok(!(await trace.evt('Pets')).pets?.some(p => p.ext?.enemyId === def.pet));
      let controls = await beginNativeQuest(page, def);
      if (def.resumeAfter) {
        const pending = await trace.evt('Inventory', m => m.items?.some(i => i.id === def.resumeAfter), 120000);
        const itemFrame = trace.timeline.findIndex(frame => frame.message === pending);
        await waitFor(() => {
          const checked = trace.timeline.findIndex((frame, i) => i > itemFrame && frame.direction === 'sent' && frame.message.t === 'QuestReq');
          return checked > itemFrame && trace.timeline.slice(checked + 1).some(frame => frame.direction === 'received' && frame.message.t === 'QuestLog');
        }, 'server confirmation after answer-paper dialog');
        await controls.stop.click();
        await waitFor(() => controls.stop.isDisabled(), 'native quest stop after partial progress');
        await page.waitForFunction(() => !window.sa.field.questMoving(performance.now()));
        const stoppedFloor = trace.received.filter(m => m.t === 'EnterFloor').at(-1).floor;
        initialMoves = trace.sent.filter(m => m.t === 'Move').length;
        await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
        await login(page,url,trace,stoppedFloor);
        const afterLogout = await trace.evt('Inventory');
        assert.ok(!afterLogout.items?.some(i => i.id === def.resumeAfter), 'Answer paper is configured to disappear on logout');
        await trace.evt('QuestLog', m => m.quests?.some(q => q.id === def.quest && q.state === '进行中'));
        controls = await beginNativeQuest(page, def);
      }
      await waitForPreset(controls.stop, controls.status, def.expected, 540000);
      const poolReward = await checkNativeQuestRewards(trace, def);
      const battles = trace.received.filter(m => m.t === 'BattleStart' && m.event);
      if (def.guardRange) assert.ok(battles.length >= def.guardRange[0] && battles.length <= def.guardRange[1]);
      else assert.equal(battles.length, def.battles);
      const wins = trace.received.filter(m => m.t === 'BattleEnd' && m.result === 'win').length;
      const gathered = def.gathering?.map(region => region.item);
      if (gathered) {
        assert.ok(wins >= gathered.length);
        assert.ok(trace.sent.some(m => m.t === 'BattleCommand' && m.kind === 'attack'));
        await trace.evt('Inventory', m => def.consumed.every(id => m.items?.some(i => i.id === id)));
      } else assert.equal(wins, battles.length);
      const landed = point => trace.received.filter(m => m.t === 'EnterFloor' && m.floor === point.floor && m.x === point.x && m.y === point.y);
      if (battles.length) {
        assert.ok(battles.every(m => m.fighters.some(f => f.slot >= 10 && f.name === def.guard.name && f.sprite === def.guard.sprite)));
        if (def.arrival) assert.equal(landed(def.arrival).length, battles.length);
        assert.ok(trace.sent.some(m => m.t === 'BattleCommand' && m.kind === 'attack'));
      }
      if (def.gate) {
        const entries = landed(def.gate);
        assert.equal(entries.length, 1);
        if (def.battles) assert.ok(trace.received.indexOf(entries[0]) < trace.received.indexOf(battles[0]));
      }
      if (def.spokenGates) {
        const words = trace.sent.filter(m => m.t === 'Chat' && m.channel === 'near').map(m => m.text);
        assert.deepEqual(words, def.spokenGates.map(gate => gate.word));
        assert.ok(def.spokenGates.every(gate => landed(gate).length === 1));
      }
      assert.ok(!trace.received.some(m => m.t === 'PosCorrect' || m.t === 'GmMenu'));
      assert.ok(!trace.sent.some(m => m.t === 'GmCommand'));
      const moves = trace.sent.filter(m => m.t === 'Move').length;
      if (def.resumeAfter) {
        resumedMoves = moves;
        assert.ok(!trace.received.some(m => m.t === 'NpcWindow' && m.text.includes('依据此洞窟中散布的提示')));
        assert.ok(trace.received.some(m => m.t === 'Inventory' && m.items?.some(i => i.id === def.resumeAfter)));
      } else initialMoves = moves;
      assert.ok(initialMoves > 0);
      nativeQuest = { logId:def.quest, rewards:poolReward ? [...def.rewards, poolReward] : def.rewards, ...(def.pet ? {pet:def.pet} : {}),
        ...(def.resumeAfter ? {resumedAfter:def.resumeAfter} : {}), ...(gathered ? {gathered, wins} : {}),
        battles:battles.length, arrival:def.arrival, gate:def.gate };
      await page.close(); page = await context.newPage(); trace = traceSocket(page,errors,port);
      await login(page,url,trace,def.relogFloor,user,walkMs);
      assert.equal(await checkNativeQuestRewards(trace, def), poolReward);
      if (def.completedEvents) {
        const saved = execFileSync(opts.sqlite, [join(dir,'fixture.db'),
          `SELECT endevent FROM characters WHERE id=${Number(charId)}`], {encoding:'utf8'}).trim().split(',').map(Number);
        assert.ok(def.completedEvents.every(id => saved.includes(id)));
        nativeQuest.events = def.completedEvents;
      }
    } else if (def.kind === 'bandit') {
      assert.deepEqual(banditBag(await trace.evt('Inventory')), []);
      assert.ok(!(await trace.evt('QuestLog')).quests?.some(q => q.id === 9));
      let controls = await beginBandit(page, def);
      const enemies = banditEnemies.map(([sprite]) => sprite);
      let expectedReplies = [4,1,4,4,4,4,1];
      if (def.stopAfterFirst) {
        const trophy = await trace.evt('Inventory', m => banditBag(m).includes(2428), 180000);
        assert.deepEqual(banditBag(trophy),[2428,2431]);
        await controls.stop.click();
        await waitFor(() => controls.stop.isDisabled(),'task stopped after first trophy');
        initialMoves = trace.sent.filter(m => m.t === 'Move').length;
        assert.deepEqual(banditDefeated(trace), [enemies.shift()]);
        assert.deepEqual(trace.sent.filter(m => m.t === 'NpcWindowReply').map(m => m.button), [4,1,4]);
        assert.ok(!trace.received.some(m => m.t === 'PosCorrect'));
        await page.close();
        page = await context.newPage(); trace = traceSocket(page, errors, port);
        await login(page,url,trace,10701);
        assert.deepEqual(banditBag(await trace.evt('Inventory')),[2428,2431]);
        await trace.evt('QuestLog', m => m.quests?.some(q => q.id === 9 && q.state === '进行中'));
        controls = await beginBandit(page, def);
        expectedReplies = [4,4,4,1];
      }
      await waitForPreset(controls.stop, controls.status, '强盗洞窟已完成，获得萨顿家的秘药', 300000);
      await checkBanditResult(trace,enemies);
      assert.deepEqual(trace.sent.filter(m => m.t === 'NpcWindowReply').map(m => m.button), expectedReplies);
      const moves = trace.sent.filter(m => m.t === 'Move').length;
      if (def.stopAfterFirst) resumedMoves = moves;
      else initialMoves = moves;
      bandit = {moveCount:initialMoves + (resumedMoves ?? 0), defeated:banditEnemies.map(([sprite]) => sprite),
        reward:2450, completedQuest:9, skippedFirstOnResume:!!def.stopAfterFirst};
      await page.close();
      page = await context.newPage(); trace = traceSocket(page, errors, port);
      await login(page,url,trace,def.relogFloor);
      assert.deepEqual(banditBag(await trace.evt('Inventory')), [2450]);
      await trace.evt('QuestLog', m => m.quests?.some(q => q.id === 9 && q.state === '已完成'));
      controls = await beginBandit(page, def);
      await controls.status.filter({hasText:'可找柯奥村关怀老人的年轻人重置后再接'}).waitFor();
      assert.ok(!trace.sent.some(m => ['Move','Talk','NpcWindowReply'].includes(m.t)));
    } else if (def.kind === 'pet') {
      assert.equal((await trace.evt('Pets')).battle ?? 0,0);
      await page.locator('#assistant-tab-pets').click();
      await page.getByRole('button',{name:'打开宠物窗口',exact:true}).click(); await clickHit(page,'pet-auto-rotate');
      await page.getByRole('button',{name:'打开宠物窗口',exact:true}).click(); await page.locator('#assistant-tab-character').click();
      const encounter = page.locator('[data-assistant-action="encounter"]'); await encounter.click();
      const change = await waitFor(() => trace.sent.find(m => m.t === 'PetState' && m.automatic === true), 'automatic PetState');
      assert.equal(change.slot,1); await trace.evt('Pets', m => m.battle === 1 && m.pets.some(p => p.slot === 1));
      const move = await waitFor(() => trace.sent.find(m => m.t === 'Move'), 'movement after pet change');
      assert.ok(move.receivedAt >= change.receivedAt); assert.equal(trace.sent.filter(m => m.t === 'PetState' && m.automatic).length,1);
      await encounter.click();
    } else {
      await page.locator('#assistant-tab-tasks').click();
      const stop = page.getByRole('button',{name:'停止任务',exact:true}), status = page.locator(questStatus);
      if (def.alias) await page.getByRole('searchbox',{name:'搜索任务',exact:true}).fill(def.alias);
      await page.getByRole('button',{name:def.title,exact:true}).click();
      if (def.kind === 'scenic' || def.kind === 'travel') {
        const first = await trace.evt('QuestRouteResult', m => m.request === 1);
        assert.equal(first.ok,true,first.message);
        assert.ok(first.segments?.length > 0);
        if (def.entry) {
          assert.equal(first.candidate ?? 0,def.entry.candidate);
          assert.deepEqual(first.segments.at(-1).to,def.entry.goal);
          const confirmed = await trace.evt('QuestRouteResult', m => m.request === 2);
          assert.equal(confirmed.ok,true,confirmed.message);
          assert.equal(confirmed.candidate ?? 0,def.entry.candidate);
          assert.deepEqual(confirmed.origin,def.entry.goal);
          assert.equal(confirmed.segments?.length ?? 0,0);
        }
        if (def.pauseAt) {
          const resume = page.getByRole('button',{name:'继续任务',exact:true});
          await resume.waitFor({timeout:120000});
          assert.match(await status.textContent(),/脚本已暂停/);
          const position = await page.evaluate(() => {
            const field = window.sa.field;
            return {floor:field.floor,x:field.self.x,y:field.self.y};
          });
          assert.deepEqual(position,def.pauseAt);
          const sent = trace.sent.length;
          await delay(150);
          assert.ok(!trace.sent.slice(sent).some(message => message.t === 'Move'));
          await resume.click();
          await resume.waitFor({state:'hidden'});
        }
        await waitForPreset(stop, status, def.expected, def.kind === 'travel' ? 120000 : 30000);
        const terminal = await trace.evt('QuestRouteResult', m => m.request === 3);
        assert.deepEqual(terminal.origin, def.end);
        assert.ok(trace.sent.filter(m => m.t === 'Move').length >= def.minMoves);
        assert.ok(!trace.sent.some(m => m.t === 'Chat' || m.t === 'Talk' || m.t === 'NpcWindowReply'));
        if (def.floorSequence) assert.deepEqual(trace.received.filter(m => m.t === 'EnterFloor').map(m => m.floor), def.floorSequence);
      } else if (def.kind === 'battle') {
        await trace.evt('BattleStart', m => !m.watch && !m.event, 30000);
        await status.filter({hasText:'战斗中'}).waitFor({timeout:10000});
        const count = trace.sent.filter(m => m.t === 'Move').length; assert.equal(count,1);
        await delay(750); assert.equal(trace.sent.filter(m => m.t === 'Move').length,count);
        assert.ok(!trace.sent.some(m => m.t === 'BattleCommand'));
        for (let i=0; i<4 && !trace.received.some(m => m.t === 'BattleEnd'); i++) { await clickHit(page,'b-escape'); await delay(2200); }
        assert.equal((await trace.evt('BattleEnd')).result,'escape');
        await waitFor(() => trace.sent.filter(m => m.t === 'QuestRouteReq').length > 1,'route replan');
        const route = await trace.evt('QuestRouteResult',m => m.request === 2 && m.ok);
        assert.deepEqual(route.origin,{floor:1400,x:69,y:91});
        await waitFor(() => trace.sent.filter(m => m.t === 'Move').length > count,'movement after battle');
        await stop.click(); await status.filter({hasText:'已手动停止任务'}).waitFor();
      } else if (def.kind === 'resume') {
        await waitFor(async () => {
          const frame = trace.received.find(m => m.t === 'Inventory' && m.items?.some(i => i.id === def.checkpoint));
          if (frame) return frame;
          if (await stop.isDisabled()) throw Error(`Preset stopped before checkpoint: ${await status.textContent()}`);
          return undefined;
        }, 'intermediate item', 135000);
        await delay(650); await stop.click(); await status.filter({hasText:'已手动停止任务'}).waitFor();
        initialMoves = trace.sent.filter(m => m.t === 'Move').length;
        assert.ok(!trace.received.some(m => m.t === 'PosCorrect' || m.t === 'GmMenu'));
        assert.ok(!trace.sent.some(m => m.t === 'GmCommand'));
        await page.close(); const again = await context.newPage(), resumed = traceSocket(again,errors,port);
        page = again; trace = resumed;
        await login(again,url,resumed,def.resumeFloor); await resumed.evt('Inventory', m => m.items?.some(i => i.id === def.checkpoint));
        await again.locator('#assistant-tab-tasks').click(); await again.getByRole('button',{name:def.title,exact:true}).click();
        await waitForPreset(again.getByRole('button',{name:'停止任务',exact:true}), again.locator(questStatus), def.expected, 240000);
        await checkComplete(resumed,def);
        resumedMoves = resumed.sent.filter(m => m.t === 'Move').length;
        assert.equal(resumed.received.filter(m => m.t === 'NpcWindow' && m.text.includes('你能不能听听我的请求')).length,0);
        assert.ok(!resumed.received.some(m => m.t === 'PosCorrect' || m.t === 'GmMenu'));
      } else {
        await trace.evt('QuestRouteResult', m => m.request === 1 && m.ok && (def.naturalStart || m.segments?.length > 0));
        await waitForPreset(stop, status, def.expected, 180000);
        await checkComplete(trace,def);
        initialMoves = trace.sent.filter(m => m.t === 'Move').length;
        assert.ok(initialMoves >= def.minMoves);
        if (def.floorSequence) assert.deepEqual(trace.received.filter(m => m.t === 'EnterFloor').map(m => m.floor), def.floorSequence);
        if (def.relogFloor) {
          assert.ok(!trace.received.some(m => m.t === 'PosCorrect' || m.t === 'GmMenu'));
          assert.ok(!trace.sent.some(m => m.t === 'GmCommand'));
          await page.close();
          page = await context.newPage(); trace = traceSocket(page, errors, port);
          await login(page, url, trace, def.relogFloor);
          await checkComplete(trace, def);
          if (def.rewardText) await checkItemBranch(page, def.rewardText, true);
        }
      }
    }
    assert.ok(!trace.received.some(m => m.t === 'PosCorrect' || m.t === 'GmMenu'));
    assert.ok(!trace.sent.some(m => m.t === 'GmCommand')); assert.deepEqual(errors,[]);
    return {id,status:'passed',durationMs:Date.now()-started,scenario:def.kind,
      ...(def.naturalStart ? {naturalSpawn:{floor:def.floor,x:def.x,y:def.y}} : {prepositioned:{floor:def.floor,x:def.x,y:def.y}}),
      initialLevel:initial.level,
      encounter:def.kind === 'lumber' ? 'native region 88 groups and drops in a two-tile accelerated fixture'
        : def.kind === 'fishing' ? 'native tree and Jacra groups at controlled encounter and drop rates'
        : def.kind === 'bandit' ? 'three native NPC battles with original drops and no random encounters'
        : def.kind === 'native-quest' ? (def.gathering ? 'native encounter groups and drops in narrowed regions' : def.battles ? 'native NPC battles with no random encounters' : 'no encounters required')
        : def.kind === 'battle' || def.kind === 'assa-fight-round' || def.kind === 'assistant-capture-level' || def.kind.startsWith('stw-auto-escape') ? 'controlled first-step encounter'
        : def.nativeEncounter ? 'original encounter regions and normal rate' : 'disabled', initialSessionMoves:initialMoves ?? trace.sent.filter(m => m.t === 'Move').length,
      ...(resumedMoves !== null ? {resumedSessionMoves:resumedMoves} : {}),
      ...(def.relogFloor ? {verifiedAfterRelog:true} : {}),
      ...(def.rewardText ? {verifiedNameBranch:true} : {}),
      ...(shop ? {shop} : {}),
      ...(npc ? {npc} : {}),
      ...(purchase ? {purchase} : {}),
      ...(petScript ? {petScript} : {}),
      ...(petBatch ? {petBatch} : {}),
      ...(petMail ? {petMail} : {}),
      ...(captureRun ? {capture:captureRun} : {}),
      ...(turn ? {turn} : {}),
      ...(mix ? {mix} : {}),
      ...(geya ? {geya} : {}),
      ...(geyaRefill ? {geyaRefill} : {}),
      ...(lumber ? {lumber} : {}),
      ...(fishing ? {fishing} : {}),
      ...(bandit ? {bandit} : {}),
      ...(nativeQuest ? {nativeQuest} : {}),
      ...(inventoryMove ? {inventoryMove} : {}),
      ...(consumable ? {consumable} : {}),
      ...(noEnemy ? {noEnemy} : {}),
      ...(guardRun ? {guard:guardRun} : {}),
      ...(fightGuard ? {battleGuard:fightGuard} : {}),
      ...(fixedWarp ? {fixedWarp} : {}),
      ...(itemCount ? {itemCount} : {}),
      ...(archiveStw ? {archiveStw} : {}),
      ...(trial ? {trial} : {}),
      ...(chatColor ? {chatColor} : {}),
      ...(stwAutoEscape ? {stwAutoEscape} : {}),
      ...(def.end ? {destination:def.end} : {}),
      ...(def.entry ? {confirmedWaypoint:def.entry} : {}),
      ...(def.pauseAt ? {verifiedPause:def.pauseAt} : {}),
      ...(def.reward ? {reward:def.reward, consumed:def.consumed, completedEvents:def.events} : {})};
  } catch (error) {
    if (page && !page.isClosed()) {
      const state = await page.evaluate(statusSelector => ({
        floor:window.sa?.field?.floor, x:window.sa?.field?.self?.x, y:window.sa?.field?.self?.y,
        status:document.querySelector(statusSelector)?.textContent,
      }),questStatus).catch(() => null);
      writeFileSync(join(dir, 'diagnostic.json'), JSON.stringify({state, errors,
        sentTypes:trace?.sent.slice(-30).map(m => m.t), receivedTypes:trace?.received.slice(-30).map(m => m.t),
        recentRouteRequests:trace?.sent.filter(m => m.t === 'QuestRouteReq').slice(-3).map(({request,quest,goal}) => ({request,quest,goal})),
        recentMoves:trace?.sent.filter(m => m.t === 'Move').slice(-20).map(({x,y,dir}) => ({x,y,dir})),
        recentBattleStarts:trace?.received.filter(m => m.t === 'BattleStart').slice(-2).map(({event,fighters}) => ({event,fighters})),
        recentBattleCommands:trace?.sent.filter(m => m.t === 'BattleCommand').slice(-4).map(({kind,target}) => ({kind,target})),
        recentBattleResults:trace?.received.filter(m => m.t === 'BattleEnd').slice(-4).map(({result,items}) => ({result,items})),
        recentCorrections:trace?.received.filter(m => m.t === 'PosCorrect').slice(-20).map(({x,y,dir}) => ({x,y,dir}))}, null, 2));
      await page.screenshot({path:join(dir, 'failure.png'),timeout:5000}).catch(() => {});
    }
    throw error;
  } finally { try { if (browser) await browser.close(); } finally { await stopGame(proc); } }
}

function prepare(args) {
  const o = args.options, source = resolve(o['--source'] || process.cwd());
  const playwright = o['--playwright'] || process.env.STONEAGE_E2E_PLAYWRIGHT;
  const chrome = o['--chrome'] || process.env.STONEAGE_E2E_CHROME;
  if (!playwright || !chrome || !o['--out']) throw Error('Required: --out DIR and --playwright PATH / STONEAGE_E2E_PLAYWRIGHT, --chrome PATH / STONEAGE_E2E_CHROME');
  const archive = o['--stw-report'] ? JSON.parse(readFileSync(resolve(o['--stw-report']), 'utf8')) : null;
  const stwProbes = new Map((args.cases.includes(stwBatchCase) ? planStwProbes(archive) : []).map(probe => [probe.id,probe]));
  let stwProgram;
  if (args.cases.includes('marinas-manor-stw')) {
    const source = archive.files.find(file => file.group === 'stw' && file.status === 'candidate' &&
      file.path.endsWith('/Ⅳ渔村→渔村庄园.sec') && file.sha256 === '1927fb300f181f9840be60e707cf14facf73bb82081ad6df16028b97d27111e5');
    if (source?.candidate?.steps.length !== 28 ||
        !source.candidate.steps.every(step => ['waitmap','walk','say','end'].includes(step.kind))) throw Error('Expected the known 28-step archived Marinas route.');
    stwProgram = source.candidate;
  }
  const runDir = mkdtempSync(join(tmpdir(), 'stoneage-e2e-'));
  const client = o['--client'] ? resolve(o['--client']) : join(runDir,'client');
  if (!o['--client']) {
    cpSync(join(source,'client'), client, {recursive:true, filter: path => !path.includes('/dist/') && !path.endsWith('/dist')});
    execFileSync(process.execPath,[join(client,'build.mjs')],{cwd:source,stdio:'pipe'});
  }
  if (!existsSync(join(client,'dist','main.js'))) throw Error('Provided client must include a built dist/main.js');
  const server = o['--server'] ? resolve(o['--server']) : join(runDir,'saserver');
  if (!o['--server']) execFileSync(o['--go'] || process.env.STONEAGE_E2E_GO || 'go', ['build','-mod=readonly','-o',server,'./cmd/saserver'], {
    cwd:join(source,'server'), env:{...process.env,GOTOOLCHAIN:'local',GOPROXY:'off',GOSUMDB:'off'}, stdio:'pipe', timeout:180000,
  });
  let revision = null;
  try { revision = execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim(); } catch {}
  let release = null;
  try { release = JSON.parse(readFileSync(join(client, 'release.json'), 'utf8')); } catch {}
  const sha256 = path => createHash('sha256').update(readFileSync(path)).digest('hex');
  const artifactHashes = {clientMainSha256:sha256(join(client,'dist','main.js')), serverSha256:sha256(server)};
  return {source, runDir, client, server, revision, release, artifactHashes, stwProgram, stwProbes, archive, data:join(source,'gamedata'), assets:join(source,'assets'),
    chromium:require(resolve(playwright)).chromium, chrome:resolve(chrome), sqlite:o['--sqlite'] || process.env.STONEAGE_E2E_SQLITE || 'sqlite3'};
}
async function main() {
  if (process.argv.includes('--help')) {
    console.log('node client/tools/quest-e2e.cjs --out DIR --playwright PATH --chrome PATH [--source DIR] [--client BUILT_DIR] [--server BIN] [--go BIN] [--sqlite BIN] [--parallel 1..4] [--cases ID,ID] [--stw-report PATH for stw-candidates or marinas-manor-stw]'); return;
  }
  const args = parseArgs(process.argv.slice(2));
  if (!args.options['--out']) throw Error('Required: --out DIR');
  const out = resolve(args.options['--out']);
  mkdirSync(out,{recursive:true});
  const report = {schema:1, kind:'isolated-native-preset-e2e', startedAt:new Date().toISOString(), archiveCoverage:'not assessed; static syntax candidates are not E2E results', cases:[]};
  try {
    const opts = prepare(args);
    Object.assign(report,{source:opts.source,sourceRevision:opts.revision,client:opts.client,clientRelease:opts.release,server:opts.server,artifactHashes:opts.artifactHashes,runDir:opts.runDir,parallel:args.parallel});
    const cases = args.cases.flatMap(id => id === stwBatchCase ? [...opts.stwProbes.keys()] : [id]);
    report.cases = await runJobs(cases,args.parallel,async id => {
      process.stderr.write(`Starting ${id}\n`);
      try { const result = await runCase(id,opts); process.stderr.write(`${result.status} ${id}\n`); return result; }
      catch (error) { process.stderr.write(`Failed ${id}: ${error instanceof Error ? error.message : String(error)}\n`); throw error; }
    });
    for (const result of report.cases) {
      if (result.status !== 'skipped') result.artifacts = join(opts.runDir, result.id);
      const probe = opts.stwProbes.get(result.id);
      if (probe) result.archive = {path:probe.path,sha256:probe.sha256,start:probe.start,end:probe.end};
    }
    if (opts.stwProbes.size) {
      const entries = report.cases.filter(result => result.archive);
      report.archiveCoverage = {total:entries.length, passed:entries.filter(entry => entry.status === 'passed').length,
        failed:entries.filter(entry => entry.status === 'failed').length, skipped:entries.filter(entry => entry.status === 'skipped').length};
    }
    if (report.cases.some(c => c.status !== 'passed')) process.exitCode = 1;
  } catch (error) { report.error = error instanceof Error ? error.message : String(error); process.exitCode = 1; }
  report.finishedAt = new Date().toISOString();
  report.status = process.exitCode ? 'failed' : 'passed';
  const output = join(out,'quest-e2e-report.json'); writeFileSync(output,JSON.stringify(report,null,2)+'\n');
  console.log(output);
  if (report.error) console.error(report.error);
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
