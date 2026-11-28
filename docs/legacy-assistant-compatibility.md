# 旧版助手拆解与网页兼容

## 证据与方法

对发布包 `SABotSupport_v2.0.0.0.zip` 中的 Windows .NET 程序做静态反编译。样本 `SABotSupport.exe` 的 SHA-256 为 `ee5017eaf291a6ce977f0c9831b1af7a05f2a624fca23105f258c754ac78ef8f`。在 macOS ARM64 上用 ILSpyCmd 9.1.0.7988 和 .NET Runtime 8.0.34 读取样本。复现命令为 `ilspycmd --disable-updatecheck -p -o decompiled SABotSupport.exe`。原程序未运行，仓库保留接口结论与本服实现。[样本发布页](https://github.com/Setsu-BHMT/SABotSupport/releases/tag/v2.0.0.0) · [ILSpyCmd](https://www.nuget.org/packages/ilspycmd/9.1.0.7988)

在公开源码中核对 SaSH `1073e5ee11ecd6770346da19f319fdbeb0d0ac4a` 的实际 Lua 接口，并从发布物反编译结果确认 SABotSupport 生成的 ASSA 文本。二者可共享移动、对话和地图等待的概念，语法、参数和流程控制分别处理。[SaSH Lua 绑定](https://github.com/bestkakkoii/SaSH/blob/1073e5ee11ecd6770346da19f319fdbeb0d0ac4a/SaSH/script_lua/clua.cpp) · [脚本生成器源码](https://github.com/Setsu-BHMT/SABotSupport/blob/399d11eae9266527e82f929854a1e8335a5556ec/SABotSupport/RecipeScriptGenerator.cs)

## 功能拆解

| 旧版模块 | 反编译与源码证实的行为 | StoneAge-Lab 接口与状态 |
| --- | --- | --- |
| `RecipeScriptGenerator.GenerateRecipeScript` | 根据菜谱解析材料与材料分类，生成移动、换图、等待、查询背包、购买、料理以及重试分支 | 基础移动指令可适配同一客户端路线。本服已能用现有材料和原生宠物料理，采购路线、店铺规则和原私服配方仍需按本服数据验证 |
| `AssaAutomation.ExecuteScript` | 把生成内容交给 ASSA 的脚本编辑器，再点击执行。登录面板还能选择既有脚本 | 网页右栏编译并运行支持的指令，绑定当前正常登录的角色。本服不依赖旧登录器与桌面程序 |
| `DataPackage`、`BattleMember`、`MainForm.UpdateBattleControls` | 组织我方人物、宠物和敌方成员，显示场次、回合、等级、生命和骑宠 | `BattleStart`、`BattleJoin`、`BattleTurn`、`BattleEnd` 推动网页战斗面板，使用服务器实际下发的成员、耐久、气力、回合和战果 |
| `Lv1EncountDatabase` | 筛选一级敌人，记录地点和生命范围 | 复用 `BattleStart`、地图与角色坐标，已有普通野外遇敌记录和导出 |
| 两份 Big5 `.asc` 改名脚本、`PetCalculator` | 检查宠物等级和昵称，根据四围生成昵称，计算和分享成长 | 本服已有成长、四围复制和单只宠物改名，沿用 `Pets` 和 `PetRename`。旧脚本完整的变量、子程序和批量改名语义尚待实现 |
| `PlayerJournal` 与装备、聊天、多开界面 | 汇总经验、场次、在线状态和装备，合并多个角色的聊天 | 网页已有角色状态与经验、同源标签页共享和聊天。凝梦阁专有 VIP、活力等字段须有本服数据才可还原 |
| 专服预测与补运内容 | 150–200 级激素、宠王、进化和补运配方依赖专服规则 | 独立核对规则和数据。本服现有最高等级为 140，继续显示本服普通成长估算及野外捕获、掉落来源 |

## 指令兼容

这些指令供开发适配和本服验收使用。玩家从网页「任务」直接启动已验收的内置任务，任务文件随发布包部署。

- `findpath(x,y)`、`walkpos(x,y)` 使用本服 `MapReq` 加载路径周边，再走原生寻路和 `Move`。长途划成路点。通过真实传送格换图，遇到错误地图或位置修正时停止。
- `waitmap(floor)` 检查 `EnterFloor` 后的楼层号。
- `dir(x,y)` 定位相邻 NPC 并调用 `Turn`、`Talk`。
- `waitdlg(...)` 检查本次 NPC 的 `NpcWindow`，匹配窗口文本或序号。
- `button(...)` 使用实际窗口的 NPC ID、序号和按钮，发送 `NpcWindowReply`。一份窗口匹配只可消费一次。
- ASSA `.asc` 兼容片段支持 `walkpos x,y`、`chmap x,y` 和 `waitmap 楼层,秒数`。SaSH 超时使用毫秒。文件可用 UTF-8 或 Big5 载入。带失败跳转的 ASSA 指令在执行前报告行号。

这是一套可审阅的逐行指令子集。使用文字常量，执行前解析完整脚本。Lua 表达式、循环、桌面操作和旧脚本的分支跳转需要后续逐项适配。

## 本服任务锚点

第一条路线由本服地图和任务数据编写。在萨姆吉尔出生的新角色离开村长家，找日美子接任务并获得 `2415 仙尼亚的花`，通过三处原生传送格前往玛丽娜丝渔村，将花交给弥生，获得 `2414 不可思议的贝壳`。脚本结束后主动请求 `QuestReq`，同时检查任务 2 已完成、贝壳在背包、交付用花已扣除。[游戏任务数据](../gamedata/npc/sainasu/event) · [内置任务脚本](../client/src/quest-panel.ts) · [本服协议](../proto/messages.json)

“万事通”示例用于单独验证熟悉地图上的数字菜单、下一页和确定按钮。两个示例均从普通角色会话出发。

## 验收证据

- 真实 Go 服务、独立 SQLite 和 Chromium。新建普通 1 级角色，出生点位于 1006，自动走 666 步，经 `1006 → 1000 → 100 → 2000` 三次换图，途中没有 `PosCorrect`。两名 NPC 依次返回序号为 234、231、235、430 的窗口。交付完成后收到 `QuestLog` 任务 2 已完成与 `Inventory` 道具 2414，仙尼亚的花从背包扣除。关闭浏览器并以同一角色重登后，结果仍在。本次路线测试的独立实例关闭随机遇敌，以便复现地图和任务状态。
- 独立普通角色验证了万事通的两个数字选项、下一页与确认。另从出生点执行 `chmap 10,21` 与 `waitmap 1000,5`，服务端返回真实入口 `(98,45)`。停止长等待时没有发送移动或对话。
- 普通角色实走到野外，用实际游戏战斗验证 `BattleStart` 成员、`BattleTurn` 耐久变化 `80/80 → 79/80`、三回合后逃离结算及断线清空。最后一包回合号是已结算回合，面板另列服务器配置的指令时限。

## 8.0 任务包与预装路线

实际下载的 99ds Windows 压缩包为 `SA8.0-20260804.zip`，共 1,217,090,906 字节，SHA-256 为 `09626d720e323e4c7c0f53764a6bf21613df71595347781cc1b646fbd54ea4c7`。包内含 481 份 ASSA 可读脚本、1,004 份 STW SEC 文件，以及游戏资源。对照了任务、交通、练功、抓宠、料理、合成、素材和练技文件。读取和核对脚本文本，不运行压缩包内程序。 [99ds 下载页](https://99ds.com/) · [8.0 Windows 压缩包](https://99ds.com/downloads/windows/Stoneage8.0-Windows.zip)

| 本服预装任务 | 路线与奖励 |
| --- | --- |
| 弥生与日美子的友谊 | 萨姆吉尔出生且尚未接任务，替日美子送花，获得不可思议的贝壳 |
| 成人仪式 | 单人、30 级和 15 个背包空位，从可达入口启动，验证任务完成及仪之兜 |
| 亚姆亚姆的斧头 | 从卡坦村接取，过图交付斧头给马提，送回家书并领取亚姆亚姆的斧头 |

亚姆亚姆用独立存档中的一级普通角色验收。角色从卡坦村入口附近点击任务后实际走了 812 步，经四次换图，完成日志 3 和 5，消耗交付斧头和信件，并获得道具 2448。重登后状态和奖励仍在。重复点击未发送移动或对话。测试启用了正式服的 3 倍走路，随机遇敌在独立测试中设为关闭。

包内堆叠、战宠轮换、材料采购、合成、练技及拾取均有动作证据。沿用现有拖拽、宠物状态、买卖、加工和拾取机制，逐项核对自动触发条件和服务端结果后接入。
