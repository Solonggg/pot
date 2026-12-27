# game.db 当前设计

> 状态：现行。作者：wangjie。SQLite `PRAGMA user_version = 8`（逻辑设计 v12），35 张业务表 + 10 个热点二级索引（`desktop/pipeline/lib/schema.mjs`）。
>
> `user_version = 8` / v12 变更（2026-12-26）：新增 PoE2 1.0 征服者异界导航域 3 张表（`conquerors_troop` 137 行、`conquerors_recruit` 112 行、`hideout_reward` 1,290 行，由 `desktop/pipeline/build-atlas-nav/` 从 1.0 Bundles2 提取构建），支撑异界全局小地图、招募兵种三语检索与玩家藏身处 T0/T1 高价值奖励分级；保持 `user_version = 8` 以兼容 iOS 端既有读取契约。
>
> `user_version = 8` / v11 变更（2026-12-17）：`passive_node` 补齐官方图集图标键 `icon`、`is_blighted`、`linked_skills_json` 并独立归类 `kind='mastery'`（435 处簇心星纹，严禁进入 BFS 路径）；`passive_edge` 剔除 mastery 装饰边（保留 5,713 条真实可加点拓扑边）并新增官方弯曲轨道精确圆心 `arc_cx` / `arc_cy`（1,999 条弧形连线）；同步引入官方精简图集素材包 `shared/assets/passive-tree/`（含 27 升华油画圆盘、`skills`/`skills-disabled`/`frame`/`main-circle`/`mastery` 图集与 `atlas-meta.json`）；全部 40 套 1.0 BD 补齐完整实战技能栏（开荒 5–8 组 / 异界 7–8 组 / 毕业 7–9 组）。
>
> `user_version = 7` / v10 变更（2026-12-17）：新增官方 PoE2 1.0 天赋树域 2 张表（`passive_node`、`passive_edge`，含 5,435 节点坐标/三语词条/27 升华子图/960 项涂油配方）与 2 个索引（`idx_passive_node_asc`、`idx_passive_node_kind`）；`build_stage` 扩展 `passive_nodes_json`、`ascendancy_nodes_json`、`passive_meta_json` 存储每阶段 BFS 连通校验后的真实官方 `skill` ID 路径；内置热门 Build 扩展至 10 职业 / 27 升华全覆盖的 40 套原型（80 条双轨条目）。
>
> `user_version = 6` / v9 变更（2026-12-17）：新增热门 Build 域 4 张表（`build_archetype`、`build_entry`、`build_stage`、`build_slot_item`）与 3 个热点二级索引（`idx_build_entry_track`、`idx_build_stage_build`、`idx_build_slot_stage`），支持 Standard 常驻原型与 Season 天梯验证双轨、开荒/后期双阶段，强引用 `item(id)` 与 `item_class(code)`；详见 [热门 Build 模块](../builds.md)。
>
> `user_version = 5` / v8 变更（2026-12-14）：`item_class` 新增 6 个数据驱动元数据列（`is_coarse`、`craftable`、`trade_category`、`bone_part`、`rare_cap`、`cls_slug`），由 `desktop/pipeline/lib/class-metadata.mjs` 统一生成，消除双端代码对装备分类的硬编码；落盘 5 个热点二级索引；`meta` 新增 `game_version`、`data_rev`、`schema_version` 版本标识供双端 Manifest 热更新比对。
>
> v7 变更（2026-09-27）：新增 `atlas_map`（异界地图页可标记的普通地图）。
>
> v6 变更（2026-09-27）：异界重做为词缀高亮，`atlas_payload` 删除，新增 `atlas_mark_affix`、`expedition_rumour`。
>
> v5 变更（2026-07-15）：做装通货机制参数代码化（`currency_craft` 删除，参数为 `desktop/src/shared/craft-solver/{catalog,omens}.ts` 常量）；
> 通货游戏内表述由 `item_currency_detail.tt` JSON 的 mod 行派生（`currency_effect` 删除）；
> trade2 通货并入 item 脊柱 `market_*` 镜像列 + `item_term` 译名词典（`currency`、`currency_alias` 删除）；
> `filter`/`filter_option` 更名 `market_filter`/`market_filter_option`。

## 设计目标

`shared/data/game.db` 以规范物品 `item` 为身份脊柱，同时保留交易、做装和显示查找表各自的领域粒度。目标不是减少表数，而是消除详情数据依赖 `name_en` 猜测连接的问题，并保证各数据管线可以独立更新自己的数据域。

## 关键原则

- **物品身份统一**：跨来源物品通过稳定 `item.id` 和 `item_ref` 连接。
- **领域粒度不强并**：交易查找、做装词缀和基底权重保留自己的主键与行结构。
- **跨管线可收敛**：`item.id` 由 `desktop/pipeline/lib/item-id.mjs` 根据 `kind + name_en` 确定性派生，各 writer 可以独立 UPSERT 同一物品。
- **详情保留来源维度**：poe2db 的 `slug`、`cls`、`grp`、图标和 tooltip 快照保留在详情子表，避免视图分组信息丢失。
- **游戏内容入库**：三语名称、tooltip、词缀、通货效果和异界进入 SQLite，不以散装 JSON 替代关系模型。

## 关系总览

```mermaid
flowchart LR
  C["item_class"] --> I["item<br/>(含 market_* 镜像列)"]
  R["外部来源键"] --> IR["item_ref"] --> I
  I --> D["item_*_detail"]
  I --> CE["item_currency_effect"]
  TERM["item_term 译名词典"] -. 补官方缺的译名 .-> I
  C --> M["modifier"]
  MS["modifier_stat"] -. stat_hash .-> M
  MF["modifier_family"] --> M
  MT["modifier_tag"] -. source/key .-> MS
  T["trade_item / market_filter"] -. item_ref 桥接 .-> I
```

建表 SQL 的唯一事实源是 `desktop/pipeline/lib/schema.mjs`；上图只表达主要关系，不替代 DDL。

## 表分区

### 物品脊柱域

| 表 | 关键职责 |
|---|---|
| `item_class` | 全库物品分类主数据；v5 扩展 `is_coarse`（粗粒度过滤项）、`craftable`（是否进入做装类别）、`trade_category`（trade2 交易大类映射）、`bone_part`（渎灵遗骨部位）、`rare_cap`（稀有词缀上限）、`cls_slug`（poe2db 路由段），由 `desktop/pipeline/lib/class-metadata.mjs` 统一填充 |
| `item` | 规范物品；kind 为 `base`、`unique`、`currency`、`gem` 或 `socketable`。`market_*` 列为 trade2 官方镜像（API 通货标识 / 官方排序 / trade2 官方译名 / CDN 图标），与 poe2db 系 `name_cn/tw` 是两套并存的官方译名体系 |
| `item_ref` | `source + ext_key` 到 `item.id` 的硬连接 |
| `item_base_detail` | 基础物品与 poe2db 目录维度 |
| `item_unique_detail` | 暗金详情 |
| `item_gem_detail` | 宝石详情、属性、类型和 hover 资源 |
| `item_currency_detail` | 通货 tooltip、堆叠信息与类别（`category_*`，poe2db 详情页类别行三语，如 Rune / Soul Core / Idol；做装托盘按它给镶嵌物分组） |
| `item_currency_effect` | 精髓/镶嵌物对具体物品类别的词缀效果；`text_cn/tw` 取自同一物品 `item_currency_detail` 的 poe2db 详情页三语原文（`pipeline/lib/effect-text-from-tooltip.mjs`，不用词缀模板套译） |
| `item_skill_effect` | 游戏特效目录，允许不关联宝石 |

`item_ref` 表示来源并集，不要求每个物品同时出现在所有来源。检查目标是引用不悬空，而不是来源齐全。

`item`、`modifier`、`item_currency_effect`、`item_class`、`modifier_stat` 五表带 `search_key` 列：把英文、简中、简中转繁体、繁中、繁中转简体和各简体写法的拼音首字母（多音字最多 8 种）按 `normalizeForMatch` 归一后用「|」连接。
两端搜索框（物品、词缀、物价，iOS 市集）只对这一列做包含匹配，输入 剥离石、剝離石、无效石、無效石、bls、wxs 都能搜到 Orb of Annulment。
繁简转换出来的写法只用于搜索，界面不显示。由 `desktop/pipeline/lib/search-key.mjs` 的 `fillSearchKeys` 生成，各 writer 写完物品名、词缀和效果后调用一次（重算五表约 0.5 秒），`check:data` 校验不为空。

### 词缀与做装域

| 表 | 关键职责 |
|---|---|
| `modifier_stat_group` | trade2 词缀组 |
| `modifier_stat` | 可搜索词缀全集；复合主键保留同 hash 多文本粒度 |
| `modifier_family` | 可打造词缀家族 |
| `modifier` | 可打造子集的 class、pool、前后缀、tier、ilvl 和 weight；pool 除 normal/desecrated/corrupted（参与做装模拟）外，还收 poe2db 类别页上的其余池（起源之树、探险符文、液化情感、Orb of Sacrifice 等，只进词缀库，权重为占位值）；`fixed = 1` 表示数值是固定值（上下限相同的范围，poe2db 直接写成数字，如「+3 to Level of all Minion Skills」），同步时按「文字里没有 (a—b) 范围、数字个数与交易站该 stat 模板的 # 个数一致」判定 |
| `modifier_pool` | 词缀池名与 poe2db 页面三语标题、页面顺序（词缀页段名）；繁中标题每个池抓一次 poe2db 繁中页 |
| `modifier_tag` | trade2 与 poe2db 两来源 tag，同表用 `source` 隔离；poe2db 侧由词缀页逐条 `fossil_no` 聚合（stat 键行级精确、family 键并集兜底） |
| `modifier_exclusion` | 跨 family 互斥组——本地维护的游戏机制知识（`desktop/pipeline/lib/data/craft-exclusions-local.json`），poe2db `ModFamilyList` 表达不了 |
| `modifier_weight` | 变体基底权重（poe2db 属性变体页逐条 `DropChance`），不把 `base` 强制解释成具体物品 |

做装通货机制参数（崇高/混沌变体缩池阈值、遗骨变体、定向预兆名）不入库：行为规则本就手写在
`desktop/src/shared/craft-solver/mdp/behaviors/`，配套变体参数是代码常量（`catalog.ts` / `omens.ts`，注释标注
poe2db/poe2wiki 出处）。机制参数变化必然伴随行为代码改版，拆两处只会产生漂移窗口（原 `currency_craft` 表删除）。

`modifier.stat_hash` 逻辑连接 `modifier_stat.hash`。后者不是单列唯一键，因此这里不声明错误的一对一外键。

### 交易与查找域

`trade_item`、`item_term`、`market_filter`、`market_filter_option` 和 `league` 保留 trade2 搜索与显示需要的扁平维度。

- trade2 通货已并入 item 脊柱 `market_*` 列（原 `currency` 表删除）；`GameData.modifier.currencies` 由该列派生。
- 通货名三语 = feed 名（`item.market_name_*`）打底 + `item_term` 词典补缺（物价站差异名、官方没有译名的词条）。
  官方 trade2 已给出繁中名的物品不写进 `item_term`，一律以官方译名为准（2026-09-23，`check:data` 校验）。
- 通货游戏内表述由 `item_currency_detail.tt` JSON 的 mod 行派生（原 `currency_effect` 表删除，tt 覆盖面 749 物品更全）。
- `trade_item`（trade2 items 端点镜像，喂搜索建议）保留独立表；物品身份经 `item_ref` 连接。

### 异界标记域

- `atlas_mark_affix`：可标记词缀池，主键 (target, stat_id)，target 为 waystone 或 tablet；按标记用 stat 聚合同一词缀的各阶，带取值范围（stat 原始值）、value_handlers（描述规则里作用在该 stat 上的数值处理器原文，如 negate、divide_by_one_hundred）、value_scale（由处理器换算的「原始值 ÷ 游戏内显示值」：negate 为 -1、除以 100 为 100、毫秒转秒为 1000；遇到未支持的处理器管线报错）、三语模板（取自游戏描述文件）、碑牌类别和 Pot 预设（preset、preset_min，preset_min 为显示值）。
- `expedition_rumour`：探险日志岛屿传言 ↔ 地图，主键为区域 Id，带三语传言与地图名、国服译名和社区评级。
- `atlas_map`：异界自定义过滤使用的地图，主键为区域 Id（如 `MapRiverside`），带三语地图名和游戏表内顺序。收异界生成池（`endgamemaplocations`）里的普通地图、异界塔、传奇地图和隐藏地图，当前库共 131 张。桌面运行时按区域 ID 补入 `expedition_rumour` 中的独立岛屿和国服译名，合并后共 148 个区域。调研见 `doc/research/game/atlas-map-beacon.md`。不同地图可能同名（如 Fortress、Bastille 繁中都是「堡壘」），界面需按区域 Id 区分。
- 三表由 `desktop/pipeline/build-atlas-marks/` 从解包的游戏文件生成（2026-09-27 取代旧 `atlas_payload`）。
- `conquerors_troop` / `conquerors_recruit` / `hideout_reward`：PoE2 1.0 征服者异界招募兵种三语词典（137 行，含阵营、基础/老兵/精英品级、战力与 `search_key`）、招募据点行索引映射（112 行，含招募费）与玩家藏身处奖励全表（1,290 行，含稀有档标识、T0/T1 默认档位与 `search_key`），由 `desktop/pipeline/build-atlas-nav/` 生成。
  - `conquerors_troop.detail_json` 为可空的兼容扩展列，存放头像相对路径、生命、伤害、要塞招募费和三语名称、阵营、标签、抗性或弱点、特性。异界费用取自 `conquerors_recruit.cost`。当前 137 行归为 77 个兵种。旧 v8 库缺列时仍可读取三张表。

### 单行域

- `meta`：各来源版本、构建时间与双端热更新版本标识（`game_version`、`data_rev`、`schema_version`）。

### 二级索引（`INDEX_DDL`）

- `idx_item_ref_item_id`：`item_ref(item_id, source)`
- `idx_modifier_class_pool`：`modifier(class_code, pool)`
- `idx_modifier_stat_hash`：`modifier(stat_hash)`
- `idx_currency_effect_class`：`item_currency_effect(class_code, kind)`
- `idx_modifier_tag_source`：`modifier_tag(source, kind, key)`

## 写入所有权

| 数据域 | 主要 writer | 更新规则 |
|---|---|---|
| 词库与交易查找 | `desktop/pipeline/build-modifier/` | 重建自己拥有的 stat、trade 和 filter 表；item 的 `market_*` 列按「清列→回灌」对账；只更新 `modifier_tag.source='trade2'` |
| 做装 | `desktop/pipeline/build-craft/` | 更新 modifier、family、weight、exclusion 和物品效果；只更新 `modifier_tag.source='poe2db'` |
| 物品 | `desktop/pipeline/build-items/` | UPSERT 物品脊柱与基础详情 |
| 宝石与详情 | `desktop/pipeline/build-fx-skills/` | UPSERT 宝石、特效、通货和暗金详情 |
| 异界标记 | `desktop/pipeline/build-atlas-marks/` | 读解包的游戏文件，重建 `atlas_mark_affix`、`expedition_rumour`、`atlas_map` |

跨 writer 的 `item_class`、`item`、`item_ref` 和 `modifier_tag` 不能由单域同步整表删除。

## 读取边界

- `desktop/src/main/gamedata/` 打开数据库并管理缓存。
- `desktop/src/shared/gamedb/load.ts` 把表数据组装为 `GameData`，保持无 I/O 的纯读取逻辑。
- renderer 启动时通过 IPC 获取 `GameData`，不直接执行 SQL。
- 详情类 IPC 读取同一个数据库，并在 datasync 换库后统一失效缓存。

## iOS 端读取的表和字段

`ios/Sources/Data/GameDataApi.swift` 直接对 `shared/data/game.db` 执行只读 SQL，不经过 desktop 的 IPC 或 `load.ts`。用到以下表和列：

| 表 | 用到的列 |
|---|---|
| `meta` | `key`、`value` |
| `league` | `id`、`realm`、`text`、`sort` |
| `item_class` | `code`、`group_code`、`name_en`、`name_cn`、`name_tw`、`sort`、`search_key`（市集类别搜索）、`is_coarse`、`craftable`、`trade_category`（v5 数据驱动做装与市集类别映射，向下兼容 v4 兜底） |
| `modifier` | `id`、`gen`、`family`、`name`、`tier`、`ilvl`、`weight`、`stat_scope`、`stat_hash`、`text_en`、`text_cn`、`text_tw`、`class_code`、`pool`、`search_key`、`fixed`（固定值词缀） |
| `modifier_pool` | `pool`、`sort`、`name_en`、`name_cn`、`name_tw`（词缀页其余词缀池段名） |
| `item` | `id`、`name_en`、`kind`、`class_code`、`base_type_en`、`name_cn`、`name_tw`、`market_id`、`market_sort`、`market_name_cn`、`market_name_tw`、`icon`、`sort`、`search_key` |
| `modifier_stat` | `hash`、`text_en`、`text_cn`、`text_tw`、`translated`、`sort`、`search_key`（市集合计属性与结果译文兜底） |
| `item_base_detail` | `item_id`、`slug`、`cls`、`grp`、`icon`、`tt_en`、`tt_cn`、`tt_tw` |
| `item_unique_detail` | `item_id`、`grp`、`icon`、`base_en`、`base_cn`、`base_tw`、`tt_en`、`tt_cn`、`tt_tw` |
| `item_currency_detail` | `item_id`、`stack_max`、`variant`、`tt_en`、`tt_cn`、`tt_tw` |
| `item_gem_detail` | `item_id`、`gem_kind`、`tt_en`、`tt_cn`、`tt_tw`（物品页宝石大组） |
| `item_term` | `term_en`、`term_cn`、`term_tw` |
| `modifier_tag` | `kind`、`key`、`tag`、`source`（做装模拟：同化预兆） |
| `modifier_exclusion` | `group_no`、`tmpl_key`（做装模拟：互斥组） |
| `modifier_weight` | `base`、`gen`、`tmpl_key`、`tier`、`weight`（做装模拟：属性变体基底权重） |
| `item_currency_effect` | `id`、`item_id`、`kind`、`class_code`、`gen`、`is_perfect`、`stat_id`、`text_en`、`text_cn`、`text_tw`、`search_key`（做装模拟：精髓与镶嵌物；词缀页搜索） |
| `trade_item` | `category`、`type_en`、`name_en`、`type_tw`、`type_cn`、`name_tw`、`name_cn`、`is_unique`、`sort` |

改这些表或列时，同步改 `ios/Sources/Data/GameDataApi.swift`，并重跑比对样例：`cd desktop && POT_EXPORT_IOS_FIXTURES=1 npx vitest run test/ios-fixtures`，再跑 `cd ios && scripts/test.sh`。

## Schema 变更要求

任何 schema 变更必须同时完成：

1. 修改 `desktop/pipeline/lib/schema.mjs` 和相关 writer。
2. 更新 `desktop/src/shared/gamedb/load.ts`、类型和详情读取器。
3. 更新 datasync 域的 DROP/重建所有权，避免误删跨域表。
4. 更新 `desktop/pipeline/check-data-consistency.mjs` 的表清单、值域、阈值和关系检查。
5. 更新数据库测试与本文的关系图、表分区。
6. 运行 `npm run typecheck && npm test && npm run check:data`。

## 已否决的重构方向

- **trade_item 并入 item**（2026-07-15，M4a）：562 个 currency 类目行与 currencies feed 双写冲突、
  187 个同名跨 kind 桥接歧义、trade2 与 poe2db 译名再度分叉——trade_item 的行本质是"trade2 可搜索
  条目"（与物品多对一带歧义），保留独立表 + `item_ref` 桥接。
- **modifier 三层范式化**（modifier_group → family(模板层) → detail(+值段子表)，2026-07-15，M5b）：
  模板+值段拆分对 en/cn 各自 100% 可逆，但 en/cn 值段错位 30 行（中文把"two additional"译作"2个"
  等），模板层共享值段无法还原三语；按语言各存值段则复杂度翻倍。去重比仅 3.1:1（7378→2347），
  全部消费端吃平铺行，tag/stat 关联已由 `modifier_tag`/`stat_hash` 规范化——范式化无行为收益，
  保留平铺 `modifier` 表。

## 历史设计

[2026-07-14 物品中心重设计定稿与修正记录](../../archive/designs/20260714-game-db-redesign.md)解释了为什么从早期 23 表设想回到 26 表、为什么保留 trade 和 solver 领域表，以及详情表维度如何在读侧核验中被补回。它用于决策追溯，不作为当前 schema 清单。

## 参考

- `desktop/pipeline/lib/schema.mjs`
- `desktop/pipeline/lib/item-id.mjs`
- `desktop/pipeline/check-data-consistency.mjs`
- `desktop/src/shared/gamedb/load.ts`
- `desktop/src/shared/gamedb/types.ts`
- `shared/data/game.db`
