# 设计：数据同步 0.5.5

## 方案

按 `doc/architecture/data-pipeline.md` 的管线逐个重跑，写同一个 `shared/data/game.db`：

1. `build-patches`：增量抓官方论坛补丁帖（无 LLM key，不翻译）。
2. `pipeline:modifier`：trade2 词缀、物品、筛选、联盟（联网，无缓存）。
3. `pipeline:craft`：poe2db 各基底类别页；旧缓存 `pipeline/build-craft/cache/` 先挪走，强制重新抓取。
4. `pipeline:items`：poe2db 物品分类页（`build-fx-skills/cache/` 原本为空，全量抓取）。
5. `build-fx-skills`（不带 Bundles2）：宝石、通货、暗金三语详情。
6. 异界策略：`--fetch` 模式未实现，快照 `snapshot/tablet_mods_bilingual.json` 按"旧库 → 新库石板词缀差异"做定点更新（只改有变化的条目，未变条目原样保留、交易 statId 能保留就保留），再跑默认构建。

## 已发现并修正的问题

- **poe2db 页面结构变化**：分类页标签页不再带 `tab-pane fade` 类，改为 `<div id="…">`。`pipeline/lib/items.mjs` 的物品区截止规则失效，读到页尾，把后面标签页里的精髓、合金、遗骨当成法杖、弓等"基底物品"收进去，精髓/碎片/催化剂三类变 0 行、通货少 77 个、物品脊柱多出错误的 base 行。修正：截止规则同时认 `<div id="`。修正后先还原 `game.db` 再按序重跑，避免错误行残留在跨域共享的 `item` 表。

## 取舍

| 备选 | 结论 |
|---|---|
| 直接在现库上重跑修正后的物品管线 | 放弃：`item` 脊柱跨域共享、写入是 UPSERT，错误行删不掉 |
| 还原库后全部重跑 | 采用 |
| 给异界管线实现 `--fetch` | 暂不做：poe2db 石板文本带隐藏属性名、措辞与快照不同，全量替换会改动大量未变条目；定点更新足够 |

## 影响面

- 数据：`shared/data/game.db`、`shared/data/patches.json`、`shared/assets/item-icons/`（新增图标）、`desktop/resources/terms.json`、各管线 `report.json`。
- 代码：`desktop/pipeline/lib/items.mjs`（截止规则）、`desktop/pipeline/build-atlas-strategies/snapshot/tablet_mods_bilingual.json`。
- iOS 随包 `game.db` 同源，iOS 测试需重跑。

## 测试策略（验收标准 → 测试层）

| 验收标准 | 测试层 | 怎么验 | 证据形式 |
|---|---|---|---|
| 1 补丁齐全 | 管线输出 | patches.json 最新帖为 0.5.5c | `evidence/patches.txt` |
| 2 五域重跑 | 管线输出 | 各管线日志尾部与 report.json | `evidence/pipelines.txt` |
| 3 行数变化有解释 | 数据对比 | 同步前后各表行数与关键差异清单 | `evidence/rows-diff.txt` |
| 4 检查与测试 | 健康检查 + 单测 | check:data、typecheck、test、ios test | `evidence/check-*.log` |
