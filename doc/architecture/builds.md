# 热门 Build 模块设计

> 状态：现行。作者：wangjie。适用范围：桌面端 `BuildsView` + `PassiveTreePanel` + iOS `BuildsScreen` + `PassiveTreeView` + `shared/data/game.db` Schema v8。

## 设计核心：原型母版 × 双轨库 × 双阶段

- **原型母版（`build_archetype`）**：沉淀跨赛季稳定的流派骨架（职业/升华、核心机制循环、防御体系、避坑换界石词缀、过滤器底材提示）。
- **双轨库（`build_entry`）**：
  - `season`（当季验证库，自 1.0.0 *Conquerors of Wraeclast* 起建立）：只收录经 `poe.ninja` 实时天梯、Mobalytics 与 Maxroll 交叉验证的高认可度当季主流 BD，严禁凑数或收录过时 EA 构筑；附当季 `Patch Delta` 与离线整理的 `poe.ninja` 天梯验证快照（占比、样本角色数、`day1_3`/`week1`/`week2_plus`、SSF/HC 标与过滤直链）。
  - `standard`（常驻归档 / 历史底稿）：1.0 期间保持为空（不收录 1.0 之前旧版），自 2.0 换季起通过 `sync-ninja.mjs --rollover` 将上季 1.0 验证条目沉淀归档入 `standard`，标记 `active` / `needs_update` / `archived`。
- **三阶段与页面排版（`build_stage` + `build_slot_item`）**：阶段标签简洁统一为 **毕业**（`endgame_bis`，默认选中）/ **异界**（`endgame_budget`）/ **开荒**（`starter`），明确衔接方式 `direct`（开荒直通）/ `pivot`（平滑转型）/ `endgame_only`（纯后期二号机警示）。详情页按 **技能 → 装备 → 天赋** 排序，全部精选 1.0 BD 均配置完整实战技能栏，装备槽位按部位有序排列并支持双武器组（`weapon1`/`offhand` + `weapon2`/`offhand2`）。

## 数据边界与合规策略

- **客户端不直连爬取 poe.ninja**：所有内置 Build 内容（精选 10 职业 / 21 个高认可度升华共 24 套 1.0 验证流派，弱势或冷门升华宁缺毋滥不凑数）与官方 1.0 天赋树图谱通过构建期管线 `desktop/pipeline/build-passive-tree/{index,fetch-assets}.mjs`（`npm run pipeline:passive-tree` / `pipeline:passive-assets`）和 `desktop/pipeline/build-builds/index.mjs`（`npm run pipeline:builds`）写入 `shared/data/game.db`（Schema v8）及 `shared/assets/passive-tree/`，通过 GitHub Manifest 热更新同步到 PC 与 iOS；外部实时天梯通过受白名单约束的 `poe.ninja/poe2/builds/conquerorsofwraeclast?...` 深链在浏览器打开。
- **官网级三层渐进式天赋树展示（固定升华专属优化）**：
  1. **详情页双画布天赋卡**：使用 GGG 官方 PoE2 1.0 图集（`skills`/`skills-disabled`/`frame`/`background`/`main-circle`/`mastery` + 27 升华官方油画圆盘）与 1,999 条精确圆弧轨道连线；左侧主树中央 `MainCircle` 直接植入当前 BD 固定升华油画圆盘并高亮职业起点，右侧并列展示固定升华圆盘与 `①②③④` 顺位标号；下方配套项链涂油（3 情绪液）、基石/核心大点官方图标胶囊、武器套装 I/II 与珠宝建议；
  2. **全屏官网级交互星图**：桌面端 HTML5 Canvas / iOS 原生 SwiftUI `Canvas`（120fps ProMotion），默认呈现完整 5,000+ 官方暗态星图与三层鎏金已点弧线（去除冗余职业/升华下拉，点按中央固定升华油画直达升华圆盘）、阶段切换对比（开荒/异界/毕业）、武器套 I/II 独立开关、桌面端官网风悬浮 Tooltip、三语/拼音搜索定位与属性汇总抽屉；
  3. **游戏内 `.build` 与 PoB2 节点闭环**：构建期 `passive-planner.mjs` 基于官方 1.0 图谱做多源最短路径 BFS（严禁穿过 `mastery` 与纯涂油孤点）并硬断言单连通，导出 `.build` 自动写入真实 `passives` 节点 ID，导入 PoB2 分享码同样直接复用官网级星图渲染。
- **开发者换季维护**：本地半自动工具 `desktop/pipeline/build-builds/sync-ninja.mjs`（`npm run builds:sync-ninja`）支持 `--audit` 全量强引用体检、`--import-snapshot` 合入本地天梯统计、`--rollover` 一键将上季归档进 Standard 并生成新赛季草稿。
- **个人库隔离**：收藏、养成进度勾选与用户导入的 PoB2 / `pobb.in` 条目保存在桌面 `userData/builds-user.json`，不修改 `game.db`。

## 全模块生态联动

| 联动方向 | 桌面端入口 | iOS 端入口 |
|---|---|---|
| **实时暗金估价** | `desktop/src/shared/builds/cost.ts` 读取本地 `poe.ninja` 缓存按阶段汇总必需/可选暗金 ex/div | `PricesSync.cachedUniquePrices()` + `BuildsLogic.computeStageUniqueCost` |
| **模拟做装** | 黄装槽点击「模拟做装」写入 `useAppStore.pendingCraftBridge` 预填 `CraftSimView`（`builds.test.ts` 校验 100% 可求解） | 黄装槽与暗金槽均支持「查市集最低价」通过 `store.openMarket(MarketQuery)` 跳国际服市集 |
| **正则工具** | 开荒淘货 / 避坑地图词缀点击写入 `useAppStore.pendingRegexBridge` 预填 `RegexToolView` 对应场景 | — |
| **物品过滤器** | 一键写入 `settings.itemFilter.rules['build-gear']` 与 `['build-uniques']` 并定位 `FilterView` | — |
| **PoB2 & `.build` 互通** | `desktop/src/shared/builds/pob.ts` + `export-ingame.ts` 支持 URL-safe Base64/Zlib XML 解码与 PoE2 1.0 `BuildPlanner/*.build` 导出 | — |

## 源码入口与验证

- 数据库 Schema：`desktop/pipeline/lib/schema.mjs`（`SCHEMA_VERSION = 8`、`BUILDS_DDL`、`PASSIVE_TREE_DDL`）
- 数据管线与源数据：`desktop/pipeline/build-passive-tree/index.mjs`、`desktop/pipeline/build-builds/{index.mjs,passive-planner.mjs,sync-ninja.mjs,data/}`
- 共享域与桥接：`desktop/src/shared/builds/{types,cost,pob,export-ingame,bridges}.ts`
- 桌面主进程与视图：`desktop/src/main/builds/index.ts`、`desktop/src/renderer/src/views/BuildsView.tsx`、`desktop/src/renderer/src/components/PassiveTreePanel.tsx`
- iOS 模型、逻辑与界面：`ios/Sources/Data/BuildModels.swift`、`ios/Sources/Logic/BuildsLogic.swift`、`ios/Sources/Screens/BuildsScreen.swift`、`ios/Sources/Screens/PassiveTreeView.swift`
- 验证：`cd desktop && npm run typecheck && npm test && npm run check:data`；`cd ios && xcodebuild build-for-testing`
