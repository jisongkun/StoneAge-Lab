import { adultQuestScript, type AdultQuestState } from "./quest-adult.ts";
import { retryQuestRouteAfterBattle, runQuestRoute, runQuestSteps, runQuestWarp, type QuestPort } from "./quest-runner.ts";
import type { RoutePoint, S2CQuestRouteResult } from "./proto.gen.ts";
import { parseQuestProgram, type QuestStep } from "./quest-script.ts";
import { runQuestTrial, type QuestTrial } from "./quest-trial.ts";
import { archiveGuide, presetGuide } from "./quest-guides.ts";
import { trialScripts } from "./quest-trial-catalog.ts";
import { yamQuest, yamQuestScript } from "./quest-yam.ts";
import { herbQuest, herbQuestScript } from "./quest-herb.ts";
import { fiveBrothersChoices, runFiveBrothers } from "./quest-five-brothers.ts";
import { runDreamCave } from "./quest-dream-cave.ts";
import { dragonCaveRewards, runDragonCave } from "./quest-dragon-cave.ts";
import { runFireFestival } from "./quest-fire-festival.ts";
import { runFireWarrior, type FireWarriorHost } from "./quest-fire-warrior.ts";
import { runJohn } from "./quest-john.ts";
import { runMarju } from "./quest-marju.ts";
import { runSaltMine } from "./quest-salt-mine.ts";
import { hotelKatanCandidates, hotelKatanEnd } from "./quest-hotel-katan.ts";
import { samgirManorCandidates, samgirManorEnd, kakaraManorCandidates, kakaraManorEnd, marinasManorCandidates, marinasManorEnd } from "./quest-manors.ts";
import { samgirMarinasCandidates, samgirMarinasEnd } from "./quest-samgir-marinas.ts";
import { generatedTravelRoutes } from "./quest-generated-travel.ts";
import { jajaTamtamCandidates, samgirLoveTreeCandidates, samgirWhiteWolfCandidates, windManorCandidates, sigEdenCandidates } from "./quest-stw-routes.ts";
import { cookingRecipes, cookingResult, planCooking, runCooking } from "./quest-cucumber-juice.ts";
import { marinusCookingRecipes, marinusCookingShops } from "./quest-marinus-recipes.ts";
import { runGeyaShell, runGeyaCollectShells } from "./quest-geya-shell.ts";
import { runGeyaLetter } from "./quest-geya-letter.ts";
import { runLumber, type LumberRoute } from "./quest-lumber.ts";
import { farmLumber, lumberGatheringSpot } from "./quest-lumber-farm.ts";
import { battleCanContinue, gatherQuestItems, type GatheringSpot, type NativeGatheringQuestHost, type NativeQuestHost, type QuestBattleOutcome, type QuestFight } from "./quest-farm.ts";
import { hasFishingStock, runFishing, type FishingRoute } from "./quest-fishing.ts";
import { banditRouteGoals, runBandit, type BanditRoute } from "./quest-bandit.ts";
import { EQUIP_SLOTS } from "./items.ts";
import { simplified } from "./localization.ts";
import { scriptPrintColor } from "./ui.ts";

const travelPresets = {
  "eden-manor": {...generatedTravelRoutes["eden-manor"],label:"伊甸庄"},
  "forest-summit": {...generatedTravelRoutes["forest-summit"],label:"森林洞窟顶楼"},
  "fire-manor": {...generatedTravelRoutes["fire-manor"],label:"火城庄园"},
  "jaja-manor": {...generatedTravelRoutes["jaja-manor"],label:"加加庄"},
  "water-manor": {...generatedTravelRoutes["water-manor"],label:"水庄"},
  "earth-manor": {...generatedTravelRoutes["earth-manor"],label:"地城庄园"},
  "black-boar-material": {...generatedTravelRoutes["black-boar-material"],label:"黑猪素材点"},
  "wind-copper": {...generatedTravelRoutes["wind-copper"],label:"风城铜矿地点"},
  "earth-thunder": {...generatedTravelRoutes["earth-thunder"],label:"雷区二楼"},
  "hotel-katan": {candidates:hotelKatanCandidates,end:hotelKatanEnd,label:"卡坦村"},
  "samgir-manor": {candidates:samgirManorCandidates,end:samgirManorEnd,label:"萨村庄园"},
  "kakara-manor": {candidates:kakaraManorCandidates,end:kakaraManorEnd,label:"卡庄"},
  "samgir-marinas": {candidates:samgirMarinasCandidates,end:samgirMarinasEnd,label:"玛丽娜丝渔村"},
  "marinas-manor": {candidates:marinasManorCandidates,end:marinasManorEnd,label:"渔村庄园"},
  "jaja-tamtam": {candidates:jajaTamtamCandidates,end:{floor:3100,x:77,y:77},label:"塔姆塔姆村"},
  "samgir-love-tree": {candidates:samgirLoveTreeCandidates,end:{floor:100,x:411,y:537},label:"爱情树"},
  "samgir-white-wolf": {candidates:samgirWhiteWolfCandidates,end:{floor:8216,x:27,y:23},label:"白狼勇士公会"},
  "wind-manor": {candidates:windManorCandidates,end:{floor:9030,x:84,y:18},label:"风城庄园"},
  "sig-eden": {candidates:sigEdenCandidates,end:{floor:7000,x:21,y:65},label:"伊甸园"},
} satisfies Record<string, {candidates:readonly {start:RoutePoint;script:string}[];end:RoutePoint;label:string}>;
type TravelPreset = keyof typeof travelPresets;
const travelGoals = Object.fromEntries(
  Object.entries(travelPresets).map(([key, route]) => [key, route.candidates.map(candidate => candidate.start)]),
) as Record<TravelPreset, RoutePoint[]>;

type CookingPreset = keyof typeof cookingRecipes;
type ArchivedCookingPreset = keyof typeof marinusCookingRecipes;
type NativeQuestPreset = "dragon-cave" | "five-brothers" | "dream-cave" | "fire-festival" | "fire-warrior" | "john" | "marju" | "salt-mine";
export type QuestPreset = "friendship" | "adult" | "yam" | "herb" | "scenic" | "geya" | "geya-collect-shells" | "lumber" | "fishing" | "bandit" | NativeQuestPreset | TravelPreset | CookingPreset;
const autoEscapeRoutes = new Set<QuestPreset>(["earth-manor", "black-boar-material"]);
const combatPresets = new Set<QuestPreset>(["lumber", "fishing", "bandit", "dragon-cave", "five-brothers", "dream-cave", "fire-festival", "fire-warrior", "john", "marju", "salt-mine"]);
type GeyaRoute = "geya-shell" | "geya-merchant" | "geya-letter" | "geya-flower" | "geya-urimi";
type QuestRouteKey = Exclude<QuestPreset, "geya" | "geya-collect-shells" | "lumber" | "fishing" | "bandit" | NativeQuestPreset | ArchivedCookingPreset>
  | `marinus-kitchen-${number}` | "friendship-yayoi" | GeyaRoute | LumberRoute | FishingRoute | BanditRoute | QuestTrial["id"];
const isCookingPreset = (quest: QuestPreset): quest is CookingPreset => Object.hasOwn(cookingRecipes, quest);
const isArchivedCookingPreset = (quest: CookingPreset): quest is ArchivedCookingPreset => Object.hasOwn(marinusCookingRecipes, quest);

const fishingSpots = {
  rod: { label: "杰洛磨树", tiles: [{ floor: 200, x: 390, y: 273 }, { floor: 200, x: 391, y: 273 }], enemies: [{ name: "杰洛磨树", sprite: 100468 }] },
  line: { label: "海底钓线", tiles: [{ floor: 31501, x: 11, y: 99 }, { floor: 31501, x: 10, y: 100 }], enemies: [{ name: "加克拉", sprite: 100340 }] },
} as const satisfies Record<"rod" | "line", GatheringSpot>;

export interface RunnableTask {
  id: string; title: string; category: string; summary: string;
  aliases: readonly string[]; locations: readonly string[]; rewards: readonly string[];
}

const archiveCookingTasks = (Object.keys(marinusCookingRecipes) as ArchivedCookingPreset[]).map(id => {
  const recipe = marinusCookingRecipes[id];
  const title = `${recipe.title}采购与料理`;
  const cost = recipe.ingredients.reduce((total, ingredient) => total + ingredient.price, 0);
  const shops = [...new Set(recipe.ingredients.map(ingredient => marinusCookingShops[ingredient.shop].title))];
  return {id, title, action:`运行${title}`, name:title, category:"料理", aliases:[recipe.title, recipe.sourceSuffix],
    locations:["玛丽娜丝渔村", "渔村便利商店", ...shops], rewards:[recipe.title],
    summary:`需要会料理的宠物。缺料时按单份购买，最多花 ${cost} 石币。每份完成后可继续，产物以本服为准。`};
});

// 这是玩家入口的唯一清单：每一项都对应下方同一个预装任务执行器。
export const runnableTasks = [
  { id: "friendship", title: "弥生与日美子的友谊", action: "运行友谊任务", name: "友谊任务", category: "南北岛",
    aliases: ["友谊任务", "弥生与日美子", "送花", "送贝壳"], locations: ["萨姆吉尔村", "玛丽娜丝渔村", "萨村", "渔村"], rewards: ["不可思议的贝壳", "贝壳"],
    summary: "萨姆吉尔或玛丽娜丝出生且尚未接取时可运行。送花换贝壳，或送贝壳换花。" },
  { id: "adult", title: "成人仪式", action: "运行成人仪式", name: "成人仪式", category: "北岛",
    aliases: ["成人礼", "成人任务"], locations: ["柯奥村", "海底隧道"], rewards: ["仪之兜"],
    summary: "需要单人、30 级和 15 个背包空位；完成后获得仪之兜。" },
  { id: "yam", title: "亚姆亚姆的斧头", action: "运行亚姆亚姆的斧头", name: "亚姆亚姆的斧头", category: "北岛",
    aliases: ["亚姆的斧头", "送斧头", "送家书"], locations: ["卡坦村", "霍特尔村"], rewards: ["亚姆亚姆之斧", "斧头"],
    summary: "从卡坦村取斧头、送给马提，再送回家书。需要一个背包空位。" },
  { id: "herb", title: "塔姆塔姆的药草", action: "运行塔姆塔姆的药草", name: "塔姆塔姆的药草", category: "南岛",
    aliases: ["草药任务", "药草任务", "塔姆塔姆草药"], locations: ["塔姆塔姆村", "森林洞窟"], rewards: ["老爷爷的护身符", "护身符"],
    summary: "从塔姆塔姆村上山取药，送回小姑娘处。需要一个背包空位，奖励老爷爷的护身符。" },
  { id: "scenic", title: "萨姆吉尔村看风景", action: "运行萨姆吉尔村看风景", name: "萨姆吉尔村看风景", category: "南岛",
    aliases: ["10级MM看风景", "萨村看风景"], locations: ["萨姆吉尔村", "萨村"], rewards: [],
    summary: "自动前往萨姆吉尔村，沿村内路线走到（78,69）。" },
  { id: "hotel-katan", title: "霍特尔村到卡坦村", action: "运行霍特尔村到卡坦村", name: "霍特尔村到卡坦村", category: "北岛",
    aliases: ["霍特尔到卡坦", "霍村到卡坦", "霍村到卡村"], locations: ["霍特尔村", "卡坦村"], rewards: [],
    summary: "交通路线：从霍特尔村前往卡坦村（74,102），无道具奖励。" },
  { id: "samgir-manor", title: "萨村到萨村庄园", action: "运行萨村到萨村庄园", name: "萨村到萨村庄园", category: "南岛",
    aliases: ["萨村→萨村庄园"], locations: ["萨姆吉尔村", "萨村庄园"], rewards: [],
    summary: "交通路线：从萨村前往萨村庄园（28,41），无道具奖励。" },
  { id: "kakara-manor", title: "卡村到卡庄", action: "运行卡村到卡庄", name: "卡村到卡庄", category: "南岛",
    aliases: ["卡村→卡庄"], locations: ["卡村", "卡庄"], rewards: [],
    summary: "交通路线：从卡村前往卡庄（49,34），无道具奖励。" },
  { id: "samgir-marinas", title: "萨姆吉尔村到玛丽娜丝渔村", action: "运行萨姆吉尔村到玛丽娜丝渔村", name: "萨姆吉尔村到玛丽娜丝渔村", category: "南岛",
    aliases: ["萨村到渔村"], locations: ["萨姆吉尔村", "玛丽娜丝渔村", "萨村", "渔村"], rewards: [],
    summary: "交通路线：从萨姆吉尔村前往玛丽娜丝渔村（67,63），无道具奖励。" },
  { id: "marinas-manor", title: "渔村到渔村庄园", action: "运行渔村到渔村庄园", name: "渔村到渔村庄园", category: "南岛",
    aliases: ["渔村→渔村庄园", "鱼村到鱼庄", "玛丽娜丝的庄园"], locations: ["玛丽娜丝渔村", "玛丽娜丝的庄园", "萨伊那斯"], rewards: [],
    summary: "交通路线：从玛丽娜丝渔村经萨伊那斯到渔村庄园（58,56）。可从途中继续。" },
  { id: "cucumber-juice", title: "小黄瓜汁采购与料理", action: "运行小黄瓜汁采购与料理", name: "小黄瓜汁采购与料理", category: "料理",
    aliases: ["小黄瓜汁", "多多的小黄瓜汁", "多多产的小黄瓜汁"], locations: ["玛丽娜丝渔村", "渔村特产店"], rewards: ["多多产的小黄瓜汁"],
    summary: "需要会料理的宠物。使用第一页背包里的小黄瓜和水，缺料时去渔村特产店购买，最多花 220 石币。完成后显示实际产物。" },
  { id: "marinus-sashimi", title: "豪华船生鱼片采购与料理", action: "运行豪华船生鱼片采购与料理", name: "豪华船生鱼片采购与料理", category: "料理",
    aliases: ["豪华船生鱼片", "生鱼片", "渔村海鲜", "豪华生鱼片(全体HP500).sec"], locations: ["玛丽娜丝渔村", "渔村便利商店", "鱼店"], rewards: ["豪华船生鱼片"],
    summary: "需要会料理的宠物。缺料时去渔村鱼店按单份采购五种海产，最多花 690 石币。完成后显示实际产物。" },
  { id: "marinus-roe", title: "青鱼子采购与料理", action: "运行青鱼子采购与料理", name: "青鱼子采购与料理", category: "料理",
    aliases: ["青鱼子", "鱼和蛋", "青鱼子(单体异常状态恢复).sec"], locations: ["玛丽娜丝渔村", "渔村便利商店", "鱼店", "肉店"], rewards: ["青鱼子"],
    summary: "需要会料理的宠物。缺料时去渔村鱼店和肉店，按单份采购高级鱼和高级的蛋，最多花 175 石币。完成后显示实际产物。" },
  ...archiveCookingTasks,
  { id: "geya-collect-shells", title: "卡鲁它那领贝壳", action: "运行卡鲁它那领贝壳", name: "卡鲁它那领贝壳", category: "南岛",
    aliases: ["领取贝壳", "商人贝壳", "不可思议的贝壳"], locations: ["卡鲁它那村"], rewards: ["不可思议的贝壳"],
    summary: "哥亚山贝壳委托进行中时补到两枚。委托已完成且没有贝壳时补领一枚。" },
  { id: "geya", title: "哥亚山小猪传情", action: "运行哥亚山小猪传情", name: "哥亚山小猪传情", category: "南岛",
    aliases: ["哥亚山的贝壳委托", "哥亚山小猪传情任务(一)", "哥亚山小猪传情任务(二)", "哥亚山洞窟"],
    locations: ["哥亚山洞窟", "卡鲁它那村"], rewards: ["特洛昆", "红玉的手环", "不可思议的贝壳"],
    summary: "找贝壳领一级特洛昆，再替乌力斯凯送信与月光花，换红玉的手环。开始前请预留一个宠物空位和三个背包空位。" },
  { id: "lumber", title: "伐木任务", action: "运行伐木任务", name: "伐木任务", category: "南岛",
    aliases: ["做石斧", "伐木许可证", "砍木"], locations: ["乌鲁力村", "阿鲁姆山", "加加村"], rewards: ["杉之手环", "良质的木材", "20,000 石币"],
    summary: "15 级起可做。先替巴尔打造石斧，再向赛尚领证、打怪收集 14 份木材，兑换杉之手环和 20,000 石币。木材每份占一格。" },
  { id: "fishing", title: "钓鱼任务", action: "运行钓鱼任务", name: "钓鱼任务", category: "南岛",
    aliases: ["做钓竿", "良质鱼线", "超级加克拉", "杰洛磨树"], locations: ["加鲁卡", "海底通路", "玛丽娜丝渔村", "卡鲁它那村"], rewards: ["名人钓竿", "工匠钓竿", "仙人钓竿", "红色的贝壳", "鱼"],
    summary: "单人运行，缺鱼竿材料时需持有杉的手环。自动备齐材料，等天亮请专家制竿，再找老人换鱼、贝和壳。请给海底战斗备好补给。" },
  { id: "bandit", title: "强盗洞窟", action: "运行强盗洞窟", name: "强盗洞窟", category: "北岛",
    aliases: ["盗贼洞窟", "萨顿", "盗贼的足迹", "三件传家宝"], locations: ["柯奥村", "柯尔克山"], rewards: ["萨顿家的秘药"],
    summary: "单人、16 级起。替萨顿从洞窟一、三、五楼的首领手里取回三件传家宝，换取秘药。已有战利品可继续。" },
  { id: "john", title: "强恩一族", action: "运行强恩一族", name: "强恩一族", category: "南岛",
    aliases: ["奇喀喀委托", "发饰", "沙拉的信"], locations: ["奇喀喀村", "强恩洞窟"], rewards: ["卡娜的木笛", "随机装备"],
    summary: "单人，预留三格背包并准备战斗。从奇喀喀村接委托，经过洞窟暗号和山贼战，再带信回村领取木笛。" },
  { id: "marju", title: "马祖送信", action: "运行马祖送信", name: "马祖送信", category: "北岛",
    aliases: ["马祖任务", "马祖的信", "水田洞"], locations: ["霍特尔村", "水田洞窟"], rewards: ["马祖的斧头", "马祖的矛", "马祖的棍棒"],
    summary: "单人，50 级起，从尚未接取的角色开始。预留两格背包并准备守卫战，送信后返回霍特尔村领取随机武器。" },
  { id: "dragon-cave", title: "龙洞任务", action: "运行龙洞任务", name: "龙洞任务", category: "南岛",
    aliases: ["三匹龙", "龙之魅笛", "三种龙玉"], locations: ["加鲁卡", "龙洞"], rewards: dragonCaveRewards.map(reward => reward.name),
    summary: "单人，首次启动预留四格背包并准备战斗。领取龙之魅笛、打齐三种龙玉，到七楼兑换所选装备。" },
  { id: "five-brothers", title: "五兄弟任务", action: "运行五兄弟任务", name: "五兄弟任务", category: "吉鲁岛",
    aliases: ["五兄弟之谜", "五色人龙", "智慧的结晶"], locations: ["达那村", "五兄弟洞窟"], rewards: fiveBrothersChoices.map(choice => choice.petName),
    summary: "单人，31 级起，预留五格背包和一格宠物栏。答题换结晶，打赢守卫后领取所选人龙和道具。" },
  { id: "dream-cave", title: "沙姆梦幻洞窟", action: "运行沙姆梦幻洞窟", name: "沙姆梦幻洞窟", category: "沙姆岛",
    aliases: ["梦幻洞窟", "梦见的仙人", "先见之光"], locations: ["奇努伊村", "沙姆岛"], rewards: ["梦幻装备", "空想装备"],
    summary: "单人，先完成成人礼，预留背包空间并准备战斗。领取先见之光，挑战守卫并向仙人交付。" },
  { id: "fire-festival", title: "火神祭", action: "运行火神祭", name: "火神祭", category: "伊甸大陆",
    aliases: ["火灵祭", "德夫", "拉法特"], locations: ["弗烈顿", "火山洞窟"], rewards: ["熔岩斧"],
    summary: "单人，91 级起，先完成成人礼和金飞，预留五格背包并准备战斗。领取火把，收集四种祭品，交给德夫后领取熔岩斧。" },
  { id: "fire-warrior", title: "火灵勇士", action: "运行火灵勇士", name: "火灵勇士", category: "伊甸大陆",
    aliases: ["火城勇士", "弗烈顿勇士", "辛克莱尔"], locations: ["弗烈顿", "火山道场"], rewards: ["忠诚之心", "火魔法戒指3"],
    summary: "单人，101 级起，先完成成人礼、金飞和火神祭。现服入口直达第 20 队，打赢后找国王和火精灵领奖。" },
  { id: "salt-mine", title: "盐矿任务", action: "运行盐矿任务", name: "盐矿任务", category: "伊甸大陆",
    aliases: ["采盐证", "岩盐", "盐矿许可证"], locations: ["地城", "伊甸园", "盐矿"], rewards: ["采盐证"],
    summary: "单人，91 级起，先完成金飞并准备一份哈罗山香草。往返沙尔特与比兹，交付香草后领取采盐证。" },
  { id: "jaja-tamtam", title: "加加村到塔姆塔姆村", action: "运行加加村到塔姆塔姆村", name: "加加村到塔姆塔姆村", category: "南岛",
    aliases: ["加加到塔姆塔姆村"], locations: ["加加村", "加鲁卡", "塔姆塔姆村"], rewards: [],
    summary: "从加加村经加鲁卡到塔姆塔姆村（77,77）。可从途中接续。" },
  { id: "samgir-love-tree", title: "萨姆吉尔村到爱情树", action: "运行萨姆吉尔村到爱情树", name: "萨姆吉尔村到爱情树", category: "南岛",
    aliases: ["萨村到爱情树", "石器观光"], locations: ["萨姆吉尔村", "萨伊那斯", "爱情树"], rewards: [],
    summary: "沿旧版观光路线到萨伊那斯的爱情树（411,537）。" },
  { id: "samgir-white-wolf", title: "去白狼勇士公会", action: "运行去白狼勇士公会", name: "去白狼勇士公会", category: "南岛",
    aliases: ["白狼就职地点", "萨村到白狼勇士公会"], locations: ["萨姆吉尔村", "白狼勇士公会"], rewards: [],
    summary: "从萨姆吉尔村走到白狼勇士公会（27,23）。就职条件及步骤见离线百科。" },
  { id: "wind-manor", title: "风城到风城庄园", action: "运行风城到风城庄园", name: "风城到风城庄园", category: "伊甸",
    aliases: ["风城到风庄"], locations: ["风城", "风城庄园"], rewards: [],
    summary: "从风城记录点出发，沿本服传送格进入风城庄园（84,18）。可从途中接续。" },
  { id: "sig-eden", title: "席格回伊甸园", action: "运行席格回伊甸园", name: "席格回伊甸园", category: "伊甸",
    aliases: ["席格回城", "动物园返回伊甸园"], locations: ["席格", "伊甸园"], rewards: [],
    summary: "从席格的旧脚本起点或途中检查点返回伊甸园（21,65）。" },
  { id: "jaja-manor", title: "加加村到加加庄", action: "运行加加村到加加庄", name: "加加村到加加庄", category: "南岛",
    aliases: ["加加到加加庄"], locations: ["加加村", "加加庄"], rewards: [], summary: "前往加加庄（61,42），可从途中接续。" },
  { id: "water-manor", title: "水城到水庄", action: "运行水城到水庄", name: "水城到水庄", category: "伊甸",
    aliases: ["水城到水城庄园"], locations: ["水城", "水庄"], rewards: [], summary: "前往水庄（34,35），可从途中接续。" },
  { id: "wind-copper", title: "风城到铜矿地点", action: "运行风城到铜矿地点", name: "风城到铜矿地点", category: "伊甸",
    aliases: ["风城打铜地点"], locations: ["风城", "铜矿地点"], rewards: [], summary: "前往旧脚本标注的铜矿地点（23,208），可从途中接续。" },
  { id: "earth-thunder", title: "地庄到雷区二楼", action: "运行地庄到雷区二楼", name: "地庄到雷区二楼", category: "伊甸",
    aliases: ["地庄到雷区2楼"], locations: ["地庄", "雷区二楼"], rewards: [], summary: "前往雷区二楼（10,20），可从途中接续。" },
  { id: "forest-summit", title: "前往森林洞窟顶楼", action: "运行森林洞窟顶楼路线", name: "前往森林洞窟顶楼", category: "南岛",
    aliases: ["加加到森林洞窟顶楼", "塔姆塔姆到森林洞窟顶楼"], locations: ["加加村", "塔姆塔姆村", "森林洞窟"], rewards: [], summary: "可从加加村、塔姆塔姆村或途中前往森林洞窟顶楼（25,35）。" },
  { id: "fire-manor", title: "火城到火城庄园", action: "运行火城到火城庄园", name: "火城到火城庄园", category: "伊甸",
    aliases: ["火城到火庄", "火城记录点到火庄"], locations: ["火城", "火城庄园"], rewards: [], summary: "从火城传送大师、记录点或途中前往火城庄园（50,25）。" },
  { id: "eden-manor", title: "伊甸园到伊甸庄", action: "运行伊甸园到伊甸庄", name: "伊甸园到伊甸庄", category: "伊甸",
    aliases: ["伊甸到伊甸庄", "伊甸记录点到伊甸庄"], locations: ["伊甸园", "伊甸庄"], rewards: [], summary: "前往伊甸庄（57,30）。途中会暂停，可选择换训兽戒指后继续。" },
  { id: "earth-manor", title: "地城到地城庄园", action: "运行地城到地城庄园", name: "地城到地城庄园", category: "伊甸",
    aliases: ["地城到地庄", "塔耳塔城区到地庄"], locations: ["地城", "地城庄园", "地庄"], rewards: [], summary: "单人前往地城庄园（32,43）。从检查点启动脚本后，普通遇敌自动尝试逃跑。" },
  { id: "black-boar-material", title: "前往黑猪素材点", action: "运行黑猪素材路线", name: "前往黑猪素材点", category: "练功与采集",
    aliases: ["4级血材料", "喂蛋药材料", "黑猪素材"], locations: ["英雄岛"], rewards: [], summary: "单人前往黑猪素材点（213,347）。从检查点启动脚本后，普通遇敌自动尝试逃跑。抵达后可打怪取材。" },
] as const satisfies readonly (RunnableTask & { id: QuestPreset; action: string; name: string })[];

const trialCategory = "试运行";
const trialTopics = [
  ["任务流程", ["【任务脚本】", "『找机暴』", "『任务』脚本", "7.5任务更新脚本"]],
  ["交通与观光", ["【交通脚本】", "【石器观光系列】", "『交通系列』脚本"]],
  ["抓宠", ["【捕捉脚本】", "『抓宠』脚本", "『抓海底宠』"]],
  ["练功与养成", ["【练功脚本】", "【玛蕾菲雅】", "『MM』看风景脚本", "杰哥全自动喂练MM脚本"]],
  ["素材与料理", ["【素材脚本】", "【料理合成】", "『素材』脚本", "『料理』脚本"]],
  ["其他", []],
] as const;

function trialTopic(trial: QuestTrial): string {
  const folders = trial.sourcePaths.flatMap(source => source.split("/").slice(trial.group === "stw" ? 1 : 0, -1));
  return trialTopics.find(([, originals]) => originals.some(original => folders.includes(original)))?.[0] ?? "其他";
}

const inventoryTrialSteps = new Set(["stwItem", "assaMoveItem", "delay", "pause", "stwNotice", "assaPrint", "goto", "label", "end"]);
function isInventoryTrial(trial: QuestTrial): boolean {
  return trial.group === "assa" && trial.steps.some(step => step.kind === "assaMoveItem") &&
    trial.steps.every(step => inventoryTrialSteps.has(step.kind));
}
const trialTasks = trialScripts.map(trial => ({
  id: trial.id, trial, title: simplified(trial.title), action: `试运行${simplified(trial.title)}`,
  category: trialCategory, topic: trialTopic(trial),
  aliases: trial.sourcePaths.flatMap(source => [source, source.split("/").at(-1)?.replace(/\.[^.]+$/, "") ?? source]),
  locations: trial.nearpos ? [...new Set(trial.nearpos.checkpoints.map(point => `地图 ${point.floor}`))] :
    trial.floor === null ? [] : [`地图 ${trial.floor}`],
  rewards: [],
  summary: trial.nearpos ? `已转换 · 从地图 ${[...new Set(trial.nearpos.checkpoints.map(point => point.floor))].join("、")} 的最近可达路点继续。${trial.nearpos.afterFeather ? "其他地图会使用原档指定的返村羽毛。" : ""}` :
    isInventoryTrial(trial) ? "已转换 · 按提示准备背包。同种道具能否堆叠由本服道具设置决定。" : trial.start ?
    `已转换 · 起始地图 ${trial.start.floor}（${trial.start.x},${trial.start.y}） · ${trial.steps.length} 步。任务结果以游戏内实际情况为准。` :
    trial.steps.some(step => step.kind === "assaUseItem") ? "已转换 · 会使用背包中的道具。道具缺失或无法确认使用结果时停止。" :
    `已转换 · ${trial.steps.length} 步。请在适用的角色和场景中启动。`,
}));
const taskDirectory = [...runnableTasks, ...trialTasks];

const normalizeTask = (value: string) => simplified(value.normalize("NFKC")).toLocaleLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");

// 限制查询和候选长度，允许至多两次编辑或一次相邻字符交换。
function nearTask(query: string, candidate: string): boolean {
  const q = Array.from(query), c = Array.from(candidate);
  if (q.length < 3 || q.length > 24 || c.length > 32) return false;
  const limit = q.length >= 6 ? 2 : 1;
  // The zero first row permits matches within a longer name without trying every substring.
  const d = Array.from({ length: q.length + 1 }, () => Array<number>(c.length + 1).fill(0));
  for (let i = 0; i <= q.length; i++) d[i][0] = i;
  for (let i = 1; i <= q.length; i++) for (let j = 1; j <= c.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (q[i - 1] === c[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && q[i - 1] === c[j - 2] && q[i - 2] === c[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[q.length].some(distance => distance <= limit);
}

export function rankRunnableTasks<T extends RunnableTask>(tasks: readonly T[], text: string, category: string): T[] {
  const query = normalizeTask(text.trim());
  const ranked: T[][] = [[], [], []];
  for (const task of tasks) {
    if (category && task.category !== category) continue;
    if (!query) { ranked[0].push(task); continue; }
    const names = [task.title, ...task.aliases, ...task.locations, ...task.rewards].map(normalizeTask);
    const body = normalizeTask(task.summary);
    const rank = names.some(name => name === query) ? 0
      : names.some(name => name.includes(query)) || body.includes(query) ? 1
      : names.some(name => nearTask(query, name)) ? 2 : -1;
    if (rank >= 0) ranked[rank].push(task);
  }
  return ranked.flat();
}

export function pageRunnableTasks<T>(tasks: readonly T[], page: number, size: number): T[] {
  if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(size) || size < 1) return [];
  return tasks.slice(page * size, (page + 1) * size);
}

export const friendshipQuest = {
  id: 2,
  reward: 2414,
  delivery: 2415,
  startFloor: 1006,
};
const yayoiStart = { floor: 2006, x: 20, y: 16 };

const travelToHimiko = [
  [10, 21, 1000], [83, 68], [59, 92], [51, 116], [56, 123],
];
const friendshipIslandPath = [
  [613, 518], [589, 538], [565, 562], [541, 586], [517, 576],
  [493, 552], [469, 528], [445, 504], [421, 480], [397, 463], [373, 486],
  [349, 505], [325, 527], [301, 546], [277, 570], [253, 594], [229, 615],
  [205, 633], [181, 629], [157, 647], [133, 662],
];
const travelToYayoi = [
  [49, 119, 100], ...friendshipIslandPath, [113, 663, 2000],
  [83, 97], [59, 96], [56, 93],
];

const walk = (points: number[][]) => points.flatMap(([x, y, floor]) => [
  `findpath(${x}, ${y})`,
  ...(floor ? [`waitmap(${floor})`] : []),
]);

export const friendshipScript = [
  "-- 弥生与日美子的友谊：从萨姆吉尔村村长家开始",
  `waitmap(${friendshipQuest.startFloor})`,
  ...walk(travelToHimiko),
  "dir(57, 124)",
  'waitdlg("有些事情想拜托你")',
  'button("YES")',
  'waitdlg("这朵花")',
  'button("OK")',
  ...walk(travelToYayoi),
  "dir(55, 92)",
  'waitdlg("日美子要你交给我")',
  'button("YES")',
  'waitdlg("这个贝壳")',
  'button("OK")',
].join("\n");

export const yayoiFriendshipScript = [
  `waitmap(${yayoiStart.floor})`,
  ...walk([[20, 21, 2000], [56, 93]]),
  "dir(55, 92)",
  'waitdlg("有点事情想拜托你")',
  'button("YES")',
  'waitdlg("希望你能帮我把这个贝壳")',
  'button("OK")',
  ...walk([[59, 96], [83, 97], [108, 82, 100], ...friendshipIslandPath.slice().reverse(), [638, 494, 1000], [56, 123]]),
  "dir(57, 124)",
  'waitdlg("弥生要给我")',
  'button("YES")',
  'waitdlg("这朵花作为谢礼")',
  'button("OK")',
].join("\n");

const scenicStart = { floor: 1000, x: 90, y: 99 } as const;
const scenicEnd = { floor: 1000, x: 78, y: 69 } as const;
const scenicScript = [
  `waitmap ${scenicStart.floor},5`,
  "walkpos 85,96", "walkpos 85,88", "walkpos 85,79", "walkpos 86,70",
  `walkpos ${scenicEnd.x},${scenicEnd.y}`,
  "end",
].join("\n");

export function questStepLabel(step: QuestStep): string {
  if (step.kind === "stwAutoEscape") return step.enabled ? "开启跑图自动逃跑" : "关闭跑图自动逃跑";
  if (step.kind === "assaAutoCapture") return step.enabled ? "开启自动抓宠" : "关闭自动抓宠";
  if (step.kind === "assaCaptureTarget") return "name" in step ? `捕捉目标设为${step.name}` : `捕捉等级设为 ${step.level}`;
  const labels: Record<string, string> = { walk: "前往目标", waitmap: "确认地图", stwStart: "核对原档起点", stwWarpBranch: "换图或按原脚本重试", stwTileWarp: "通过同层传送点", dir: "与角色交互", waitdlg: "等待对话", button: "选择对话",
    delay: "等待", pause: "等待继续", stwNotice: "显示提示", assaPrint: "显示脚本文字", stwClearChat: "清屏", stwMapWait: "设置地图等待", stwRestBattlePet: "收回战宠", stwGuard: "挑战路口守卫", stwWarp: "通过传送守卫", stwBuy: "购买指定商品", stwCount: "检查道具数量",
    end: "结束脚本", label: "到达标签", goto: "跳转步骤", assaCall: "调用子程序", assaReturn: "返回调用位置",
    ifmap: "检查地图", ifpos: "检查坐标", ifstone: "检查石币", iffight: "检查战斗回合", stwGameState: "检查战斗状态", stwStatus: "检查人物状态", stwPetStatus: "检查宠物状态", assaEmptyCount: "检查背包空格", assaItemRange: "检查连续背包格", say: "附近发话" };
  return labels[step.kind] ?? "执行步骤";
}

export interface QuestPanelHost {
  open(friendship: boolean, bandit?: boolean): QuestPort;
  openGuide?(id: string): void;
  adultState(): AdultQuestState | null;
  availableQuests: NativeQuestHost["available"];
  inParty(): boolean;
  route(quest: QuestRouteKey | "", port: QuestPort, signal: AbortSignal, goal?: RoutePoint): Promise<S2CQuestRouteResult>;
  verifyTaskState(signal: AbortSignal, condition: () => boolean): Promise<boolean>;
  beginQuestBattles(signal: AbortSignal): {
    latest(): QuestBattleOutcome | null;
    target(spot: GatheringSpot | null): void;
    fight(port: QuestPort, target: QuestFight, start: () => Promise<void>): Promise<void>;
    stop(): void;
  };
  waitForFishingDay(signal: AbortSignal, notice: (message: string) => void): Promise<void>;
  verifyAdult(signal: AbortSignal): Promise<boolean>;
  friendshipFromYayoi?(): boolean;
  verifyFriendship(signal: AbortSignal, fromYayoi: boolean): Promise<boolean>;
  verifyYam(signal: AbortSignal): Promise<boolean>;
  verifyHerb(signal: AbortSignal): Promise<boolean>;
}

export function mountQuestPanel(parent: HTMLElement, host: QuestPanelHost) {
  const panel = document.createElement("section");
  panel.className = "assistant-tool";
  const heading = document.createElement("h3");
  heading.textContent = "自动任务";
  const description = document.createElement("p");
  description.textContent = "选择任务后，将自动规划前往入口并执行。点「试运行」可搜索并执行已完整转换的脚本。";
  const current = document.createElement("p");
  current.textContent = "尚未开始任务";
  const status = document.createElement("p");
  status.className = "assistant-tool-message";
  status.setAttribute("role", "status");
  status.setAttribute("style", "white-space: pre-wrap");
  const scriptNotices = document.createElement("p");
  scriptNotices.setAttribute("style", "white-space: pre-wrap; overflow-wrap: anywhere");
  scriptNotices.setAttribute("aria-label", "脚本提示");
  scriptNotices.hidden = true;
  let printed: HTMLSpanElement[] = [];
  let active: AbortController | null = null;
  let activeQuest: QuestPreset | null = null;
  let activeTrial: QuestTrial | null = null;
  let bagInput = false;
  let activePort: QuestPort | null = null;
  function rewardPicker(label: string, placeholder: string, choices: readonly {value: string; label: string}[]) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", label);
    for (const choice of [{value:"",label:placeholder}, ...choices]) {
      const option = document.createElement("option");
      option.value = choice.value;
      option.textContent = choice.label;
      select.append(option);
    }
    return select;
  }
  const dragonChoice = rewardPicker("五兄弟奖励", "选择人龙",
    fiveBrothersChoices.map(choice => ({value:choice.name,label:`${choice.petName}（${choice.name}）`})));
  const caveReward = rewardPicker("龙洞奖励", "选择装备", dragonCaveRewards.map(reward => ({value:String(reward.id),label:reward.name})));

  function button(text: string, click: () => void) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = "assistant-button assistant-tool-button";
    element.textContent = text;
    element.addEventListener("click", click);
    return element;
  }

  function startPreset(quest: QuestPreset) {
    if (runnableTasks.some(task => task.id === quest)) void run(quest);
  }
  const starts = taskDirectory.map(task => button(task.action, () => {
    if ("trial" in task) void run(task.trial);
    else startPreset(task.id);
  }));
  const names = Object.fromEntries(runnableTasks.map(task => [task.id, task.name])) as Record<QuestPreset, string>;
  const companionTasks = runnableTasks.map(({ id, title }) => ({ id, title }));
  const goals = {
    friendship: [{ floor: 1006, x: 15, y: 22 }],
    "friendship-yayoi": [yayoiStart],
    adult: [{ floor: 10202, x: 30, y: 13 }, { floor: 10204, x: 14, y: 7 }],
    yam: [{ floor: yamQuest.startFloor, x: yamQuest.startX, y: yamQuest.startY }],
    herb: [{ floor: herbQuest.startFloor, x: herbQuest.startX, y: herbQuest.startY }],
    scenic: [scenicStart],
    ...travelGoals,
    "geya-shell": [{ floor: 20401, x: 11, y: 13 }],
    "geya-merchant": [{ floor: 4000, x: 70, y: 97 }],
    "geya-letter": [{ floor: 20401, x: 13, y: 11 }],
    "geya-flower": [{ floor: 20404, x: 43, y: 14 }],
    "geya-urimi": [{ floor: 20406, x: 35, y: 33 }],
    "lumber-bal": [{ floor: 3300, x: 59, y: 75 }],
    "lumber-haen": [{ floor: 20508, x: 11, y: 11 }],
    "lumber-water": [{ floor: 20507, x: 31, y: 29 }],
    "lumber-saisan": [{ floor: 3000, x: 113, y: 69 }],
    "lumber-field": [{ floor: 200, x: 543, y: 398 }],
    "fishing-rod": [fishingSpots.rod.tiles[0]],
    "fishing-line": [fishingSpots.line.tiles[0]],
    "fishing-craft": [{ floor: 2000, x: 77, y: 110 }, { floor: 4000, x: 77, y: 94 }],
    "fishing-elder-marinas": [{ floor: 2000, x: 41, y: 63 }],
    "fishing-elder-karu": [{ floor: 4000, x: 35, y: 62 }],
    ...banditRouteGoals,
  };
  const stop = button("停止任务", () => cancel("已手动停止任务"));
  let resumePending: (() => void) | undefined;
  const resume = button("继续任务", () => resumePending?.());
  resume.hidden = true;
  function requestResume(signal: AbortSignal, message?: string, label = "继续任务"): Promise<void> {
    status.textContent = message ? simplified(message) : "脚本已暂停，请完成当前操作后继续。";
    resume.textContent = label;
    resume.hidden = false;
    return new Promise((resolve, reject) => {
      const cleanup = () => { resume.hidden = true; resumePending = undefined; signal.removeEventListener("abort", abort); };
      const abort = () => { cleanup(); reject(signal.reason); };
      resumePending = () => { cleanup(); resolve(); };
      signal.addEventListener("abort", abort, {once: true});
      if (signal.aborted) abort();
    });
  }
  function card(title: string, summary: string, action: HTMLButtonElement, choice?: HTMLSelectElement) {
    const element = document.createElement("section");
    element.className = "assistant-quest-card";
    const name = document.createElement("h4");
    name.textContent = title;
    const text = document.createElement("p");
    text.textContent = summary;
    element.append(name, text);
    if (choice) element.append(choice);
    element.append(action);
    return element;
  }
  const search = document.createElement("input");
  search.type = "search";
  search.setAttribute("aria-label", "搜索任务");
  search.setAttribute("placeholder", "搜索任务、地点或奖励");
  const categories = document.createElement("nav");
  categories.className = "assistant-actions";
  categories.setAttribute("aria-label", "任务分类");
  const trialFilters = document.createElement("nav");
  trialFilters.className = "assistant-actions";
  trialFilters.setAttribute("aria-label", "试运行分类");
  const results = document.createElement("div");
  results.className = "assistant-list";
  const resultStatus = document.createElement("p");
  resultStatus.setAttribute("role", "status");
  const cards = taskDirectory.map((task, i) => {
    const wrapper = document.createElement("div");
    const captureNote = "trial" in task && task.trial.steps.some(step => step.kind === "assaAutoCapture" && step.enabled)
      ? " 开跑前请在战斗设置里选好捕捉目标。"
      : "";
    const choice = task.id === "five-brothers" ? dragonChoice : task.id === "dragon-cave" ? caveReward : undefined;
    const entry = card(task.title, task.summary + captureNote, starts[i], choice);
    const guide = "trial" in task ? archiveGuide(task.trial) : presetGuide(task.id);
    if (guide && host.openGuide) entry.append(button("查看攻略", () => host.openGuide!(guide)));
    wrapper.append(entry);
    return wrapper;
  });
  const previous = button("上一页", () => { page--; render(); });
  const next = button("下一页", () => { page++; render(); });
  const paging = document.createElement("div");
  paging.className = "assistant-actions";
  paging.append(previous, next);
  const pagingContainer = document.createElement("div");
  pagingContainer.append(paging);
  let wanted = "";
  let wantedTopic = "";
  let page = 0;
  const pageSize = 4;
  const choices = ["", ...new Set(taskDirectory.map(task => task.category))].map(name => {
    const element = button(name || "全部", () => { wanted = name; page = 0; render(); });
    element.className = "assistant-switch";
    categories.append(element);
    return { name, element };
  });
  const topics = ["", ...trialTopics.map(([topic]) => topic).filter(topic => trialTasks.some(task => task.topic === topic))];
  const topicChoices = topics.map(name => {
    const element = button(name || "全部脚本", () => { wantedTopic = name; page = 0; render(); });
    element.className = "assistant-switch";
    trialFilters.append(element);
    return {name, element};
  });
  function render() {
    const query = search.value ?? "";
    const showTrials = wanted === trialCategory;
    const candidates = wantedTopic ? trialTasks.filter(task => task.topic === wantedTopic) : trialTasks;
    const found = showTrials ? rankRunnableTasks(candidates, query, trialCategory)
      : rankRunnableTasks(runnableTasks, query, wanted);
    const shown = pageRunnableTasks(found, page, pageSize);
    for (const choice of choices) choice.element.setAttribute("aria-pressed", String(choice.name === wanted));
    trialFilters.hidden = !showTrials;
    for (const choice of topicChoices) choice.element.setAttribute("aria-pressed", String(choice.name === wantedTopic));
    for (const card of cards) card.hidden = true;
    for (const task of shown) {
      const index = taskDirectory.findIndex(entry => entry.id === task.id);
      cards[index].hidden = false;
      results.append(cards[index]);
    }
    resultStatus.textContent = found.length ? `共 ${found.length} 个${showTrials ? "可试运行脚本" : "入口"}` : "没有找到可运行的任务";
    previous.hidden = page === 0;
    next.hidden = (page + 1) * pageSize >= found.length;
    pagingContainer.hidden = previous.hidden && next.hidden;
  }
  search.addEventListener("input", () => { page = 0; render(); });
  stop.disabled = true;
  panel.append(heading, description, current, status, scriptNotices, stop, resume, search, categories, trialFilters, resultStatus, results, pagingContainer);
  parent.prepend(panel);
  render();

  function cancel(reason: string) {
    active?.abort(new Error(reason));
  }

  async function run(selection: QuestPreset | QuestTrial) {
    if (active) return;
    const dragon = selection === "five-brothers" ? fiveBrothersChoices.find(choice => choice.name === dragonChoice.value) : undefined;
    const caveChoice = selection === "dragon-cave" ? dragonCaveRewards.find(reward => String(reward.id) === caveReward.value) : undefined;
    if ((selection === "five-brothers" && !dragon) || (selection === "dragon-cave" && !caveChoice)) {
      status.textContent = selection === "five-brothers" ? "请先选择要领取的人龙" : "请先选择要领取的装备";
      wanted = "";
      search.value = names[selection];
      page = 0;
      render();
      (selection === "five-brothers" ? dragonChoice : caveReward).focus();
      return;
    }
    const controller = new AbortController();
    active = controller;
    activeQuest = typeof selection === "string" ? selection : null;
    activeTrial = typeof selection === "string" ? null : selection;
    bagInput = !!activeTrial && isInventoryTrial(activeTrial);
    for (const startButton of starts) startButton.disabled = true;
    current.textContent = typeof selection === "string" ? `正在执行：${names[selection]}` : `正在试运行：${simplified(selection.title)}`;
    printed = [];
    scriptNotices.hidden = true;
    scriptNotices.textContent = "";
    stop.disabled = false;
    try {
      const withNotices = (port: QuestPort): QuestPort => ({ ...port, printNotice(text, color) {
        if (!port.view() || (port.printNotice && !port.printNotice(text, color))) return false;
        const line = document.createElement("span");
        line.textContent = simplified(text);
        const foreground = scriptPrintColor(color);
        if (foreground) line.style.color = foreground;
        if (color === 10) line.style.backgroundColor = "#ffffff";
        printed.push(line);
        if (printed.length > 20) printed.shift();
        scriptNotices.hidden = false;
        scriptNotices.replaceChildren(...printed.flatMap((node, i) => i ? ["\n", node] : [node]));
        return true;
      }, clearChat() {
        if (!port.clearChat?.()) return false;
        printed = [];
        scriptNotices.textContent = "";
        scriptNotices.hidden = true;
        return true;
      } });
      if (typeof selection !== "string") {
        if (host.inParty()) throw new Error("试运行需要单人，请先离开队伍");
        const port = withNotices(host.open(false));
        activePort = port;
        const end = await runQuestTrial(selection, port, controller.signal,
          () => host.route(selection.id, port, controller.signal), message => { status.textContent = message; }, requestResume);
        status.textContent = `脚本执行结束 · 地图 ${end.floor}（${end.x},${end.y}）`;
        return;
      }
      const quest = selection;
      if (autoEscapeRoutes.has(quest) && host.inParty()) throw new Error(`${names[quest]}需要单人，请先离开队伍`);
      let program;
      const fromYayoi = quest === "friendship" && host.friendshipFromYayoi?.() === true;
      if (quest === "friendship") program = parseQuestProgram(fromYayoi ? yayoiFriendshipScript : friendshipScript);
      if (quest === "scenic") program = parseQuestProgram(scenicScript);
      const traffic = Object.hasOwn(travelPresets, quest) ? travelPresets[quest as TravelPreset] : null;
      const solo = () => { if (quest === "adult" && host.inParty()) throw new Error("成人仪式需要单人，请先离开队伍"); };
      const open = () => {
        solo();
        const port = host.open(quest === "friendship", quest === "bandit");
        if (quest !== "adult") return withNotices(port);
        return {
          view() { solo(); return port.view(); },
          walk(x: number, y: number, direct?: boolean) { solo(); return port.walk(x, y, direct); },
          say(text: string, color?: number) { solo(); return port.say?.(text, color) ?? false; },
          interact(x: number, y: number) { solo(); return port.interact(x, y); },
          reply(window: Parameters<QuestPort["reply"]>[0], button: number, data: string) { solo(); return port.reply(window, button, data); },
          stop() { port.stop(); },
        } satisfies QuestPort;
      };
      let port = open();
      activePort = port;
      const combatQuest = combatPresets.has(quest);
      const itemQuest = quest === "yam" ? { floor: yamQuest.startFloor, script: yamQuestScript }
        : quest === "herb" ? { floor: herbQuest.startFloor, script: herbQuestScript } : null;
      let expectedItemSource: string | null = null;
      const verifyItemStage = (source: string) => {
        if (expectedItemSource !== null && source !== expectedItemSource) throw new Error("任务阶段已变化，请重新启动");
        expectedItemSource = source;
        return source;
      };
      async function visit(destination: QuestRouteKey | "", anchors: readonly RoutePoint[], prepare?: () => void) {
        let candidate = 0;
        const explicitGoal = destination === "" ? anchors[0] : undefined;
        await retryQuestRouteAfterBattle(async () => {
          prepare?.();
          status.textContent = "正在规划前往任务入口的路线…";
          const route = await host.route(destination, port, controller.signal, explicitGoal);
          if (!route.ok) throw new Error(route.message || "没有可用路线");
          const goal = anchors[route.candidate];
          const endpoint = route.segments.at(-1)?.to ?? route.origin;
          if ((traffic || isCookingPreset(quest) || quest === "geya" || quest === "geya-collect-shells" || combatQuest) && (!goal || endpoint.floor !== goal.floor || endpoint.x !== goal.x || endpoint.y !== goal.y)) throw new Error("路线终点与任务入口不匹配");
          status.textContent = "正在前往任务入口…";
          await runQuestRoute(route.segments, route.origin, port, controller.signal);
          const arrived = port.view();
          if (!goal || !arrived || arrived.floor !== goal.floor || arrived.x !== goal.x || arrived.y !== goal.y || arrived.moving || arrived.fighting) throw new Error("未到达任务入口，任务停止");
          // A second session snapshot follows all Move messages on the socket. It
          // confirms arrival on the server, including the zero-step case.
          status.textContent = "正在向服务器核对入口位置…";
          const confirmed = await host.route(destination, port, controller.signal, explicitGoal);
          if (!confirmed.ok || confirmed.candidate !== route.candidate || confirmed.segments.length !== 0 || confirmed.origin.floor !== goal.floor || confirmed.origin.x !== goal.x || confirmed.origin.y !== goal.y) throw new Error("服务器未确认抵达任务入口，任务停止");
          candidate = route.candidate;
          port = open();
          activePort = port;
        }, port, controller.signal, () => { status.textContent = "战斗中，等待战斗结束后重新规划路线…"; }, combatQuest ? 64 : 3);
        return candidate;
      }
      if (isCookingPreset(quest)) {
        const recipe = cookingRecipes[quest];
        const repeat = isArchivedCookingPreset(quest);
        do {
          const firstMissing = planCooking(recipe, port.view()).missing[0];
          const entrance = repeat && firstMissing
            ? {floor:2009, x:marinusCookingShops[firstMissing.shop].x, y:marinusCookingShops[firstMissing.shop].y}
            : recipe.entrance;
          if (firstMissing) {
            const route = repeat ? `marinus-kitchen-${entrance.y}` as const : quest;
            await visit(route, [entrance]);
          }
          const product = await runCooking({...recipe, entrance}, port, controller.signal, message => { status.textContent = message; });
          status.textContent = cookingResult(recipe, product);
          if (repeat) {
            bagInput = true;
            try {
              await requestResume(controller.signal, `${status.textContent}。整理背包后可继续做一份。`, "继续做一份");
            } finally { bagInput = false; }
          }
        } while (repeat);
        return;
      }
      if (quest === "geya" || quest === "geya-collect-shells") {
        const actions = {
          quests: () => host.adultState()?.quests ?? [],
          view: () => port.view(),
          async goto(destination: GeyaRoute) { await visit(destination, goals[destination]); return port; },
          verify: (condition: () => boolean) => host.verifyTaskState(controller.signal, condition),
          notice: (message: string) => { status.textContent = message; },
        };
        if (quest === "geya-collect-shells") {
          const count = await runGeyaCollectShells(actions, controller.signal);
          status.textContent = `当前持有不可思议的贝壳 ×${count}`;
          return;
        }
        const completed = (id: number) => actions.quests().some(entry => entry.id === id && entry.state === "已完成");
        if (completed(6) && completed(7)) throw new Error("该角色已完成哥亚山小猪传情");
        if (!completed(6)) await runGeyaShell(actions, controller.signal, !completed(7));
        if (!completed(7)) {
          const bracelet = await runGeyaLetter(actions, controller.signal);
          status.textContent = `哥亚山小猪传情已完成，获得${simplified(bracelet.name)}`;
        } else {
          status.textContent = "哥亚山小猪传情已完成，获得特洛昆";
        }
        return;
      }
      if (combatQuest) {
        if (host.inParty()) throw new Error(`${names[quest]}请先离开队伍`);
        const notice = (message: string) => { status.textContent = message; };
        const fights = host.beginQuestBattles(controller.signal);
        const checkTravel = () => {
          const result = fights.latest();
          if (result && !battleCanContinue(result)) throw new Error(`途中战斗未获胜，${names[quest]}已停止`);
        };
        const goto = async (destination: LumberRoute | FishingRoute | BanditRoute) => {
          if (destination === "fishing-rod") fights.target(fishingSpots.rod);
          if (destination === "fishing-line") fights.target(fishingSpots.line);
          if (destination === "lumber-field") fights.target(lumberGatheringSpot);
          await visit(destination, goals[destination], checkTravel);
          return port;
        };
        const verify = (condition: () => boolean) => host.verifyTaskState(controller.signal, condition);
        try {
          if (quest === "lumber") {
            const bracelet = await runLumber({
              quests: () => host.adultState()?.quests ?? [],
              level: () => host.adultState()?.level ?? null,
              view: () => port.view(), goto, verify,
              gather: (current, signal) => farmLumber(current, fights.latest, notice, signal),
              notice,
            }, controller.signal);
            status.textContent = `伐木任务已完成，获得${simplified(bracelet.name)}和 20,000 石币`;
          } else if (quest === "fishing") {
            const result = await runFishing({
              view: () => port.view(), goto, verify, notice,
              waitForDay: signal => host.waitForFishingDay(signal, notice),
              gather: (kind, current, signal) => gatherQuestItems(fishingSpots[kind], current, fights.latest, view => {
                if (hasFishingStock(view, kind)) return true;
                if (view.inventory!.items.filter(item => item.slot >= EQUIP_SLOTS).length >= 45) throw new Error("背包已满，请腾出空间后继续钓鱼");
                return false;
              }, signal),
            }, controller.signal);
            const rewardText = result.rewards.map(({ item, count }) => `${simplified(item.name)} ×${count}`).join("、");
            status.textContent = `已交付${simplified(result.rod.name)}，获得${rewardText}`;
          } else if (quest === "bandit") {
            const reward = await runBandit({
              quests: () => host.adultState()?.quests ?? [],
              level: () => host.adultState()?.level ?? null,
              view: () => port.view(), goto, verify, notice, fight: fights.fight,
            }, controller.signal);
            status.textContent = `强盗洞窟已完成，获得${simplified(reward.name)}`;
          } else {
            const native: FireWarriorHost & NativeGatheringQuestHost = {
              quests: () => host.adultState()?.quests ?? [],
              available: host.availableQuests,
              level: () => host.adultState()?.level ?? null,
              view: () => port.view(), verify, notice, fight: fights.fight,
              async goto(point) { await visit("", [point], checkTravel); return port; },
              async gather(spot, currentPort, inspect, signal) {
                fights.target(spot);
                try { await gatherQuestItems(spot, currentPort, fights.latest, inspect, signal); }
                finally { fights.target(null); }
              },
              async warp(enter, destination) {
                await retryQuestRouteAfterBattle(async () => {
                  checkTravel();
                  await runQuestWarp(enter, destination, port, controller.signal);
                }, port, controller.signal);
                port = open();
                activePort = port;
                return port;
              },
            };
            if (dragon) {
              const reward = await runFiveBrothers(native, dragon.name, controller.signal);
              status.textContent = `五兄弟任务已完成，获得${simplified(reward.pet.name)}和${simplified(reward.item.name)}`;
            } else {
              const rewards = quest === "fire-warrior" ? await runFireWarrior(native, controller.signal)
                : quest === "fire-festival" ? [await runFireFestival(native, controller.signal)]
                : quest === "john" ? await runJohn(native, controller.signal)
                : quest === "marju" ? [await runMarju(native, controller.signal)]
                : caveChoice ? [await runDragonCave(native, caveChoice.id, controller.signal)]
                : quest === "salt-mine" ? [await runSaltMine(native, controller.signal)]
                : await runDreamCave(native, controller.signal);
              status.textContent = `${names[quest]}已完成，获得${rewards.map(reward => simplified(reward.name)).join("、")}`;
            }
          }
        } finally { fights.stop(); }
        return;
      }
      const entrance = fromYayoi ? "friendship-yayoi" : quest;
      const candidate = await visit(entrance, goals[entrance], () => {
        const state = host.adultState();
        if (!state) throw new Error("还未收到角色状态");
        if (quest === "friendship" && state.quests.some(q => q.id === friendshipQuest.id)) throw new Error("该角色已接取或完成友谊任务");
        if (quest === "adult") adultQuestScript({...state, floor: state.floor === 10204 ? 10204 : 10202}, 30, 13);
        if (itemQuest) verifyItemStage(itemQuest.script({ ...state, floor: itemQuest.floor }));
      });
      if (traffic) program = parseQuestProgram(traffic.candidates[candidate].script, Object.hasOwn(generatedTravelRoutes, quest) ? {archiveTravel:true} : undefined);
      if (!program) {
        const state = host.adultState();
        const view = port.view();
        if (!state || !view) throw new Error("还未收到角色状态");
        const source = itemQuest ? verifyItemStage(itemQuest.script(state)) : adultQuestScript(state, view.x, view.y);
        program = parseQuestProgram(source);
      }
      const { steps, lines } = program;
      await runQuestSteps(steps, port, controller.signal, (index, step) => {
        const action = questStepLabel(step);
        status.textContent = `第 ${index + 1} / ${steps.length} 步 · ${action}`;
      }, lines, requestResume);
      const arrival = quest === "scenic" ? {end:scenicEnd,label:"萨姆吉尔村"} : traffic;
      if (arrival) {
        const {end,label} = arrival;
        status.textContent = "正在向服务器核对终点坐标…";
        const { ok, origin } = await host.route(quest, port, controller.signal);
        if (!ok || origin.floor !== end.floor || origin.x !== end.x || origin.y !== end.y) {
          throw new Error("服务器尚未确认抵达终点");
        }
        status.textContent = `已到达${label}（${end.x},${end.y}）`;
      } else if (quest === "adult") {
        status.textContent = "正在核对成人仪式的任务记录与仪之兜…";
        if (!await host.verifyAdult(controller.signal)) throw new Error("服务器尚未确认成人仪式完成并换得仪之兜");
        status.textContent = "成人仪式已完成，已收到仪之兜";
      } else if (quest === "friendship") {
        status.textContent = "正在向服务器核对任务状态与奖励…";
        if (!await host.verifyFriendship(controller.signal, fromYayoi)) throw new Error("没有收到任务完成状态和奖励");
        status.textContent = `任务已完成，已收到${fromYayoi ? "仙尼亚的花" : "不可思议的贝壳"}`;
      } else if (quest === "yam") {
        status.textContent = "正在向服务器核对任务状态与奖励…";
        if (!await host.verifyYam(controller.signal)) throw new Error("服务器尚未确认已收回家书并获得亚姆亚姆的斧头");
        status.textContent = "任务已完成，已收到亚姆亚姆的斧头";
      } else {
        status.textContent = "正在向服务器核对任务状态与奖励…";
        if (!await host.verifyHerb(controller.signal)) throw new Error("服务器尚未确认已交付草药并获得护身符");
        status.textContent = "任务已完成，已收到老爷爷的护身符";
      }
    } catch (error) {
      const problem = error instanceof Error ? error.message : String(error);
      const at = activeTrial && activePort?.view();
      status.textContent = activeTrial ?
        `${simplified(activeTrial.title)} · ${problem}${at ? ` · 地图 ${at.floor}（${at.x},${at.y}）` : ""}` : problem;
    } finally {
      active = null;
      activeQuest = null;
      activeTrial = null;
      bagInput = false;
      activePort = null;
      for (const startButton of starts) startButton.disabled = false;
      current.textContent = "当前没有运行中的任务";
      stop.disabled = true;
    }
  }

  return { cancel, startPreset, allowsBagInput: () => bagInput && !active?.signal.aborted, companionSnapshot() {
    return { current: current.textContent ?? "", status: status.textContent ?? "", running: activeQuest ?? activeTrial?.id ?? "", tasks: companionTasks };
  }, partyChanged() {
    if (activeTrial && host.inParty()) {
      activePort?.stop();
      cancel("试运行需要单人，加入队伍后脚本已停止");
    }
    if (activeQuest && host.inParty() && (autoEscapeRoutes.has(activeQuest) || activeQuest === "adult" || combatPresets.has(activeQuest))) {
      activePort?.stop();
      cancel(`${names[activeQuest]}需要单人，加入队伍后任务已停止`);
    }
  } };
}
