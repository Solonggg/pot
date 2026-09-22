# 设计：iOS 首版可用（M2）

> 逐屏字段来源、状态和颜色表以 M1 调研稿 `.vibeflow/specs/completed/2026-09-22-iOS界面原型/research-screens.md` 为准，本文不重复；
> 本文写清工程怎么搭、数据层怎么对齐桌面、逻辑怎么移植并验证、任务怎么切才能并行。
> 桌面源码行号会随并行修改漂移，本文只写文件名和函数名。

## 方案

### 1. 整体数据流

```text
shared/data/game.db ──只读打开──▶ GameDB ──SQL──▶ GameDataApi ──┐
poe2scout（URLSession）──▶ PricesApi ──▶ PricesCache（沙盒 JSON）──┤──▶ AppStore（@Observable）──▶ 四屏 SwiftUI
UserDefaults ─────────────────────────▶ SettingsApi ─────────────┘        ▲
ios/Resources/strings.json（脚本从桌面 locales 导出）──▶ Strings.t() ──────┘
```

- 界面层从 `scratchpad/ios-prototype/Sources/` 整理搬入，视觉与交互不改（M1 D17）。
- 数据层按桌面 `desktop/src/shared/ipc.ts` 的 `PotApi` 命名空间拆成三个协议，方法名与返回结构对齐（规划 D15）。
- 桌面 TS 逻辑按第 7 节清单移植到 `ios/Sources/Logic/`，每段配读比对样例的 Swift 测试（规划 D13）。

### 2. `ios/` 目录结构

```text
ios/
├── project.yml                     XcodeGen 配置（target Pot + PotTests）
├── .gitignore                      build/、*.xcodeproj
├── Sources/
│   ├── PotApp.swift                入口：字体注册、自绘标签栏、四屏常驻、全局弹层、scenePhase 触发同步判断
│   ├── AppStore.swift              全局状态：lang / league / settings / sheet，持有三个 Api 实例
│   ├── Assets.xcassets/AppIcon     从 shared/assets/brand/pot-app-icon.png 生成的 1024 单尺寸图标
│   ├── Data/
│   │   ├── Models.swift            与 TS 同名同形的结构（见第 4.2 节）+ Lang + pick
│   │   ├── Strings.swift           t(key, vars)：当前语言 → 简中 → key；{n} 占位替换
│   │   ├── GameDB.swift            系统 SQLite 只读封装：open / rows(sql, args)
│   │   ├── GameDataApi.swift       第 5 节 S1–S9 查询，装配成 Models 结构
│   │   ├── PricesApi.swift         poe2scout 请求 + 原始 JSON → PriceEntry（P1–P5）+ 错误归一
│   │   ├── PricesCache.swift       prices-cache.json 读写、cacheKey、shouldSync（P6）
│   │   ├── PricesSync.swift        缓存优先读取、全量同步单飞、联盟变更联动（C1、C2）
│   │   └── SettingsApi.swift       UserDefaults 四键读写
│   ├── Logic/
│   │   ├── Normalize.swift         P17
│   │   ├── PricesLogic.swift       P7–P13
│   │   ├── PriceName.swift         P14–P16
│   │   ├── CraftLogic.swift        M1–M10
│   │   └── ItemsLogic.swift        I1–I6
│   ├── UI/
│   │   ├── Theme.swift             颜色、字体、自绘控件（原型 Theme.swift 原样搬入）
│   │   └── TooltipView.swift       游戏内 tooltip 卡（原型原样搬入）
│   └── Screens/
│       ├── PricesScreen.swift      物价页 + 详情卡
│       ├── ModsScreen.swift        词缀页 + 基底面板 + 等级区间弹层
│       ├── ItemsScreen.swift       物品页 + 详情卡
│       └── SettingsScreen.swift    设置页 + 联盟弹层
├── Resources/
│   ├── strings.json                脚本生成，入库；不要手改
│   └── strings.extra.json          手机独有文案（ios.* 三语），手工维护
├── Tests/
│   ├── FixtureLoader.swift         读测试包里的 fixtures/ 目录
│   ├── SmokeTests.swift            包内资源齐全、字体注册
│   ├── StringsTests.swift          strings.json 三语 key 一致、t() 回退与占位
│   ├── SettingsApiTests.swift      UserDefaults 四键默认值、往返、钳制
│   ├── NormalizeTests.swift        P17
│   ├── PricesLogicTests.swift      P7–P13、interpolate、pick
│   ├── PriceNameTests.swift        P14–P16
│   ├── PricesApiTests.swift        P1–P6（读 fixtures/poe2scout 原始返回）
│   ├── PricesSyncTests.swift       C1、C2（URLProtocol 假网络 + 临时目录）
│   ├── CraftLogicTests.swift       M1–M10
│   ├── ItemsLogicTests.swift       I1–I6
│   └── GameDBTests.swift           S1–S9 行数与装配结果（D1、D2）比对
└── scripts/
    ├── run.sh                      编译 + 装模拟器 + 启动（从原型搬，改名 Pot）
    ├── shot.sh                     按启动参数逐屏截图
    └── test.sh                     xcodegen generate + xcodebuild test
```

### 3. `project.yml` 要点

沿用 `scratchpad/ios-prototype/project.yml`，改动如下：

| 项 | 值 | 说明 |
|---|---|---|
| `name` | `Pot` | 生成 `Pot.xcodeproj`，scheme `Pot` |
| `options.deploymentTarget.iOS` | `"26.0"` | 规划 D17 |
| target `Pot` sources | `Sources`；`Resources`（`type: folder`）；`../shared/data/game.db`；`../shared/assets/item-icons`、`unique-icons`、`ui`（`type: folder`）；`../desktop/src/renderer/src/assets/fonts`（`type: folder`） | 资源直接引用共用目录，不复制；字体目录含 woff/woff2，M1 已验证可注册 |
| target `Pot` settings | `PRODUCT_BUNDLE_IDENTIFIER`、`INFOPLIST_KEY_CFBundleDisplayName`（取 decisions 问 3）；`DEVELOPMENT_TEAM: V9J2RQGUPY`、`CODE_SIGN_STYLE: Automatic`；`GENERATE_INFOPLIST_FILE: YES`；`INFOPLIST_KEY_UIUserInterfaceStyle: Dark`；`SWIFT_VERSION: "6.0"`；`MARKETING_VERSION: "0.1"`；`CURRENT_PROJECT_VERSION: "1"`；`ASSETCATALOG_COMPILER_APPICON_NAME: AppIcon` | 与原型一致 |
| target `Pot` scheme | `testTargets: [PotTests]` | 让 `xcodebuild test -scheme Pot` 跑测试 |
| target `PotTests` | `type: bundle.unit-test`；sources `Tests`；`../shared/fixtures`（`type: folder`，进测试包）；`dependencies: [target: Pot]` | 测试用 `@testable import Pot`；比对样例随测试包，`Bundle(for: FixtureLoader.self)` 读 `fixtures/ios/*.json` 与 `fixtures/poe2scout/*.json` |
| Info.plist | `NSAppTransportSecurity` 不加例外 | poe2scout、poecdn 都是 https |

`Resources` 用文件夹引用是为了让第 1 批的骨架任务和文案导出任务不碰同一个文件：骨架只建空目录，导出脚本往里写 `strings.json`，
读取时用 `Bundle.main.url(forResource: "strings", withExtension: "json", subdirectory: "Resources")`。

### 4. 数据层与桌面 `PotApi` 的对应

#### 4.1 方法对照

| iOS 方法 | 对应 `PotApi`（`desktop/src/shared/ipc.ts`） | 参数 → 返回 | 实现 |
|---|---|---|---|
| `PricesApi.meta(preferLeague:)` | `prices.meta()` | `String?` → `PriceMeta` | 缓存有 meta 直接返回；否则 H1 `/Leagues` + H2 `/Items/Categories`（分类按 preferLeague 精确匹配 → IsCurrent → 首个取） |
| `PricesApi.list(league:kind:category:)` | `prices.list` | `(String, PriceKind, String)` → `PriceSnapshot` | 桌面 `listWithCache`：同联盟缓存有该键 → `fromCache=true` 带 `syncedAt`；否则 H3/H4 拉第 1 页、同联盟缓存存在则并入写回 |
| `PricesApi.sync(league:progress:)` | `prices.sync` | `(String, (done,total)->Void)` → `(syncedAt, league)` | 桌面 `syncAll`：单飞；联盟精确匹配→IsCurrent→首个；串行 currency 全部分类 + unique 全部分类，类间 300ms，单类失败跳过；写盘。`progress` 是 iOS 追加，供设置页与下拉刷新显示 `{done}/{total}` |
| `PricesApi.syncStatus()` | `prices.syncStatus` | → `(syncedAt: String?, league: String?)` | 只读缓存文件，不触网 |
| `PricesApi.leagueChanged(_:)` | `prices.leagueChanged` | `String` | 自动同步开启且（缓存联盟不同或已到期）→ 后台 `sync` |
| `GameDataApi.currencyDetails()` | `prices.currencyDetails()` | → `[String: CurrencyDetail]` | S7，键英文名 |
| `GameDataApi.uniqueDetails()` | `prices.uniqueDetails()` | → `[String: UniqueDetail]` | 由 `uniqueEntries()` 按 `nameEn` 建字典（同一份 S6 查询） |
| `GameDataApi.itemDetails()` | `gamefiles.itemDetails()` | → `[String: ItemDetail]`（键 slug） | S5 + D1 通货单源装配 |
| `GameDataApi.uniqueEntries()` | `gamefiles.uniqueDetails()` | → `[UniqueEntry]` | S6，追加 `baseCls` |
| `GameDataApi.meta()` | `gameData().meta` | → `[String: String]` | S1 + `PRAGMA user_version` |
| `GameDataApi.leagues()` | `gameData().modifier.leagues` | → `[ModLeagueDef]` | S2，只作断网兜底 |
| `GameDataApi.craftClasses()` | `gameData().craft.classes`（只取 code/group/label） | → `[CraftClass]` | S3；剔粗类和未实装类在 SQL 里做（M1 比对样例守住清单一致） |
| `GameDataApi.craftMods(classCode:)` | `gameData().craft.classes[i].prefix/suffix` | `String` → `[CraftMod]`（含 `gen`） | S4，按基底懒查，不整库读 |
| `GameDataApi.currencyAlias()` | `gameData().craft.currencyAlias` | → `[String: CurrencyAliasEntry]` | S8：market 名打底、item_term 覆盖 |
| `GameDataApi.tradeItemRows()` | `gameData().modifier.items` | → `[ItemRow]` | S9 |
| `SettingsApi.get()` / `save(_:)` | `settings.get` / `settings.save` | `AppSettings` | UserDefaults 四键：`defaultLeague`、`displayLang`、`autoSyncPrices`、`priceSyncHours`；默认 `""` / `cn` / `true` / `3` |

桌面没有、iOS 也不做的：`gameData()` 整份返回（手机按页面懒查）、`datasync.*`（游戏数据随包不同步）、`patches.*`（M3）。

#### 4.2 Swift 结构（字段名与 TS 一致，放 `Data/Models.swift`）

```swift
enum Lang: String, Codable, CaseIterable { case cn, tw, en }          // DisplayLang
func pick(_ lang: Lang, en: String?, tw: String?, cn: String?) -> String // labels.ts pick：cn→tw→en

// shared/prices.ts
enum PriceKind: String, Codable { case currency, unique }
struct PriceCategory: Codable { let apiId: String; let label: String; let kind: PriceKind }
struct PriceLeague: Codable { let value: String; let isCurrent: Bool; let divinePrice: Double }
struct PriceEntry: Codable { let id, name: String; let baseType: String?; let iconUrl, category: String
  let currentPrice: Double; let quantity: Int?; let history: [Double] }
struct PriceSnapshot { let entries: [PriceEntry]; let fromCache: Bool; let fetchedAt: String; let syncedAt: String? }
struct PriceMeta: Codable { let leagues: [PriceLeague]; let currency: [PriceCategory]; let unique: [PriceCategory] }
struct PricesCache: Codable { var version: Int; var league: String; var syncedAt: String; var meta: PriceMeta; var data: [String: [PriceEntry]] }
enum PricesError: Error { case network(String), http(String) }

// shared/gamefiles.ts
struct Seg: Codable, Hashable { let t: String; let hl: Int?; let u: Int?; let v: String? }
struct Line: Codable, Hashable { let k: String; let s: [Seg]? }
struct GemTooltip: Codable { let name: String; let headTag: String?; let lines: [Line] }
struct CurrencyTooltip: Codable { let lines: [Line]; let headTag: String? }
struct UniqueTooltip: Codable { let lines: [Line] }
struct CurrencyDetail: Codable { let stackMax: Int?; let nameCn, nameTw, variant: String?; let en: CurrencyTooltip; let cn, tw: CurrencyTooltip? }
struct UniqueDetail: Codable { let base: String?; let en: UniqueTooltip; let cn, tw: UniqueTooltip? }
struct UniqueEntry: Codable { let nameEn: String; let nameCn, nameTw: String?; let grp: String; let icon, base, baseCn, baseTw: String?
  let en: UniqueTooltip; let cn, tw: UniqueTooltip?; let baseCls: String? }     // baseCls 为 iOS 追加（桌面在 ItemsView 现算）
struct ItemDetail: Codable { let cls, grp: String; let icon: String?; let en: GemTooltip; let cn, tw: GemTooltip? }

// shared/gamedb/types.ts、renderer/modifier/items.ts、shared/auth.ts
struct CraftMod: Codable, Hashable { let family, name: String; let tier, ilvl, weight: Int; let textEn: String; let textCn, textTw, statId: String?; let gen: String }
struct CraftClass: Codable { let code, group: String; let label: Label3; struct Label3: Codable { let en, cn, tw: String } }
struct ModLeagueDef: Codable { let id, realm, text: String }
struct CurrencyAliasEntry: Codable { let cn, tw: String? }
struct ItemRow: Codable { let category, typeEn: String; let nameEn, typeTw, typeCn, nameTw, nameCn: String?; let unique: Bool }
struct AppSettings: Codable { var defaultLeague: String; var displayLang: Lang; var autoSyncPrices: Bool; var priceSyncHours: Int }
```

### 5. SQL 查询清单（对 `shared/data/game.db` 实跑，2026-09-22）

编号与调研稿 §2.3 对应：S1–S7 相同，S8 = 调研 S9，S9 = 调研 S10。所有查询只读，绑定参数用 `?`。

| 编号 | 用途 | SQL | 实测 |
|---|---|---|---|
| S1 | 数据版本 | `SELECT key, value FROM meta ORDER BY key` + `PRAGMA user_version` | 5 行；user_version 4 |
| S2 | 联盟兜底 | `SELECT id, realm, text FROM league WHERE realm='poe2' ORDER BY sort` | 4 行（已过期，只在断网无缓存时用） |
| S3 | 词缀基底 | `SELECT code, group_code, name_en, name_cn, name_tw FROM item_class WHERE code NOT IN ('Gem','Currency','Charm','Map Fragment','Vault Key','Jewel','Unique','Wombgift') AND code NOT IN ('Claw','Dagger','One Hand Sword','One Hand Axe','Flail','Two Hand Sword','Two Hand Axe','TrapTool') ORDER BY sort` | 50 行、14 组 |
| S4 | 某基底前后缀 | `SELECT id, gen, family, name, tier, ilvl, weight, stat_scope, stat_hash, text_en, text_cn, text_tw FROM modifier WHERE class_code = ? AND pool = 'normal' ORDER BY id` | normal 池共 6533 行；`statId = stat_hash 为空 ? nil : (stat_scope 为空 ? hash : scope.hash)` |
| S5 | 基础物品 | `SELECT b.slug, b.cls, b.grp, b.icon, i.name_en, b.tt_en, b.tt_cn, b.tt_tw, c.tt_en, c.tt_cn, c.tt_tw, ci.name_cn, ci.name_tw FROM item_base_detail b JOIN item i ON i.id = b.item_id LEFT JOIN item ci ON ci.name_en = i.name_en AND ci.kind = 'currency' LEFT JOIN item_currency_detail c ON c.item_id = ci.id` | 2450 行；`b.tt_en` 为空的 634 行走通货单源（D1） |
| S6 | 传奇 | `SELECT i.name_en, i.name_cn, i.name_tw, u.grp, u.icon, u.base_en, u.base_cn, u.base_tw, u.tt_en, u.tt_cn, u.tt_tw, b.cls FROM item_unique_detail u JOIN item i ON i.id = u.item_id AND i.kind = 'unique' LEFT JOIN item bi ON bi.name_en = u.base_en AND bi.kind = 'base' LEFT JOIN item_base_detail b ON b.item_id = bi.id` | 445 行，`b.cls` 445/445 命中 |
| S7 | 通货详情 | `SELECT i.name_en, d.stack_max, i.name_cn, i.name_tw, d.variant, d.tt_en, d.tt_cn, d.tt_tw FROM item_currency_detail d JOIN item i ON i.id = d.item_id` | 749 行 |
| S8 | 通货译名 | `SELECT name_en, market_name_cn, market_name_tw FROM item WHERE market_id IS NOT NULL`；再 `SELECT term_en, term_cn, term_tw FROM item_term` 覆盖 | 748 + 215 行，合并 808 键 |
| S9 | 交易站物品名 | `SELECT category, type_en, name_en, type_tw, type_cn, name_tw, name_cn, is_unique FROM trade_item ORDER BY sort` | 3815 行 |

读库封装：`GameDB` 启动时 `sqlite3_open_v2("file:<path>?immutable=1", SQLITE_OPEN_READONLY | SQLITE_OPEN_URI)` 开一次常驻（M0 做法）；
`rows(sql, args)` 返回 `[[String?]]`，NULL 为 nil，整数列由调用方 `Int()`。开库失败时四屏显示 `ios.db.unavailable`。

以上表、列要写进 `doc/architecture/database/design.md` 的「iOS 端读取的表和字段」一节（T15），以后改表时对照。

### 6. 物价缓存与离线方案

- 缓存文件：`Application Support/prices-cache.json`，结构与桌面 `PricesCache`（`shared/prices.ts`）完全同形，`version = 1`；
  `data` 键 `kind|category`。写盘先写 `.tmp` 再 `replaceItemAt`，避免半截文件。版本不符视为无缓存。
  （存储形式见 decisions 问 2；本节按推荐答案写。）
- 读链：`meta()` 缓存优先；`list()` 缓存优先、缺键联网补一次并写回（同桌面 `listWithCache`）。
- 全量同步（同桌面 `PricesSync.doSync`）：`meta(preferLeague)` → 联盟精确匹配 → IsCurrent → 首个；串行拉 currency 17 类 + unique 3 类，类间 300ms，
  单类失败留空、不中断；完成写盘并返回。单飞：同一时刻只有一个 `Task`，并发调用复用。iOS 追加 `progress(done, total)`。
- 触发时机（替代桌面的 30 分钟定时器）：
  1. App 启动和 `scenePhase == .active` 时，`autoSyncPrices` 开启且 `shouldSync(syncedAt, now, hours×3600)` → 后台同步；
  2. 设置页「立即同步」、物价页下拉刷新、右上按钮 → 手动同步；
  3. 设置页换联盟 → `leagueChanged`。
- 离线判定：不用 `NWPathMonitor`；请求失败即 `PricesError.network`。页面处理：
  - 有缓存（`syncStatus().syncedAt` 非空且同联盟）：正常显示缓存行，顶部提示条 `ios.offline.cachedAt`（`{time}` = relativeTime(syncedAt)），同步按钮点了直接报错提示；
  - 无缓存：空态 `ios.offline.noCache` + `ios.error.retry`；
  - 联盟列表：`meta()` 失败且无缓存 → 设置页用 S2 兜底并显示 `ios.settings.leagueListStale`。
- 模拟器没有飞行模式：启动参数 `-pot.offline YES`（只在 `#if DEBUG` 编译）让 `PricesApi` 的 `URLSession` 用一个所有请求立即失败的 `URLProtocol`；
  真机用真实飞行模式。截图脚本用这个参数出「离线有缓存」和「离线无缓存」两张图。
- 远程图标（poe2scout 的 `web.poecdn.com` 链接）：`URLCache.shared` 设为内存 20MB / 磁盘 100MB；断网未命中显示 `IconPlaceholder`。
- 网络细节与桌面 `client.ts` 一致：`User-Agent: Pot/0.1 (contact: qq723201931@gmail.com)`；超时 15s；非 2xx → `http("poe2scout 返回 N")`；
  `content-type` 不含 `json` → `http("poe2scout 返回非 JSON 响应…")`；联盟名 percent-encoding；只取第 1 页 `PerPage=250`，`Pages > 1` 打 log。

### 7. 移植清单（按任务分组）

样例输入来源、边界用例详见调研稿 §3；这里只定「谁移植、谁导出、放哪个样例文件」。所有比对以 TS 现行实现为准（规划 D13）。

| 组 | 编号 | 函数（桌面位置） | Swift 位置 | 样例文件 `shared/fixtures/ios/` |
|---|---|---|---|---|
| 归一化 | P17 | `normalize` / `normalizeForMatch`（`shared/modifier/normalize.ts`） | `Logic/Normalize.swift` | `normalize.json` |
| 文案 | T1、S1 | `interpolate`（`renderer/i18n/index.ts`）；`pick`（`renderer/modifier/labels.ts`） | `Data/Strings.swift`、`Data/Models.swift` | `strings.json`（interpolate 用例 + pick 用例） |
| 物价展示 | P7–P13 | `categoryLabel`、`trimNum`/`formatPrice`、`trendPct`（`shared/prices.ts`）；`resolveLeague`、`relativeTime`、`detailKey`、涨跌分级（`views/PricesView.tsx`） | `Logic/PricesLogic.swift` | `prices-logic.json` |
| 物价译名 | P14–P16 | `translatePriceName`/`displayPriceName`/`displayPriceBase`/`priceSearchMatches`（`renderer/lib/price-name.ts`）；`currencyName`（`renderer/modifier/craft.ts`）；`displayItemName`/`displayItemType`（`renderer/modifier/items.ts`） | `Logic/PriceName.swift` | `price-name.json`（输入含 S8、S9 全量 + 80 条通货名 + 暗金名/基底 × 三语 + 搜索词） |
| 物价请求 | P1–P6 | `toHistory`、`mapCurrency`、`mapUnique`、`meta` 联盟选择与分类 label、`list` 排序（`main/prices/client.ts`）；`cacheKey`、`shouldSync`（`shared/prices.ts`） | `Data/PricesApi.swift`、`Data/PricesCache.swift` | `prices-api.json`（输入直接引用 `fixtures/poe2scout/*.json` 原始返回；P6 边界用例内联） |
| 物价缓存 | C1、C2 | `listWithCache`（`main/prices/index.ts`）；`doSync`/`schedule` 首判/`onLeagueChanged`（`main/prices/sync.ts`） | `Data/PricesSync.swift` | 无样例：假网络单测（对照桌面 `test/main/prices/sync.test.ts` 的用例名逐条写） |
| 词缀库 | M1–M10 | `HIDDEN_CLASS_CODES`+`CRAFT_GROUPS` 派生、`classLabel`、`modKey`/`modTemplate`/`groupTitle`/`groupByMod`、`CATEGORIES`/`variantShortLabel`/`groupStripsBasePrefix`/`variantsFor`/`isArmourVariantClass`、`modDefenceStats`/`filterModsByCategory`/`categoryDefSet`、`modText`（`renderer/modifier/craft.ts`）；`firstAvailableVariant`、`parseIlvl`/`parseIlvlRange`/`filterByIlvl`、`blockMatches`（`views/mods/ModsCraftBrowser.tsx`） | `Logic/CraftLogic.swift` | `craft.json`（50 基底清单与组序、73 枚变体 chip × 三语短名、全部 50 基底逐基底分块结果、6533×3 语模板、防具变体过滤全组合、ilvl 边界串、搜索词） |
| 物品 | I1–I6 | `ITEM_CLASS_GROUPS`/`ITEM_GROUP_ORDER`/`FLAT_ITEM_CLASSES`（`shared/items.ts`、`shared/itemsort.ts`）；`parseReqLevel`、`classRank`、`compareNumericName`（`shared/itemsort.ts`）；`itemName`、`uniqueDisplayName`、`hit`/`hitUnique`、`[DNT]` 过滤、分桶排序（`views/ItemsView.tsx`、`components/UniqueHoverTooltip.tsx`） | `Logic/ItemsLogic.swift` | `items.json`（常量、2450 + 445 条 reqLevel、445 个 baseCls rank、三语相邻名对比较、分桶排序后的 slug/nameEn 序、搜索词） |
| 数据装配 | D1、D2 | `readItemDetails` 通货单源与 name 注入（`main/gamefiles/index.ts`）；`readCurrencyDetails`/`readUniqueDetails`/`readUniqueEntries` 字段装配（`main/prices/index.ts`、`main/gamefiles/index.ts`） | `Data/GameDataApi.swift` | `gamedb.json`（S5/S6/S7 装配后的完整结果，即桌面 IPC 返回值；另含 S1–S4、S8、S9 行数与前 3 行） |

`familyTitle`（M4）不移植：比对脚本断言全部块的 `modTemplate` 非空。`compareNumericName` 的 locale 差异（调研 R8）由 `items.json` 相邻对全覆盖，
Swift 用 `compare(_:options: [.numeric], locale: Locale(identifier: "en_US"))` 逼近，不一致时逐条列出交用户定。

### 8. 比对样例导出与 Swift 测试

- 导出侧（桌面 vitest，不改桌面源码）：`desktop/test/ios-fixtures/<组>.export.test.ts`，
  `describe.runIf(process.env.POT_EXPORT_IOS_FIXTURES === '1')`，用例里 import TS 原实现，对第 7 节的真实输入算出输出，
  `writeFileSync` 到 `shared/fixtures/ios/<组>.json`（格式 `{ "cases": [{ "name", "input", "output" }] }`，JSON 缩进 1 空格、键按插入序）。
  平时 `npm test` 跳过这些用例，不影响桌面测试时长。
  真实输入的来源：`shared/data/game.db` 用桌面测试已有的 sql.js 打开方式（`test/helpers/game-data.ts`）；poe2scout 用 `shared/fixtures/poe2scout/*.json`；
  P3 需要暗金 accessory/armour 两页，导出用例在 `POT_REAL_NET=1` 时联网拉取并存为 `shared/fixtures/poe2scout/unique-accessory.json`、`unique-armour.json`（入库，之后不再联网）。
- 命令：`cd desktop && POT_EXPORT_IOS_FIXTURES=1 npx vitest run test/ios-fixtures`；验收 7 要求重跑后无 diff。
- Swift 侧：每个样例文件一个测试文件，`FixtureLoader.load("prices-logic")` 解码后逐条 `#expect(actual == case.output)`，失败信息带 `case.name`。
  测试框架见 decisions 问 1。
- 桌面改了已移植的逻辑 → 重跑导出 → Swift 测试变红，这是设计上的兜底（规划 D13）。

### 9. 文案导出方案

- 脚本 `desktop/pipeline/export-ios-strings.mjs`（`npm run export:ios-strings`），替代原型的 `tools/export-strings.py`（`desktop/tools/*` 被 `.gitignore` 忽略，不能放那里）。
- 输入：`desktop/src/renderer/src/i18n/locales/{cn,tw,en}.ts`（用 `import()` 动态加载编译后的默认导出，或按现有 Python 脚本同样的正则逐行抽取——二选一，以能处理 `'` 转义为准）；
  白名单前缀：`prices.`、`mods.`、`craftGroup.`、`items.`、`time.`、`view.{prices,mods,items,settings}.title`、`app.league`、
  `settings.lang.uiLang`、`settings.game.defaultLeague`、`settings.prices.`、`settings.app.`、`settings.sync.`、`settings.system.`（详见调研稿 §5.1）。
- 手机独有文案：`ios/Resources/strings.extra.json`，形如 `{ "ios.offline.cachedAt": { "cn": "…", "tw": "…", "en": "…" } }`，key 清单见调研稿 §5.2；脚本校验三语齐全，缺一即报错退出。
- 输出：`ios/Resources/strings.json`，形如 `{ "cn": {key: value}, "tw": {…}, "en": {…} }`（与原型一致），键排序，入库；`tw`/`en` 缺白名单 key 时报错。
- 取值：`Strings.t(key, vars)`：当前语言 → 简中 → key 本身；`{n}` 占位替换，缺变量保留原样（同桌面 `interpolate`）。
- 语言选项「简体中文 / 繁體中文 / English」硬编码，不进文案表（与桌面一致）。

### 10. 四屏接线要点

搬入原型代码时只改数据来源和状态，不改布局：

| 屏 | 原型里要替换的简化逻辑 | 正式做法 |
|---|---|---|
| 物价 | 读 `Samples/*.json`；`priceName` 三表简化译名；`PriceLogic.parse` | `PricesApi.meta/list`；`PriceName.displayPriceName(rows, en, lang, details)`；`resolveLeague` 回退提示条；四种状态（骨架 / 空 / 无结果 / 失败）+ 离线两种；页脚 `prices.footCount` + `prices.source` + `prices.sync.lastAt`；下拉刷新 = 同步 |
| 词缀 | `CraftLogic` 简化版 | `Logic/CraftLogic.swift`；进页默认 `firstAvailableVariant`（Wand）；筛选按钮弹 ilvl 区间弹层（两个数字输入，`parseIlvlRange`），有区间时列表上方显示摘要行 `ios.mods.ilvlRange` + `ios.mods.clearFilter`；搜索按 `blockMatches` |
| 物品 | `baseItems/uniqueItems` 简化装配、`reqLevel` 正则 | `GameDataApi.itemDetails/uniqueEntries`；分桶排序 I6；搜索 `hit/hitUnique`；`[DNT]` 过滤；详情卡头框样式：传奇 unique 双行、通货组 currency、其余 normal |
| 设置 | 本地 `leagues.json`、演示组 | 联盟来自 `PricesApi.meta().leagues`（失败无缓存回退 S2 + 提示）；开关/步进即改即存 `SettingsApi.save`；「立即同步」显示 `ios.prices.syncProgress`；数据版本 S1（不显示 `schema_note`）；应用版本取 Bundle；删掉「物价状态演示」组 |

全局：`AppStore` 持有 `lang`、`league`、`settings`、`sheet` 与三个 Api；`lang` 改动即时驱动四屏；启动参数 `-pot.tab` / `-pot.detail` / `-pot.modsBase` / `-pot.itemsGroup` / `-pot.offline` 保留给截图脚本（DEBUG）。

### 11. iOS 测试与截图命令

```bash
# 单测（登记进 .vibeflow/config.json 的 test.ios）
cd ios && xcodegen generate && xcodebuild test -project Pot.xcodeproj -scheme Pot \
  -destination 'platform=iOS Simulator,name=iPhone 18 Pro' -derivedDataPath build 2>&1 | tee /tmp/pot-ios-test.log | grep -E "Test Suite|Executed|error:|passed|failed"
# 逐屏截图（登记为 test.ios-shot）
cd ios && scripts/shot.sh <输出目录>      # 内部按 -pot.* 启动参数逐屏截图，含 -pot.offline 两张
# 真机
cd ios && xcodebuild -project Pot.xcodeproj -scheme Pot -destination 'id=00008130-001C2D823620001C' -allowProvisioningUpdates build \
  && xcrun devicectl device install app --device 00008130-001C2D823620001C build/Build/Products/Debug-iphoneos/Pot.app
```

`scripts/test.sh` 包同一条命令并返回 xcodebuild 的退出码。

## 取舍

| 备选 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| 界面层从原型搬入，只替换数据逻辑 | 视觉已评审通过，零返工 | 原型代码里数据与界面有些耦合，搬时要拆 | 采用 |
| 比对样例由桌面 vitest 在环境变量下导出 | 直接调 TS 原实现，无需另写 Node 入口；随桌面测试基础设施走 | 导出用例混在 test 目录里，靠 runIf 跳过 | 采用（任务要求） |
| 单独的 `desktop/pipeline/export-ios-fixtures.mjs` | 与文案脚本同一位置 | 要在纯 Node 里重新解决 `@shared` 别名和 sql.js 加载 | 放弃 |
| 手机独有文案写进桌面 locales | 三语单一来源 | 要改桌面三个 locale 文件，与并行会话冲突；桌面带无用 key | 放弃，改用 `strings.extra.json`（可逆） |
| 数据层整份 `gameData()` 读进内存（照桌面） | 接口形状 100% 一致 | 手机上没必要把做装权重、互斥等全读；启动慢 | 放弃，按页面懒查（规划已定） |
| 离线用 `NWPathMonitor` 提前判断 | 能在请求前就显示离线 | 多一套状态；WiFi 连着但没网时误判 | 放弃，请求失败即离线 |
| 模拟器断网靠关 Mac 网络 | 最真实 | 编码 agent 会把自己网络切断；不可自动化 | 放弃，改启动参数（仅 DEBUG） |

## 影响面

- 代码：新增 `ios/` 全部；`desktop/test/ios-fixtures/`（新目录）、`desktop/pipeline/export-ios-strings.mjs`、`desktop/package.json` 一条 script；`shared/fixtures/ios/`、`shared/fixtures/poe2scout/` 两个新文件。
  不改桌面现有源码；不改 `scratchpad/`。
- 数据：不改 `game.db`；新增 App 沙盒 `prices-cache.json` 与 UserDefaults 四键；比对样例入库约几 MB（craft.json 最大，6533×3 模板 + 分块结果，估 3–5MB）。
- 兼容：poe2scout 接口与桌面同一套；`PricesCache` 与桌面同形 version 1，桌面改版本时手机一起改。
- 文档：`doc/architecture/database/design.md` 增 iOS 读取节；`doc/standards/engineering.md` 目录树补 `ios/`；`doc/README.md`、`CLAUDE.md` 去掉「ios/ 尚未建立」字样。
- 工具：`.vibeflow/config.json` 增 `test.ios`、`test.ios-shot`。
- 风险：
  1. 并行任务在同一工作区互相踩文件 —— 任务按文件范围切分（tasks.md），建议每个并行任务用独立 git worktree，批内合并后再进下一批。
  2. `compareNumericName` 与 Swift `compare(options: .numeric)` 的排序差异 —— 样例全覆盖相邻对，红了逐条列出。
  3. Swift 6 严格并发下 SQLite 指针与 `@Observable` 类的隔离 —— `GameDB` 和三个 Api 都标 `@MainActor`；网络在 `Task` 里 `await`，回主线程再改状态。
  4. 首次全量同步 20 个请求串行约 8–15s —— 物价页不等全量，先按当前分类 `list()` 一类即显示；进度只在设置页和下拉刷新显示。
  5. 免费签名 7 天失效 —— 真机项只做一次验证，记「待真机回归」。

## 测试策略（验收标准 → 测试层）

| 验收标准 | 测试层 | 怎么验 | 证据形式 |
|---|---|---|---|
| 1 工程编译、包内资源齐全 | 模拟器冒烟 + Swift 单测 | `scripts/run.sh` 编译安装；`SmokeTests` 断言 `game.db`、`ui/manifest.json`、`fonts` 目录存在且 item-icons ≥ 1000 个，`git status` 无 `.xcodeproj` | `evidence/T1-build.log`、`evidence/T14-ios-test.log` |
| 2 四屏可用 | 模拟器逐屏截图 | `scripts/shot.sh` 用 `-pot.*` 参数出：物价列表、物价详情、词缀列表、词缀面板、词缀等级区间、物品列表、物品详情、设置；人工核对与原型截图一致 | `evidence/T16-*.png` |
| 3 三语切换 | 模拟器截图 | `-pot.lang tw` / `en` 各出一张物价页；重启后 `SettingsApi.get().displayLang` 保持（`SettingsApiTests`） | `evidence/T16-lang-tw.png`、`T16-lang-en.png` |
| 4 联盟选择与回退 | Swift 单测 + 截图 | `PricesLogicTests` 覆盖 `resolveLeague` 三种输入；`PricesSyncTests` 覆盖 `leagueChanged` 触发/跳过；截图设置页联盟弹层与物价页回退提示条（`-pot.league "Runes of Aldur"`） | 测试日志 + `evidence/T16-league.png`、`T16-league-fallback.png` |
| 5 离线 | Swift 单测 + 截图 | `PricesSyncTests`：假网络失败时 `list()` 返回缓存 / 抛 `network`；截图 `-pot.offline YES` 有缓存（提示条）与无缓存（空态）两张；词缀、物品页在同参数下正常 | `evidence/T16-offline-cached.png`、`T16-offline-empty.png` |
| 6 基准测试全绿 | Swift 单测 + 桌面单测 | `scripts/test.sh` 全部通过；`cd desktop && npm run typecheck && npm test` 全绿 | `evidence/T14-ios-test.log`、`evidence/T14-desktop-test.log` |
| 7 样例可重生 | 桌面单测 | `POT_EXPORT_IOS_FIXTURES=1 npx vitest run test/ios-fixtures` 后 `git status --porcelain shared/fixtures` 为空 | `evidence/T14-fixtures-regen.log` |
| 8 文案可重生、无裸 key | 脚本 + 截图 | `npm run export:ios-strings` 后 `git status --porcelain ios/Resources` 为空；`StringsTests` 断言三语 key 集合相等且非空；截图肉眼核对 | `evidence/T14-strings-regen.log`、T16 截图 |
| 9 测试命令登记 | 文档 + 实跑 | `config.json` 有 `test.ios`；按登记命令实跑一次 | `evidence/T14-ios-test.log` |
| 10 文档更新 | 文档检查 | `design.md` 有「iOS 端读取的表和字段」且表/列与第 5 节一致；`engineering.md` 目录树含 `ios/` | git diff |
| 11 真机 | 真机冒烟 | 用户在 iPhone 15 Pro Max 上四屏各点一遍、开飞行模式看物价缓存，回复结果 | `evidence/T17-device.log`（安装日志）+ 用户回复记入 decisions |
