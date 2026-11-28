
### Task 1 离线资料包

- 已生成 `client/knowledge/catalog.json` 与 `coverage.json`，来源整理保存在 `input/*.tsv`，本服目录可由 `build.py` 和 Go 导出器离线重建。包内 832 条正文：任务 131、物品装备 364、合成 2、融合 1、职业 1、转生 1、家族 1、料理 84、精灵魔法 9、宠物 64、技能 13、骑乘 6、地图 117、商店 38；其中本服目录 695 分卷、21,024 段记录。
- 版本任务库 131/131 个来源行（其中 8.5 有 13 条）及 17173 148/148 行均有映射。17173 来源标记 127 ready、20 needs-check、1 unavailable：图文页、繁体乱码的原页仍需核对，`sa50_02.htm` 缓存抓取返回 404。相关条目由其他可读资料整理；条目 ready 仅代表本地有正文，并不声称每个来源无缺口。历史内容和本服差异仍应核对，尤其 8.5。
- 缺包时聚焦测试因 `catalog.json` 缺失失败；生成后 `node --test client/test/knowledge-catalog.test.ts` 3/3 通过。使用 `/Users/shinji/Library/Caches/stoneage-lab/go1.27.1/go/bin/go` 重建，两份 JSON SHA-256 均一致；所有 `repo:/` 来源目标存在。完整测试套件留给集成阶段执行。
