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
- status: todo
- depends:
- evidence:
- next: 新建 `ios/`：按 design 第 2、3 节写 `project.yml`（target Pot + PotTests，Resources 用文件夹引用，`../shared/fixtures` 进测试包）、`.gitignore`（`build/`、`*.xcodeproj`）；从 `scratchpad/ios-prototype/Sources/` 搬入 `Theme.swift`、`Tooltip.swift`→`UI/TooltipView.swift`、`App.swift`→`PotApp.swift`（标签栏、四屏常驻、弹层容器、字体注册），四个 `Screens/*.swift` 先放只显示标题的占位视图；写 `Data/Models.swift`（design 4.2 全部结构 + `Lang` + `pick`）、`Data/Strings.swift`（`t(key, vars)`、`interpolate`，读 `Resources/strings.json`）、`Logic/Normalize.swift`（P17，照 `desktop/src/shared/modifier/normalize.ts` 逐行翻译）、`AppStore.swift`（只有 lang/league/sheet/t，不接数据层）；`Assets.xcassets/AppIcon` 从 `shared/assets/brand/pot-app-icon.png` 出 1024 单尺寸；`Tests/FixtureLoader.swift`、`Tests/SmokeTests.swift`（包内 game.db、ui/manifest.json、fonts 目录存在，item-icons ≥ 1000；测试框架按 decisions 问 1 的结论，未拍板前按推荐用 Swift Testing）；`scripts/run.sh`、`shot.sh`、`test.sh` 从原型改名搬入；`xcodegen generate && xcodebuild build` 与 `scripts/test.sh` 通过后把日志存 `evidence/T1-build.log`
- 范围: `ios/` 全部（除 `ios/Resources/strings.json`、`ios/Resources/strings.extra.json`）；不碰 `desktop/`、`shared/`

## T2 桌面侧比对样例导出用例与样例文件
- status: todo
- depends:
- evidence:
- next: 新建 `desktop/test/ios-fixtures/`，按 design 第 7、8 节写 9 个 `*.export.test.ts`（normalize / strings / prices-logic / price-name / prices-api / craft / items / gamedb，`describe.runIf(process.env.POT_EXPORT_IOS_FIXTURES === '1')`），用例里 import 桌面 TS 原实现（`@shared/...`、`@main/...`、`@/...` 别名见 `desktop/vitest.config.ts`），game.db 用 `test/helpers/game-data.ts` 已有方式打开，poe2scout 输入用 `shared/fixtures/poe2scout/*.json`；P3 的暗金 accessory/armour 页在 `POT_REAL_NET=1` 时联网拉一次存为 `shared/fixtures/poe2scout/unique-accessory.json`、`unique-armour.json`；输出写 `shared/fixtures/ios/<组>.json`（`{cases:[{name,input,output}]}`），在 craft 导出里断言全部块 `modTemplate` 非空；跑 `POT_EXPORT_IOS_FIXTURES=1 npx vitest run test/ios-fixtures` 生成全部样例并入库，再跑一次确认无 diff，`npm test` 仍全绿，日志存 `evidence/T2-export.log`
- 范围: `desktop/test/ios-fixtures/`（新目录）、`shared/fixtures/ios/`（新目录）、`shared/fixtures/poe2scout/unique-accessory.json`、`unique-armour.json`；不改桌面任何现有源码和测试

## T3 三语文案导出脚本与手机独有文案
- status: todo
- depends:
- evidence:
- next: 写 `desktop/pipeline/export-ios-strings.mjs`（design 第 9 节：白名单前缀抽取三语 locales，合并 `ios/Resources/strings.extra.json`，校验 tw/en 不缺 key、extra 三语齐全，输出键排序的 `ios/Resources/strings.json`），`desktop/package.json` 加 `"export:ios-strings": "node pipeline/export-ios-strings.mjs"`；写 `ios/Resources/strings.extra.json`，key 与三语值按调研稿 §5.2 清单（`ios.offline.cachedAt`、`ios.offline.noCache`、`ios.error.retry`、`ios.search.noMatch`、`ios.prices.pullToSync`、`ios.prices.syncProgress`、`ios.mods.filter`、`ios.mods.ilvlRange`、`ios.mods.clearFilter`、`ios.items.detail`、`ios.settings.section.*` 五个、`ios.settings.leagueHint`、`ios.settings.leagueCurrent`、`ios.settings.leagueListStale`、`ios.settings.autoSyncHint`、`ios.settings.data.modifier/craft/schema/builtAt`、`ios.db.unavailable`）；跑 `npm run export:ios-strings` 生成并入库，再跑一次无 diff，日志存 `evidence/T3-strings.log`
- 范围: `desktop/pipeline/export-ios-strings.mjs`、`desktop/package.json`（只加一行 script）、`ios/Resources/strings.json`、`ios/Resources/strings.extra.json`

## 第 2 批（并行：T4、T5、T6、T7、T8，都只依赖第 1 批）

## T4 物价展示与译名逻辑移植 + 基准测试
- status: todo
- depends: T1, T2
- evidence:
- next: 写 `ios/Sources/Logic/PricesLogic.swift`（P7–P13：`categoryLabel` 两张三语表、`trimNum`/`formatPrice`（千分位用 `NumberFormatter` en_US）、`trendPct`、`resolveLeague`、`relativeTime`（返回文案 key 与 n，不直接拼字符串）、`detailKey`、涨跌分级）和 `Logic/PriceName.swift`（P14–P16：`currencyName`、`displayItemName`/`displayItemType`、`translatePriceName`/`displayPriceName`/`displayPriceBase`/`priceSearchMatches`，输入为 `[ItemRow]`、`[String: CurrencyAliasEntry]`、`[String: CurrencyDetail]`）；写 `Tests/NormalizeTests.swift`、`Tests/PricesLogicTests.swift`（含 interpolate、pick 用例）、`Tests/PriceNameTests.swift`，逐条读 `fixtures/ios/{normalize,strings,prices-logic,price-name}.json` 比对；`scripts/test.sh` 全绿，日志存 `evidence/T4-test.log`
- 范围: `ios/Sources/Logic/PricesLogic.swift`、`ios/Sources/Logic/PriceName.swift`、`ios/Tests/NormalizeTests.swift`、`ios/Tests/PricesLogicTests.swift`、`ios/Tests/PriceNameTests.swift`

## T5 词缀库逻辑移植 + 基准测试
- status: todo
- depends: T1, T2
- evidence:
- next: 写 `ios/Sources/Logic/CraftLogic.swift`（M1–M10，照 `desktop/src/renderer/src/modifier/craft.ts` 与 `views/mods/ModsCraftBrowser.tsx` 对应函数逐个翻译：`CRAFT_GROUPS` 派生、`classLabel`、`modKey`/`modTemplate`/`groupTitle`/`groupByMod`、`CATEGORIES`/`variantShortLabel`/`groupStripsBasePrefix`/`variantsFor`/`isArmourVariantClass`、`modDefenceStats`/`filterModsByCategory`/`categoryDefSet`、`modText`、`firstAvailableVariant`、`parseIlvl`/`parseIlvlRange`/`filterByIlvl`、`blockMatches`；正则写法与 JS 逐条对照，注意 `\s` 与全角空格、`–—-` 三种横线）；写 `Tests/CraftLogicTests.swift` 读 `fixtures/ios/craft.json` 逐条比对（50 基底清单、14 组序、73 枚变体 chip 三语短名、逐基底分块结果、6533×3 模板、防具变体过滤、ilvl 边界、搜索命中）；全绿后日志存 `evidence/T5-test.log`
- 范围: `ios/Sources/Logic/CraftLogic.swift`、`ios/Tests/CraftLogicTests.swift`

## T6 物品逻辑移植 + 基准测试
- status: todo
- depends: T1, T2
- evidence:
- next: 写 `ios/Sources/Logic/ItemsLogic.swift`（I1–I6：`ITEM_CLASS_GROUPS`/`ITEM_GROUP_ORDER`/`FLAT_ITEM_CLASSES` 常量、`parseReqLevel`、`classRank`、`compareNumericName`（`compare(options: [.numeric], locale: en_US)`）、`itemName`/`uniqueDisplayName`、`hit`/`hitUnique`（小写包含，不归一化）、`[DNT]` 过滤、基础物品分类桶排序与传奇分组桶排序、搜索结果分组）；写 `Tests/ItemsLogicTests.swift` 读 `fixtures/ios/items.json` 逐条比对，`compareNumericName` 不一致的相邻对逐条打印出来写进日志（不要静默改用例）；全绿后日志存 `evidence/T6-test.log`
- 范围: `ios/Sources/Logic/ItemsLogic.swift`、`ios/Tests/ItemsLogicTests.swift`

## T7 数据层：只读 SQLite 与 game.db 查询
- status: todo
- depends: T1, T2
- evidence:
- next: 写 `ios/Sources/Data/GameDB.swift`（从 `scratchpad/ios-prototype/Sources/Store.swift` 的 `GameDB` 搬入并补错误返回）、`Data/GameDataApi.swift`（design 第 5 节 S1–S9 全部查询，装配成 Models 结构；S5 按桌面 `readItemDetails` 做通货单源与 name 注入（D1）；S6 追加 `baseCls`；`uniqueDetails()` 由 `uniqueEntries()` 派生；查询结果首次读后缓存在实例里）、`Data/SettingsApi.swift`（UserDefaults 四键，默认 `""`/`cn`/`true`/`3`，`priceSyncHours` 钳到 1–24）；写 `Tests/GameDBTests.swift` 读 `fixtures/ios/gamedb.json` 比对各查询行数与装配结果（S5/S6/S7 与桌面 IPC 返回值逐键相等），`Tests/SettingsApiTests.swift`（默认值、往返、钳制）；全绿后日志存 `evidence/T7-test.log`
- 范围: `ios/Sources/Data/GameDB.swift`、`ios/Sources/Data/GameDataApi.swift`、`ios/Sources/Data/SettingsApi.swift`、`ios/Tests/GameDBTests.swift`、`ios/Tests/SettingsApiTests.swift`

## T8 物价请求、缓存与同步
- status: todo
- depends: T1, T2
- evidence:
- next: 写 `ios/Sources/Data/PricesApi.swift`（`URLSession` 配置：UA `Pot/0.1 (contact: qq723201931@gmail.com)`、超时 15s、`URLCache` 20MB/100MB；`get(path)` 错误归一为 `PricesError.network/http`（文案与桌面 `client.ts` 一致）；原始 JSON 结构 `RawLeague/RawCategories/RawCurrency/RawUnique`；P1–P5：`toHistory`、`mapCurrency`、`mapUnique`（quantity 恒 nil）、`meta(preferLeague:)` 联盟选择与分类 label、`list` 按现价降序只取第 1 页且 `Pages > 1` 打 log；`#if DEBUG` 下 `-pot.offline YES` 换成全失败的 `URLProtocol`）、`Data/PricesCache.swift`（P6 `cacheKey`/`shouldSync`、`Application Support/prices-cache.json` 读写、版本不符视为无缓存、tmp+replace 原子写）、`Data/PricesSync.swift`（C1 `listWithCache`、C2 `syncAll` 单飞/串行/300ms/单类失败跳过/进度回调、`leagueChanged`、`syncStatus`）；写 `Tests/PricesApiTests.swift`（读 `fixtures/ios/prices-api.json` 与 `fixtures/poe2scout/*.json` 比对 P1–P6）和 `Tests/PricesSyncTests.swift`（假 `URLProtocol` + 临时目录，用例名对照桌面 `test/main/prices/sync.test.ts` 与 `index.ts` 的 `listWithCache`：单飞、联盟回退、缺键补拉并写回、失败留空、`leagueChanged` 触发与跳过、断网时有缓存返回缓存/无缓存抛 network）；全绿后日志存 `evidence/T8-test.log`
- 范围: `ios/Sources/Data/PricesApi.swift`、`ios/Sources/Data/PricesCache.swift`、`ios/Sources/Data/PricesSync.swift`、`ios/Tests/PricesApiTests.swift`、`ios/Tests/PricesSyncTests.swift`

## 第 3 批（T9 先做，然后 T10、T11、T12、T13 并行）

## T9 全局接线
- status: todo
- depends: T4, T5, T6, T7, T8
- evidence:
- next: 改 `ios/Sources/AppStore.swift`：持有 `GameDB`、`GameDataApi`、`PricesApi`、`PricesSync`、`SettingsApi` 实例；启动时读设置（`displayLang`→`lang`，`defaultLeague` 空则等 meta 到后取 IsCurrent 并回写）；提供 `setLang`、`setLeague`（保存 + `leagueChanged`）、`present`；开库失败置 `dbUnavailable`；改 `PotApp.swift`：`scenePhase == .active` 时按 `autoSyncPrices && shouldSync` 触发后台同步，`dbUnavailable` 时全屏 `ios.db.unavailable`；`-pot.lang`、`-pot.league` 启动参数（DEBUG）覆盖设置；新增 `Tests/StringsTests.swift`（`Resources/strings.json` 三语 key 集合相等且非空、`t()` 回退链与占位替换）；编译通过、`scripts/test.sh` 全绿，日志存 `evidence/T9-build.log`
- 范围: `ios/Sources/AppStore.swift`、`ios/Sources/PotApp.swift`、`ios/Tests/StringsTests.swift`

## T10 物价页接真实数据与离线态
- status: todo
- depends: T9
- evidence:
- next: 用 `scratchpad/ios-prototype/Sources/PricesScreen.swift` 覆盖 `ios/Sources/Screens/PricesScreen.swift` 并按 design 第 10 节替换数据逻辑：`meta` → 分类 chip（`categoryLabel`）；`resolveLeague` 回退提示条 `prices.leagueFellBack`；`list` 当前分类（「全部」合并各分类再按现价降序）；行显示名 `displayPriceName`、基底 `displayPriceBase`、搜索 `priceSearchMatches`；四种状态 + 离线有缓存（`ios.offline.cachedAt`）/ 无缓存（`ios.offline.noCache` + 重试）；下拉刷新与右上按钮 = `sync`，同步中按钮转圈；页脚 `prices.footCount` + `prices.source` + `prices.sync.lastAt`（`relativeTime`）；详情卡 tooltip 用 `currencyDetails`（`detailKey`）/ `uniqueDetails`；删掉样例读取与 `priceDemo`；模拟器联网跑通并用 `-pot.offline YES` 各截一张，存 `evidence/T10-prices.png`、`T10-offline.png`
- 范围: `ios/Sources/Screens/PricesScreen.swift`

## T11 词缀页接真实数据
- status: todo
- depends: T9
- evidence:
- next: 用原型 `ModsScreen.swift` 覆盖 `ios/Sources/Screens/ModsScreen.swift`，数据改走 `GameDataApi.craftClasses/craftMods` 与 `CraftLogic`：进页 `firstAvailableVariant`；基底面板 chip 按 `variantsFor` + `groupStripsBasePrefix` + `variantShortLabel`；列表 `filterModsByCategory` → `filterByIlvl` → 前缀/后缀各 `groupByMod`，块标题 `groupTitle`，副标 `mods.tierCount` + `i{首}~i{末}`；搜索 `normalizeForMatch` + `blockMatches`；右上筛选按钮弹底部弹层输入最低/最高等级（`parseIlvlRange`），有区间时列表上方显示 `ios.mods.ilvlRange` + `ios.mods.clearFilter`；无结果 `mods.noMatch`；模拟器截图列表、面板、等级区间三张存 `evidence/T11-*.png`
- 范围: `ios/Sources/Screens/ModsScreen.swift`

## T12 物品页接真实数据
- status: todo
- depends: T9
- evidence:
- next: 用原型 `ItemsScreen.swift` 覆盖 `ios/Sources/Screens/ItemsScreen.swift`，数据改走 `GameDataApi.itemDetails/uniqueEntries` 与 `ItemsLogic`：`[DNT]` 过滤、分类计数、空组不出按钮、分桶排序 I6、搜索 `hit/hitUnique` 跨组按扁平序分组；行名 `itemName`/`uniqueDisplayName`；详情卡头框：传奇 unique 双行（名 + 基底三语）、`ITEM_CLASS_GROUPS.currency` 内分类用 currency、其余 normal，正文 `tt_{lang}` 回退英文，`lines` 为空只显头框；页脚说明行「分类 · 需求等级 N」；模拟器截图列表与传奇详情两张存 `evidence/T12-*.png`
- 范围: `ios/Sources/Screens/ItemsScreen.swift`

## T13 设置页接真实数据
- status: todo
- depends: T9
- evidence:
- next: 用原型 `SettingsScreen.swift` 覆盖 `ios/Sources/Screens/SettingsScreen.swift`：显示语言分段 → `setLang`；联盟行弹层列出 `PricesApi.meta().leagues`（IsCurrent 标 `ios.settings.leagueCurrent`），失败且无缓存时用 `GameDataApi.leagues()` 并显示 `ios.settings.leagueListStale`，选中 → `setLeague`；自动同步开关与频率步进（1–24）即改即存；上次同步行读 `syncStatus`（`relativeTime` + 联盟）或 `settings.sync.never`；「立即同步」按钮同步中显示 `ios.prices.syncProgress`、失败显示 `settings.sync.failed`；数据版本三行读 `GameDataApi.meta()`（不显示 `schema_note`），应用版本读 Bundle；数据来源、免责声明弹层；删掉「物价状态演示」组和提示文字；模拟器截图设置页与联盟弹层两张存 `evidence/T13-*.png`
- 范围: `ios/Sources/Screens/SettingsScreen.swift`

## 第 4 批（T14、T15 并行，然后 T16，最后 T17）

## T14 登记测试命令并全量验证
- status: todo
- depends: T10, T11, T12, T13
- evidence:
- next: 在 `.vibeflow/config.json` 的 `test` 里加 `"ios": "cd ios && scripts/test.sh"` 与 `"ios-shot": "cd ios && scripts/shot.sh <out-dir>"`；按登记命令跑 iOS 全量测试存 `evidence/T14-ios-test.log`；`cd desktop && npm run typecheck && npm test` 存 `evidence/T14-desktop-test.log`；重跑 `POT_EXPORT_IOS_FIXTURES=1 npx vitest run test/ios-fixtures` 与 `npm run export:ios-strings` 后 `git status --porcelain shared/fixtures ios/Resources` 为空，输出存 `evidence/T14-fixtures-regen.log`、`evidence/T14-strings-regen.log`；任一红则回对应任务修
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
- next: 跑 `cd ios && scripts/shot.sh <本目录 evidence>`，产出并逐张肉眼核对：`T16-prices.png`、`T16-price-detail.png`、`T16-mods-list.png`、`T16-mods-panel.png`、`T16-mods-ilvl.png`、`T16-items.png`、`T16-item-detail.png`、`T16-settings.png`、`T16-league.png`、`T16-league-fallback.png`（`-pot.league "Runes of Aldur"`）、`T16-lang-tw.png`、`T16-lang-en.png`、`T16-offline-cached.png`、`T16-offline-empty.png`（清缓存后 `-pot.offline YES`）；对照 M1 归档 `evidence/T6-*.png` 检查布局一致、无裸 key、无占位方块（联网时）；发现问题回对应屏任务修后重截
- 范围: 本目录 `evidence/`；不改源码（发现问题记回对应任务）

## T17 真机安装与飞行模式核验
- status: todo
- depends: T16
- evidence:
- next: 用 design 第 11 节真机命令编译并无线安装到 iPhone 15 Pro Max（UDID 00008130-001C2D823620001C，免费签名 team V9J2RQGUPY），安装日志存 `evidence/T17-device.log`；请用户本人四屏各点一遍、切三语、换联盟、开飞行模式看物价页缓存提示条与词缀/物品页，把回复原文记进 decisions.md；用户确认前本任务保持「待真机回归」
- 范围: 本目录 `evidence/`、`decisions.md`
