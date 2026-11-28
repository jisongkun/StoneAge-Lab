# 石器网页助手基础交付 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 在飞牛离线运行网页，能搜到本地攻略，并让内置任务从可达入口无缝启动，同时为旧脚本兼容和后续功能留出可验证的共同接口。

**Architecture:** Go 的地图服务计算允许路径的步数与预计换图；浏览器继续使用原生移动、门楼对话及角色状态。百科内容从有来源的离线结构化资料包加载，所有搜索、媒体、脚本和 WebSocket 都由同一部署提供。

**Tech Stack:** Go、TypeScript、原生 DOM、现有 WS/HTTP 路由、仓库内 JSON 资料与现有游戏资产。

**Spec:** [StoneAge-Lab 网页助手产品设计](../specs/2026-11-29-stoneage-web-assistant-design.md)

## Global Constraints

- 保留原有 4:3 全高游戏、简体体验、12×演出与3×走路。运行时无公网依赖，在飞牛机器没有互联网出口的局域网工作。
- 已有游戏能力由右栏打开原生窗口或调用现有动作；设置仍使用原生状态与存储。只为游戏缺少的选项或功能新增实现。
- 每个正常脚本步骤无需确认，当前角色必须用原生动作；用户能停止。抵达入口后以服务端楼层、坐标及任务阶段为准再启动。
- “最近”按实际可通行步数，其次少换图，最后候选声明顺序。前置或阶段错的入口不参与，未证实的路线与脚本继续标注状态。
- 本地收录按可核验来源与资料许可。自己的整理和游戏数据可落地，来源不作为运行依赖。无法取得正文时逐项记录，不拿只有标题的索引顶替资料内容。现有账号和正式存档保持独立于验收。
- 各任务提交只包括其负责文件。已有未提交改动用于验收基线，避免修改或者顺带提交其他模块。
- 命令：`node --test client/test/*.test.ts`；`cd server && go test -count=1 ./...`。默认 GO 不在 PATH 时可用当前主机已有的 Go 发行版。

## Review Focus

- 攻略可检索到标题、条件、奖励与正文。数字和简繁表记可用，站点入口不会产生外域请求。
- 当前地图隔墙更近的入口不能胜出，楼梯和单向传送按实际落点计算；无路不能误启动。
- 接近时遇敌、换图或取消不可启动错误角色的脚本。任务步骤已经完成时不重复领物或扣费。
- 离线会话首次打开也必须可进入，包括网页、WebSocket、图片、字体、数据和播放资源。缓存命中不能掩盖错误。
- 整份旧脚本超限、非法动作和缺失编码要给具体原因，失败前不发任何角色指令。

### Task 1: 资料包与离线完整度

**Files:** Create: `client/knowledge/catalog.json`、`client/knowledge/coverage.json`、`client/test/knowledge-catalog.test.ts`；可新增同目录分卷或仓库内可重复执行的资料生成工具。

**Interfaces:** Produces: schema `{version:1, entries: [{id, category, era, title, aliases, summary, sections: [{title, text}], sources: [{label, url}], local?:{questLogId?, events?}}]}`。此处 URL 为出处静态信息。覆盖表按来源和条目标注 `ready`（有本地可读内容）、`needs-check` 或 `unavailable`。

- [ ] 用测试确认弥生与日美子、泪之石、8.0 七任务有可读正文、出处与本服已知编号，文件内引用的本地附件存在，所有 `ready` 条目至少有一段正文。运行测试确认失败原因是资料包缺失。
- [ ] 导入本地主机已保存的索引和可用原游戏数据。用历史攻略验证任务名称、前置、流程和收益，保存原创短整理；保留资料缺口。优先涵盖17173全部148入口及按版本整理的131条任务，按版本和来源去重并保留同名不同版本。分卷纳入物品、精灵魔法、宠物、骑乘、技能、地图、商店、料理、合成等已核的本服目录和事实。
- [ ] 运行单项及全套测试，报告按分类的正文条目数和缺项。提交资料模块。

### Task 2: 普通地图上的最近入口规划

**Files:** Create: `server/internal/data/routeplan.go` 与对应测试；如需要可就地复用同包的已加载地图和传送点。

**Interfaces:** Produces: `(*data.Game).NearestRouteStart(origin RoutePoint, candidates []RoutePoint) (RouteStartPlan, bool)`，其中 `RoutePoint{Floor, X, Y int}`、`RouteStartPlan{Candidate int, Points []RoutePoint, Steps int, Transitions int}`。Points 是按原生移动顺序经过的格子，可含跨层落点。结果必须让调用方按路径分段。前置过滤由运行层完成。bool false 代表该规划没有验证出可达路线，页面据此不给开始指令。

- [ ] 构造合成地图并写失败用例：被围住的近点输给可达远点；两点同长时少换图优先；正确经过单向传送，返向没有路；起点已是候选时零步；无路返回 false。补一个真实资料的同层或普通门楼案例。
- [ ] 复用 TileSet.Walkable、Game.Warps 和静态 NPC 阻挡，沿普通走路方向和实际抵达的传送点查找。设有界状态访问并在失败时保守返回 false。只能规划，实际移动继续由客户端发正常动作。收费交通后续由声明该交通的任务路线提供并另测。
- [ ] 运行单项目和 Go 全套，提交规划模块。

### Task 3: 成人礼与任务入口的端到端接入

**Files:** Modify: `proto/messages.json` 及生成文件、接收消息的服务端代码、`client/src/main.ts`、`client/src/quest-panel.ts`、`client/src/quest-runner.ts` 和路段适配；Tests: `client/test/quest-adult.test.ts`、独立浏览器流程。

**Interfaces:** Consumes: Task 2；`adultQuestScript`、`adultQuestComplete` 与已有 QuestLog、Status、Inventory。为已登录角色新增带相关请求标记的路线规划查询，服务端从会话角色取得起点。响应只含正常可走的路线和所选候选，客户端逐段验证。

- [ ] 首先以普通角色回归测试锁定原入口未接线和离入口不能开始的现状。新增至少两个起点、绕过假近、途中停止、无路、校验到达、开跑一次等断言。
- [ ] 接成人礼宿主读取等级、背包与任务日志，已有仪玉和已领帽子阶段正确处理。路由步骤覆盖原生步行、普通传送、走到门卫、原生日志奖励核对。更换角色、地图或终止时不使用同屏旧响应。
- [ ] 用独立数据库实跑友谊与成人礼。允许为隔离实例准备成人礼等级并在报告说明；验证29/30级、14/15个空位、15枚仪玉消耗、仪之兜到账和重登保持。提交本模块。

### Task 4: 右侧离线百科和离线浏览验收

**Files:** Create: `client/src/assistant-knowledge.ts`、`client/test/assistant-knowledge.test.ts` 及浏览器验收；Modify: 页面右栏挂载与必要的本地静态发布路由。

**Interfaces:** Consumes: Task 1 的目录约定和现有角色任务信息。任务卡如果有 Task 3 的安全执行入口就调用它，资料条目自身可独立打开和检索。

- [ ] 用测试确认首次访问能按任务、物品、精灵魔法和宠物搜索，打开正文和来源标识，无公网 fetch 或外域资源。
- [ ] 本地渲染索引和正文，和本服任务状态连接。页面资源和请求指向本实例。来源可作为简短文字显示，客户端不打开公网链接。
- [ ] 使用新浏览器会话屏蔽非本地出站，从登录、进入地图、打开百科搜索、打开攻略到运行已验任务操作一遍；若涉及容器发布，另查服务端没有依赖外网。提交本模块。

### Task 5: 第一批发布闸门

**Files:** Modify: `docs/master-plan.md` 与 `docs/legacy-assistant-compatibility.md` 的证据；OPSwiki 走自身规则。

- [ ] 对照 PRD 和各独立模块，记录每一项浏览器 E2E 和断网证据，在目标飞牛发布之前确认现役设置、静态资源和可回滚包。
- [ ] 按 OPSwiki 的既有部署流程发布已验收功能。验正式服游戏入口与对应资源、正常账户进图、右栏查攻略，回滚只在遗留问题无法上线时按既有规则。分清现网与离线实验环境。

## 后续计划与整个 Goal

PRD v1.1 补充的速度及日常便利功能已逐项排入 [速度与日常便利实施计划](2026-11-29-stoneage-speed-and-convenience.md)。与基础功能分配文件所有权，避开相同文件上的并行改动。

本基础计划完成后继续执行完整设计。后续子计划依次覆盖真实 ASSA 长脚本（编码、窗口、等待、条件、变量、标签、调用和恢复）、STW/SaSH 兼容及验收语料、其余任务和战斗策略、抓宠和宠物管理、道具采购/料理/合成、组队与多角色队列、百科各类覆盖度、升级与全面离线发布。新的子计划从全功能清单和 PRD 的对应验收项拆分。第一批上线后 Goal 仍保持进行，直到完整覆盖逐项通过，或可核验地记录确实受限的项目。

### Task 6: 局域网运行地址守卫

**Files:** Create: `client/src/runtime-urls.ts`、`client/test/runtime-urls.test.ts`；Modify: `client/src/main.ts` 的资源根与 WebSocket 初始化，限此段。

**Interfaces:** Produces: `resolveRuntimeURLs(location: Pick<Location, "href" | "origin" | "protocol" | "host" | "search">): {assets: string; socket: string}`。默认保持 `/assets/` 和当前部署的 `/ws`。可接受同源的资源根与调试 WebSocket 路径，不使用外站地址、认证信息或异常协议。

- [ ] 写并运行失败用例：HTTP/HTTPS 默认地址、合法的同源子目录、跨源和协议相对 `assets`、`debug&ws` 指向外站、不同端口、内嵌用户信息、无效相对值。预期外站输入不会进入资源及账户连接代码。
- [ ] 调整启动代码，让资源包、声音和 WebSocket 只使用解析结果。保持普通局域网运行及同源调试入口。
- [ ] 跑单项及全客户端测试。检查 `client/index.html` 的实际链接入口有无误加载外站。提交仅本任务的改动。Task 3 的主文件接线从此基础继续。

### Task 7: 抓宠目标筛选与设置

**Files:** Modify: `client/src/ai.ts`、`client/src/aismart.ts`、`client/src/aisetting.ts`、`client/src/menus.ts`；Test: `client/test/ai-capture.test.ts` 与浏览器操作证据。

**Interfaces:** Existing `AiSettings.captureName`、`captureMinHp`、`captureMaxHp` per character, `SmartFighter` name, level and maximum HP. Default values are empty and preserve current capture behavior.

- [ ] Review existing failing/passing core tests and write a new test that makes the configuration entry and its validation behavior observable. Check name input via simplified/traditional Chinese and inclusive minimum/maximum HP, clear settings, invalid bounds and two separate character saves.
- [ ] Add an accessible setting through `AiWindow` using the existing Chinese-capable `InputBox` or existing DOM conventions. Preserve capture, automatic battle and escape behavior. Ensure inputs are removed when switching tabs, leaving the map, or closing the dialog. Mark what max HP filters and that the game server still decides whether capture succeeds.
- [ ] Run focused and complete client tests. Confirm in Chromium with an isolated normal character that opening, setting, persisting and clearing filters is usable; report any actual target-selection exercise separately. Commit only the task files.

### Task 8: 发布包的离线目录和版本标记

**Files:** Modify: `.github/workflows/release.yml`、`client/build.mjs`，管理页版号元素与读取（`server/cmd/saserver/admin/index.html`、`settings.js`）；Tests: 独立构建或对应小型打包测试。主游戏版号显示由集成阶段使用相同 manifest。

**Interfaces:** 继续用现有 GitHub 工作流的版本号及当前发布提交，元数据生成 `client/release.json`，字段 `version`、`commit`、`knowledgeVersion`，在同一实例的 `/release.json` 读取。未提供正式版本时保持开发构建可用。平台包同时包含原有 `client/index.html`、`client/dist/` 和离线运行要用的 `client/knowledge/catalog.json`、`coverage.json`。

- [ ] 先做解包路径或共享打包命令的失败验收，确认缺百科和版本会报错。目录、版本文件均为本地读取。
- [ ] 在既有发布步骤加入本地百科和 manifest，避免包里包含采集输入、存档、凭据和管理配置。管理页从同实例读取已打包版本号；缺 manifest 不干扰原管理操作。
- [ ] 本机构建、打包、解包并检查上述文件和源码对应关系。各平台用原工作流，正式标签在整体发布前验证。记录换机用到的代码、资源与独立存档差异。只提交所属文件，不执行发布。

### Follow-up: 离线百科的 Wiki 目录

**Files:** `client/src/assistant-knowledge.ts`、`client/test/assistant-knowledge.test.ts`。复用右侧助手样式，只有需要时在 `client/index.html` 增加目录样式。

**Interfaces:** 保留 `mountAssistantKnowledge(parent, host)`、已验证任务运行按钮和原生任务日志接口。使用现有百科的 `category`、`era`、`sections`。继续请求同源的两个本地 JSON。

- [ ] 测试用户打开百科时直接看到可点主题目录，任一已加载分类可从目录进入。验证可无输入地来到 1.82、8.0 和单独标明的 8.5 任务，打开条目后可退回原版本列表。
- [ ] 测试本服图鉴经过分卷能点开具名的物品、宠物或魔法。测试后退保留分页，搜索和分类筛选保留原精确匹配，清空后回到合适的目录层级。
- [ ] 实现主题首页、版本和分卷目录以及返回导航。显示可理解的分类和记录标题，正文保持离线阅读。对已验证的任务保持同一原生入口。
- [ ] 用实际局域网目录数据验收 240 像素右栏和窄屏抽屉。禁用外网，从无输入首页打开任务与宠物，检查返回与搜索。测试通过后跟随下一次增量发布。
