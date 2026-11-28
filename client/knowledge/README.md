# 离线资料包

`catalog.json` 是版本 1 的可读条目，任务含前置、流程、收益和已知差异；本服数据按编号分卷，章节列出具体记录。`coverage.json` 按条目和来源记录 `ready`、`needs-check` 或 `unavailable`。条目可读并不代表每个关联来源均已完全核对：请同时查看来源状态及原因。历史路线不保证与本服实现一致，8.5 条目尤其如此。`repo:/` 指向本仓库对应文件，并非网络链接。

`input/guides.tsv` 和 `input/sources.tsv` 保存人工整理及来源映射。生成器读取这两份文件，并通过 `server/cmd/knowledge-export` 导出当前游戏数据：

```sh
python3 client/knowledge/build.py [go可执行文件路径]
node --test client/test/knowledge-catalog.test.ts
```

需要已安装符合 `server/go.mod` 的 Go 工具链，以及预先缓存在 Go 模块缓存中的依赖。构建设置 `GOTOOLCHAIN=local`、`GOPROXY=off` 和 `GOSUMDB=off`，不会下载工具链或模块；依赖缺失时会报错。构建不访问历史资料网站。更新游戏数据或整理表后重新生成两个 JSON，再检查差异。目录按游戏加载数据生成；宠物模板包含战斗专用敌人。商店名称直接采用服务端的商店清单逻辑，道具店最多列出前 32 个有效条目；无固定配置的清单保留原记录。商店清单和加工数据不能替代游戏内实际条件。
