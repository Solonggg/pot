# iOS 首版（M1 原型 / M2 首版）界面与数据设计稿

> 调研日期：2026-09-22。作者：wangjie。状态：调研稿（Fable 调研产出，作为 M1 原型与 M2 首版的设计依据）。
> poe2scout 实测样例已存入仓库 `shared/fixtures/poe2scout/`；文中「会话 scratchpad」指的就是这几份文件。
> 依据：桌面源码（行号均为当前 `main` 分支 `desktop/` 下文件）、`shared/data/game.db` 实测（sqlite3 只读）、
> poe2scout 接口实测（只读 GET，样例存本会话 scratchpad `poe2scout/*.json`）。
> 已拍板事项不再讨论：SwiftUI 原生 / iOS 26 / 四屏 / 底部标签栏 / 系统 SQLite 只读 / URLSession 直连 / 接口形状对齐 `PotApi`。

## 0. 全局约定（四屏共用）

| 项 | 结论 | 依据 |
|---|---|---|
| 导航 | `TabView` 四个标签：实时物价、词缀、物品、设置；标签文案复用 `view.prices.title` / `view.mods.title` / `view.items.title` / `view.settings.title` | `App.tsx:38-45` 桌面分组导航在手机上收敛为四标签 |
| 显示语言 | 全局状态 `lang: cn/tw/en`，只在设置页改；持久化 `AppSettings.displayLang` | `store.ts:108-111`、`auth.ts:40` |
| 联盟 | 全局状态 `league`，只在设置页改；持久化 `AppSettings.defaultLeague`；改联盟即触发一次物价后台同步 | `store.ts:89-94` |
| 三语取值 | 文案回退链：当前语言 → 简中 → key 本身；数据字段回退链：cn → tw → en（`pick`） | `i18n/index.ts:22-24`、`modifier/labels.ts:10-14` |
| 数据打开 | 随包 `game.db` 用 `sqlite3_open_v2(... SQLITE_OPEN_READONLY | SQLITE_OPEN_URI)` + `?immutable=1`，App 启动开一次常驻（M0 spike 已验证） | `scratchpad/ios-spike/Sources/PotSpikeApp.swift:44-50` |
| 图标 | 本地素材：`shared/assets/item-icons`（1178 个文件，12MB）、`unique-icons`（445 个，6.6MB）、`ui`（29 个头框/分隔线切片，124KB）随包；库内 2895 条 icon 引用全部在盘（实测缺 0）。远程图标：poe2scout 返回的 `web.poecdn.com` 链接，用 `URLCache` 磁盘缓存，断网显示占位方块 | `main/icons/index.ts:1-12` 桌面是 `pot-icon://` 双分支缓存，手机用 URLCache 等价 |
| 文本状态四件套 | 每个列表页都要区分：加载中（静态灰块骨架，不做循环动画）/ 空数据 / 筛选无结果 / 请求失败；每条在各屏 ④ 写明 | `doc/standards/ui-design.md:150`、`PricesView.tsx:319` |

---

## 1. 四屏逐屏设计

### 1.1 实时物价

#### ① 桌面端现状（`views/PricesView.tsx`）

- 顶部工具栏：`通货 | 暗金物品` 分段按钮（L270-277）、搜索框（L278-284）、「立即同步」按钮（L286-288）。
- 二级分类 chip 行：首个「全部」+ 该大类全部分类（L292-310），分类名走 `categoryLabel` 三语表（`shared/prices.ts:104-142`）。
- 联盟：不在页内选，随全局 `league`；poe2scout 无该联盟时回退 `IsCurrent` 联盟并显示提示条（L71-77、L312-314）。
- 表格四列：名称（图标 + 三语名 + 暗金基底小字 + 「全部」视图下分类小标签）、当前价（`formatPrice`，≥1 div 折算）、7 天涨跌（`trendPct`，±0.5% 阈值定涨/跌/平）、24h 成交量（暗金恒 `—`）（L335-378）。
- 排序：按现价降序（`client.ts:156`，合并「全部」时再排一次 L196）；分页 50 行/页（L36、L238-240）。
- 悬停行 150ms 后弹游戏内 tooltip：通货用 `item_currency_detail`、暗金用 `item_unique_detail`；未切割宝石名去 ` (Level N)` 后缀查键（L105-108、L393-446）。
- 数据链：`prices.meta()` 有持久缓存优先读缓存 meta；`prices.list()` 优先读 `prices-cache.json`（键 `kind|category`）、缺键才联网拉一次并并入缓存（`main/prices/index.ts:116-134`）；后台全量同步：串行 20 个分类、类间 300ms、单类失败跳过、单飞（`sync.ts:77-112`）；调度：启动首判 + 30 分钟一次检查、超过设置的小时数就同步（`sync.ts:118-132`）。
- 底部：条数说明 + 「数据来源 poe2scout · 上次同步 N 分钟前」（L382-391）。

#### ② 手机页面结构

```
NavigationStack
├─ 标题「实时物价」  右上：同步按钮（转圈=同步中）
├─ 原生 Picker(.segmented)：通货 | 暗金物品
├─ 横向滚动 chip 行：[全部][通货][碎片][符文]…（一击切换，不做下拉）
├─ .searchable 搜索框（三语名 + 英文原名 + 基底包含匹配）
├─ 提示条（仅联盟回退时）：「poe2scout 无「X」联盟行情，已回退至「Y」」
├─ 提示条（仅断网且有缓存时）：「离线 · 显示 N 小时前的缓存」
├─ List（LazyVStack 等价，不分页，整列表滚动；「全部」合并后 200~600 行，List 可承受）
│   每行：[图标 28pt] 名称（暗金第二行基底名小字；「全部」视图时右侧分类小标签）
│                                              右列：当前价（金色等宽）
│                                                    7 天涨跌（绿/红/灰小字）· 24h 成交（灰）
│   点击行 → 底部 sheet（.presentationDetents([.medium,.large])）：游戏内 tooltip 卡（见 1.3 ④ 同一组件）+ 现价行
└─ 列表尾：「{n} 项 · 价格以崇高石（ex）计…」「数据来源 poe2scout · 上次同步 {time}」
下拉刷新 = 立即同步（与右上按钮同一动作）
```

- 桌面的 hover tooltip 在手机上改为点击行弹 sheet；分页器不搬，用整列表滚动。
- 分类 chip 保持扁平横向滚动，「全部」在首位；不做二级下拉、不做树。

#### ③ 字段与来源

| 显示项 | 来源 | 处理 |
|---|---|---|
| 大类 | 常量 `currency` / `unique` | `PriceKind` |
| 分类 chip | `GET /poe2/Leagues/{league}/Items/Categories` → `CurrencyCategories[].ApiId`（实测 17 个）、`UniqueCategories[].ApiId`（实测 3 个：accessory/armour/weapon） | 显示名走 `categoryLabel` 本地三语表，未命中回退 `Label`/ApiId |
| 联盟、1 div = N ex | `GET /poe2/Leagues` → `Value`、`IsCurrent`、`DivinePrice`（实测当前联盟 Forbidden Rites，DivinePrice 487.4） | `resolveLeague`；divinePrice 供 `formatPrice` |
| 行：id | 通货 `ApiId`；暗金 `String(UniqueItemId)` | `mapCurrency`/`mapUnique` |
| 行：英文名 | 通货 `Text`；暗金 `Name`（空则 `Text`） | 同上 |
| 行：三语显示名 | `displayPriceName`：`item_term.term_*` → `item.market_name_*`（`market_id IS NOT NULL`）→ `item_currency_detail` 所属 `item.name_cn/tw` → `trade_item.name_*` → `trade_item.type_*` → 回退英文；未切割宝石 ` (Level N)` 拆基名再拼 ` (N级)`/` (N級)` | 实测 38 条通货：market 10 + term 28 命中；42 条未切割宝石全部经 currency_detail 命中；2 条暗金经 trade_item 命中，0 miss |
| 行：暗金基底 | `ItemMetadata.base_type` → `displayPriceBase`：`item_term`/`market_name` → `trade_item.type_*` → 英文 | |
| 行：图标 | `IconUrl`（`https://web.poecdn.com//gen/image/...`） | URLCache |
| 行：当前价 | `CurrentPrice`，缺则取历史最新一条，再缺为 0 | 单位崇高石 |
| 行：7 天 | `PriceLogs[]`（新→旧，实测 7 条，暗金常见 6 条 null）→ 反转过滤 null → `trendPct` 首尾百分比；<2 个有效点显示 `—` | 涨 >0.5% 绿、跌 <-0.5% 红、否则灰 |
| 行：24h 成交 | 通货 `CurrentQuantity`；暗金桌面恒 null 显示 `—`（接口实测暗金也返回 `CurrentQuantity`，但按 TS 现行实现保持 null，见风险 R4） | |
| 分类小标签 | 行的 `CategoryApiId` → `categoryLabel` | 仅「全部」视图显示 |
| 上次同步 | 本机缓存 `PricesCache.syncedAt` → `relativeTime` | 只反映全量同步时刻，不用按需拉取时刻（`PricesView.tsx:198-200`） |
| sheet 正文 | 通货：`item_currency_detail.tt_{cn,tw,en}`（键：英文名去 Level 后缀，JOIN `item.name_en`）；暗金：`item_unique_detail.tt_*`（键 `item.name_en`，头框第二行 `base_*`） | 无详情时显示大图标 + 现价行兜底 |

#### ④ 状态

| 状态 | 显示 |
|---|---|
| 首次加载（meta 未到） | 分类行与列表都用 10 行静态灰块骨架（`prices.loadingList`） |
| 切分类加载中且无旧数据 | 骨架；有旧数据则保留旧行、右上转圈 |
| 空 | `prices.empty`「该分类暂无行情数据。」 |
| 搜索无结果 | `prices.empty` 同文案（桌面如此），手机新增 `ios.search.noMatch`「没有匹配的条目」更贴切（见第 5 节） |
| 请求失败且无缓存 | 错误文案（`NETWORK`：网络错误：…；`HTTP`：poe2scout 返回 N / 非 JSON）+ 「重试」按钮 |
| 断网有缓存 | 正常显示缓存 + 顶部提示条「离线 · 显示 {time} 的缓存」；同步按钮点了直接报网络错误 toast |
| 联盟回退 | `prices.leagueFellBack` 提示条 |
| 同步中 | 右上转圈，下拉刷新指示器；完成后刷新当前分类并更新底部时间 |

### 1.2 词缀库

#### ① 桌面端现状（`views/mods/ModsCraftBrowser.tsx`）

- 层级：基底分类条（组名 + 组内基底/变体按钮，14 组 50 基底，防具 5 基底展开为 28 个属性变体按钮）→ 当前基底下「前缀 | 后缀」两列 → 每列按「独立词缀」分块（块标题 = 首条文本模板化，数值 → `#`）→ 块默认折叠，展开显示 T 阶表：`T{tier} · i{ilvl} · {weight} · 词缀文本`（L94-125）。
- 进页默认选中按组序第一个可用基底的首个变体（L219-225）：`weapon1h` 组过滤隐藏类后首个是 **Wand（法杖）**。
- 防具族按属性变体过滤防御词缀：`filterModsByCategory`（`modifier/craft.ts:311-313`），词缀含 Armour/Evasion/Energy Shield 时须全部落在变体允许集合内。
- 三项交互：三语模糊搜索（当前基底内，匹配块标题 + 组内三语文本，`normalizeForMatch` 归一）；前后缀两列各自独立的 ilvl 区间（min>max 视为不过滤）；块折叠 + 列头「全部展开/收起」（L129-216）。
- 分类条可折叠为一行摘要（L275-313）。
- 数据只来自 `game.db`：`item_class` + `modifier`（`pool='normal'`），三语文本已预翻译（`gamedb/load.ts:147-201`）；8 个未实装基底在渲染层隐藏（`craft.ts:59-62`）。

#### ② 手机页面结构（「按装备分类 → 前缀/后缀 → 展开看各阶」怎么走）

```
NavigationStack
├─ 标题「词缀」  右上：筛选按钮（弹 ilvl 区间 sheet）、全部展开/收起
├─ 基底面板（可折叠，默认展开；折叠后一行摘要「法杖」/「胸甲·力敏」点击再展开）
│   每组一行：组名（小字，craftGroup.*）+ 组内 chip 自动换行（FlowLayout）
│   单基底组（手套/鞋子/护甲/头盔/腰带）chip 只显变体短名「力」「敏」「力敏智」；
│   多基底组保留基底名前缀「盾牌·力」；非变体基底一枚 chip「戒指」
│   一击直达：点 chip 立即切基底+变体，清空搜索，收起面板（自动收起可配置，默认收起以省屏）
├─ .searchable 搜索框（当前基底内，三语）
├─ 原生 Picker(.segmented)：前缀 (n) | 后缀 (n)      ← 两列并排在手机放不下，改为切换单列
├─ 当前筛选摘要行（仅有 ilvl 区间时显示）：「物品等级 60~80 · 清除」
├─ List：每个「独立词缀块」一行
│   折叠：▸ 块标题（当前语言模板化文本）        右侧「{n} 阶 · i75~i8」
│   展开：块内 T 阶行：T1  i75  200  攻击附加(21—24)至(32—37)冰冷伤害
│                     T2  i65  300  …
└─ 列表尾：「{n} 条词缀」
```

- 前缀/后缀两列 → 分段切换单列（推荐）；备选是同一列表分两个 Section 连续滚动（少一次点击但列表更长）。待拍板见 R17。
- 前缀列头蓝（`--rarity-magic`）、后缀列头金（`--gold`），手机上给分段控件选中项同样着色以保留肌肉记忆（`mods.css:84-85`）。
- T 阶行：T 阶金色等宽、ilvl/权重灰等宽、文本正文色，与桌面 `.craft-tier-row` 四列一致（`mods.css:102-104`）。
- 离线完全可用，无网络请求。

#### ③ 字段与来源

| 显示项 | 来源 | 处理 |
|---|---|---|
| 组名 | `item_class.group_code`（14 个：weapon1h, weapon2h, accessory, belt, gloves, boots, bodyArmour, helmet, offhand, jewel, flask, relic, tablet, waystone；按 `MIN(sort)` 排） | 文案 `craftGroup.{group_code}` |
| 基底 chip | `item_class.code/name_en/name_cn/name_tw`，剔除 8 个粗类（`COARSE_CODES`，`load.ts:144`）与 8 个未实装类（`HIDDEN_CLASS_CODES`，`craft.ts:59-62`）→ 50 个 | 英文名驼峰拆词 `classLabel`（LifeFlask → Life Flask） |
| 属性变体 | 常量 `ARMOUR_VARIANT_CATS`（`craft.ts:271-277`）：Gloves/Boots/Helmet 6 个、Body Armour 7 个、Shield 3 个；短名 `variantShortLabel` | 不在库里，代码常量 |
| 前缀/后缀词缀 | `modifier` 表：`class_code=? AND pool='normal'`，列 `gen, family, name, tier, ilvl, weight, stat_scope, stat_hash, text_en, text_cn, text_tw`，`ORDER BY id` | Ring 实测 100 前缀 / 103 后缀；`statId = stat_scope || '.' || stat_hash`（scope 空则 hash；hash 空则 null，normal 池 970 行无 hash） |
| 独立词缀块 | `groupByMod`：键 `modKey`（有 statId 用 statId，否则去数字符号的英文模板 `t:`），块内按 tier 升序，块间按首行 ilvl 降序 | Ring 前缀实测 13 块 |
| 块标题 | `groupTitle` = `modTemplate(modText(首行))`；模板为空才回退 `familyTitle`（实测 `text_en` 无空值，回退路径不会走到，Swift 可只实现 `modTemplate` 并在比对样例里断言不为空） | |
| 块副标 | 块内行数 → `mods.tierCount`；`i{首行 ilvl}~i{末行 ilvl}` | |
| 防具变体过滤 | `filterModsByCategory` + `categoryDefSet`（`CATEGORIES` 常量 `craft.ts:227-236`） | Body Armour 实测 194 行含防御词，受过滤影响 |
| 搜索 | `blockMatches`：块标题 + 组内 `text_en/cn/tw` 任一 `normalizeForMatch` 包含 | |
| ilvl 区间 | `parseIlvlRange` / `filterByIlvl` | |

#### ④ 状态

| 状态 | 显示 |
|---|---|
| 打开库失败（不应发生） | 全屏「数据库不可用，请重装应用」+ 版本号（手机新文案） |
| 加载中 | 首次读某基底通常 <50ms，不出骨架；切基底保留旧列表到新数据到位 |
| 搜索/区间无结果 | `mods.noMatch`「没有匹配的词缀，试着放宽搜索或等级区间。」 |
| 基底无词缀 | 50 个基底实测均有 normal 词缀，无需空态；保留 `mods.noMatch` 兜底 |
| 断网 | 无影响 |

### 1.3 物品

#### ① 桌面端现状（`views/ItemsView.tsx`）

- 工具栏：搜索框 + 十个大组分段按钮（九物品组 + 传奇，L355-366）+ 「显示 {shown}/{total}」。
- 子分类 chip 行：「全部」+ 当前大组内有数据的分类（带计数，L373-392）；传奇组的四个伪分类：`unique_weapon/armour/other/cultivated`（L44-50）。
- 网格：`minmax(200px,1fr)` 自适应列，格 = 图标 26px + 名称（`items.css:60-100`）；「全部」按分类分组标题（金色 + 计数），单分类平铺无标题；搜索为全局跨组（三语 name 小写包含），结果按分类分组（L205-263、L397-445）。
- 排序：分类桶内需求等级升序（`parseReqLevel` 读 `req` 行「Level N」）→ 名称数字感知比较；传奇先按基底所属分类在扁平序中的位次，再等级、再名称（`shared/itemsort.ts:32-57`，`ItemsView.tsx:138-170`）。
- 悬停弹游戏内 tooltip：基础物品白框 `ItemTooltip`，传奇暗金双行头框 `UniqueHoverTooltip`。
- 数据：`item_base_detail`（2450，其中 634 条通货同名行 tt 为空，读侧 LEFT JOIN `item_currency_detail` 取单源，实测断链 0）；`item_unique_detail` 445 条（`main/gamefiles/index.ts:206-301`）；剔除 `[DNT]`（实测 0 条）。

#### ② 手机页面结构（分类 chip 与传奇分组）

```
NavigationStack
├─ 标题「物品」  右侧小字「显示 {shown}/{total}」
├─ 横向滚动分段行（一级）：[武器][副手][护甲][饰品][药剂][珠宝][通货][地图][其他][传奇]
│     十个大组横向一行滚动，扁平一击直达（不做下拉、不做树）
├─ 横向滚动 chip 行（二级）：[全部][爪类 13][匕首 14][法杖 16]…   传奇组：[全部][传奇武器 83][传奇护甲 187][传奇其他 127][栽培传奇 48]
├─ .searchable 搜索框（全局跨组；输入非空时上两行置灰不参与过滤，点任一 chip 清空搜索回到浏览）
├─ List（分 Section）
│   Section 头（「全部」或搜索态）：分类名 金色 + 计数灰
│   行：[图标 32pt 带浅衬底] 名称（传奇名用 --rarity-unique 暗金色）    ›
│   单分类平铺：不显 Section 头
│   点击行 → sheet：游戏内 tooltip 卡（头框切片 + 逐行着色），传奇为双行头（名 + 基底）
└─ 空态见 ④
```

- 网格 → 单列 List（推荐：英文名长、iPhone 宽度下两列会截断）；备选两列 `LazyVGrid`。见 R18。
- 大组行与 chip 行的视觉层级保持「分段 > chip」（`doc/standards/ui-design.md:126-132`）。

#### ③ 字段与来源

| 显示项 | 来源 | 处理 |
|---|---|---|
| 大组 | 常量 `ITEM_GROUP_ORDER`（`shared/items.ts:34`）+ `unique` | 文案 `items.group.*`；空组不出按钮 |
| 子分类 | 常量 `ITEM_CLASS_GROUPS`（`shared/items.ts:11-31`）∩ 库内有数据的 `item_base_detail.cls`；计数 `COUNT(*) GROUP BY cls` | 文案 `items.cls.{cls}` |
| 传奇伪分类 | `item_unique_detail.grp`（weapon 83 / armour 187 / other 127 / cultivated 48） | 文案 `items.cls.unique_{grp}` |
| 基础物品行 | S5 查询：`slug, cls, grp, icon, name_en, tt_*`（通货同名行取 `item_currency_detail.tt_*` 并用 `item(kind='currency').name_cn/tw` 补 name） | 名称：`tt.name` 按语言取（`itemName`，`ItemsView.tsx:61-65`） |
| 传奇行 | S6 查询：`name_en/cn/tw, grp, icon, base_en/cn/tw, tt_*` + 基底所属 `cls`（LEFT JOIN `item(kind='base')` → `item_base_detail.cls`，实测 445/445 命中） | 名称 `uniqueDisplayName` |
| 图标 | `icon` 相对路径（`item-icons/xxx.webp` / `unique-icons/xxx.webp`） | Bundle 内文件 |
| 排序键 | `parseReqLevel(tt_en.lines)`、`compareNumericName`、`classRank(cls)` | 见移植清单 |
| sheet 正文 | `tt_{lang}.lines`（`Line{k, s[]{t, hl, u, v}}`）；实测基础物品行类型：prop/sep/req/flavour/hint/implicit；通货：prop/sep/mod/hint/req/desc/flavour/title/qhead；片段修饰 `hl/u/v` 均出现 | 逐行按 `k` 着色，见第 4 节 poe-* 色表 |

#### ④ 状态

| 状态 | 显示 |
|---|---|
| 首次读表（2450 + 445 行 JSON，估 <200ms） | 保留骨架 6 行灰块 |
| 大组/分类无数据 | 按钮不出现（与桌面一致） |
| 搜索无结果 | `items.empty`「无匹配物品。」 |
| tooltip 正文为空（实测 3 条基础物品 `lines: []`，如「戒指」） | sheet 只显头框名称，不报错 |
| 断网 | 无影响 |

### 1.4 设置（精简版）

#### ① 桌面端现状（`views/SettingsView.tsx`）

四张卡：游戏（安装目录/默认联盟/客户端语言/正则热键，L16-191）、数据同步（8 个域逐个同步 + 全部同步，L298-451）、APP 设置（界面语言/公告翻译器/自动同步物价开关/同步频率小时数，L194-273）、系统说明（版本/数据来源/免责声明，L454-477）。语言选项文案是硬编码「简体中文/繁體中文/English」（L226-228），不走 i18n。

#### ② 手机页面结构

```
Form（原生分组列表）
├─ Section「显示」
│   显示语言   Picker(.segmented)  简中 | 繁中 | English     → settings.displayLang，即时生效
├─ Section「联盟」
│   联盟       Picker（导航式）选项 = poe2scout /Leagues 的 Value（当前赛季标「当前」）；断网无缓存时回退 game.db league 表
│   脚注：更换联盟后会重新同步物价
├─ Section「物价同步」
│   后台自动同步物价   Toggle                                    → autoSyncPrices
│   同步频率（小时）   Stepper 1–24（关自动时置灰）               → priceSyncHours
│   上次同步          「3 小时前 · Forbidden Rites」/「尚未同步」   ← PricesCache.syncedAt/league
│   [立即同步]        按钮，同步中显示进度「7/20」
├─ Section「数据版本」（只读）
│   词缀数据    poe2-2026-06-12（2026-07-04 构建）        ← meta.modifier_version / modifier_built_at
│   做装数据    poe2-craft-2026-07-15（2026-07-15 构建）  ← meta.craft_version / craft_built_at
│   数据库结构  v4                                       ← PRAGMA user_version
│   应用版本    0.1 (1)                                  ← Bundle 短版本 + build
└─ Section「关于」
    数据来源（settings.system.sourcesDesc）、免责声明（settings.system.disclaimerDesc）
```

- 「后台」在 iOS 上的含义：App 回到前台时按 `shouldSync(syncedAt, now, hours*3600s)` 判断一次；不申请后台任务（首版不做）。
- 不搬：游戏目录、客户端语言、正则热键、公告翻译器、各数据域同步（D3：游戏数据随包不同步）。

#### ③ 字段与来源

| 项 | 来源 | 持久化 |
|---|---|---|
| displayLang | `AppSettings.displayLang`（`auth.ts:40`） | `UserDefaults` 键同名 |
| defaultLeague | `AppSettings.defaultLeague`（`auth.ts:39`）；选项来自 poe2scout `/Leagues`（实测 4 个 poe2 联盟含 HC，Value 精确匹配） | 同上 |
| autoSyncPrices / priceSyncHours | `auth.ts:43-45`，默认 true / 3，范围 1–24（`SettingsView.tsx:206-212` 钳制） | 同上 |
| 上次同步 | `PricesCache.syncedAt`、`league`（`shared/prices.ts:62-69`） | 缓存文件 `prices-cache.json`（Application Support） |
| 数据版本 | `SELECT key, value FROM meta`（5 行：craft_built_at, craft_version, modifier_built_at, modifier_version, schema_note）+ `PRAGMA user_version`（4） | 只读 |

#### ④ 状态

| 状态 | 显示 |
|---|---|
| 联盟列表拉取中 | Picker 显示当前值 + 转圈 |
| 联盟列表失败且无缓存 | 用 game.db `league` 表（实测 4 行，但已过期，见 R1）+ 脚注「联盟列表未能更新」 |
| 同步中 | 按钮禁用 + 「同步中… 7/20」 |
| 同步失败 | 行内暖橙 `--warn` 文案「同步失败」+ 错误详情可展开 |

---

## 2. 数据层接口清单

命名规则：Swift 侧 `PotApi` 协议按 `ipc.ts` 的命名空间拆为 `PricesApi` / `GameDataApi` / `SettingsApi`，方法名与返回结构对齐 TS；桌面没有对应方法的标「iOS 独有」。

### 2.1 方法对照表

| iOS 方法 | 对应 `PotApi`（`ipc.ts` 行号） | 参数 | 返回 | 实现 |
|---|---|---|---|---|
| `prices.meta(preferLeague:)` | `prices.meta()` L138 | `preferLeague: String?` | `PriceMeta` | 有缓存返缓存 meta；否则 H1 + H2 |
| `prices.list(league:kind:category:)` | `prices.list` L139 | `String, PriceKind, String` | `PriceSnapshot` | 缓存优先（`listWithCache` 语义）；缺键走 H3/H4 并并入缓存 |
| `prices.sync(league:)` | `prices.sync` L141 | `String` | `(syncedAt: String, league: String)` | `PricesSync.syncAll` 语义：H1+H2 后串行 20 个分类，类间 300ms，单类失败跳过，单飞 |
| `prices.syncStatus()` | `prices.syncStatus` L143 | — | `(syncedAt: String?, league: String?)` | 读缓存文件 |
| `prices.leagueChanged(_:)` | `prices.leagueChanged` L145 | `String` | — | 开自动同步且缓存联盟不同或到期 → 触发 sync |
| `prices.currencyDetails()` | `prices.currencyDetails` L147 | — | `[String: CurrencyDetail]` | S7 |
| `prices.uniqueDetails()` | `prices.uniqueDetails` L149 | — | `[String: UniqueDetail]` | S6（按 `nameEn` 建字典） |
| `gamefiles.itemDetails()` | `gamefiles.itemDetails` L182 | — | `[String: ItemDetail]`（键 slug） | S5 |
| `gamefiles.uniqueDetails()` | `gamefiles.uniqueDetails` L184 | — | `[UniqueEntry]` | S6 |
| `settings.get()` / `settings.save(_:)` | `settings.get/save` L152-153 | `AppSettings` | `AppSettings` | `UserDefaults`，只保留 4 个字段 |
| `gameData.meta()` | `gameData()` 的 `meta` 段 L103 | — | `[String: String]` | S1（不整份 `gameData()`，拆成下面几个按需查询） |
| `gameData.leagues()` | `gameData().modifier.leagues` | — | `[ModLeagueDef]` | S2（只作断网兜底） |
| `gameData.craftClasses()` | iOS 独有（桌面在 `gameData().craft.classes` 里整份带回） | — | `[CraftClass]` | S3 |
| `gameData.craftMods(classCode:)` | iOS 独有 | `String` | `[CraftMod]`（含 `gen`） | S4，按基底懒查 |
| `gameData.currencyAlias()` | iOS 独有（桌面 `gameData().craft.currencyAlias`） | — | `[String: (cn: String?, tw: String?)]` | S9 |
| `gameData.tradeItemRows()` | iOS 独有（桌面 `gameData().modifier.items`） | — | `[ItemRow]` | S10，供物价页译名链第 3/4 环 |

### 2.2 Swift 结构草案（字段名与 TS 一致）

```swift
// shared/prices.ts:9-69
enum PriceKind: String, Codable { case currency, unique }
struct PriceCategory: Codable { let apiId: String; let label: String; let kind: PriceKind }
struct PriceLeague: Codable { let value: String; let isCurrent: Bool; let divinePrice: Double }
struct PriceEntry: Codable {
  let id: String; let name: String; let baseType: String?; let iconUrl: String
  let category: String; let currentPrice: Double; let quantity: Int?; let history: [Double]
}
struct PriceSnapshot: Codable { let entries: [PriceEntry]; let fromCache: Bool; let fetchedAt: String; let syncedAt: String? }
struct PriceMeta: Codable { let leagues: [PriceLeague]; let currency: [PriceCategory]; let unique: [PriceCategory] }
struct PricesCache: Codable { let version: Int; let league: String; let syncedAt: String; let meta: PriceMeta; var data: [String: [PriceEntry]] } // 键 "kind|category"，version=1
enum PricesError: Error { case network(String), http(String) }             // shared/prices.ts:93-97

// shared/gamefiles.ts:191-348
struct Seg: Codable { let t: String; let hl: Int?; let u: Int?; let v: String? }   // v ∈ aug/fire/cold/lightning/chaos
struct Line: Codable { let k: String; let s: [Seg]? }                               // k 见 gamefiles.ts:209-222
struct GemTooltip: Codable { let name: String; let headTag: String?; let lines: [Line] }
struct CurrencyTooltip: Codable { let lines: [Line]; let headTag: String? }
struct CurrencyDetail: Codable { let stackMax: Int?; let nameCn: String?; let nameTw: String?; let variant: String?; let en: CurrencyTooltip; let cn: CurrencyTooltip?; let tw: CurrencyTooltip? }
struct UniqueTooltip: Codable { let lines: [Line] }
struct UniqueDetail: Codable { let base: String?; let en: UniqueTooltip; let cn: UniqueTooltip?; let tw: UniqueTooltip? }
struct UniqueEntry: Codable { let nameEn: String; let nameCn: String?; let nameTw: String?; let grp: String; let icon: String?
  let base: String?; let baseCn: String?; let baseTw: String?; let en: UniqueTooltip; let cn: UniqueTooltip?; let tw: UniqueTooltip?
  let baseCls: String? }   // iOS 追加：基底所属分类（桌面在 ItemsView 里用 baseClsByName 现算，L117-121）
struct ItemDetail: Codable { let cls: String; let grp: String; let icon: String?; let en: GemTooltip; let cn: GemTooltip?; let tw: GemTooltip? }

// shared/gamedb/types.ts:61-108
struct CraftMod: Codable { let family: String; let name: String; let tier: Int; let ilvl: Int; let weight: Int
  let textEn: String; let textCn: String?; let textTw: String?; let statId: String?; let gen: String } // gen 为 iOS 追加（桌面分在 prefix/suffix 数组）
struct CraftClass: Codable { let code: String; let group: String; let label: Label3; struct Label3: Codable { let en, cn, tw: String } }
struct ModLeagueDef: Codable { let id: String; let realm: String; let text: String }
struct ItemRow: Codable { let category: String; let typeEn: String; let nameEn: String?; let typeTw: String?; let typeCn: String?; let nameTw: String?; let nameCn: String?; let unique: Bool } // renderer/modifier/items.ts:9-18

// shared/auth.ts:38-45 精简
struct AppSettings: Codable { var defaultLeague: String; var displayLang: DisplayLang; var autoSyncPrices: Bool; var priceSyncHours: Int }
enum DisplayLang: String, Codable { case cn, tw, en }
```

### 2.3 SQL（对 `shared/data/game.db` 实跑，2026-09-22；库构建于 2026-07-15）

```sql
-- S1 数据版本 → 5 行
SELECT key, value FROM meta ORDER BY key;
-- 另：PRAGMA user_version; → 4

-- S2 联盟兜底 → 4 行（Runes of Aldur / HC Runes of Aldur / Standard / Hardcore，已过期，见 R1）
SELECT id, realm, text FROM league WHERE realm='poe2' ORDER BY sort;

-- S3 词缀库基底 → 50 行（剔 8 粗类 + 8 未实装类；组序取 MIN(sort)）
SELECT code, group_code, name_en, name_cn, name_tw FROM item_class
WHERE code NOT IN ('Gem','Currency','Charm','Map Fragment','Vault Key','Jewel','Unique','Wombgift')
  AND code NOT IN ('Claw','Dagger','One Hand Sword','One Hand Axe','Flail','Two Hand Sword','Two Hand Axe','TrapTool')
ORDER BY sort;

-- S4 某基底前后缀 → Ring 203 行（prefix 100 / suffix 103）；全库 normal 池 6533 行，无 stat_hash 970 行，text_cn 无空
SELECT id, gen, family, name, tier, ilvl, weight, stat_scope, stat_hash, text_en, text_cn, text_tw
FROM modifier WHERE class_code = ? AND pool = 'normal' ORDER BY id;

-- S5 物品页基础物品（含通货单源 JOIN，与 main/gamefiles/index.ts:219-227 同形）→ 2450 行，tt 双空 0 行
SELECT b.slug, b.cls, b.grp, b.icon, i.name_en,
       b.tt_en, b.tt_cn, b.tt_tw,
       c.tt_en, c.tt_cn, c.tt_tw, ci.name_cn, ci.name_tw
FROM item_base_detail b
JOIN item i ON i.id = b.item_id
LEFT JOIN item ci ON ci.name_en = i.name_en AND ci.kind = 'currency'
LEFT JOIN item_currency_detail c ON c.item_id = ci.id;

-- S6 传奇（物品页网格 + 物价 tooltip 共用；追加基底所属分类）→ 445 行，baseCls 445/445 命中
SELECT i.name_en, i.name_cn, i.name_tw, u.grp, u.icon, u.base_en, u.base_cn, u.base_tw,
       u.tt_en, u.tt_cn, u.tt_tw, b.cls AS base_cls
FROM item_unique_detail u
JOIN item i ON i.id = u.item_id AND i.kind = 'unique'
LEFT JOIN item bi ON bi.name_en = u.base_en AND bi.kind = 'base'
LEFT JOIN item_base_detail b ON b.item_id = bi.id;

-- S7 通货详情（物价 tooltip + 译名链第 2 环）→ 749 行（variant='gem' 85 行）
SELECT i.name_en, d.stack_max, i.name_cn, i.name_tw, d.variant, d.tt_en, d.tt_cn, d.tt_tw
FROM item_currency_detail d JOIN item i ON i.id = d.item_id;

-- S9 通货译名（feed 名打底，item_term 覆盖，与 load.ts:251-256 同序）→ 748 + 215 行，合并 808 键（重叠 155）
SELECT name_en, market_name_cn, market_name_tw FROM item WHERE market_id IS NOT NULL;
SELECT term_en, term_cn, term_tw FROM item_term;

-- S10 物价译名链第 3/4 环（暗金名 / 基底名）→ 3815 行（name_en 去重 463，type_en 去重 3066）
SELECT category, type_en, name_en, type_tw, type_cn, name_tw, name_cn, is_unique FROM trade_item ORDER BY sort;
```

### 2.4 HTTP（`main/prices/client.ts`；实测 2026-09-22，HTTP 200，`content-type: application/json`）

| 编号 | 请求 | 返回要点 |
|---|---|---|
| H1 | `GET https://api.poe2scout.com/poe2/Leagues` | 数组；每项 `Value`、`IsCurrent`、`DivinePrice`（另有 `ChaosDivinePrice`、`BaseCurrencyApiId` 等不用）。实测当前 `Forbidden Rites`，`DivinePrice` 487.4 |
| H2 | `GET /poe2/Leagues/{league}/Items/Categories` | `CurrencyCategories[]`、`UniqueCategories[]`，每项 `ApiId`、`Label`、`Icon`；实测 17 / 3 个 |
| H3 | `GET /poe2/Leagues/{league}/Currencies/ByCategory?Category={apiId}&Page=1&PerPage=250` | `{CurrentPage, Pages, Total, Items[]}`；Item：`ApiId, Text, CategoryApiId, IconUrl, CurrentPrice, CurrentQuantity, PriceLogs[{Price, Time, Quantity}|null], ItemMetadata{base_type,...}`；实测 currency 38 条、uncutgems 42 条，均 1 页 |
| H4 | `GET /poe2/Leagues/{league}/Uniques/ByCategory?Category={apiId}&Page=1&PerPage=250` | Item：`UniqueItemId, Text, Name, CategoryApiId, IconUrl, CurrentPrice, CurrentQuantity, ItemMetadata{base_type,...}, PriceLogs`（实测 7 条中 6 条 null）；weapon 分类实测仅 2 条 |

通用约束（`client.ts:90-103`、`lib/http.ts:7-27`）：`User-Agent: Pot/0.1 (contact: qq723201931@gmail.com)`；超时 15s（`URLRequest.timeoutInterval`）；非 2xx → `HTTP` 错误「poe2scout 返回 {status}」；`content-type` 不含 `json` → `HTTP` 错误「非 JSON 响应（接口地址可能已变更）」；连接失败/超时 → `NETWORK` 错误「网络错误：请求超时 / {message}」。联盟名做 `percent-encoding`（空格 → `%20`）。

---

## 3. 要移植的 TS 逻辑清单（只列四屏用到的）

比对样例统一做法（D13）：`desktop/` 下新增 Node 脚本调用 TS 原实现，对真实输入导出 `{ input, output }[]` 到 `shared/fixtures/<模块>.json`；Swift 单测（`ios/Tests`）读同一文件逐条比对。下表「样例输入」写清每个函数从哪取真实输入。

| # | 函数 | 位置 | 作用 | 输入 → 输出 | 行数 | 样例输入 |
|---|---|---|---|---|---|---|
| P1 | `toHistory` | `main/prices/client.ts:48-53` | PriceLogs 新→旧反转、过滤 null | `[RawLog?]?` → `[Double]` | 6 | 三个已存样例 JSON 的全部 `PriceLogs`（含 null 多的暗金） |
| P2 | `mapCurrency` | `client.ts:55-66` | 通货条目映射 | `RawCurrency` → `PriceEntry` | 12 | currency + uncutgems 样例共 80 条 |
| P3 | `mapUnique` | `client.ts:68-80` | 暗金条目映射（quantity 恒 null） | `RawUnique` → `PriceEntry` | 13 | unique-weapon 样例 2 条 + 再拉 accessory/armour 各一页 |
| P4 | `meta` 中联盟选择与分类 label | `client.ts:118-140` | `preferLeague` 精确匹配→`IsCurrent`→首个；分类 label 取英文表 | `[RawLeague], prefer` → `PriceMeta` | 23 | H1/H2 样例 |
| P5 | `list` 的排序 | `client.ts:154-156` | 现价降序 | `[PriceEntry]` → `[PriceEntry]` | 3 | 同 P2 |
| P6 | `cacheKey` / `shouldSync` | `shared/prices.ts:78-91` | 缓存键；到期判断 | `(kind, cat)`→`String`；`(iso?, now, interval)`→`Bool` | 14 | 人工边界：空/非法 ISO、刚好等于间隔 |
| P7 | `categoryLabel` + 两张三语表 | `shared/prices.ts:104-142` | 分类三语名 | `(kind, apiId, lang, cached?)` → `String` | 39 | H2 全部 ApiId × 三语 + 一个未知 ApiId |
| P8 | `trimNum` / `formatPrice` | `shared/prices.ts:145-155` | 价格展示：≥100 取整千分位、≥10 一位小数、否则两位；≥divinePrice 折 div | `(Double, Double)` → `String` | 11 | 80 条样例的 `CurrentPrice` × divinePrice 487.4 与 0；注意 `toLocaleString('en-US')` 千分位 → Swift 用 `NumberFormatter(en_US)` |
| P9 | `trendPct` | `shared/prices.ts:158-164` | 首尾涨跌百分比，<2 有效点 null | `[Double]` → `Double?` | 7 | P1 输出 |
| P10 | `resolveLeague` | `views/PricesView.tsx:71-77` | 全局联盟 → poe2scout 联盟 + 是否回退 | `(PriceMeta?, String)` → `(value, fellBack)` | 7 | H1 样例 × {Forbidden Rites, Runes of Aldur, ''} |
| P11 | `relativeTime` | `PricesView.tsx:80-89`（设置页同款 `SettingsView.tsx:276-285`） | ISO → 刚刚/N 分钟前/N 小时前/N 天前 | `(iso, now)` → key+n | 10 | 固定 now 的 6 个偏移 |
| P12 | `detailKey` | `PricesView.tsx:106-108` | 去 ` (Level N)` | `String` → `String` | 3 | uncutgems 42 个 `Text` |
| P13 | 涨跌分级 | `PricesView.tsx:367` | `>0.5` up / `<-0.5` down / 否则 flat | `Double?` → 枚举 | 1 | P9 输出 |
| P14 | `translatePriceName` / `displayPriceName` / `displayPriceBase` / `priceSearchMatches` | `renderer/lib/price-name.ts:27-86` | 三语显示名链、基底名链、搜索匹配 | `(rows, en, lang, details?)` → `String`；`(display, en, base?, q)` → `Bool` | 60 | 80 条通货 `Text` + 2 条暗金 `Name`/`base_type` × 三语；搜索词用「神圣」「divine」「Divine Orb」 |
| P15 | `currencyName` | `renderer/modifier/craft.ts:369-373` | alias 表取名（fallback=false 未命中返回空串；命中但 cn 为空返回英文——实测无此类行） | `(en, lang, fallback)` → `String` | 5 | S9 全部 808 键 |
| P16 | `displayItemName` / `displayItemType`（含 `displayMaps`） | `renderer/modifier/items.ts:151-178` | trade_item 名/基底名三语 | `(rows, en, lang)` → `String` | 28 | S10 全表；输入取 463 个 name_en + 200 个 type_en |
| P17 | `normalize` / `normalizeForMatch` | `shared/modifier/normalize.ts:8-22` | 去空格、全角转半角、小写；再剥 `#%+-–—数字().,:：，。'"` | `String` → `String` | 15 | 200 条 `modifier.text_cn/tw/en` + 全角标点用例 |
| M1 | `HIDDEN_CLASS_CODES` + `initCraft` 的 `CRAFT_GROUPS` 派生 | `craft.ts:59-81`，`load.ts:144-158`（`COARSE_CODES`） | 50 基底与 14 组序 | `item_class` 行 → `[CraftClass]`、`[(group, codes)]` | 30 | S3 全表（50 行）——两端硬编码清单一致性靶子 |
| M2 | `classLabel` | `craft.ts:124-127` | 英文驼峰拆词 | `(CraftClass, lang)` → `String` | 4 | 50 基底 × 三语 |
| M3 | `modKey` / `modTemplate` / `groupTitle` / `groupByMod` | `craft.ts:150-186` | 独立词缀键、模板化、块标题、分块排序 | `[CraftMod]` → `[(key, family, statId, mods)]`；`String` → `String` | 37 | S4 对全部 50 基底（6533 行）逐基底导出分块结果；`modTemplate` 单独导出 6533×3 语文本 |
| M4 | `familyTitle` | `craft.ts:137-144` | `groupTitle` 空模板时回退（实测不可达） | — | 8 | 不移植，Swift 侧断言模板非空即可（写进比对脚本） |
| M5 | `CATEGORIES` / `variantShortLabel` / `groupStripsBasePrefix` / `ARMOUR_VARIANT_CATS` / `variantsFor` / `isArmourVariantClass` | `craft.ts:227-296` | 防具属性变体 chip | `code` → `[CraftVariant]`；`(category, lang)` → `String` | 70 | 50 基底 → 变体展开（应得 73 枚 chip）× 三语短名 |
| M6 | `modDefenceStats` / `filterModsByCategory` / `categoryDefSet` | `craft.ts:299-320` | 防具变体过滤 | `([CraftMod], Set)` → `[CraftMod]` | 22 | Body Armour(7 变体)/Gloves/Boots/Helmet(6)/Shield(3) 全部组合 |
| M7 | `modText` | `craft.ts:424-428` | 三语回退 | `(CraftMod, lang)` → `String` | 5 | 含 M3 样例 |
| M8 | `firstAvailableVariant` | `views/mods/ModsCraftBrowser.tsx:219-225` | 默认选中（应为 Wand, category null） | — → `(code, category?)` | 7 | S3 |
| M9 | `parseIlvl` / `parseIlvlRange` / `filterByIlvl` | `ModsCraftBrowser.tsx:31-52` | ilvl 区间 | `(String, String)` → `(Int?, Int?)`；过滤 | 22 | 边界串 `'' / '60' / '-1' / '75.9' / min>max` × Ring 前缀 |
| M10 | `blockMatches` | `ModsCraftBrowser.tsx:58-67` | 块搜索命中 | `([CraftMod], lang, q)` → `Bool` | 10 | Body Armour 全属变体 × 查询「护甲」「evasion」「能量」 |
| I1 | `ITEM_CLASS_GROUPS` / `ITEM_GROUP_ORDER` / `FLAT_ITEM_CLASSES` | `shared/items.ts:11-34`、`shared/itemsort.ts:23` | 九组分类序 | 常量 | 25 | 直接导出常量 JSON 比对 |
| I2 | `parseReqLevel` | `itemsort.ts:32-39` | 从 `req` 行取「Level N」 | `[Line]?` → `Int` | 8 | S5 2450 条 + S6 445 条 `tt_en.lines` |
| I3 | `classRank` | `itemsort.ts:45-49` | 分类扁平位次 | `String?` → `Int` | 5 | S6 的 445 个 `base_cls` + nil |
| I4 | `compareNumericName` | `itemsort.ts:55-57` | `localeCompare(numeric)` | `(String, String)` → `Int` | 3 | 三语 `itemName` 两两相邻对（尤其 `Waystone (Tier 2)` vs `(Tier 10)`）——Swift 用 `compare(options: .numeric)`，locale 差异靶子 |
| I5 | `itemName` / `uniqueDisplayName` / `baseName` / `hit` / `hitUnique` / `[DNT]` 过滤 | `ItemsView.tsx:61-65,101-113,209-218`；`UniqueHoverTooltip.tsx:21-32` | 三语名、搜索（小写包含，不归一化） | 见源 | 25 | S5/S6 全量 × 三语；搜索词「戒指」「ring」「Ring」 |
| I6 | 分桶排序 | `ItemsView.tsx:138-170` | 分类桶：等级→名；传奇桶：基底分类位次→等级→名 | `[Item]` → 排序后 | 25 | S5/S6 全量按 cls/grp 分桶导出排序后 slug/nameEn 序 |
| D1 | `readItemDetails` 的通货单源与 name 注入 | `main/gamefiles/index.ts:213-248` | tt 为空行改取 `item_currency_detail`，注入三语 name | S5 行 → `ItemDetail` | 30 | S5 中 634 条通货同名行（`b.tt_en IS NULL`） |
| D2 | `readCurrencyDetails` / `readUniqueEntries` 字段装配 | `main/prices/index.ts:43-71`；`gamefiles/index.ts:266-301` | 列 → 结构，可选字段为 NULL 不设 | 行 → 结构 | 55 | S6/S7 全量导出 JSON（即桌面 IPC 返回值） |
| C1 | `listWithCache` | `main/prices/index.ts:116-134` | 缓存优先、缺键网络补齐并写回 | — | 19 | 逻辑用 mock 网络单测，不做比对样例 |
| C2 | `doSync` / `schedule` 首判 / `onLeagueChanged` | `main/prices/sync.ts:77-141` | 全量同步、到期判断、联盟变更联动 | — | 65 | 同上；`shouldSync` 已在 P6 |
| T1 | `interpolate` | `renderer/i18n/index.ts:16-19` | `{n}` 占位替换，缺变量保留 `{n}` | `(String, [String: Any])` → `String` | 4 | 全部含 `{` 的手机文案 key |
| S1 | `pick` | `renderer/modifier/labels.ts:10-14` | cn→tw→en 回退 | `(lang, en?, tw?, cn?)` → `String` | 5 | S3 三语列 |

合计约 1000 行 TS 需在 Swift 重写（不含 UI），比规划里「约 460 行」多，多出的是物品页排序/装配（I1–I6、D1–D2）与词缀库变体逻辑（M5–M6）。

---

## 4. 颜色与字体表

### 4.1 颜色（取自 `styles/tokens.css`，tooltip 域取自 `components/poe-tooltip/poe-tooltip.css`）

| 变量 | 值 | 手机端用途 |
|---|---|---|
| `--bg-deep` | `#0a0806` | 页面/TabBar 背景（`tokens.css:66`） |
| `--bg` | `#100d09` | List 背景 |
| `--surface` | `#17130d` | 卡片、sheet 底 |
| `--surface-2` | `#1d1810` | 物品行底、分段按钮底 |
| `--surface-hover` | `#241e14` | 行按下态 |
| `--gold` | `#ac9563` | 选中 chip 字/边、分组标题、后缀标签、焦点环 |
| `--gold-bright` | `#ffe08a` | 当前价、T 阶、标签栏选中项 |
| `--gold-dim` | `#815f2d` | 选中边框 |
| `--gold-line` | `#4a3c22` | 按下边框、弹层边框 |
| `--border` | `#332b1c` | 默认边框、分隔线 |
| `--border-soft` | `#241f14` | 分类小标签边、物品行边 |
| `--fg` | `#f1e4c2` | 主文字 |
| `--fg-2` | `#b9ad85` | chip 默认字、物品名 |
| `--muted` | `#8a847a` | 说明、暗金基底小字、ilvl 范围 |
| `--faint` | `#767065` | 成交量、计数、权重 |
| `--success` | `#6fa877` | 7 天涨（`prices.css:137-139`） |
| `--warn` | `#c08a3e` | 同步失败等警示（不用红） |
| `--danger` | `#a8423c` | 7 天跌（`prices.css:140-142`） |
| `--rarity-normal/magic/rare/unique` | `#c8c8c8 / #8888ff / #ffff77 / #af6025` | 稀有度色：传奇名、前缀列头（`mods.css:84` 用 `--rarity-magic`） |
| 分段按钮渐变 | `#221c12→#181309`，选中 `#2a2316→#1c160b` | 一级分类按钮（`controls.css:113-131`） |
| chip 底 | `rgba(0,0,0,0.3)` | 二级 chip（`controls.css:176-193`） |
| tooltip 底/边 | `rgba(0,0,0,0.95)` / `#3a3a3a` | 详情 sheet 卡（`poe-tooltip.css:34-42`） |
| `--poe-normal/magic/rare/unique` | 同稀有度四色 | 头框名色 |
| `--poe-gem` / `--poe-currency` | `#1ba29b` / `#aa9e82` | 宝石/通货头框名色 |
| `--poe-value` / `--poe-default` | `#ffffff` / `#7f7f7f` | 属性值白 / 属性行灰、hint |
| `--poe-gem-prop` / `--poe-gem-desc` | `#6e9a97` / `#baad85` | 宝石属性行 / desc 米白斜体 |
| `--poe-crafted` / `--poe-corrupted` | `#b4b4ff` / `#d20000` | enchant、rune / 腐化 |
| `--poe-fire/cold/lightning/chaos` | `#960000 / #366492 / #ffd700 / #d02090` | `v-*` 逐值着色；`v-aug` 用 `--poe-magic` |
| title 页签 | 边 `#4d706d`，底 `#121a19→#050808`，线 `#3a5452` | 通货 tooltip 的 `title` 行（`poe-tooltip.css:218-238`） |

行类型 → 颜色对照（`poe-tooltip.css:143-257`）：`prop/req` 灰底白值（gem 变体青灰）；`implicit/explicit/mod` 蓝 `#8888ff`；`enchant` `#b4b4ff`；`corrupted` 红；`flavour` 暗金斜体；`desc` 米白斜体（通货为灰斜体）；`hint` 灰斜体；`qhead` 白；`sep` 用切片图 `ui_sep_{normal|unique|currency}.webp`；`u` 段下划线。

### 4.2 字体（`desktop/src/renderer/src/assets/fonts/`）

| 文件 | 大小 | 桌面用途 | 能否随 App 打包 |
|---|---|---|---|
| `Fontin-Regular-Hinted.ttf` / `-Bold-` / `-Italic-` | 49 / 48 / 46 KB | `--font-body` 正文（exljbris 免费许可） | 可直接打包（TTF，`UIAppFonts` 注册） |
| `cinzel-latin.woff2` | 26 KB | `--font-display` 标题（OFL） | **不能直接用**：iOS CoreText 不注册 woff2 → 取 Cinzel 的 TTF 原件（Google Fonts OFL，可变字重）或用 fonttools 转 TTF |
| `fontin-smallcaps-webfont.woff` | 29 KB | `--font-smallcaps` tooltip 名称/词缀行 | **不能直接用**：同上需 TTF；exljbris 提供 Fontin SmallCaps 原件 |
| Noto Serif SC Variable | 不在仓库（npm `@fontsource-variable/noto-serif-sc`，101 个切片，`bootstrap.tsx:9-13`） | CJK 衬线兜底 | 不打包；iOS 用系统 `Songti SC`（衬线）承接 CJK，`--font-mono` 用系统 `SF Mono`/`.monospacedDigit()` |

字体栈映射：`--font-display` → Cinzel（拉丁）+ Songti SC；`--font-body` → Fontin + Songti SC（D27「原生控件」下正文也可直接用系统字体，只在标题/价格/tooltip 用嵌入字体）；`--font-smallcaps` → FontinSmallCaps + Songti SC；`--font-mono` → 系统等宽。

---

## 5. 三语文案 key 清单

### 5.1 复用现有 key（`i18n/locales/cn.ts`；tw/en 均已核对存在，无缺失）

| 用途 | key | 简中值 |
|---|---|---|
| 标签栏 | `view.prices.title` / `view.mods.title` / `view.items.title` / `view.settings.title` | 实时物价 / 词缀 / 物品 / 设置 |
| 相对时间 | `time.justNow` / `time.minutesAgo` / `time.hoursAgo` / `time.daysAgo` | 刚刚 / {n} 分钟前 / {n} 小时前 / {n} 天前 |
| 物价 | `prices.kindCurrency` / `prices.kindUnique` | 通货 / 暗金物品 |
| | `prices.allCategories` / `prices.searchPlaceholder` | 全部 / 搜索名称… |
| | `prices.loadFail` / `prices.loadingList` / `prices.empty` | 加载失败 / 加载行情中… / 该分类暂无行情数据。 |
| | `prices.th.name` / `prices.th.current` / `prices.th.trend7d` / `prices.th.vol24h` | 名称 / 当前价 / 7 天 / 24h 成交 |
| | `prices.footCount` / `prices.source` / `prices.leagueFellBack` | {n} 项 · 价格以崇高石（ex）计，大额折算神圣石（div） / 数据来源 poe2scout / poe2scout 无「{global}」联盟行情，已回退至当前联盟「{league}」。 |
| | `prices.sync.now` / `prices.sync.syncing` / `prices.sync.lastAt` | 立即同步 / 同步中… /  · 上次同步 {time} |
| | `prices.sync.justNow` … `prices.sync.daysAgo`（与 `time.*` 重复，手机统一用 `time.*`） | — |
| 词缀库 | `craftGroup.weapon1h` … `craftGroup.waystone`（14 个） | 单手武器 / 双手武器 / 饰品 / 腰带 / 手套 / 鞋子 / 护甲 / 头盔 / 副手 / 珠宝 / 药剂 / 遗物 / 石板 / 引路石 |
| | `mods.prefix` / `mods.suffix` | 前缀 / 后缀 |
| | `mods.tierCount` / `mods.affixCount` | {n} 阶 / {n} 条词缀 |
| | `mods.ilvl` / `mods.weight` / `mods.ilvlMin` / `mods.ilvlMax` | 物品等级 / 生成权重 / 最低 / 最高 |
| | `mods.searchPlaceholder` / `mods.noMatch` | 搜索词缀（中/繁/英）… / 没有匹配的词缀，试着放宽搜索或等级区间。 |
| | `mods.expandAll` / `mods.collapseAll` / `mods.collapseBases` / `mods.expandBases` | 全部展开 / 全部收起 / 折叠 / 展开 |
| 物品 | `items.searchPlaceholder` / `items.stats` / `items.empty` / `items.all` | 搜索物品（中/繁/英）… / 显示 {shown}/{total} / 无匹配物品。 / 全部 |
| | `items.group.weapon` … `items.group.other`（9 个）+ `items.group.unique` | 武器 / 副手 / 护甲 / 饰品 / 药剂 / 珠宝 / 通货 / 地图 / 其他 / 传奇 |
| | `items.cls.*`（50 个 poe2db 分类 slug，`cn.ts:178-227`） | 爪类 … 遗物 |
| | `items.cls.unique_weapon` / `unique_armour` / `unique_other` / `unique_cultivated` | 传奇武器 / 传奇护甲 / 传奇其他 / 栽培传奇 |
| 设置 | `settings.lang.uiLang` | 界面语言 |
| | `settings.game.defaultLeague` / `app.league` | 默认联盟 / 联盟 |
| | `settings.prices.autoSync` / `settings.prices.autoSyncHint` | 后台自动同步物价 / 后台按当前联盟定时同步…（手机建议改写，见 5.2） |
| | `settings.app.syncHours` / `settings.app.syncHoursHint` | 同步频率（小时） / 自动同步的检查间隔，范围 1–24 小时。 |
| | `settings.sync.lastLabel` / `settings.sync.never` / `settings.sync.syncing` / `settings.sync.failed` / `settings.sync.action` | 上次同步 / 尚未同步 / 同步中… / 同步失败 / 同步 |
| | `settings.system.version` / `settings.system.sourcesTitle` / `sourcesDesc` / `disclaimerTitle` / `disclaimerDesc` | 应用版本 / 数据来源 / 词缀 / 技能 / 通货等游戏数据来自 poe2db；实时物价来自 poe2scout；… / 免责声明 / 本工具与 Grinding Gear Games 无关，为非官方工具。 |

导出脚本按上表前缀白名单抽取（`prices.`、`mods.`、`craftGroup.`、`items.`、`time.`、`view.{prices,mods,items,settings}.title`、`settings.{lang.uiLang,game.defaultLeague,prices.,app.,sync.{lastLabel,never,syncing,failed,action},system.}`、`app.league`），生成 `ios/Sources/Resources/Strings.{cn,tw,en}.json` 或 `.xcstrings`。

### 5.2 需要新增的手机独有文案（建议 key，前缀 `ios.`，三语由脚本同源维护）

| key | 简中 | 用处 |
|---|---|---|
| `ios.offline.cachedAt` | 离线 · 显示 {time} 的缓存 | 物价页断网提示条 |
| `ios.offline.noCache` | 当前离线，且没有缓存的行情。联网后下拉刷新。 | 物价页断网空态 |
| `ios.error.retry` | 重试 | 错误态按钮 |
| `ios.search.noMatch` | 没有匹配的条目。 | 物价搜索无结果（桌面复用 `prices.empty`，手机区分） |
| `ios.prices.pullToSync` | 下拉同步物价 | 下拉刷新提示 |
| `ios.prices.syncProgress` | 同步中 {done}/{total} | 同步进度 |
| `ios.mods.filter` | 筛选 | 词缀库右上按钮 |
| `ios.mods.ilvlRange` | 物品等级 {min}~{max} | 筛选摘要行 |
| `ios.mods.clearFilter` | 清除 | 筛选摘要行 |
| `ios.items.detail` | 详情 | 物品行辅助标签（VoiceOver） |
| `ios.settings.section.display` / `.league` / `.prices` / `.data` / `.about` | 显示 / 联盟 / 物价同步 / 数据版本 / 关于 | Form 分节标题 |
| `ios.settings.leagueHint` | 更换联盟后会重新同步物价。 | 联盟脚注 |
| `ios.settings.leagueCurrent` | 当前赛季 | Picker 选项标记 |
| `ios.settings.leagueListStale` | 联盟列表未能更新，显示的是内置数据。 | 断网兜底脚注 |
| `ios.settings.autoSyncHint` | 打开 App 时若距上次同步超过设定小时数，自动同步一次；关闭后仅手动同步。 | 替代桌面「后台定时」语义 |
| `ios.settings.data.modifier` / `.craft` / `.schema` | 词缀数据 / 做装数据 / 数据库结构 | 数据版本行 |
| `ios.settings.data.builtAt` | {date} 构建 | 数据版本行副文 |
| `ios.db.unavailable` | 数据库不可用，请重新安装应用。 | 开库失败 |
| 语言选项 | 简体中文 / 繁體中文 / English | 桌面硬编码（`SettingsView.tsx:226-228`），手机同样硬编码，不进 i18n |

---

## 6. 风险与待定点（每条附推荐）

| # | 问题 | 依据 | 推荐 |
|---|---|---|---|
| R1 | **game.db `league` 表已过期**：库内当前赛季是 `Runes of Aldur`（2026-07 构建），poe2scout 实测当前是 `Forbidden Rites`。桌面靠联盟域同步更新，手机随包不同步；若照桌面用 game.db 做联盟下拉，首次进入物价页必触发回退提示，且设置页联盟列表是死数据 | S2 实测 vs H1 实测；`store.ts:35-37` 默认联盟取自 game.db | 手机端联盟选项**以 poe2scout `/Leagues` 为准**（带缓存），`AppSettings.defaultLeague` 为空时默认 `IsCurrent` 联盟；game.db `league` 表只作断网兜底并显示 `ios.settings.leagueListStale`。这与桌面「接口形状对齐」不冲突（`prices.meta()` 已返回 leagues） |
| R2 | 词缀库 前缀/后缀 在手机上的布局 | 桌面两列并排（`ModsCraftBrowser.tsx:330-349`），手机宽度放不下 | 推荐分段切换单列（少滚动、能保留两色列头语义）；备选两个 Section 连续滚动。请拍板 |
| R3 | 物品页 网格 vs 单列 | 桌面 200px 自适应网格；英文名长（如 `Expert Steelpoint Spear`） | 推荐单列 List + Section 头；备选两列网格只显图标 + 两行名。请拍板 |
| R4 | 暗金 `CurrentQuantity` 接口实际有值（实测 3486），桌面 `mapUnique` 写死 `quantity: null` 显示 `—` | `client.ts:77`；H4 实测 | 首版按 TS 原样移植保证比对一致；单独记一条桌面待改项，两端同时改 |
| R5 | 首次全量同步耗时：17 + 3 = 20 个请求串行 + 300ms 间隔，实测单请求 55KB 左右，估 8–15s | `sync.ts:26,91-101` | 首版保持串行（限流友好、与桌面一致）；进度条显示 `{done}/{total}`；物价页不等全量，先按当前分类 `list()` 拉一类即显示 |
| R6 | 字体：`cinzel-latin.woff2`、`fontin-smallcaps-webfont.woff` iOS 不能直接注册；Noto Serif SC 不在仓库 | `tokens.css:5-60`；CoreText 只收 TTF/OTF | 取 Cinzel/Fontin SmallCaps 的 TTF 原件进 `ios/Sources/Resources/Fonts`（许可 OFL / exljbris 免费）；CJK 用系统 Songti SC，不打包 Noto。是否要 Cinzel 标题字请拍板（D27 说「配色与标题字体沿用桌面」，按沿用处理） |
| R7 | tooltip 头框三段切片（左/中/右）与分隔线 webp | `PoeTooltipSurface.tsx:61-75`、`shared/assets/ui/*.webp` | SwiftUI 用 `Image(...).resizable(capInsets:, resizingMode: .tile)` 或三张图 HStack；webp iOS 14+ 原生支持。`manifest.json` 逻辑名 → 文件名照搬 |
| R8 | `compareNumericName` 用 `localeCompare(undefined, {numeric:true})`，Node 默认 ICU locale 与 Swift `compare(options:.numeric)` 在标点/大小写上可能有差 | `itemsort.ts:55-57` | 比对样例 I4 覆盖全部相邻对；不一致以 TS 为准，Swift 用 `String.compare(_:options:[.numeric], range:nil, locale: Locale(identifier:"en_US"))` 逼近 |
| R9 | 词缀库 `HIDDEN_CLASS_CODES` 和 `COARSE_CODES` 两份硬编码分别在渲染层和读取器，手机要再抄一份；桌面改清单时手机不知道 | `craft.ts:59-62`、`load.ts:144` | 比对样例 M1 直接比 50 个 code 清单；桌面改清单 → 重导出 → Swift 测试红 |
| R10 | `familyTitle` 回退依赖 `modifier_stat`（4959 行）+ `modifier_family`（仅 18 行有中文），实测不可达 | `craft.ts:137-144`；`text_en` 无空值 | 不移植；比对脚本断言所有块的 `modTemplate` 非空，若未来数据出现空文本再补 |
| R11 | 通货 `market_name_cn` 全部非空、`item_term` 覆盖 155 个 market 名 | S9 实测 | `currencyName` 的「命中但 cn 为空返回英文」分支当前不触发，仍按 TS 写，样例覆盖 |
| R12 | 物价缓存文件位置与格式 | `sync.ts:30`：桌面 `userData/prices-cache.json`，version 1 | iOS 放 `Application Support/prices-cache.json`，结构与 `PricesCache` 完全同形（version 1），便于两端互检 |
| R13 | UA 含个人邮箱 `qq723201931@gmail.com` | `client.ts:20`；规划要求 UA 与桌面一致 | 保持一致；若担心暴露可两端同时改成项目邮箱 |
| R14 | 远程图标 `web.poecdn.com` 断网无图 | `icon.ts:6-11` 桌面落盘缓存 | `URLCache(memory 20MB, disk 100MB)` + 请求 `.returnCacheDataElseLoad`；占位为 `--surface-2` 方块 |
| R15 | 基础物品 tooltip 有 3 条 `lines: []`（「戒指」等） | S5 实测 | sheet 只显头框，不算异常；不写错误态 |
| R16 | 「后台自动同步」在 iOS 无常驻定时器 | `sync.ts:118-132` 30 分钟 tick | 改为前台激活时判断（`scenePhase == .active`），文案换 `ios.settings.autoSyncHint`；BGAppRefreshTask 留 M3+ |
| R17 | 物品页搜索桌面用 `toLowerCase().includes`（不归一化全角/空格），词缀库和物价用 `normalizeForMatch` | `ItemsView.tsx:205-218` vs `price-name.ts:81-86` | 首版按各页现行口径移植（保证比对一致）；统一归一化列为桌面后续改进 |
| R18 | 数据版本页显示 `schema_note` 为一大段内部说明 | S1 实测 | 不显示 `schema_note`，只显示版本/构建时间/`user_version` |
| R19 | 安装包体积：game.db 18.5MB + item-icons 12MB + unique-icons 6.6MB + ui 0.12MB + 字体 ~0.2MB ≈ 37MB（M2 不含技能图标 3.4MB、hover-art 5.2MB） | `du` 实测 | 可接受；M3 加技能页时再加 8.6MB |
| R20 | poe2scout 分页：`PerPage=250` 只取第 1 页，实测各类 ≤ 42 条、`Pages=1` | `client.ts:151`；H3/H4 实测 | 按 TS 只取第 1 页；Swift 记录 `Pages>1` 时打 log，不静默丢数据 |

---

## 附：本次调研留存

- poe2scout 实测样例（会话 scratchpad，不入库）：`poe2scout/leagues.json`（17.9KB）、`categories.json`、`currency-currency.json`（38 条）、`currency-uncutgems.json`（42 条）、`unique-weapon.json`（2 条）。M2 导出比对样例时建议把这几份原始返回也存进 `shared/fixtures/poe2scout/` 作 P1–P5、P14 的输入。
- game.db 实测均以 `sqlite3 -readonly shared/data/game.db` 执行，结果行数已写在第 2.3 节各 SQL 注释中。
