# Pot iOS App

> 状态：现行。作者：wangjie。技术栈：SwiftUI、系统自带 SQLite、XcodeGen。
>
> 本文是 iOS 端的产品说明。规划过程、问答原文和技术验证证据见文末链接的 spec，本文只写结论。

## 定位

- 桌面端保留并继续迭代，iOS 是新增的第二套前端，不替代桌面。
- 手机端是「口袋资料库 + 物价看板」：离开电脑时查词缀、物品、技能，看物价、异界策略和补丁公告；在电脑前可以当第二块屏。
- **不做任何需要碰游戏文件或游戏窗口的功能。**
- 两端共用的是数据和接口形状，不共用运行代码：同一个 `shared/data/game.db`、同样的外部数据源，
  iOS 数据层的方法名与返回结构对齐 `desktop/src/shared/ipc.ts` 的 `PotApi`；业务逻辑按页面需要移植到 Swift。

## 首版范围

以桌面 `desktop/src/renderer/src/App.tsx` 的 `NAV_GROUPS` 为准逐个判定：

| 桌面视图 | 手机端 | 里程碑 | 理由 |
|---|---|---|---|
| 实时物价 | 做 | M2 | 离开电脑时最常用；poe2scout 接口公开、只读 |
| 词缀库 | 做 | M2 | 纯本地查询，断网可用 |
| 物品 | 做 | M2 | 纯本地查询，断网可用 |
| 设置 | 做，精简版 | M2 | 只留显示语言、联盟、物价同步、数据版本 |
| 技能 | 做 | M3 | 纯本地查询，使用频率低于前两者 |
| 异界策略 | 做 | M3 | 看攻略适合手机；自定义策略只存本机 |
| 官方补丁 | 做，去掉翻译 | M3 | 手机上没有本机命令行翻译工具；只显示标题、时间、摘要和原帖链接 |
| 模拟做装 | 做，只做模拟器 | 2026-09-23 | 逐步用通货与预兆、撤销、批量模拟；执行内核用 Swift 写。自动方案求解仍暂缓，见「做装为什么暂缓」 |
| 正则工具 | 不做 | — | 结果要粘进电脑上的游戏，在手机上生成没有意义 |
| 汉化补丁、语言工坊、特效屏蔽 | 不做 | — | 都要读写电脑上的游戏目录，手机碰不到 |
| 正则速取浮层 | 不做 | — | 需要游戏内浮层和全局快捷键，iOS 没有这种能力 |

## 技术路线

SwiftUI 原生，最低支持 iOS 26；`game.db` 随安装包只读打开；物价直连 poe2scout。

| 层 | 做法 |
|---|---|
| 工程 | `ios/` 目录，工程文件由 XcodeGen 按 `project.yml` 生成，不提交 `.xcodeproj` |
| 读库 | 系统自带 SQLite（`import SQLite3`）加一层很薄的只读封装，不引入第三方库；按页面写 SQL，不整库读进内存 |
| 网络 | poe2scout、官方论坛、图标 CDN 走 `URLSession`，User-Agent 与桌面一致；不建任何自建后端 |
| 数据更新 | 游戏数据靠重新打包安装；桌面的 poe2db 同步不搬到手机；M4 再评估从固定地址下载新库 |
| 业务逻辑 | 桌面 `desktop/src/shared` 不能直接用，按里程碑只移植当期页面用到的部分；每段移植配基准测试：Node 调 TS 原实现导出「输入 → 输出」JSON，Swift 单测逐条比对，不一致以 TS 为准 |
| 三语文案与颜色 | 留在桌面（`desktop/src/renderer/src/i18n/locales/`、`styles/tokens.css`），用 Node 脚本导出给 iOS；手机独有文案另加 |
| 用户数据 | 设置、物价缓存、自定义异界策略存本机（`UserDefaults` / App 沙盒文件） |

## 目录

```text
pot/
├── shared/        两端共用：data/（game.db、patches.json）、assets/（图标与 UI 素材）、fixtures/（M2 起，基准测试样例）
├── desktop/       桌面工程，含数据管线
├── ios/           iOS 工程（M2 建立）：project.yml、Sources、Tests；构建时直接引用 shared/
├── scratchpad/    ios-spike/（M0 技术验证）、ios-prototype/（M1 原型，评审通过后不再迭代，仅供对照）
└── doc/           两端共用的文档中心，iOS 文档归入现有分类
```

## 视觉与交互原则

以下是 M1 原型评审拍板的结论，M2 正式工程按此实现：

- 为手机重新设计，不照搬桌面布局；配色沿用 PoE2 暗色，颜色值取自桌面 `styles/tokens.css`。
- 不直接用系统原生控件：导航栏、标签栏、搜索框、分段、列表行、弹层都自绘；保持高信息密度，交互与密度参考微信、微博。
- 字体沿用桌面的 Fontin、Cinzel 等，运行时用 CoreText 注册（woff、woff2 可直接用）；说明和提示行不做斜体，中文字体没有斜体字形。
- 词缀页：可折叠的基底 chip 面板，前缀在上、后缀在下连续滚动，不分段切换。
- 物品页：单列列表；物品行图标不带底块和线框，只留 32 图标，分隔线缩进与物价行一致。
- 物品、物价详情用贴底卡：背后只用黑 62% 遮罩压暗，不做模糊；卡片贴在标签栏上方，点卡片、点遮罩或下拉关闭；说明文字收进信息卡。设置页的说明和联盟选择仍用底部弹层。
- 联盟列表以 poe2scout 为准，`game.db` 的 `league` 表只作断网兜底；暗金成交量按桌面现行实现显示「—」，两端同改。
- 高保真稿见[设计画布](https://claude.ai/artifact/1v3mM3cHJEiLNp43yEiy9P)。画布上的物品行和两张详情稿是旧样式，以上面两条为准。

## 里程碑与后续 spec

| 里程碑 | 内容 | 前置 | 验收标准 |
|---|---|---|---|
| M1 界面原型 | 已完成：四屏 SwiftUI 原型，用户真机评审通过 | — | 见归档 spec |
| M2 首版可用 | 正式 `ios/` 工程；物价、词缀库、物品、设置四屏接真实数据，三语切换，联盟选择；本期移植逻辑全部有基准测试 | M1 通过 | 模拟器里四屏可用；飞行模式下词缀库、物品能查，物价页显示上次缓存及时间；Swift 基准测试全绿；用免费签名装到自己手机上跑一次 |
| M3 扩展 | 技能、异界策略、补丁公告 | M2 完成 | 每个新页在模拟器可用并截图；新移植逻辑的基准测试全绿 |
| M4 分发与数据更新 | TestFlight 内测包；按需加 `game.db` 下载更新 | M2 完成；付费开发者账号 | 内测包能在自己手机上安装启动 |

每个里程碑另开一个实现 spec。做装是否用 Swift 重写，在 M2 完成后按「首版用得怎么样」由用户拍板。

### 做装为什么暂缓

2026-09-23 起做装页已上线模拟器部分（`.vibeflow/specs/completed/2026-09-23-iOS做装模拟器/`），下面说的是自动方案求解为什么还不上手机。

- 选了 SwiftUI 后，TS 求解器只能用 Swift 重写，或者在 App 里用 JavaScriptCore 运行。
- iOS 第三方 App 里的 JavaScriptCore 不能用即时编译，而 Warstaff 真实价格用例在 Mac 上 Node（有即时编译）已要 9453ms、32704 个状态、堆内存 457MB，不开即时编译会慢很多倍；这一条要真机实测才算数。
- Swift 重写约 4500 行，且必须和 TS 结果逐条一致，是整个规划里最大的一块工作。

## 边界

- 不做 Android；不恢复 trade2 市场搜索与查价；不做账号登录、云同步、推送通知；首版不公开上架。
- `game.db` 手机只读，不改表结构。以后改表结构时 iOS 端的 SQL 要一起改：M2 起把 iOS 用到的表和字段写进 `doc/architecture/database/design.md`。
- 桌面改了已移植的逻辑（如物价字段映射），Swift 端要同步改并重新导出基准数据。
- 游戏图标和名称属于 GGG 版权，自用和内测问题不大，公开上架前要单独评估。
- `doc/standards/ui-design.md` 只讲桌面，不适用于 iOS。

## 参考

- 规划 spec：`.vibeflow/specs/2026-09-22-iOS手机App规划/`（requirements、design、decisions 与 M0 技术验证证据）
- M1 原型归档：`.vibeflow/specs/completed/2026-09-22-iOS界面原型/`（评审决策 D5、D6、D9、D13、D14、D16 与截图）
- 设计画布：https://claude.ai/artifact/1v3mM3cHJEiLNp43yEiy9P
- 源码入口：`ios/`（M2 建立）；`scratchpad/ios-prototype/`（原型）；`scratchpad/ios-spike/`（技术验证）
- 验证方式：M2 起把 iOS 单测命令（`xcodebuild test` 跑模拟器）登记进 `.vibeflow/config.json`
- `desktop/src/shared/ipc.ts`、`doc/standards/engineering.md`
