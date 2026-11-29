// Marinus shop rows and ingredients are from gamedata/npc/genout and itemset6.
// The archived material suffix denotes quality, not purchase quantity.
export const marinusCookingShops = {
  meat: {x:25, y:15, title:"超商的肉店"},
  fish: {x:25, y:17, title:"超商的鱼店"},
  vegetables: {x:25, y:23, title:"蔬果店（之１）"},
  produce: {x:25, y:26, title:"蔬菜店（之２）"},
  fruit: {x:25, y:29, title:"水果店"},
  rice: {x:25, y:34, title:"玛丽娜丝的米店"},
  specialty: {x:25, y:37, title:"地方特产品贩卖员"},
} as const;

type Shop = keyof typeof marinusCookingShops;
type Ingredient = {id:number; name:string; index:number; image:number; price:number; shop:Shop};
type Recipe = {title:string; sourceSuffix:string; entrance:{floor:2009; x:25; y:number}; productId:number; ingredients:readonly Ingredient[]};
export const marinusCookingRecipes = {
  "marinus-russian-pet-food": {title:"俄式宠物食物2", sourceSuffix:"俄式宠物食物2(忠加5).sec", entrance:{floor:2009,x:25,y:15}, productId:12761, ingredients:[
    {id:2346,name:"大的肉",index:3,image:24017,price:30,shop:"meat"},
    {id:12063,name:"新鲜的鱼",index:2,image:24091,price:60,shop:"fish"},
    {id:12148,name:"有光泽的橡树果",index:21,image:24236,price:15,shop:"produce"},
    {id:12089,name:"卡鲁它那产海藻",index:19,image:24258,price:160,shop:"specialty"},
  ]},
  "marinus-sauce-zongzi": {title:"加了酱汁的粽子", sourceSuffix:"加了酱汁的粽子(单体HP250 SP35).sec", entrance:{floor:2009,x:25,y:37}, productId:12927, ingredients:[
    {id:12145,name:"柯奥产的米",index:7,image:24276,price:160,shop:"specialty"},
    {id:2347,name:"高级肉",index:4,image:24026,price:48,shop:"meat"},
    {id:12053,name:"高级的蛋",index:8,image:24081,price:25,shop:"meat"},
    {id:12101,name:"加加产的蕃茄",index:20,image:24097,price:100,shop:"specialty"},
    {id:12081,name:"高级玛丽娜丝虾",index:20,image:24268,price:150,shop:"fish"},
  ]},
  "marinus-primitive-zongzi": {title:"原始粽子", sourceSuffix:"原始粽子(单体HP60 SP10).sec", entrance:{floor:2009,x:25,y:15}, productId:12929, ingredients:[
    {id:2345,name:"干燥肉",index:2,image:24035,price:18,shop:"meat"},
    {id:12143,name:"好吃的米",index:2,image:24276,price:20,shop:"rice"},
    {id:12051,name:"大的蛋",index:6,image:24083,price:10,shop:"meat"},
  ]},
  "marinus-meat-leftovers": {title:"原始肉套餐剩余的东西", sourceSuffix:"原始肉套餐剩馀的东西（全体HP30）.sec", entrance:{floor:2009,x:25,y:15}, productId:12691, ingredients:[
    {id:2344,name:"小的肉",index:1,image:24008,price:12,shop:"meat"},
    {id:12186,name:"普通的油",index:10,image:24078,price:10,shop:"rice"},
    {id:12210,name:"晒干的炭",index:27,image:24182,price:5,shop:"rice"},
  ]},
  "marinus-meat-special": {title:"原始肉的特别套餐", sourceSuffix:"原始肉的特别套餐（全体HP80）.sec", entrance:{floor:2009,x:25,y:15}, productId:12689, ingredients:[
    {id:2346,name:"大的肉",index:3,image:24017,price:30,shop:"meat"},
    {id:12188,name:"香味浓厚的油",index:12,image:24079,price:30,shop:"rice"},
    {id:12212,name:"品质优良的炭",index:29,image:24182,price:20,shop:"rice"},
  ]},
  "marinus-meat-budget": {title:"原始肉的经济套餐", sourceSuffix:"原始肉的经济套餐（全体HP50）.sec", entrance:{floor:2009,x:25,y:15}, productId:12690, ingredients:[
    {id:2345,name:"干燥肉",index:2,image:24035,price:18,shop:"meat"},
    {id:12187,name:"清澈的油",index:11,image:24079,price:20,shop:"rice"},
    {id:12211,name:"燃烧完全的炭",index:28,image:24182,price:10,shop:"rice"},
  ]},
  "marinus-meat-luxury": {title:"原始肉的豪华套餐", sourceSuffix:"原始肉的豪华套餐（全体HP150）.sec", entrance:{floor:2009,x:25,y:15}, productId:12688, ingredients:[
    {id:2347,name:"高级肉",index:4,image:24026,price:48,shop:"meat"},
    {id:12189,name:"塔姆塔姆产的油",index:25,image:24080,price:160,shop:"specialty"},
    {id:12213,name:"加加产的高级炭",index:23,image:24182,price:200,shop:"specialty"},
    {id:12169,name:"萨姆吉尔产的葡萄",index:5,image:24101,price:100,shop:"specialty"},
  ]},
  "marinus-discolored-meat": {title:"变色的肉盘", sourceSuffix:"变色的肉盘（全体HP75）.sec", entrance:{floor:2009,x:25,y:15}, productId:12570, ingredients:[
    {id:2346,name:"大的肉",index:3,image:24017,price:30,shop:"meat"},
    {id:12121,name:"霍特尔产的豆子",index:14,image:24095,price:120,shop:"specialty"},
    {id:12172,name:"水分多的樱桃",index:18,image:24098,price:15,shop:"fruit"},
  ]},
  "marinus-mountain-new-year": {title:"山菜年菜", sourceSuffix:"山菜年菜(单体HP150 SP30).sec", entrance:{floor:2009,x:25,y:15}, productId:12912, ingredients:[
    {id:2346,name:"大的肉",index:3,image:24017,price:30,shop:"meat"},
    {id:12136,name:"有光泽的地瓜",index:18,image:24286,price:15,shop:"produce"},
    {id:12228,name:"有嚼劲的笋子",index:29,image:24552,price:80,shop:"produce"},
    {id:12092,name:"有光泽的红萝卜",index:3,image:24238,price:15,shop:"vegetables"},
    {id:12124,name:"新鲜的香菇",index:12,image:24197,price:80,shop:"produce"},
  ]},
  "marinus-hearty-meat-rice": {title:"有份量的肉饭", sourceSuffix:"有份量的肉饭（全体HP40）.sec", entrance:{floor:2009,x:25,y:15}, productId:12573, ingredients:[
    {id:2345,name:"干燥肉",index:2,image:24035,price:18,shop:"meat"},
    {id:12119,name:"大粒的豆子",index:8,image:24095,price:10,shop:"produce"},
    {id:12171,name:"大粒的樱桃",index:17,image:24098,price:10,shop:"fruit"},
  ]},
  "marinus-fruit-plate": {title:"水果拼盘", sourceSuffix:"水果拼盘（单体SP5）.sec", entrance:{floor:2009,x:25,y:29}, productId:12750, ingredients:[
    {id:12150,name:"普通的桃子",index:1,image:24092,price:5,shop:"fruit"},
    {id:12154,name:"普通的苹果",index:4,image:24086,price:5,shop:"fruit"},
    {id:12158,name:"野草莓",index:7,image:24099,price:5,shop:"fruit"},
    {id:12166,name:"普通的葡萄",index:13,image:24102,price:5,shop:"fruit"},
    {id:12170,name:"普通的樱桃",index:16,image:24098,price:5,shop:"fruit"},
  ]},
  "marinus-fruit-cake": {title:"水果蛋糕", sourceSuffix:"水果蛋糕（捕获率加13）.sec", entrance:{floor:2009,x:25,y:26}, productId:12654, ingredients:[
    {id:12149,name:"好吃时期的橡树果",index:22,image:24236,price:25,shop:"produce"},
    {id:12053,name:"高级的蛋",index:8,image:24081,price:25,shop:"meat"},
    {id:12161,name:"萨姆吉尔产的草莓",index:3,image:24099,price:100,shop:"specialty"},
    {id:12173,name:"萨姆吉尔产的樱桃",index:6,image:24098,price:100,shop:"specialty"},
    {id:12185,name:"奇喀喀产的砂糖",index:29,image:24153,price:120,shop:"specialty"},
  ]},
  "marinus-sugar-zongzi": {title:"沾糖吃的粽子", sourceSuffix:"沾糖吃的粽子(单体HP120 SP15).sec", entrance:{floor:2009,x:25,y:34}, productId:12928, ingredients:[
    {id:12144,name:"新米",index:3,image:24276,price:30,shop:"rice"},
    {id:12184,name:"香味浓厚的砂糖",index:9,image:24153,price:20,shop:"rice"},
    {id:12052,name:"刚产的蛋",index:7,image:24082,price:15,shop:"meat"},
  ]},
  "marinus-seafood-new-year": {title:"海产年菜", sourceSuffix:"海产年菜(单体HP150 SP30).sec", entrance:{floor:2009,x:25,y:17}, productId:12913, ingredients:[
    {id:12080,name:"新鲜的虾",index:19,image:24251,price:100,shop:"fish"},
    {id:12064,name:"深海鱼",index:3,image:24263,price:100,shop:"fish"},
    {id:12088,name:"新鲜的海藻",index:27,image:24266,price:30,shop:"fish"},
    {id:12076,name:"新鲜的章鱼",index:15,image:24281,price:80,shop:"fish"},
    {id:12196,name:"新鲜的贝",index:30,image:24131,price:100,shop:"fish"},
  ]},
  "marinus-salt-fried-crab": {title:"盐味的油炸螃蟹", sourceSuffix:"盐味的油炸螃蟹（全体HP45）.sec", entrance:{floor:2009,x:25,y:17}, productId:12549, ingredients:[
    {id:12066,name:"普通的螃蟹",index:5,image:24243,price:30,shop:"fish"},
    {id:12186,name:"普通的油",index:10,image:24078,price:10,shop:"rice"},
    {id:12178,name:"普通的盐",index:4,image:24158,price:5,shop:"rice"},
  ]},
  "marinus-snow-cake": {title:"石器雪饼", sourceSuffix:"石器雪饼（单体SP50）.sec", entrance:{floor:2009,x:25,y:15}, productId:13112, ingredients:[
    {id:2347,name:"高级肉",index:4,image:24026,price:48,shop:"meat"},
    {id:12209,name:"多多的好喝的水",index:28,image:24144,price:120,shop:"specialty"},
    {id:12185,name:"奇喀喀产的砂糖",index:29,image:24153,price:120,shop:"specialty"},
    {id:12121,name:"霍特尔产的豆子",index:14,image:24095,price:120,shop:"specialty"},
  ]},
  "marinus-stir-fried-greens": {title:"简单的炒青菜", sourceSuffix:"简单的炒青菜（单体SP5）.sec", entrance:{floor:2009,x:25,y:34}, productId:12554, ingredients:[
    {id:12186,name:"普通的油",index:10,image:24078,price:10,shop:"rice"},
    {id:12210,name:"晒干的炭",index:27,image:24182,price:5,shop:"rice"},
    {id:12094,name:"普通的青椒",index:4,image:24093,price:5,shop:"vegetables"},
    {id:12106,name:"普通的包心菜",index:13,image:24235,price:5,shop:"vegetables"},
  ]},
  "marinus-simple-meat-rice": {title:"简单的肉饭", sourceSuffix:"简单的肉饭（单体HP50）.sec", entrance:{floor:2009,x:25,y:15}, productId:12574, ingredients:[
    {id:2344,name:"小的肉",index:1,image:24008,price:12,shop:"meat"},
    {id:12118,name:"有点过期的豆子",index:7,image:24095,price:5,shop:"produce"},
  ]},
  "marinus-green-salad": {title:"绿色沙拉", sourceSuffix:"绿色沙拉（单体SP4）.sec", entrance:{floor:2009,x:25,y:26}, productId:12564, ingredients:[
    {id:12090,name:"普通的红萝卜",index:1,image:24238,price:5,shop:"vegetables"},
    {id:12098,name:"普通的蕃茄",index:7,image:24097,price:5,shop:"vegetables"},
    {id:12138,name:"细的小黄瓜",index:19,image:24193,price:5,shop:"vegetables"},
    {id:12118,name:"有点过期的豆子",index:7,image:24095,price:5,shop:"produce"},
    {id:12106,name:"普通的包心菜",index:13,image:24235,price:5,shop:"vegetables"},
  ]},
  "marinus-meat-zongzi": {title:"肉粽", sourceSuffix:"肉棕(单体HP200 SP30).sec", entrance:{floor:2009,x:25,y:15}, productId:12926, ingredients:[
    {id:2347,name:"高级肉",index:4,image:24026,price:48,shop:"meat"},
    {id:12189,name:"塔姆塔姆产的油",index:25,image:24080,price:160,shop:"specialty"},
    {id:12181,name:"卡鲁它那产的盐",index:17,image:24158,price:120,shop:"specialty"},
    {id:12145,name:"柯奥产的米",index:7,image:24276,price:160,shop:"specialty"},
    {id:12053,name:"高级的蛋",index:8,image:24081,price:25,shop:"meat"},
  ]},
  "marinus-fatty-meat-rice": {title:"脂肪多的肉饭", sourceSuffix:"脂肪多的肉饭（全体HP95）.sec", entrance:{floor:2009,x:25,y:15}, productId:12572, ingredients:[
    {id:2346,name:"大的肉",index:3,image:24017,price:30,shop:"meat"},
    {id:12120,name:"水分多的豆子",index:9,image:24095,price:20,shop:"produce"},
    {id:12172,name:"水分多的樱桃",index:18,image:24098,price:15,shop:"fruit"},
    {id:12188,name:"香味浓厚的油",index:12,image:24079,price:30,shop:"rice"},
  ]},
  "marinus-strawberry-steak": {title:"草莓酱汁牛排", sourceSuffix:"草莓酱汁牛排（全体HP100）.sec", entrance:{floor:2009,x:25,y:15}, productId:12876, ingredients:[
    {id:2346,name:"大的肉",index:3,image:24017,price:30,shop:"meat"},
    {id:12212,name:"品质优良的炭",index:29,image:24182,price:20,shop:"rice"},
    {id:12160,name:"水分多的草莓",index:9,image:24099,price:15,shop:"fruit"},
  ]},
  "marinus-strange-stew": {title:"诡异的牛肉炖煮", sourceSuffix:"诡异的牛肉炖煮（单体HP50）.sec", entrance:{floor:2009,x:25,y:15}, productId:12660, ingredients:[
    {id:12054,name:"晒干的蜥蜴",index:9,image:24273,price:10,shop:"meat"},
    {id:12082,name:"晒干的海星",index:21,image:24247,price:10,shop:"fish"},
    {id:12178,name:"普通的盐",index:4,image:24158,price:5,shop:"rice"},
    {id:12206,name:"好喝的水",index:24,image:24144,price:2,shop:"rice"},
  ]},
  "marinus-luxury-meat-platter": {title:"豪华肉拼盘", sourceSuffix:"豪华肉拼盘（全体HP100）.sec", entrance:{floor:2009,x:25,y:15}, productId:12571, ingredients:[
    {id:2347,name:"高级肉",index:4,image:24026,price:48,shop:"meat"},
    {id:12121,name:"霍特尔产的豆子",index:14,image:24095,price:120,shop:"specialty"},
    {id:12173,name:"萨姆吉尔产的樱桃",index:6,image:24098,price:100,shop:"specialty"},
  ]},
  "marinus-shellfish-rice": {title:"贝类饭", sourceSuffix:"贝类饭（单体HP400）.sec", entrance:{floor:2009,x:25,y:37}, productId:12881, ingredients:[
    {id:2345,name:"干燥肉",index:2,image:24035,price:18,shop:"meat"},
    {id:12051,name:"大的蛋",index:6,image:24083,price:10,shop:"meat"},
    {id:12063,name:"新鲜的鱼",index:2,image:24091,price:60,shop:"fish"},
    {id:12195,name:"大的贝",index:29,image:24132,price:60,shop:"fish"},
    {id:12143,name:"好吃的米",index:2,image:24276,price:20,shop:"rice"},
  ]},
  "marinus-iron-oden": {title:"铁人关东煮", sourceSuffix:"铁人关东煮(单体HP300 SP100).sec", entrance:{floor:2009,x:25,y:37}, productId:12799, ingredients:[
    {id:12205,name:"高级串",index:23,image:24287,price:15,shop:"rice"},
    {id:12081,name:"高级玛丽娜丝虾",index:20,image:24268,price:150,shop:"fish"},
    {id:12069,name:"毛蟹",index:8,image:24270,price:150,shop:"fish"},
    {id:12077,name:"活跳跳章鱼",index:16,image:24272,price:120,shop:"fish"},
    {id:12209,name:"多多的好喝的水",index:28,image:24144,price:120,shop:"specialty"},
  ]},
  "marinus-mirror-mochi": {title:"镜年糕", sourceSuffix:"镜年糕（单体HP150 SP50）.sec", entrance:{floor:2009,x:25,y:37}, productId:12907, ingredients:[
    {id:12145,name:"柯奥产的米",index:7,image:24276,price:160,shop:"specialty"},
    {id:12213,name:"加加产的高级炭",index:23,image:24182,price:200,shop:"specialty"},
    {id:12217,name:"萨姆吉尔产的橘子",index:30,image:23003,price:100,shop:"specialty"},
    {id:12089,name:"卡鲁它那产海藻",index:19,image:24258,price:160,shop:"specialty"},
  ]},
  "marinus-fresh-bread": {title:"香喷喷面包", sourceSuffix:"香喷喷面包（单体HP70）.sec", entrance:{floor:2009,x:25,y:26}, productId:12636, ingredients:[
    {id:12147,name:"大的橡树果",index:20,image:24236,price:10,shop:"produce"},
    {id:12211,name:"燃烧完全的炭",index:28,image:24182,price:10,shop:"rice"},
  ]},
  "marinus-fish-stew": {title:"鱼大锅煮", sourceSuffix:"鱼大锅煮（单体HP270）.sec", entrance:{floor:2009,x:25,y:17}, productId:12712, ingredients:[
    {id:12063,name:"新鲜的鱼",index:2,image:24091,price:60,shop:"fish"},
    {id:12179,name:"粗盐",index:5,image:24158,price:10,shop:"rice"},
    {id:12207,name:"井户水",index:25,image:24144,price:8,shop:"rice"},
  ]},
  "marinus-spicy-hotpot": {title:"麻辣什锦火锅", sourceSuffix:"麻辣什锦火锅（解沉默）.sec", entrance:{floor:2009,x:25,y:34}, productId:1294, ingredients:[
    {id:12208,name:"溪流的水",index:26,image:24144,price:15,shop:"rice"},
    {id:2346,name:"大的肉",index:3,image:24017,price:30,shop:"meat"},
    {id:12117,name:"霍特尔产的大蒜",index:13,image:24096,price:320,shop:"specialty"},
    {id:12080,name:"新鲜的虾",index:19,image:24251,price:100,shop:"fish"},
    {id:12124,name:"新鲜的香菇",index:12,image:24197,price:80,shop:"produce"},
  ]},
} as const satisfies Record<string, Recipe>;
