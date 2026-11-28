# 离线资料包

`catalog.json` 是版本 1 的可读条目，任务含前置、流程、收益和已知差异；本服数据按编号分卷，章节列出具体记录。`coverage.json` 按条目和来源记录 `ready`、`needs-check` 或 `unavailable`。条目可读并不代表每个关联来源均已完全核对：请同时查看来源状态及原因。历史路线不保证与本服实现一致，8.5 条目尤其如此。`repo:/` 指向本仓库对应文件，并非网络链接。

`input/guides.tsv` 和 `input/sources.tsv` 保存人工整理及来源映射。生成器读取这两份文件，并通过 `server/cmd/knowledge-export` 导出当前游戏数据：

```sh
python3 client/knowledge/build.py [go可执行文件路径]
node --test client/test/knowledge-catalog.test.ts
```

需要已安装符合 `server/go.mod` 的 Go 工具链，以及预先缓存在 Go 模块缓存中的依赖。构建设置 `GOTOOLCHAIN=local`、`GOPROXY=off` 和 `GOSUMDB=off`，不会下载工具链或模块；依赖缺失时会报错。构建不访问历史资料网站。更新游戏数据或整理表后重新生成两个 JSON，再检查差异。目录按游戏加载数据生成；宠物模板包含战斗专用敌人。商店名称直接采用服务端的商店清单逻辑，道具店最多列出前 32 个有效条目；无固定配置的清单保留原记录。商店清单和加工数据不能替代游戏内实际条件。

### STW 历史地点索引

`input/stw-landmarks.tsv` 摘录 8.0 发布包 `STW1.13/SACH.txt` 的 `[顺移坐标]` 段，按 GB18030 解码；原文件 SHA-256 为 `b0cf369ed40dde13f9110da717811a34cd566bdfdfc48cd21f23caadfe3426ff`。表中 `row` 保留原始 A 编号，`floor`、`x`、`y`、`name` 保留历史记录；`map`、`warp_x`、`warp_y` 和 `warp_source` 记录本服对应地图及原生换图格证据。此文件是可脱离原发布包重建目录的静态摘录，不含账号、聊天或配置段。

首批覆盖北岛、萨姆吉尔村、柯奥村及阿布洞窟、柯尔克道路和海底通路：从原索引中挑选本服已加载地图内、与本服原生换图格重合或上下左右相邻、且最近的换图格唯一的记录；其配置文件中换图点是单格 `npcgen_warp`。共 17 张地图、57 条，不代表原索引其余地点不存在。历史名称及路线条件尚未逐一核实；靠近换图格也不证明名称或历史功能一致。网页分开显示历史坐标与本服换图格，不提供瞬移，换图可能另有条件。

构建会核对地图名称、范围和邻近距离。`node --test client/test/knowledge-stw-landmarks.test.ts client/test/assistant-knowledge.test.ts` 另外检查原生单格配置与离线目录的浏览、搜索和来源。更新本服数据或增补地点时，需重新核对实际加载结果，再更新摘录与目录。
