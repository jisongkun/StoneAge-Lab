# 石器网页助手速度与日常便利功能 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement and review each task. Track progress with checkboxes and the plan ledger.

**Goal:** 在现役网页基础上交付 PRD v1.1 的分项速度、快捷操作、补给、界面设置和挂机反馈。

**Architecture:** 服务端继续确认走路和战斗结算；当前角色偏好由现有角色配置保存。通过现有 UI、地图与游戏消息发出正常玩家指令。玩法由测试和独立存档验收，资料、网络和发布沿用基础计划的离线流程。

**Tech Stack:** TypeScript、Go、Node 原生测试、Chromium、已有消息和设置。

**Spec:** [PRD v1.1](../specs/2026-11-29-stoneage-web-assistant-design.md#速度与日常便利功能)

## Global Constraints

- 保留当前 12× 战斗演出、3× 走路和本服设置。手动选指令时限、实际昼夜和任务条件与个人显示设置独立。
- 默认保留旧角色行为，资源操作须有用户主动启用的规则；结果由原生服务端确认。测速与状态刷新不另建外站连接。
- 右栏按原生能力提供入口：战斗、游戏设置、宠物、背包、地图、任务日志和回点直接调用现有入口及状态，缺项先补对应原生功能。对旧功能优先核对可读源码、脚本和本服动作。已核范围内找不到锚点时记下来源、尝试与原因，允许结束该项并继续。行为等效与原格式支持分别验收。
- 基础计划先接通现有右栏、路网和任务入口。涉及相同文件的任务交替执行。每个任务仅提交其所属文件。
- 默认验证 `node --test client/test/*.test.ts`；涉及服务端则加 `cd server && go test -count=1 ./...`。功能验收以独立普通角色为准。

## Review Focus

- 旧角色没有新设置时，使用原模式和速度。重新登录不会取错角色的节奏或预设。
- 速度设置缩短的只能是相应演出、等待或脚本空闲，不能缩短手动选指令时间、显式脚本等待或服务端步频限制。
- 输入文字、交易、战斗和对话时，快捷键与自动操作不能抢控制；停用后不发新动作。
- 状态刷新、找路和恢复必须基于当前地图及角色数据；不能重复执行扣费或丢弃。
- 旧物品同名、保护物品和无法出售时，批量操作不误选、能显示失败理由。

### Task 1: 分开设置战斗、走路和自动出手节奏

**Files:** `client/src/battle.ts`、`client/src/ai.ts`、`client/src/aisetting.ts`、`client/src/menus.ts` 的战斗结果停留，必要时独立的 `client/src/battle-pacing.ts`；测试 `client/test/battle-pacing.test.ts`。保持现有快速战斗开关，仅新增原速、服务器倍率演出偏好。此项不修改 `main.ts`。

**Interfaces:** 沿用服务端 `BattleStart.speed`、`turnTime` 和 `EnterFloor.step`。显示原速演出、按服倍率演出和现有快速结算。用当前角色的 `AiSettings` 保存演出偏好、自动出手等待和胜利结果停留，配置缺省沿用现役行为。

- [ ] 先测无新字段的角色、独立设置的三种模式和战斗事件结果一致、可配置自动出手等待但手动时限不变。显示走路当前服倍率，个人界面设置不能改变真实步频。运行测试确认新增行为失败。
- [ ] 接入战斗设置、状态和原生动作，并让正常、加速、快速三种模式保留胜败、经验和掉落摘要。用真实的普通 PvE 战斗验收并提交。

### Task 2: 遇敌方向、距离、步间隔和恢复

**Files:** `client/src/main.ts` 中遇敌控制、必要时新建 `client/src/encounter-mode.ts`，通过现有战斗设置挂载，测试 `client/test/encounter-mode.test.ts`。

**Interfaces:** 复用 `Field.plainWalkable`、`Field.wantDir`、角色位置与出战设置。记录启用角色、地图、锚点、方向、距离和正向间隔。旧配置按站点与一格之间往返。

- [ ] 验证选方向、距离、间隔以及墙、传送点、手动移动、低耐久和不同角色／地图。复核回到原地点、恢复前站点检查与低耐久处理。
- [ ] 先实测自动补给期间暂停，恢复后从现有有效定位继续。重连恢复取最新场景状态；满足条件时才恢复遇敌。用普通角色和实际地图测试并提交。

### Task 3: 脚本节奏、运行反馈与会话恢复

**Files:** `client/src/quest-runner.ts`、`client/src/quest-panel.ts`、`client/src/assistant-battle.ts` 中统计。测试 `client/test/quest-runner.test.ts` 与新的浏览器流程。

**Interfaces:** 使用基础任务运行器与服务端回包。额外命令间隔只能用于两个已核实动作之间，超时由每个等待条件独立控制。统计从实际转换的经验和起点时间计算每小时经验及估计升级时间。

- [ ] 测脚本显式延时、移动受阻、超时、停止后无新动作和恢复时不重复交付；零经验、经验扣减、升级和切角色不产生误导统计。
- [ ] 补齐速度、执行位置和停因显示，按角色保存节奏。会话刷新后优先使用最新位置及服务端任务状态。用停、重登、续跑和发放奖励的隔离过程验证并提交。

### Task 4: 画面、快捷键、地图和角色预设

**Files:** 按依赖分两次在 `client/src/assistant.ts`、`client/src/main.ts`、`client/src/menus.ts`、`client/src/worldmap.ts`、`client/src/ui.ts` 内对应已有入口实现。测试 `client/test/assistant-convenience.test.ts` 与浏览器使用场景。

**Interfaces:** 现有地图列表、NPC、玩家、掉落和坐标；基础计划的最近入口和走路能力用于日常点选。沿用个人保存与本服功能 API。

- [ ] 在宽屏和窄屏验快捷入口、最近布局和右栏收起。重复通过口令输入、输入法、聊天、游戏对话，确保快捷键互不抢占。核对回记录点、复制坐标、地图或 NPC 选中后的可达相邻格。
- [ ] 上述入口验证后接常用语、角色配置导入导出、状态刷新、声音分项、人物／名字和特效可见性、固定视觉时段。导出配置不包含账号凭据。任务条件继续读服务端昼夜。
- [ ] 从服务端允许的动作支持体腕耐速加点目标、出战／骑宠、组队／交易偏好；保留对已有前置限制的反馈。隔离状态下逐项查实际生效并提交。

### Task 5: 背包、补给与状态提醒

**Files:** 按服务端支持选 `client/src/items.ts`、`client/src/shop.ts`、`client/src/aismart.ts`、`client/src/assistant-tools.ts` 中各功能对应入口。测试 `client/test/assistant-housekeeping.test.ts`。

**Interfaces:** 库存、HP/MP、宠物忠诚及装备状态通过现有游戏消息。自动使用、丢弃、出售复用本服操作及返回信息。手选与自动化使用相同的物品判定。

- [ ] 测叠放、同名物、保护规则、缺物或店铺拒绝、人宠补给目标，确认客户端的实际库存增减。启用自动吃经验豆或肉按规则执行，默认保留旧行为。
- [ ] 逐个交付本服已有接入点的背包整理、堆叠、丢肉与自选清理、一键卖肉壳、人宠补血补气。状态提醒覆盖生命、气力、忠诚和装备耐久。明确装备或道具无法判断时的反馈。
- [ ] 普通角色分别验手动、自动和两角色隔离。更新功能矩阵、离线验收和分批发布证据。找不到锚点的个别项写来源及限制，继续其余已验证功能。
