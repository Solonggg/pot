# 决策：iOS 首版可用（M2）

## 硬约束

- 规划已拍板且本期直接沿用：SwiftUI 原生（规划 D1）、首版四屏自用（D2）、`game.db` 随包（D3）、两端共用接口形状和数据（D15）、
  最低 iOS 26（D17）、文案与颜色从桌面导出（D19）、`ios/` + XcodeGen 不提交 `.xcodeproj`（D25）、系统 SQLite 只读（D28）、
  免费签名装真机（D29）、自绘控件与高信息密度（D30）（来源：`.vibeflow/specs/completed/2026-09-22-iOS手机App规划/decisions.md`，定稿 `doc/product/ios-app.md`）。
- 界面以评审通过的原型为准：前缀在上后缀在下连续滚动、物品单列、物品行无衬底、详情贴底卡黑 62% 遮罩不模糊、说明不斜体、
  评审通过后原型不再迭代（来源：M1 D5、D6、D13、D14、D16、D17）。
- 原型的数据逻辑是简化版，只保证页面效果；两端行为不一致时以桌面 TS 现行实现为准（来源：M1 requirements 边界；规划 D13）。
- 随包 `game.db` 用 `sqlite3_open_v2("file:…?immutable=1", SQLITE_OPEN_READONLY | SQLITE_OPEN_URI)` 打开可用（来源：M0 `evidence/M0-spike.png`、`M0-console.log`）。
- iOS 26 的 CoreText 能直接注册桌面的 woff、woff2 字体文件（来源：M1 `evidence/run.log` 五个字体 registered=true）。
- poe2scout 联盟列表以接口为准；`game.db` 的 `league` 表已过期（来源：M1 D2；2026-09-22 实测库内 Runes of Aldur，接口当前 Forbidden Rites）。
- 暗金 24h 成交量按桌面 `mapUnique` 显示「—」（来源：M1 D3）。
- 请求头 `User-Agent: Pot/0.1 (contact: qq723201931@gmail.com)`，超时 15s，只取第 1 页 `PerPage=250`（来源：`desktop/src/main/prices/client.ts`）。
- 签名与设备：免费个人团队 V9J2RQGUPY，7 天失效；真机 iPhone 15 Pro Max（UDID 00008130-001C2D823620001C）已配对可无线安装；
  模拟器 iPhone 18 Pro 已就绪；XcodeGen 2.43.0 已装（来源：2026-09-22 `xcrun simctl list`、`xcodegen --version`）。
- 桌面代码另有会话并行修改：本期对 `desktop/` 只新增文件（`test/ios-fixtures/`、`pipeline/export-ios-strings.mjs`）和 `package.json` 一行 script，不改现有源码（来源：任务要求）。
- `desktop/tools/*` 被根 `.gitignore` 忽略，脚本不能放那里（来源：根 `.gitignore`）。
- `.vibeflow/config.json` 当前只登记桌面测试命令（来源：文件现状）。

## 编号决策

来源标注只有两种取值：默认决定 / 用户拍板。
下面四类必须是用户拍板，不许沉默通过：数据模型、表结构、对外接口、技术选型。

### D1 2026-09-22 `ios/` 目录按 design 第 2 节：Sources/{Data,Logic,UI,Screens} + Resources + Tests + scripts（默认决定）
- 理由：与规划第 7 节「project.yml、Sources、Tests」一致，再按职责分四个子目录，方便任务按目录切分并行。可逆。
- 下一步：T1。

### D2 2026-09-22 界面层从 `scratchpad/ios-prototype/Sources/` 整理搬入，只替换数据逻辑；原型目录保留不再改（默认决定）
- 理由：M1 D17 已定「原型代码留在 scratchpad 供对照」；视觉已评审通过，搬入零返工。
- 下一步：T1 搬骨架与控件，T10–T13 搬四屏。

### D3 2026-09-22 数据层拆成 `GameDataApi` / `PricesApi` / `SettingsApi` 三个协议，方法名与返回结构对齐 `ipc.ts` 的 `PotApi`；桌面整份 `gameData()` 改为按页面懒查（默认决定，落实规划 D15 用户拍板）
- 理由：规划 D15 定了「接口形状对齐」；手机不需要做装权重、互斥等整库数据，按页面查更省启动时间。对照表见 design 4.1。
- 下一步：T7、T8。

### D4 2026-09-22 比对样例由桌面 vitest 在 `POT_EXPORT_IOS_FIXTURES=1` 时导出到 `shared/fixtures/ios/`，平时跳过；样例入库；Swift 测试逐条比对，不一致以 TS 为准（默认决定，落实规划 D13）
- 理由：直接 import TS 原实现，不用另解决别名和 sql.js 加载；与桌面已有 `describe.runIf(POT_REAL_NET)` 写法一致。
- 下一步：T2 导出，T4–T8 比对。

### D5 2026-09-22 文案导出脚本放 `desktop/pipeline/export-ios-strings.mjs`；手机独有 `ios.*` 文案维护在 `ios/Resources/strings.extra.json`，脚本合并生成 `ios/Resources/strings.json`（默认决定，落实规划 D19）
- 理由：`desktop/tools/*` 被忽略；把 `ios.*` 写进桌面三个 locale 文件会与并行会话冲突且给桌面带无用 key。可逆：以后想合并进桌面只需搬 key。
- 下一步：T3。

### D6 2026-09-22 字体直接引用 `desktop/src/renderer/src/assets/fonts` 目录（含 woff、woff2），运行时 CoreText 注册，不另找 TTF（默认决定）
- 理由：M1 实测五个文件全部注册成功，调研稿 R6 的顾虑解除。
- 下一步：T1 的 project.yml。

### D7 2026-09-22 随包库固定用仓库 `shared/data/game.db`，不取桌面运行时同步后的 userData 副本（默认决定）
- 理由：规划 D3 定了随包；「打包前选用哪个库」是 M4 打包时的事，M2 只有开发构建。
- 下一步：无。

### D8 2026-09-22 自动同步改为「启动和回到前台时判断一次」：`scenePhase == .active` 且 `autoSyncPrices` 且 `shouldSync(syncedAt, now, hours×3600)` → 后台同步；不申请 BGAppRefreshTask（默认决定）
- 理由：iOS 没有常驻 30 分钟定时器；真后台刷新要额外权限和调试成本，首版不值得。文案换 `ios.settings.autoSyncHint` 说明。
- 下一步：T9。

### D9 2026-09-22 全量同步照桌面：串行、类间 300ms、单类失败跳过、单飞；iOS 追加进度回调 `(done, total)`（默认决定）
- 理由：限流友好、两端一致；进度用于设置页和下拉刷新，桌面没有但不影响接口形状。
- 下一步：T8。

### D10 2026-09-22 离线判定不用 `NWPathMonitor`，请求失败即视为离线：有缓存显示缓存 + 提示条，无缓存显示离线空态（默认决定）
- 理由：少一套状态；WiFi 连着但没网时路径监听会误判。
- 下一步：T10、T13。

### D11 2026-09-22 模拟器离线核验用启动参数 `-pot.offline YES`（只在 DEBUG 编译，让所有请求立即失败）；真机用真实飞行模式（默认决定）
- 理由：模拟器没有飞行模式；关 Mac 网络会切断编码 agent 自己，且截图脚本没法自动化。
- 下一步：T8 实现，T16 截图，T17 真机。

### D12 2026-09-22 只取 poe2scout 第 1 页，`Pages > 1` 时打 log 不静默（默认决定）
- 理由：与桌面一致（调研 R20）；实测各类最多 42 条、`Pages=1`。
- 下一步：T8。

### D13 2026-09-22 远程图标用 `URLCache.shared`（内存 20MB / 磁盘 100MB），断网未命中显示占位方块（默认决定）
- 理由：与桌面 `pot-icon://` 落盘缓存等价，零代码依赖。
- 下一步：T8。

### D14 2026-09-22 设置持久化用 UserDefaults 四键 `defaultLeague` / `displayLang` / `autoSyncPrices` / `priceSyncHours`，默认 `""` / `cn` / `true` / `3`；`defaultLeague` 为空时取 poe2scout `IsCurrent` 联盟并回写（默认决定）
- 理由：键名与桌面 `AppSettings` 相同，其余桌面字段（游戏目录、翻译器、特效……）手机用不上；默认联盟不再取过期的 `game.db` league 表（M1 D2）。
- 下一步：T7、T9。

### D15 2026-09-22 词缀页保留原型已有的筛选按钮并实现物品等级区间弹层；桌面的「全部展开 / 收起」不做（默认决定）
- 理由：评审通过的原型右上只有筛选按钮；等级区间是桌面已有能力，不做会让手机比桌面少一项查询条件。
- 下一步：T11。

### D16 2026-09-22 各页搜索口径按桌面现状移植：物价、词缀用 `normalizeForMatch`，物品用小写包含（默认决定）
- 理由：保证比对样例一致（调研 R17）；统一归一化是桌面的后续改进，两端一起改。
- 下一步：T4、T5、T6。

### D17 2026-09-22 启动参数 `-pot.tab` / `-pot.detail` / `-pot.modsBase` / `-pot.itemsGroup` / `-pot.lang` / `-pot.league` / `-pot.offline` 只在 DEBUG 编译，供截图脚本直达状态（默认决定）
- 理由：原型 `-proto.*` 已验证这种截图方式好用；正式包不带。
- 下一步：T9、T16。

### D18 2026-09-22 Swift 6 语言模式；`GameDB` 与三个 Api 标 `@MainActor`，网络在 `Task` 里 `await` 后回主线程改状态（默认决定）
- 理由：沿用原型的 `SWIFT_VERSION: "6.0"` 与 `@MainActor @Observable` 写法，已编译通过；SQLite 指针不跨线程。
- 下一步：T7、T8。

### D19 2026-09-22 App 图标从 `shared/assets/brand/pot-app-icon.png` 生成 1024 单尺寸 `AppIcon`，放 `ios/Sources/Assets.xcassets`（默认决定）
- 理由：装到手机没有图标不像正式版；iOS 26 只需一张 1024。
- 下一步：T1。

### D20 2026-09-22 iOS 测试命令登记为 `.vibeflow/config.json` 的 `test.ios`（`cd ios && scripts/test.sh`）和 `test.ios-shot`（默认决定）
- 理由：规划影响面已要求 M2 登记；用脚本包一层让 verify 命令短。
- 下一步：T14。

### D21 2026-09-22 任务按四批切、批内并行、每个任务有明确文件范围；并行任务建议各用 git worktree（默认决定）
- 理由：多个编码 agent 同时改 `ios/` 时最常见的问题是踩同一个文件；范围写死比事后合并省。
- 下一步：tasks.md。

### D22 2026-09-22 桌面待办（不在本期做）：暗金 `CurrentQuantity` 接口有值但 `mapUnique` 写死 null；物品页搜索不归一化；两端同改（默认决定）
- 理由：M1 D3、调研 R4、R17 已记；本期先保证两端一致。
- 下一步：M2 完成后由桌面另开小修，改后重导出样例。

## 暂缓

- 做装是否用 Swift 重写：M2 完成后用户拍板（规划 D11）。
- `game.db` 下载更新、TestFlight：M4。
- 技能、异界策略、补丁公告：M3。
- 真后台刷新（BGAppRefreshTask）：等首版用后再看有没有必要。

### D23 2026-09-22 iOS 单元测试用 Swift Testing（用户拍板）
- 理由：逐条比对样例用参数化用例，失败自动带用例名。
- 下一步：T1 建测试 target 时按此建。

### D24 2026-09-22 物价缓存存沙盒 `Application Support/prices-cache.json`，结构与桌面 `PricesCache` 同形，version 1（用户拍板）
- 理由：数据量约 1MB，两端同形可直接互相核对。
- 下一步：T8 实现。

### D25 2026-09-22 正式包 bundle id `com.wangjie.pot`，显示名 `Pot`（用户拍板）
- 理由：与原型 `com.wangjie.pot.proto` 分开，可同时装机对照；M4 进 TestFlight 直接沿用。
- 下一步：T1 写进 project.yml。

### D26 2026-09-22 T1 实施中的出入（默认决定）
- `Resources` 目录不用文件夹引用，目录内文件逐个打进包根（包顶层名为 `Resources` 的目录会让 codesign 失败），`strings.extra.json` 不进包；design 第 2、3 节以此为准。
- 数据结构统一 `Codable, Hashable`（`==` 只能在声明文件里合成，第 2 批任务不能改 `Models.swift`）。
- `pick` 照 TS 逐行翻译：当前语言非空优先，否则 `en ?? tw ?? cn ?? ""`。
- `TooltipCard`、`HeaderStyle` 移到 `UI/TooltipView.swift`，字段 `lines: [Line]`；渲染与原型一致。
- `Normalize` 显式列出 JS 空白字符并用 `en_US_POSIX` 小写，与 JS 行为一致（最终以 T4 样例比对为准）。
- App 图标源图 936×936 带透明，放大到 1024 并用 `#0a0806` 铺底。
- 理由：代理实施时发现的平台限制与对齐 TS 行为的细节。
- 下一步：交接事项已写进 T9–T13 的 next。

### D27 2026-09-22 比对样例按 300KB 单文件上限取样，不全量（默认决定）
- 8 组样例：normalize、strings、prices-logic、prices-api、price-name、craft、items、gamedb（物价缓存无样例，tasks 原写 9 个）。
- craft 只导两段完整流程（Ring 前缀 + 等级区间、Body Armour 前缀 + 7 个属性变体 + 搜索词），其余基底只在导出时断言模板非空；price-name 只保留被测名称相关的查询表子集并断言与全量结果一致；items、gamedb 取代表条目与汇总统计。
- 桌面没导出的函数从源码原文截出执行，组件内联逻辑在导出用例里照抄并标注；不改桌面源码。
- 理由：单文件过大不利于入库与审阅；取样规则写在各导出用例里，可重生。
- 下一步：第 2 批按此比对。

### D28 2026-09-22 T8 实施中与桌面的差异（默认决定）
- 同步进度改为可观察属性 `progress`（完成数/总数）+ `isSyncing`，不用回调（单飞时后来者的回调永远不会被调用）；`syncAll` 返回 Task。
- 自动同步只做启动/回前台时的一次判断（D8），不建定时器；10 分钟内存缓存照搬桌面。
- 行情请求不走 HTTP 缓存，`URLCache` 只给远程图标用；15 秒超时为请求级。
- 缓存文件暗金 `quantity` 为空时不写该键（桌面写 null），iOS 读桌面文件已测通；桌面读 iOS 文件未核对，两端不共享文件，功能上不影响。
- 接口字段缺失时该分类解析失败，同步中按单类失败跳过。
- 理由：Swift 并发模型与平台差异；行为结果与桌面一致。
- 下一步：T9 接线。

### D29 2026-09-22 物品名称比较：先按 `compare(options: .numeric, locale: en_US)`，仅当两个名字只差全角/半角时改用区分全半角的比较（默认决定）
- 理由：design 指定的写法把全角、半角视为相等，与桌面 JS `localeCompare` 不同，样例 `ｂ | b` 不过；改用 `.forcedOrdering` 全量比较又会在 `2`/`02`、`é` 两种编码、阿拉伯数字上与 JS 不同。折中写法样例 463 对全部一致。
- 已知仍不一致（样例未覆盖、真实数据里没有）：名称含零宽空格；只差全角数字（`Tier ２` 对 `Tier 2`）。
- 下一步：无。

### D30 2026-09-22 AppStore 对外接口（T9 定，第 3 批四屏按此调用）（默认决定）
| 名称 | 类型 | 用途 |
|---|---|---|
| `gameData` | `GameDataApi?` 只读 | game.db 查询 S1–S9；nil 表示开库失败；调用写 `(try? store.gameData?.xxx()) ?? []` |
| `settingsApi` | `SettingsApi` | 设置四键，`get()` 改字段后 `save()` |
| `pricesApi` | `PricesApi` | 直接请求 poe2scout，联盟弹层用 `meta(preferLeague:)` |
| `pricesSync` | `PricesSync` 可观察 | `meta()`、`list(...)`、`syncAll(_:)`、`syncStatus()`；进度看 `progress`、`isSyncing` |
| `lang` / `league` | 外部只读 | 当前语言 / 联盟（首次启动断网时联盟可能为空串） |
| `setLang(_:)` / `setLeague(_:)` | 方法 | 改并保存；`setLeague` 同时调 `pricesSync.leagueChanged` |
| `sheet` | `SheetItem?` 可写 | 当前弹层，置 nil 关闭 |
| `present(floating:_:)` | 方法 | true 贴底悬浮卡，false 底部弹层 |
| `t(_:_:)` | 方法 | 取文案并替换占位 |
| `dbUnavailable` | `Bool` | 随包库打不开时 PotApp 全屏提示 |
- 补充：`-pot.lang`、`-pot.league` 只改本次显示不写回设置；启动与回前台同一入口，联盟为空先取接口当前赛季写回，再判断自动同步；`syncStatus()` 读文件不自动刷新，显示「上次同步」的视图同时读 `isSyncing`。
- 理由：第 3 批四屏并行开发需要稳定接口。
- 下一步：T10–T13 按此接线。

### D31 2026-09-22 联盟选择只放在设置页，其他页面直接引用设置页选定的联盟（用户拍板）
- 理由：用户原话「联盟选择放在设置页里，其他页面直接引用设置页的联盟选择」。
- 落实：物价页不出现任何联盟选择入口，行情按 `store.league` 取；回退提示条只做说明；设置页选中后 `setLeague`，物价页随之刷新。与 design 原方案一致。
- 下一步：T10、T13 按此实现。

### D32 2026-09-22 T10、T13 实施出入（默认决定）
- 离线判定：行情读取缓存优先，新缓存时不联网，离线提示条出不来；改为进物价页先用缓存出列表，再联网取一次联盟与分类，网络失败即判离线，回前台再判一次。
- 离线时点同步不另弹提示（原型没有提示控件），保持离线提示条；非网络失败显示失败态加重试。
- 同步中：物价页右上图标原地转圈；设置页按钮显示「同步中 x/20」；手动同步失败时「上次同步」行橙色显示「同步失败」。
- 血脉辅助宝石详情按桌面用宝石头框；暗金基底译名按桌面规则；涨跌 0 不带「+」。
- 未加 `ios.settings.autoSyncHint` 说明行（原型没有）。
- 待真机留意：切「全部」时读 17 次缓存文件，模拟器无卡顿。
- 下一步：T16 截图时一并核对。

### D33 2026-09-22 T11、T12 实施出入（默认决定）
- 词缀计数（基底行、段头、页脚）只按属性变体过滤，不随等级区间与搜索变，与桌面一致；无结果时前缀、后缀各自在段内显示 `mods.noMatch`。
- 等级区间弹层与筛选摘要行（「物品等级 60~80 · 清除」）是原型没有的新界面，用现有颜色与组件拼成；切换基底清空区间，与桌面一致。
- 物品页右上保留原型写法「显示数 / 总数」；物品数据启动后延迟 0.5 秒读取（模拟器约 0.33 秒），读完前列表区空白。
- 物品搜索每次按键调用 `searchBaseGroups` 重新排序（模拟器单字母约 50ms），真机明显卡顿再改为在已排好的桶里过滤。
- 保留原型细节：搜索时词缀块自动展开；权重千位分隔。
- 下一步：T16 截图、T17 真机时留意搜索与首屏耗时。

### D34 2026-09-22 界面细节与动画：切换、按压、数据与状态、弹层与展开四类都做，不加震动反馈（用户拍板）
- 内容：一级标签指示条滑动、chip 选中渐变、标签页与列表切换淡入；行按压底色渐显渐隐、再点当前底部标签回到顶部；物价页下拉刷新、价格数字滚动过渡、骨架占位淡光扫过、离线提示条滑入滑出、同步图标平滑旋转；详情卡升起与遮罩渐暗、词缀块展开收起平滑与箭头旋转、基底面板展开收起平滑、搜索清除按钮淡入淡出。
- 约束：时长 0.15–0.25 秒、easeOut、不做弹跳；系统开启「减弱动态效果」时关闭位移类动画；不改任何尺寸、颜色、布局。
- 理由：用户原话「ui和ux增加一些细节，适当增加动画」，勾选四类并注明「不加震动反馈」。
- 下一步：T18 实现。

### D35 2026-09-22 弹层改为常驻容器驱动升起与降下（默认决定）
- 现象：用系统插入过渡或在出现时启动动画，卡片都会直接出现在终点（起点和终点落在同一帧），录屏逐帧确认。
- 做法：`SheetHost` 常驻在最上层，`store.sheetShown` 驱动遮罩透明度与内容位移；`present` 先在屏幕下方画出内容，下一轮再升起；`dismissSheet` 降下后再清空。
- 下一步：无。

### D36 2026-09-22 配色整体提亮一档（方案 B：底色与文字一起提亮）（用户拍板）
- 理由：用户真机反馈「整体配色好像太暗了，导致阅读起来费劲」；给出现在 / A 只提亮文字 / B 整体提亮三组对比截图（`evidence/T18-palette-compare.png`），用户选 B。
- 取值：bgDeep #15110b、bg #1c1711、surface #241e16、surface-2 #2b241a、surface-hover #342c20、border-soft #362e21、border #483d2a、gold-line #5e4d2d、gold-dim #947038、fg #f7eed6、fg-2 #d6caa4、muted #aaa396、faint #908a7e、gold #c6ad78、gold-bright #ffe6a0、success #7fbd87、danger-text #e07269、magic #9c9cff、列表传奇名 #c97a3c；tooltip 卡内的游戏配色不变。
- 影响：iOS 与桌面 tokens 不再同值（规划 D19「颜色从桌面导出」在 iOS 端按本条调整）。
- 下一步：用户真机确认。

### D37 2026-09-22 弹出动画掉帧的修法：开启高刷、阴影只画在底板、包内图片缓存（默认决定）
- 理由：用户真机反馈「物品详情从底部弹出时候的动画帧数太低了，没有适配高刷吗」。三处原因：Info.plist 没有 `CADisableMinimumFrameDurationOnPhone`，iPhone 上被限在 60 帧；tooltip 卡的阴影挂在整卡上，每行文字、每张图各算一份阴影；头框切片与物品图标每次绘制都从磁盘读取并在主线程解码。
- 做法：project.yml 增加 `Sources/Info.plist`（只放这一个键，其余仍由构建设置生成）；阴影改画在卡片底板上；新增 `BundleImages` 缓存解码后的包内图片。
- 用户补充：「如果卡牌生成不好做，允许放弃原来的参考游戏内样式的设计」——本轮先保留游戏样式，真机仍卡再简化。
- 下一步：用户真机确认。

### D38 2026-09-22 物价详情弹出卡顿的实测结论与修法：大表后台预读、两页加载移到后台、真机装发布版（默认决定）
- 理由：用户真机反馈物价页详情弹出「还是有点儿卡顿」。用 Instruments 在真机录制（调试版，循环弹出详情）：卡顿主要是首次弹出时主线程被占 233ms，时间分析显示主线程在做 `ItemsScreen.load()` 的物品详情 JSON 解析（约 240ms，物品页常驻、启动后 0.5 秒就在界面线程读取）以及物价页读译名、通货、暗金详情表；每次弹出卡片本身的布局约 20–30ms。
- 做法：`GameDB`、`GameDataApi` 改为可在后台线程调用（查询与缓存加锁，派生查询用可重入锁）；App 启动后在后台预读 currencyAlias、tradeItemRows、currencyDetails、uniqueDetails、itemDetails；物价页译名表与物品页读取、过滤、分桶排序都放到后台任务，完成后回主线程赋值；真机安装改用 Release 配置（调试版无编译优化，JSON 解析与 SwiftUI 布局慢数倍）。
- 附带：调试版录制显示动画期间屏幕按 60 帧刷新，可能是手机开了低电量模式（系统会把 ProMotion 限到 60 帧）。
- 下一步：用户真机确认。

## 必须问桶留档

三项都属于难以逆转或影响后续所有测试代码的选择，用户已按推荐答案拍板，见 D23–D25。

### 第一轮（2026-09-22，草案对齐）

**问 1：Swift 单元测试用哪个框架**
- 推荐：Swift Testing（`import Testing`，`@Test` / `#expect` / 参数化用例）。
- 理由：新工程没有历史包袱；逐条比对样例天然适合参数化用例，失败时自动带上是哪一条；Xcode 27 + iOS 26 完整支持，`xcodebuild test` 一样跑。
- 备选：XCTest——老牌稳定、资料多，但比对样例要自己循环加 `XCTAssertEqual` 并手拼失败信息。
- 用户回复：按推荐。→ D23

**问 2：物价缓存存成什么**
- 推荐：沙盒 `Application Support/prices-cache.json` 一个 JSON 文件，结构与桌面 `PricesCache`（`shared/prices.ts`）完全同形，`version = 1`。
- 理由：数据量小（20 个分类、每类不到 250 条，约 1MB）；与桌面同形可以直接拿桌面的缓存文件互相核对；改结构时两端同升版本号。
- 备选：沙盒里另开一个 SQLite 库存行情——查询灵活、可按条更新，但要多写一套表结构和读写代码，两端缓存不再同形。
- 用户回复：按推荐。→ D24

**问 3：正式包的 bundle id 与显示名**
- 推荐：`com.wangjie.pot`，显示名 `Pot`。
- 理由：原型是 `com.wangjie.pot.proto`，正式去掉后缀；bundle id 一旦装机、进 TestFlight 就不能改，现在定下省得 M4 再迁；显示名与桌面一致。
- 备选：保留 `com.wangjie.pot.proto`——省一次重新信任签名，但以后正式版还得换。
- 用户回复：按推荐。→ D25
