# 任务：iOS 首版可用（M2）

<!-- 每个任务四字段：status / depends / evidence / next
     status 取值：todo | doing | blocked | 待真机回归 | done
     evidence：磁盘上真实存在的测试输出、日志或截图路径，done 前置条件
     next：一句话下一步，供下次开会话续上 -->

并行规则：同一批里 depends 互不相关的任务可以交给多个编码 agent 同时做，每个任务只能改自己「范围」里列出的文件和目录；
建议每个并行任务在独立 git worktree 里做，批内全部完成并合并后再开下一批。
每个任务开工前先读本目录 design.md 对应节、调研稿 `.vibeflow/specs/completed/2026-09-22-iOS界面原型/research-screens.md` 对应节，
以及评审通过的原型 `scratchpad/ios-prototype/Sources/`。所有 Swift 文件头注释写 `author: wangjie`，中文注释。

## 第 1 批（并行：T1、T2、T3）

## T1 工程骨架、资源接入、界面层搬入
- status: done
- depends:
- evidence: .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T1-build.log（BUILD SUCCEEDED；SmokeTests 4 个测试 8 项检查全过）
- next: 无（与 design 的出入见 decisions D26）
- 范围: `ios/` 全部（除 `ios/Resources/strings.json`、`ios/Resources/strings.extra.json`）；不碰 `desktop/`、`shared/`

## T2 桌面侧比对样例导出用例与样例文件
- status: done
- depends:
- evidence: .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T2-export.log（8 组样例，三次导出 sha256 一致；typecheck、npm test 全绿）
- next: 无（样例格式与取样说明见 decisions D27）
- 范围: `desktop/test/ios-fixtures/`（新目录）、`shared/fixtures/ios/`（新目录）、`shared/fixtures/poe2scout/unique-accessory.json`、`unique-armour.json`；不改桌面任何现有源码和测试

## T3 三语文案导出脚本与手机独有文案
- status: done
- depends:
- evidence: .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T3-strings.log（三语各 194 条，原型用到的 key 缺 0，两次生成 sha256 一致，缺文案报错退出已验证）
- next: 无（第 3 批接线时用 `ios.*` 新增 key，对照表见日志第 4 节）
- 范围: `desktop/pipeline/export-ios-strings.mjs`、`desktop/package.json`（只加一行 script）、`ios/Resources/strings.json`、`ios/Resources/strings.extra.json`

## 第 2 批（并行：T4、T5、T6、T7、T8，都只依赖第 1 批）

## T4 物价展示与译名逻辑移植 + 基准测试
- status: done
- depends: T1, T2
- evidence: .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T4-test.log（18 个测试全过；normalize 237、prices-logic 各组、interpolate 55、pick 258、price-name 7 组批量逐条一致）
- next: 无
- 范围: `ios/Sources/Logic/PricesLogic.swift`、`ios/Sources/Logic/PriceName.swift`、`ios/Tests/NormalizeTests.swift`、`ios/Tests/PricesLogicTests.swift`、`ios/Tests/PriceNameTests.swift`

## T5 词缀库逻辑移植 + 基准测试
- status: done
- depends: T1, T2
- evidence: .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T5-test.log（craft.json 21 条样例逐条一致，TEST SUCCEEDED）
- next: 无（样例未覆盖的两处——ilvl 数字解析与 groupByMod 取首条——按 TS 原样实现，后续可补样例）
- 范围: `ios/Sources/Logic/CraftLogic.swift`、`ios/Tests/CraftLogicTests.swift`

## T6 物品逻辑移植 + 基准测试
- status: done
- depends: T1, T2
- evidence: .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T6-test.log（17 个测试全过；items.json 29 条逐条一致，三语名称比较 463 对不一致 0）
- next: 无（名称比较的边界取舍见 decisions D29）
- 范围: `ios/Sources/Logic/ItemsLogic.swift`、`ios/Tests/ItemsLogicTests.swift`

## T7 数据层：只读 SQLite 与 game.db 查询
- status: done
- depends: T1, T2
- evidence: .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T7-test.log（19 个测试全过；S5/S6/S7 按样例粒度逐项相等；首次耗时 S5 约 0.2s、S6/S7 约 0.1s，其余毫秒级）
- next: 无
- 范围: `ios/Sources/Data/GameDB.swift`、`ios/Sources/Data/GameDataApi.swift`、`ios/Sources/Data/SettingsApi.swift`、`ios/Tests/GameDBTests.swift`、`ios/Tests/SettingsApiTests.swift`

## T8 物价请求、缓存与同步
- status: done
- depends: T1, T2
- evidence: .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T8-test.log（34 个测试全过，prices-api 样例 601 条逐条比对）
- next: 无（与桌面差异见 decisions D28）
- 范围: `ios/Sources/Data/PricesApi.swift`、`ios/Sources/Data/PricesCache.swift`、`ios/Sources/Data/PricesSync.swift`、`ios/Tests/PricesApiTests.swift`、`ios/Tests/PricesSyncTests.swift`

## 第 3 批（T9 先做，然后 T10、T11、T12、T13 并行）

## T9 全局接线
- status: done
- depends: T4, T5, T6, T7, T8
- evidence: .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T9-build.log（83 个测试全过）、.vibeflow/specs/2026-09-22-iOS首版M2/evidence/T9-launch.png
- next: 无（AppStore 对外接口见 decisions D30）
- 范围: `ios/Sources/AppStore.swift`、`ios/Sources/PotApp.swift`、`ios/Tests/StringsTests.swift`

## T10 物价页接真实数据与离线态
- status: done
- depends: T9
- evidence: .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T10-prices.png、T10-price-detail.png、T10-offline-cached.png、T10-offline-empty.png、T10-league-fallback.png；测试 .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T10-T13-test.log（83 个全过）
- next: 无（实施出入见 D32）
- 范围: `ios/Sources/Screens/PricesScreen.swift`

## T11 词缀页接真实数据
- status: done
- depends: T9
- evidence: .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T11-mods-list.png、T11-mods-panel.png、T11-mods-ilvl.png、T11-mods-ilvl-filter.png、T11-mods-search.png、T11-mods-en.png；测试 .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T11-T12-test.log（83 个全过）
- next: 无（实施出入见 D33）
- 范围: `ios/Sources/Screens/ModsScreen.swift`

## T12 物品页接真实数据
- status: done
- depends: T9
- evidence: .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T12-items.png、T12-items-unique.png、T12-items-search.png、T12-items-search-cross.png、T12-item-detail.png、T12-item-detail-currency.png、T12-items-en.png、T12-item-detail-en.png；测试 .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T11-T12-test.log
- next: 无
- 范围: `ios/Sources/Screens/ItemsScreen.swift`

## T13 设置页接真实数据
- status: done
- depends: T9
- evidence: .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T13-settings.png、T13-league.png、T13-league-stale.png；测试 .vibeflow/specs/2026-09-22-iOS首版M2/evidence/T10-T13-test.log
- next: 无
- 范围: `ios/Sources/Screens/SettingsScreen.swift`

## 第 4 批（T14、T15 并行，然后 T16，最后 T17）

## T14 登记测试命令并全量验证
- status: todo
- depends: T10, T11, T12, T13
- evidence:
- next: 在 `.vibeflow/config.json` 的 `test` 里加 `"ios": "cd ios && scripts/test.sh"` 与 `"ios-shot": "cd ios && scripts/shot.sh <out-dir>"`；按登记命令跑 iOS 全量测试存 `evidence/T14-ios-test.log`；`cd desktop && npm run typecheck && npm test` 存 `evidence/T14-desktop-test.log`；重跑 `POT_EXPORT_IOS_FIXTURES=1 npx vitest run test/ios-fixtures` 与 `npm run export:ios-strings` 后 `git status --porcelain shared/fixtures ios/Resources` 为空，输出存 `evidence/T14-fixtures-regen.log`、`evidence/T14-strings-regen.log`；任一红则回对应任务修。T10 交接：`UI/Theme.swift` 里搜索框「清除搜索」、步进器「减少/增加」无障碍标签仍写死中文，改用 `ios.search.clear`、`ios.stepper.decrease/increase`；`UI/TooltipView.swift` 去掉说明/提示/背景故事行的 `.italic`（M1 D13 不做斜体）
- 范围: `.vibeflow/config.json`、本目录 `evidence/`

## T15 文档：iOS 读取的表和字段、目录树
- status: todo
- depends: T7
- evidence:
- next: 在 `doc/architecture/database/design.md`「读取边界」后新增「iOS 端读取的表和字段」一节：按 design 第 5 节列出 `meta`、`league`、`item_class`、`modifier`、`item`、`item_base_detail`、`item_unique_detail`、`item_currency_detail`、`item_term`、`trade_item` 及各自用到的列，并写明「改这些表时同步改 `ios/Sources/Data/GameDataApi.swift` 并重跑比对样例」；`doc/standards/engineering.md` 目录树加 `ios/` 一行与验证命令加 iOS 一行；`doc/README.md` 与根 `CLAUDE.md` 把「ios/ iOS 工程（尚未建立）」改为已建立并指向 `doc/product/ios-app.md`；全仓搜索「尚未建立」确认无残留
- 范围: `doc/architecture/database/design.md`、`doc/standards/engineering.md`、`doc/README.md`、`CLAUDE.md`

## T16 模拟器逐屏截图核验
- status: todo
- depends: T14
- evidence:
- next: 跑 `cd ios && scripts/shot.sh <本目录 evidence>`，产出并逐张肉眼核对：`T16-prices.png`、`T16-price-detail.png`、`T16-mods-list.png`、`T16-mods-panel.png`、`T16-mods-ilvl.png`、`T16-items.png`、`T16-item-detail.png`、`T16-settings.png`、`T16-league.png`、`T16-league-fallback.png`（`-pot.league "Runes of Aldur"`）、`T16-lang-tw.png`、`T16-lang-en.png`、`T16-offline-cached.png`、`T16-offline-empty.png`（清缓存后 `-pot.offline YES`）；对照 M1 归档 `evidence/T6-*.png` 检查布局一致、无裸 key、无占位方块（联网时）；发现问题回对应屏任务修后重截。T10 交接：poe2scout 现已有「Runes of Aldur」，回退截图改用 `-pot.league "Settlers of Kalguur"`
- 范围: 本目录 `evidence/`；不改源码（发现问题记回对应任务）

## T17 真机安装与飞行模式核验
- status: todo
- depends: T16
- evidence:
- next: 用 design 第 11 节真机命令编译并无线安装到 iPhone 15 Pro Max（UDID 00008130-001C2D823620001C，免费签名 team V9J2RQGUPY），安装日志存 `evidence/T17-device.log`；请用户本人四屏各点一遍、切三语、换联盟、开飞行模式看物价页缓存提示条与词缀/物品页，把回复原文记进 decisions.md；用户确认前本任务保持「待真机回归」
- 范围: 本目录 `evidence/`、`decisions.md`
