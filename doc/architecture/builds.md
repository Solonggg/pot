# 热门 Build 模块设计

> 状态：现行。作者：wangjie。适用范围：桌面端 `BuildsView` + iOS `BuildsScreen` + `shared/data/game.db` Schema v6。

## 设计核心：原型母版 × 双轨库 × 双阶段

- **原型母版（`build_archetype`）**：沉淀跨赛季稳定的流派骨架（职业/升华、核心机制循环、防御体系、避坑换界石词缀、过滤器底材提示）。
- **双轨库（`build_entry`）**：
  - `standard`（常驻经典 / 历史底稿）：跨赛季常驻百科，标记 `active` / `needs_update` / `archived`，展示跨赛季通用基线配置。
  - `season`（当季验证库，如 1.0.0 *Conquerors of Wraeclast*）：继承原型母版，叠加当季 `Patch Delta`（本季核心变动卡片）与离线整理的 `poe.ninja` 天梯验证快照（占比、样本角色数、`day1_3`/`week1`/`week2_plus`、SSF/HC 标与过滤直链）。
- **双阶段（`build_stage` + `build_slot_item`）**：将开荒（`starter`）与后期（`endgame_budget` / `endgame_bis`）解耦，明确衔接方式 `direct`（开荒直通）/ `pivot`（平滑转型）/ `endgame_only`（纯后期二号机警示）。

## 数据边界与合规策略

- **客户端不直连爬取 poe.ninja**：所有内置 Build 内容通过构建期管线 `desktop/pipeline/build-builds/index.mjs`（`npm run pipeline:builds`）写入 `shared/data/game.db`（Schema v6），通过 GitHub Manifest 热更新同步到 PC 与 iOS；外部实时天梯通过受白名单约束的 `poe.ninja/poe2/builds/...` 深链在浏览器打开。
- **开发者换季维护**：本地半自动工具 `desktop/pipeline/build-builds/sync-ninja.mjs`（`npm run builds:sync-ninja`）支持 `--audit` 全量强引用体检、`--import-snapshot` 合入本地天梯统计、`--rollover` 一键将上季归档进 Standard 并生成新赛季草稿。
- **个人库隔离**：收藏、养成进度勾选与用户导入的 PoB2 / `pobb.in` 条目保存在桌面 `userData/builds-user.json`，不修改 `game.db`。

## 全模块生态联动

| 联动方向 | 桌面端入口 | iOS 端入口 |
|---|---|---|
| **实时暗金估价** | `desktop/src/shared/builds/cost.ts` 读取本地 `poe2scout` 缓存按阶段汇总必需/可选暗金 ex/div | `PricesSync.cachedUniquePrices()` + `BuildsLogic.computeStageUniqueCost` |
| **模拟做装** | 黄装槽点击「模拟做装」写入 `useAppStore.pendingCraftBridge` 预填 `CraftSimView`（`builds.test.ts` 校验 100% 可求解） | 黄装槽与暗金槽均支持「查市集最低价」通过 `store.openMarket(MarketQuery)` 跳国际服市集 |
| **正则工具** | 开荒淘货 / 避坑地图词缀点击写入 `useAppStore.pendingRegexBridge` 预填 `RegexToolView` 对应场景 | — |
| **物品过滤器** | 一键写入 `settings.itemFilter.rules['build-gear']` 与 `['build-uniques']` 并定位 `FilterView` | — |
| **PoB2 & `.build` 互通** | `desktop/src/shared/builds/pob.ts` + `export-ingame.ts` 支持 URL-safe Base64/Zlib XML 解码与 PoE2 1.0 `BuildPlanner/*.build` 导出 | — |

## 源码入口与验证

- 数据库 Schema：`desktop/pipeline/lib/schema.mjs`（`SCHEMA_VERSION = 6`、`BUILDS_DDL`）
- 数据管线与源数据：`desktop/pipeline/build-builds/{index.mjs,sync-ninja.mjs,data/}`
- 共享域与桥接：`desktop/src/shared/builds/{types,cost,pob,export-ingame,bridges}.ts`
- 桌面主进程与视图：`desktop/src/main/builds/index.ts`、`desktop/src/renderer/src/views/BuildsView.tsx`
- iOS 模型、逻辑与界面：`ios/Sources/Data/BuildModels.swift`、`ios/Sources/Logic/BuildsLogic.swift`、`ios/Sources/Screens/BuildsScreen.swift`
- 验证：`cd desktop && npm run typecheck && npm test && npm run check:data`；`cd ios && xcodebuild build-for-testing`
