# 数据与管线架构

> 状态：现行。作者：wangjie。数据库事实基准：`shared/data/game.db`，`PRAGMA user_version = 4`。

## 设计目标

- 游戏内容数据集中存入一个可校验的 SQLite 数据库。
- 构建期抓取、转换、写入与运行时读取分离。
- main 进程负责数据库 I/O，shared 负责从查询结果组装纯数据，renderer 只消费 `GameData`。
- 数据重建和应用内同步完成后，必须经过结构、外键、覆盖率和内容检查。

## 数据流

```mermaid
flowchart LR
  E["官方客户端 / trade2 / poe2db / poe2scout"] --> P["desktop/pipeline/ 构建管线"]
  P --> DB["shared/data/game.db"]
  DB --> M["main / sql.js"]
  M --> L["shared/gamedb/load.ts"]
  L --> G["GameData"]
  G --> R["renderer"]
  S["应用内 datasync"] --> T["临时库 / 原子换库"]
  T --> DB
```

## 存储纪律

游戏内容数据必须进入 `game.db`：物品、词缀、通货、宝石、tooltip、异界策略、做装机制和来源映射都不能新增为散装运行时 JSON。

允许保留的文件型数据：

- `desktop/resources/terms.json`：翻译术语覆盖。
- `shared/data/patches.json`：官方公告缓存。
- `desktop/resources/dat-schema-slim.json`：游戏数据解析 schema。
- `shared/assets/**/manifest.json`：本地素材索引。
- `desktop/pipeline/**/data/*.json`：构建输入或机制配置，不是 renderer 直接消费的运行时内容。
- Electron `userData`：设置、收藏、历史、自定义策略和校准数据。

新增例外必须说明为什么不属于游戏内容、谁负责更新以及生命周期；不能只因为写 JSON 更方便而绕过 schema。

## Schema v5 分区

当前数据库共有 23 张业务表，详细字段和关系见[数据库设计](database/design.md)，精确 DDL 见 `desktop/pipeline/lib/schema.mjs`。以下行数是 2026-07-15 仓库库的实查快照，重跑管线后允许变化。

### 物品域

| 表 | 行数 | 职责 |
|---|---:|---|
| `item_class` | 66 | 规范物品分类 |
| `item` | 4193 | 物品脊柱 |
| `item_ref` | 7699 | 外部来源键到物品 ID 的映射 |
| `item_base_detail` | 2450 | 基础物品详情与 tooltip |
| `item_unique_detail` | 445 | 暗金详情 |
| `item_gem_detail` | 963 | 技能、辅助、血脉和元宝石详情 |
| `item_currency_detail` | 749 | 通货详情 |
| `item_currency_effect` | 4949 | 精髓与镶嵌物对装备类别的效果 |
| `item_skill_effect` | 667 | 特效目录与关联宝石 |

### 词缀与做装域

| 表 | 行数 | 职责 |
|---|---:|---|
| `modifier_stat_group` | 11 | 交易站词缀组 |
| `modifier_stat` | 4959 | 词缀搜索目录 |
| `modifier_family` | 497 | 可打造词缀家族 |
| `modifier` | 7378 | 可打造词缀的 class、tier、ilvl 和权重展开 |
| `modifier_tag` | 7960 | trade2 与 poe2db 两来源 tag（poe2db 侧=词缀页逐条 `fossil_no` 聚合） |
| `modifier_exclusion` | 102 | 跨 family 互斥组（本地维护的机制知识，`desktop/pipeline/lib/data/craft-exclusions-local.json`） |
| `modifier_weight` | 9383 | 变体基底权重（poe2db 属性变体页逐条 `DropChance`，保留单属/混合属粒度） |

做装通货机制参数（崇高/混沌变体阈值、遗骨变体、预兆名）为 `desktop/src/shared/craft-solver/{catalog,omens}.ts`
代码常量，不入库（v5：原 `currency_craft` 表删除）。

### 交易与查找域

`trade_item`、`item_term`、`market_filter`、`market_filter_option`、`league` 保持交易与显示所需的原始粒度。
trade2 通货并入 item 脊柱 `market_*` 镜像列（原 `currency`/`currency_alias` 表删除，通货名三语 =
feed 名 + `item_term` 词典补缺，官方已有译名的不进词典）；通货游戏内表述由 `item_currency_detail.tt` 派生（原 `currency_effect` 表删除）。

### 异界标记域

- `atlas_mark_affix`：换界石与碑牌的可标记词缀池（含 Pot 预设）。
- `expedition_rumour`：岛屿传言 ↔ 地图与社区评级。

### 单行域

- `meta`：各数据域的来源版本与构建时间。

## 构建管线

| 命令 | 主要职责 |
|---|---|
| `npm run pipeline:modifier` | trade2 词缀、筛选、通货和三语数据 |
| `npm run pipeline:craft` | poe2db 做装词缀、tag、变体权重与物品效果 |
| `npm run pipeline:atlas` | 异界标记：从解包的游戏文件生成换界石 / 碑牌词缀池与岛屿传言，写入预设 |
| `npm run pipeline:items` | 物品目录与详情 |
| `node desktop/pipeline/build-fx-skills/index.mjs` | 宝石、特效、通货/暗金详情和本地 UI 素材 |

抓取脚本应使用已有 HTTP 缓存与 Referer 规则，避免重复消耗外部站点。写库 schema 统一由 `desktop/pipeline/lib/schema.mjs` 定义。

### 游戏更新后的全量同步

`pipeline:modifier` 会新建空库，其余管线按顺序往里写，所以必须全部按序重跑：

1. `node pipeline/build-patches/index.mjs`：补丁公告，读论坛前 3 页，大版本帖按新闻版式取正文。
2. `npm run pipeline:modifier`：旧库改名为 `shared/data/game.db.prev`（不入库）再建新库。
3. `POT_REFRESH=1 npm run pipeline:craft`：`POT_REFRESH=1` 忽略旧的 poe2db 缓存重新抓取，不加会沿用旧页面。
4. 用 `node tools/unpack-game.mjs` 解包新版游戏文件后跑 `npm run pipeline:atlas [解包目录]`：预设词缀或传言在新数据里找不到会直接报错，按 `doc/research/game/tablet-presets.md` 的方法复核后改 `pipeline/build-atlas-marks/presets.mjs`。
5. `POT_REFRESH=1 npm run pipeline:items`：物品区解析数与页面标注的「/N」相差过大会直接报错、不写库（poe2db 改版的信号）。
6. `POT_REFRESH=1 node pipeline/build-fx-skills/index.mjs`：本机没有 Bundles2 时，技能特效表与宝石颜色从 `game.db.prev` 恢复。
7. `npm run check:data`、`npm run typecheck`、`npm test`；`modifier_stat` 等精确行数是对账快照，确认变化来自新数据后同步更新检查脚本与测试。
8. `POT_EXPORT_IOS_FIXTURES=1 npx vitest run test/ios-fixtures/` 重新导出 iOS 比对样例，再跑 `cd ios && scripts/test.sh`。

## 应用内同步

`desktop/src/main/datasync/index.ts` 注册五个同步域：

- `leagues`
- `modifier`
- `craft`
- `gamedetails`
- `items`

`leagues` 是赛季轮换用的轻量域：抓官方 trade2 `/data/leagues` 只重写 `league` 一张表，
同时刷新物价缓存内嵌的 `meta`（poe2scout 联盟含 `isCurrent` 与 `divinePrice`），
使标题栏联盟下拉与物价换算同时拿到新赛季；物价站不可用时不影响官方联盟表写入。

同一时刻只允许一个同步任务。同步成功后必须：

1. 原子替换生效库。
2. 记录域的 `lastSyncAt`，失败时记录 `lastError`。
3. 失效 `GameData`、物价详情和 gamefiles 详情缓存。
4. 广播 `datasync:changed`，由 renderer 按需刷新。

物价和补丁有独立同步通道，不并入上述域注册表。

## 数据健康检查

`npm run check:data` 由 `desktop/pipeline/check-data-consistency.mjs` 执行，至少覆盖：

- 25 张预期表存在且非空，关键表行数或下限满足要求。
- `modifier_stat` 的归属布尔列与历史总量对账。
- `PRAGMA foreign_key_check` 无违规。
- 词缀简中覆盖率达到阈值。
- tooltip JSON 可解析，物品/宝石分组值域合法。
- 通货详情单源 JOIN 不断链，暗金图标覆盖率满足阈值。
- 异界标记：换界石与 8 类碑牌词缀池非空、预设存在、岛屿传言评级合法。
- `item_term` 译名词典不覆盖官方已有的译名。

修改 schema、表名、内容阈值或 JSON 结构时，必须同步更新健康检查和相应测试。

## 变更流程

1. 在 `desktop/pipeline/lib/schema.mjs` 和数据库设计文档中定义 schema 变化。
2. 更新所有写入管线和 `desktop/src/shared/gamedb/load.ts` 读侧。
3. 更新 `GameData` 类型、IPC 消费端和迁移/兼容逻辑。
4. 更新 `check:data` 与读写测试。
5. 运行 `npm run typecheck && npm test && npm run check:data`。
6. 如果变更表关系，同步更新 `database/design.md` 中的关系图和表分区。

## 参考

- `desktop/pipeline/lib/schema.mjs`
- `desktop/pipeline/check-data-consistency.mjs`
- `desktop/src/main/gamedata/`
- `desktop/src/main/datasync/`
- `desktop/src/shared/gamedb/load.ts`
- `desktop/src/shared/gamedb/types.ts`
- `shared/data/game.db`
