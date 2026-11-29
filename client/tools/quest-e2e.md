# Offline preset browser regression

`quest-e2e.cjs` exercises presets through the browser and real game server. Run `quest-batch.ts` against the entire archive after each shared rule change. Its `summary.groups.*.blockingFiles` ranks commands and exact combinations by affected files and counts whole-program errors separately. Select browser cases for each newly supported behavior and its distinct branches. Use the same verified mapping for the other fully converted archive entries.

Use a trusted local source snapshot, game data and assets. A built browser client can be supplied via `--client` and a built native server via `--server`. Otherwise the tool copies and builds the client in a temporary directory and builds the server with Go's network access disabled (`GOPROXY=off`, `GOSUMDB=off`, `GOTOOLCHAIN=local`, `-mod=readonly`). No dependencies are installed. Node needs built-in TypeScript stripping and WebSocket support. The Playwright module and Chromium must already exist locally.

```sh
node client/tools/quest-e2e.cjs \
  --source /path/to/versioned-snapshot \
  --client /path/to/versioned-snapshot/client \
  --server /path/to/versioned-snapshot/saserver \
  --playwright /path/to/node_modules/playwright-core \
  --chrome /path/to/Chrome \
  --parallel 2 --out /path/to/report
```

If building, omit `--client` and/or `--server` and set `--go /path/to/go`. `--sqlite` selects the local `sqlite3` executable. The environment equivalents are `STONEAGE_E2E_PLAYWRIGHT`, `STONEAGE_E2E_CHROME`, `STONEAGE_E2E_GO`, and `STONEAGE_E2E_SQLITE`. `--parallel` is limited to 1–4. Use `--cases cook-assa,merge-assa` to select specific scenarios by name. The default runs the route presets and their battle/resume scenarios.

日常发布按行为挑选少量 `--cases`，跑同一条路线的不同坐标或同类 NPC 可以共用已有样本。遇到具体问题时，可用离线扫描输出诊断原包 STW 候选。下方显式指定 `stw-candidates` 会尝试整个候选组，耗时较长：

```sh
node client/tools/quest-e2e.cjs --cases stw-candidates \
  --stw-report /path/to/offline-scan/report.json \
  --playwright /path/to/node_modules/playwright-core \
  --chrome /path/to/Chrome --out /path/to/e2e-report
```

工具为每份候选生成独立用例；不符合可验证路线限制的候选会记录原因。测试从脚本首个行走点预置普通角色，关闭随机遇敌，核对实际执行行、换图、终点及重登结果。报告保留原文件路径和 SHA-256。它验证路线片段，不能证明完整任务、前置或奖励。25/25 指本次原包候选结果；包含其他命名用例的同一报告总体失败；另一份串行报告中五条新预装路线 5/5 通过。此前高并发测试中四条曾因位置修正暂停，串行重测通过。带颜色发话新增的 30 份候选在独立报告中 25 份通过，三份无可行路，两份进入意外地图。

STW 路线可以批测最多 1,024 步。验证程序在暂停时等待显式点击，并检查暂停期间没有发出移动指令。原脚本要求暂停后手动进入另一张地图时，批测记录跳过原因。通过路线验证不包含原提示中的人工对话或战斗。

The JSON report is written to `quest-e2e-report.json` under `--out`; its status and the process exit code fail if any scenario fails. It records the supplied source/client/server paths, source revision when available, release manifest when available, SHA-256 hashes of the served main bundle and server binary, fixture setup and per-case results. Resumed scenarios report movement counts separately for the initial and resumed browser sessions. Temporary run directories and server logs are retained at the report's `runDir` for diagnosis. A source revision does not prove that an independently supplied client or server came from that revision: check the supplied artifacts and release manifest.

Every case starts its own loopback-only server, fresh SQLite database, generated test account and Chromium context. It creates an ordinary character through the game protocol. Friendship uses the original spawn and level. Other cases set their temporary starting location. The adult ceremony starts at level 30 and lumber at level 15. Fishing and the bandit cave start at level 140 with allocated level-up points. Encounter chance is zero except for `battle`, `lumber` and `fishing`, which use temporary copies of game data. Browser HTTP and WebSocket traffic is restricted to that case's loopback server. There are no GM accounts. Fixtures never open the repository's default database.

- `chat-color-stw`: 普通角色运行彩色、默认、零号色三条 STW 发话。发送消息与服务器回执的颜色分别应为 6、4、0，存储的默认颜色仍为 4。
- `friendship`: start at the original Samgir spawn, verify the three map transitions, event 2 and reward 2414 with flower 2415 consumed. Reopen to confirm the event and reward persist. Check the item name condition at spawn and after relogging with the reward.
- `friendship-yayoi`: 从玛丽娜丝自然出生点开始，在同一个任务入口执行反向交付。核对楼层顺序、事件 2、扣除 2414、得到 2415 和重登回读。
- `consumable-assa`: 普通角色实际使用智慧之果 20579 和鱼鳃草 1721，核对原生效果消息和背包分别扣 1、扣 3。服务端拒绝重复水草后脚本停止，重登核对剩余物资。
- `adult`: start one tile from the gate on floor 10202 with the minimum eligible level. Verify entrance to 10204, event 4 and reward 2418 with jade 2417 consumed. Reopen to confirm the event and reward persist.
- `herb`: complete the real task and check event 1, herb consumption and amulet 2427.
- `axe`, `letter`: stop after a real intermediate item, relog and resume; check events 3 and 5 and reward 2448 without restarting the first exchange.
- `battle`: trigger a real encounter during entrance travel, verify no route movement or automatic player command, escape manually, and check replanning and movement resume. It does not complete the quest.
- `scenic`: search using the original script alias, approach the route entrance from an adjacent tile, and confirm the server reports floor 1000 (78,69) on arrival.
- `hotel-katan`: search by alias, start adjacent to the entrance, verify the route moves through floors 1300, 100, and 1400, and confirm the server reports arrival at (74,102) with no chat or NPC requests.
- `samgir-manor`, `kakara-manor`: find either route by its original alias and start on an adjacent tile. Verify both transitions and the authoritative endpoints at floor 1040 (28,41) and floor 4030 (49,34).
- `hotel-katan-mid`, `samgir-manor-mid`, `kakara-manor-last`: start a tile away from a later waypoint. Check the first route's selected waypoint, server confirmation on reaching it, and the remaining route through the expected floors. Select these shorter entry variants with `--cases`.
- `samgir-marinas`: search by the native route alias and start adjacent to the original Samgir point. Check the server-confirmed entrance, both transitions through floor 100 to floor 2000, and arrival at (67,63).
- `marinas-manor` and `marinas-manor-mid`: verify the one-click route from the fishing village or from the first landing through floor 100 to floor 2030 (58,56). The optional `marinas-manor-stw` takes `--stw-report /path/to/report.json` from the offline batch and runs the known original 28-step SEC candidate on its own loopback server, including the two literal chat lines.
- `pet`: seed a temporary pair of ordinary pets, enable the in-game switch and verify a server-confirmed automatic rotation before encounter movement.
- `pet-assa`: seed two ordinary pets and confirm the empty-slot and display-name branches, one native rename, and one native battle selection even when the instruction is repeated. Relog to check the name and selected battle pet.
- `pet-batch`: preview server-derived nicknames for two pets, apply them with one click, verify each native request and the server's confirmed names, then relog.
- `turn-assa`: a second ordinary character sees the server broadcast three pure turns. Verify no movement or NPC command is sent and the native quick-battle setting accepts explicit on and off values, including repeats.
- `moveitem-assa`: verify the empty-slot move and occupied-slot swap requested by the archived first-page forms, skip empty and identical slots, then relog and compare the actual inventory.
- `cook-assa`, `merge-assa`: execute original numeric `LL` forms through native pet skills. Check the exact requested slots, consumption and observed product in the inventory before the native result, then relog. A native returned ingredient is recorded as such.
- `cucumber-juice`: click the recipe in the task list from Marinas with a cooking pet and no ingredients. Verify the server-planned crossing to the shop, exactly two native purchases totaling 220 stones, the observed cooking result and relog persistence. The opt-in `cucumber-juice-partial` starts with cucumber and only buys water for 120 stones. `cook-assa` and `merge-assa` also verify both branches of the legacy pet-skill condition against the native Pets snapshot.
- `geya`: click the Geya quest near the youth on the first floor with a fresh account. Follow the server-planned routes to Karutana and back, then take the flower and letter to the summit and return with the reply. Verify the native pet reward and one remaining shell, the bracelet and both completed journal entries, replay rejection and relog persistence. Random encounters are disabled in the isolated fixture.
- `lumber`: start near Bal with no task items or flags. Verify native walking through the mountain, the permit, at least 14 genuine wood drops, redemption for bracelet 2481 and 20,000 stones, replay rejection and relog persistence. The fixture enables the player's quick battle setting, uses 4× walking, and raises the encounter rate in the two forest tiles while keeping region 88's enemy groups, weights, and item drops. The test can take several minutes.
- `fishing`: start in Jaja with a prepositioned lumber bracelet and no rod or line. Verify both native drops, the nearest craftsperson in Karutana, the expert's daytime exchange, the elder's rewards and relog persistence. The fixture uses 4× walking, quick battles, a player strategy without automatic retreat from hard enemies, and 5× drops. Its raised encounter rate is restricted to the original tree group 541 and Jacra group 468 around the gathering tiles. With the standard server clock, this case can wait for daylight before the first exchange.
- `bandit`: start near Sadon with no quest items. Run at the server's ordinary 3× route speed and use the task's native battle automation with quick battle off. Verify the three event battles and original item drops, journal 9 and reward 2450 after the exchange and relog. `bandit-resume` stops after the first trophy, relogs and verifies that only the other two bandits are challenged. Random encounters are disabled in both fixtures.
- `stw-auto-escape` and `stw-auto-escape-stop`: run the original STW setting with a controlled native encounter in an isolated save. Observe the real escape command, server-confirmed escape, no movement before battle ends, and a verified starting-floor destination. A subsequent encounter without the setting and an independent stop before the first battle command both verify that the setting does not leak. The fixtures use a leveled non-GM character to make native escape reliable.
- `shop-say`: execute the literal `say buy` through the shared runner and the normal nearby chat function. Verify the script matches the fresh purchase window by name and the server supplies the native goods list.
- `npc-pages-assa`, `npc-board-assa`, `npc-yam-assa`: exercise first-line ASSA matches and native replies in three independent cases. The maze researcher advances through ten windows and rejects an unavailable Previous button. The Samgir board checks Previous and Cancel across fresh windows that reuse a sequence number. Yamyam's two dialogs result in the axe entering the bag and quest 3 becoming active.
- `npc-lines-assa`: use the two literal line matches from the archived JOT registration script in the original Jaja NPC windows. Check the actual framing newline, the two native replies and the received checkpoint stone 2552.
- `shop-buy`: start an ordinary fixture at the same shop with 3,000 stones, execute `buy 1,1`, and verify the server deducts 2,000 and awards one item 13065. Verify a single native purchase reply and continued walking to (22,15). Check the item description condition before and after buying the feather, including a Traditional Chinese query against the Simplified Chinese description.
- `npc-assa`: use the original window wait and confirm commands at Himiko. Check the two original game replies target the same NPC, the flower appears in the inventory, and event 2 is in progress.
- `warp-item`: buy a feather through the native shop, run `useitem ?福爾德村` followed by `waitmap 5000,4`, and verify a single self-targeted item-use request, the server arrival at (45,53), and the consumed feather. Repeat the command without a matching item, verify it sends no second request, then relog and verify the destination and inventory.

Case definitions live in `CASES`; adding a preset requires real fixture preconditions and outcome checks through the common executor. A task with different interactions requires a new scenario implementation rather than assuming its completion from a script ending. Server rule values and fixture prepositioning are test conditions, not claims about a live server.
