# PoE2 游戏文件目录地图

作者：wangjie

日期：2026-09-26

快照：Steam 客户端 `F:\steam\steamapps\common\Path of Exile 2`，`_.index.bin` sha256 `cd43745c…a610a`，赛季 Forbidden Rites。游戏每次更新都可能增删表和改列，复用前先重新解包核对。

## 怎么解包

```bash
cd desktop
node tools/unpack-game.mjs "<游戏根目录或 Content.ggpk>" "E:/poe2-unpacked/steam"
```

- 脚本调用 `resources/bin/pot-bundle.exe` 的 `list` 和 `extract`，按原路径还原目录树。它只读游戏目录，不改动任何游戏文件。
- 默认只解 `data/` 和 `metadata/`，并跳过特效、地形、材质图这几类大目录，约 5.5 万个文件、1.4 GB，耗时约 20 秒。
- 传前缀可以只解指定目录，例如 `metadata/effects/spells/`。传 `all` 会解全部，约 426 万个文件、解压后数百 GB，一般用不到。
- 输出目录会生成 3 个辅助文件：
  - `_dirs.tsv`：全量 index 的目录汇总，深度 1–4，包含文件数、解压后体积和主要扩展名。
  - `_manifest.json`：解包时间、index sha256、前缀和失败项。
  - 其余为还原后的游戏文件。
- 解包结果放在仓库外，不入库。
- Steam 客户端没有 `Content.ggpk`，游戏根目录下直接是 `Bundles2/`（`_.index.bin` 加 `*.bundle.bin`）。独立客户端是 `Content.ggpk`。脚本对两者都能自动识别。
- 如果 Pot 已经应用过补丁，index 指向的是补丁后的内容。要研究原版文件，先在补丁工具里「还原官方文件」再解包。

## 顶层目录

index 里的路径全部是小写。表中体积为解压后大小。

| 目录 | 文件数 | 体积 | 内容 | 对 Pot 的价值 |
|---|---:|---:|---|---|
| `data/` | 3,559 | 0.8 GB | 游戏数据表（`.datc64`）和词缀描述（`.csd`） | **最高**：汉化、物价注入、词缀标记、传言注释都改这里 |
| `metadata/` | 327,951 | 4.8 GB | 对象模板与脚本：物品 `.it`、怪物 `.ot`/`.ao`、特效 `.pet`/`.epk`/`.trl`、环境 `.env`、UI `.ui` | 高：特效屏蔽、按基底路由词缀描述（`.it` 继承链） |
| `art/` | 1,019,219 | 191 GB | 贴图 `.dds`、模型 `.sm`/`.tgm`、材质 `.mat`、字体 | 低：只取 UI 图标和字体 |
| `audio/` | 50,552 | 2.2 GB | 对白语音 `.ogg`、手柄震动 `.wav` | 无 |
| `minimap/` | 2,800 | 3.6 GB | 小地图贴图 `.dds` 与 `.mtp` | 无 |
| `shaders/` | 197 | 4 MB | HLSL 源码与 FidelityFX 头文件 | 无 |
| `cachedhlslshaders/` | 3,245 | 30 MB | 各图形 API 的着色器编译缓存索引 | 无 |
| `shadercache*/` | 约 57 万 × 5 | 59 GB | 5 套图形 API（agc/d3d11/d3d12/d3d12_xs/vulkan）的预编译着色器 | 无 |

## data/

### data/balance/：数据表

- 根目录下的 1,023 张 `.datc64` 是英文基准表，同时承载所有不分语言的数值、外键和 Id。
- 9 个语言子目录各有 216 张表，只收录含可本地化文本的表：`french`、`german`、`japanese`、`korean`、`portuguese`、`russian`、`spanish`、`thai`、`traditional chinese`。**没有简体中文目录。**
- 语言表与英文表同行同列，只有字符串列的内容不同。所以改文本只改语言表对应的单元格，行号和外键都照用英文表的。
- 格式：`u32 行数` → 定长行区 → 8 字节 `0xBB` 分界 → 变长区（UTF-16LE 字符串、数组）。解析与追加式重写见 `desktop/src/main/l10n/datc64.ts`。行宽由文件本身推导，不依赖社区 schema。

与 Pot 功能相关的表：

| 表 | 用途 |
|---|---|
| `mods` | 全部词缀：Id、Domain、生成类型、Stat1–4 外键；繁中版有 Name 列（词缀名） |
| `stats` | stat Id，是 csd 描述块的键 |
| `baseitemtypes` | 基底名（通货物价注入改它的 Name 列）、InheritsFrom（`.it` 路由） |
| `words` | 传奇名（暗金物价注入改 Text 列） |
| `worldareas` | 区域 Id 与地图名（繁中第 8 列） |
| `endgamemaps` | 终局地图节点：外键指向 `worldareas`、风味描述、**岛屿传言文本**，详见[岛屿传言](expedition-rumours.md)；图钉与光柱见[异界地图光柱](atlas-map-beacon.md) |
| `endgamemaptablets` | 碑牌与地图的关系（仅英文） |
| `expedition2*` | 本赛季航海先祖秘藏机制：船名、符文、配方、雇员派系等 |
| `islandcompleteflags` | 岛屿完成标记（仅英文，无文本） |
| `clientstrings` / `clientstrings2` | UI 固定文案（「未知海域」「島嶼傳言」等标题都在这里） |
| `worldmaplegends` | 世界地图图例（城镇、传送点、头目等） |
| `languages.dat` | 语言枚举 |

### data/statdescriptions/：词缀描述（.csd）

- 共 27 份顶层 `.csd`，另有 `specific_skill_stat_descriptions/` 下 562 份技能专用描述。
- 文件编码为 UTF-16LE 带 BOM。每个 `description` 块以 stat Id 为键，依次写各语言的规则行，数值用 `{0}` 占位。
- **csd 里自带 `lang "Simplified Chinese"` 段落**（国服文本），这一点和 dat 不同。
- 文件之间用 `include` 串成链，例如 `tablet_stat_descriptions.csd` 的第一行就是 `include "Data/StatDescriptions/map_stat_descriptions.csd"`。

| 文件 | 描述对象 |
|---|---|
| `stat_descriptions.csd` | 总表：装备词缀，也包括部分地图词缀（如 `map_additional_player_maximum_resistances_%`「玩家{0}%最大抗性」） |
| `map_stat_descriptions.csd` | 地图与换界石收益类（怪物群大小、物品数量与稀有度等） |
| `tablet_stat_descriptions.csd` | 碑牌（include map） |
| `atlas_stat_descriptions.csd` / `atlas_variant_stat_descriptions.csd` | 异界天赋与异界变体 |
| `endgame_map_stat_descriptions.csd` | 终局地图节点 |
| `expedition_relic_*`、`sanctum_relic_*` | 先祖遗物、圣域遗物 |
| `gem_*`、`active_skill_gem_*`、`meta_gem_*`、`skill_*` | 技能宝石与技能 |
| `passive_skill_*` | 天赋 |
| `monster_*`、`chest_*`、`heist_*`、`leaguestone_*`、`sentinel_*`、`primordial_altar_*`、`utility_flask_buff_*`、`character_panel_*` | 各自对应的对象 |

## metadata/

| 子目录 | 文件数 | 内容 |
|---|---:|---|
| `effects/` | 184,793 | 技能与环境特效：`spells/<技能内部名>/`、`microtransactions/`（MTX）、`environment/` 等。特效屏蔽的主战场 |
| `terrain/` | 85,689 | 地形拼块 `.tdt`/`.arm`/`.tmd` |
| `particles/` | 10,242 | 通用粒子 `.pet` 与拖尾 `.trl` |
| `items/` | 22,925 | 物品模板 `.it`（基底继承链，含 stat_description_list）与外观 `.ao` |
| `monsters/` | 8,107 | 怪物对象 `.ot`/`.ao`/`.act` |
| `mapdevices/` | 1,172 | 地图装置外观（各机制一套） |
| `environmentsettings/` | 1,033 | 环境光照与雾 `.env` |
| `ui/` | 144 | UI 布局 `.ui` 和各语言 `uisettings.*.xml`，其中 `uisettings.tencent*.xml` 是国服配置 |
| `pet/`、`npc/`、`chests/`、`shrines/`、`critters/`、`miscellaneousobjects/`、`projectiles/` | — | 宠物、NPC、箱子、神龛、小动物、杂项、投射物对象 |
| `atlasskillgraphs/`、`leagueskillgraphs/`、`alternateskillgraphs/` | — | 异界天赋、赛季天赋、替代天赋树（`.psg`） |
| `materials/`、`enginegraphs/`、`art/`、`legacy/` | — | 材质与特效图 `.fxgraph` |
| `itemfilters/`、`rulesets/`、`sentinel/`、`tempests/`、`decals/`、`doodads/`、`cinematic/`、`fallbacks/`、`utility/` | 很少 | 零散配置 |

## art/

| 子目录 | 文件数 | 内容 |
|---|---:|---|
| `models/` | 727,885 | 模型；其中 `terrain` 占 56 万 |
| `textures/` | 103,722 | 贴图；`interface/` 是 UI 图 |
| `particles/` | 95,859 | 粒子贴图与材质 |
| `microtransactions/` | 45,911 | MTX 美术 |
| `2dart/` | 22,602 | 2D 美术：`skillicons/`、`bufficons/`、`uiimages/`、`passivetree/`、`atlas/`、`fonts/`（25 个 `.ttf`）等 |
| `2ditems/` | 23,224 | 物品图标，Pot 的图标来源之一 |

每张 `.dds` 旁边都有一个 `.dds.header` 小文件，放在 `Tiny.V0` 这类共享 bundle 里。

## 常用扩展名

| 扩展名 | 格式 | 说明 |
|---|---|---|
| `.datc64` | 二进制表 | 见上文 |
| `.csd` | UTF-16LE 文本 | 词缀描述 |
| `.it` / `.ot` / `.ao` / `.act` | UTF-16LE 文本 DSL | 物品、对象、动画对象、动作；`.it` 用 `extends` 表示继承 |
| `.pet` / `.trl` / `.epk` | UTF-16LE 文本 | 粒子、拖尾、特效包（置空写法见[调研总结](localization-effects-regex.md)） |
| `.env` | 文本 | 环境设置 |
| `.fxgraph` / `.mat` | 文本（JSON 类） | 特效图、材质 |
| `.ui` / `.xml` | 文本 | UI 布局与设置 |
| `.dds` / `.header` | 二进制 | 贴图与其头信息 |
| `.sm` / `.tgm` / `.amd` / `.arm` / `.tdt` / `.tmd` | 二进制 | 模型、地形 |
