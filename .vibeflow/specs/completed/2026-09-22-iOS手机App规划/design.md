# 设计：iOS 手机 App 规划

## 方案

### 1. 产品定位

手机端是「口袋资料库 + 物价看板」：离开电脑时查词缀、物品、技能，看物价、异界策略和补丁公告；
在电脑前可以当第二块屏。**不做任何需要碰游戏文件或游戏窗口的功能。**

### 2. 现有功能在手机上的去留

来源：`src/renderer/src/App.tsx` 的 `NAV_GROUPS` 与各视图依赖（2026-09-22）。

| 视图 | 桌面端依赖 | 手机端 | 里程碑 | 理由 |
|---|---|---|---|---|
| 实时物价 `prices` | poe2scout 接口 + `game.db` 通货/暗金详情 | 做 | M2 | 离开电脑时最常用；接口公开、只读 |
| 词缀库 `mods` | `game.db` | 做 | M2 | 纯本地查询，断网可用 |
| 物品 `items` | `game.db` + 物品/暗金图标 | 做 | M2 | 纯本地查询，断网可用 |
| 技能 `skills` | `game.db` + 技能图标 | 做 | M3 | 同上，使用频率低于前两者 |
| 异界策略 `atlas` | `game.db` 的 `atlas_payload` + 用户自定义策略 | 做 | M3 | 看攻略适合手机；自定义策略只存本机 |
| 官方补丁 `patches` | 抓 pathofexile.com 论坛 + 本机命令行翻译 | 做，去掉翻译 | M3 | 手机上没有本机命令行翻译工具；只显示标题、时间、摘要和原帖链接 |
| 模拟做装 `craftsim` | `src/shared` 求解器 + Web Worker | 暂缓，M2 后单独决定 | — | 要用 Swift 重写约 4500 行求解器，见第 6 节 |
| 正则工具 `regex` | 生成正则后粘进游戏 | 不做 | — | 结果要粘进电脑上的游戏，在手机上生成没有意义 |
| 汉化补丁 `l10n` | 改写游戏文件 | 不做 | — | 手机碰不到电脑上的游戏目录 |
| 语言工坊 `langworkshop` | 扫描游戏文件 | 不做 | — | 同上 |
| 特效屏蔽 `fx` | 改写游戏文件 | 不做 | — | 同上 |
| 正则速取浮层 | 游戏内浮层 + 全局快捷键 | 不做 | — | iOS 没有这种能力 |
| 设置 `settings` | — | 做，精简版 | M2 | 只留显示语言、联盟、物价同步、数据版本 |

### 3. 技术路线：SwiftUI 原生（D1 用户拍板）

> 本文提到的源码路径（`src/...`、`resources/...`、`pipeline/...`）都是搬迁前的位置；目录搬迁后桌面代码在 `desktop/` 下，
> 共用数据和素材在 `shared/` 下，对照见第 7 节。

整体结构：**桌面端保留并继续迭代**，iOS 是新增的第二套前端。两端共用「接口定义和数据」（D15），各自实现：

```text
            共用：game.db 表结构与数据 / poe2scout 等数据源 / 接口形状（对齐 src/shared/ipc.ts）/ 三语文案 / 颜色值
                         │                                   │
桌面端：React 界面 → preload → Electron 主进程（TS）      iOS 端：SwiftUI 界面 → Swift 数据层（按 ipc.ts 同名同形）
```

| 层 | 做法 |
|---|---|
| 工程 | 本仓库 `ios/` 目录，工程文件由 XcodeGen 按配置生成，不提交 `.xcodeproj`（D16、D25）；最低支持 iOS 26（D17） |
| 接口形状 | iOS 数据层的方法名与返回结构对齐桌面 `src/shared/ipc.ts` 的 `PotApi` 中对应部分（如 `prices.list(league, kind, category)`），两端改接口时互相对照 |
| 界面 | SwiftUI，为手机重新设计，不照搬桌面布局 |
| 读库 | 随包 `game.db` 用 SQLite 直接只读打开，按页面需要写 SQL 查询；不整库读进内存（桌面 sql.js 的做法在手机上没必要） |
| 网络 | poe2scout、官方论坛、图标 CDN 走 `URLSession`；原生请求没有跨域限制，User-Agent 与桌面一致 |
| 业务逻辑 | `src/shared` 不能直接用。**按里程碑只移植当期页面用到的部分**到 Swift，每段移植都配基准测试（见下） |
| 三语文案 | 用 Node 脚本把桌面 `src/renderer/src/i18n/locales/{cn,tw,en}.ts` 中手机用到的 key 导出为 Swift 文案表；手机独有的文案另加 |
| 视觉 | PoE2 暗色风格，颜色值取自桌面 `styles/tokens.css`，在 Swift 里建一份颜色表 |
| 用户数据 | 设置、物价缓存、自定义异界策略存本机（`UserDefaults` / App 沙盒文件） |

**移植基准测试**：每移植一段 TS 逻辑，先用 Node 脚本调用 TS 原实现，对一批真实输入导出「输入 → 输出」JSON；
Swift 单测读同一份 JSON 逐条比对。两端行为不一致时以 TS（桌面现行实现）为准。

各里程碑要移植的逻辑（2026-09-22 按源码估算）：

| 里程碑 | 移植内容 | 源码位置 | 规模 |
|---|---|---|---|
| M2 | 物价接口请求与字段映射（`mapCurrency`、`mapUnique`、联盟与分类） | `src/main/prices/client.ts` | 约 160 行 |
| M2 | 物价格式化、涨跌、分类三语名 | `src/shared/prices.ts` | 约 170 行 |
| M2 | 词缀文本拼装、去前缀 | `src/shared/modifier/` | 约 130 行 |
| M2 | 词缀库、物品页用到的 `game.db` 读取 | `src/shared/gamedb/load.ts` 中对应部分 | 改为直接写 SQL，不照搬 |
| M3 | 异界策略数据解析（`atlas_payload` 里的 JSON） | `src/shared/atlas.ts` | 解码为 Swift 结构 |
| M3 | 补丁公告页面解析 | `src/main/patches/service.ts` | HTML 解析方式在 M3 spec 里定 |
| 暂缓 | 做装 MDP 求解器 | `src/shared/craft-solver/`（其中 `mdp/` 2725 行，全部 4565 行） | 见第 6 节 |

### 4. 数据怎么到手机：随包，重装更新（D3 用户拍板）

- iOS 工程直接引用 `shared/data/game.db` 和 `shared/assets/` 下所需图标（物品 12MB、暗金 6.6MB、技能 3.4MB）打进安装包。
  桌面端运行时同步后的最新库在 Electron `userData/game.db`（`src/main/gamedata/sqlite.ts`），不一定是 `shared/data/game.db`；
  打包前要能选择用哪一个，并把库的版本（`meta` 表）显示在设置页。
- 物价：App 内直接请求 poe2scout，不经过任何自建后端；断网时显示上次缓存及时间。
- 游戏数据更新靠重新打包安装。桌面端的 poe2db 同步（`src/main/datasync/`）不搬到手机。
- M4 再评估是否加「从固定地址下载新 `game.db`」；仓库是私有的，托管位置到时另定。

### 5. 里程碑

| 里程碑 | 内容 | 前置 | 验收标准 |
|---|---|---|---|
| MV 目录搬迁 | 单独开 spec，按第 7 节把桌面搬进 `desktop/`、共用数据和素材搬进 `shared/` | 本 spec 对齐 | 见第 7 节「搬迁验收」 |
| M0 技术验证 | 本 spec 的 T4：`scratchpad/ios-spike/` 最小 SwiftUI 工程（XcodeGen 生成），读 `shared/data/game.db`、请求物价 | MV 完成；装好 iOS 模拟器运行时和 XcodeGen | 见 requirements 验收标准 4 |
| M1 手机界面原型 | `scratchpad/ios-prototype/`：SwiftUI + 假数据，物价、词缀库、物品、设置四屏 + 底部导航 | M0 通过 | 四屏在模拟器里可点击浏览；每屏截图评审通过 |
| M2 首版可用 | 正式工程：M1 四屏接真实数据 + 三语切换 + 联盟选择；本期移植逻辑全部有基准测试 | M1 评审通过 | 模拟器里四屏可用；飞行模式下词缀库、物品能查，物价页显示上次缓存及时间；Swift 基准测试全绿；装到自己手机上跑一次 |
| M3 扩展 | 技能、异界策略、补丁公告 | M2 完成 | 每个新页在模拟器可用并截图；新移植逻辑的基准测试全绿 |
| M4 分发与数据更新 | TestFlight 内测包；按需加 `game.db` 下载更新 | M2 完成；付费开发者账号 | 内测包能在自己手机上安装启动；数据更新方式按届时决定验收 |

### 6. 做装为什么暂缓

- 选 SwiftUI 后，TS 求解器只能用 Swift 重写，或者在 App 里用 JavaScriptCore 运行 TS 代码。
- 公开资料显示：iOS 第三方 App 里的 JavaScriptCore 不能用即时编译（只有系统浏览器内核有这个权限），
  而 Warstaff 真实价格用例在 Mac 上 Node（有即时编译）已要 9453ms、32704 个状态、堆内存 457MB，
  不开即时编译会慢很多倍。这一条要用真机实测才算数，现在只作风险提示。
- Swift 重写约 4500 行、且必须和 TS 结果逐条一致，是整个规划里最大的一块工作。
- 结论：M0–M3 都不含做装；M2 完成后按「首版用得怎么样」再决定重写还是放弃，届时用户拍板。

### 7. 目录规划（D20、D25、D26 用户拍板）

原则：两端都读取的数据和素材放根目录 `shared/`；只属于一端的放 `desktop/` 或 `ios/`。
代码层面没有两端能直接共用的东西（TS 与 Swift 互不能用），所以 `shared/` 里不放任何一端的运行代码。

```text
pot/
├── shared/                 两端共用的数据和素材
│   ├── data/               game.db、patches.json
│   ├── assets/             item-icons、unique-icons、skill-icons、hover-art、ui、ui-kit、brand/pot-app-icon.png
│   └── fixtures/           比对样例：桌面 TS 导出，iOS 测试读取（M2 起）
├── desktop/                src（main/preload/renderer/shared）、test、pipeline、tools、build、package.json、各配置文件
│   └── resources/          只剩桌面专用：bin/pot-bundle.exe、sql-wasm.wasm、dat-schema-slim.json、terms.json、brand/pot-titlebar-mark.ico
├── ios/                    project.yml、Sources、Tests；构建时直接引用 shared/data 与 shared/assets
├── doc/                    两端共用的文档中心，iOS 文档归入现有分类
├── scratchpad/             原型（含 ios-spike、ios-prototype）
├── .vibeflow/  .claude/
└── AGENTS.md  CLAUDE.md  README.md
```

逐项归属：

| 现有位置 | 谁用 | 搬到 |
|---|---|---|
| `resources/game.db` | 两端都读 | `shared/data/` |
| `resources/patches.json` | 桌面现在用，iOS M3 用 | `shared/data/` |
| `resources/fx-assets/*`（6 个子目录） | 两端都显示 | `shared/assets/` |
| `resources/brand/pot-app-icon.png` | 两端图标都从它生成 | `shared/assets/brand/` |
| `resources/bin/`、`sql-wasm.wasm`、`dat-schema-slim.json`、`terms.json`、`brand/pot-titlebar-mark.ico` | 只有桌面 | `desktop/resources/` |
| `src/`、`test/`、`build/`、`tools/`、`pipeline/` | 只有桌面（管线是 Node 代码，桌面运行时的数据同步还直接引用其中 10 个模块） | `desktop/` |
| `package.json`、`package-lock.json`、`tsconfig*.json`、`electron.vite.config.ts`、`vitest.config.ts`、`electron-builder.yml` | 只有桌面 | `desktop/` |
| 三语文案 `src/renderer/src/i18n/locales/`、颜色 `styles/tokens.css` | 两端都要 | 留在桌面，Node 脚本导出给 iOS（D19） |
| `doc/`、`scratchpad/`、`.vibeflow/`、`.claude/`、`AGENTS.md`、`CLAUDE.md`、`README.md`、`.gitignore`、`.gitattributes`、`PUSH_TEST.md` | 整个仓库 | 留在根目录 |

说明：桌面内部的 `src/shared` 是桌面主进程和界面进程共用的 TS 代码，iOS 用不上，留在桌面里，名字不改；
根目录不保留 `package.json`，桌面命令改为在 `desktop/` 下执行（D26）。

**搬迁要改的地方**（2026-09-22 按源码统计）：

| 改动 | 数量 | 说明 |
|---|---|---|
| 文件移动 | 入库文件约 3070 个 | 用 `git mv`，保留文件历史 |
| 桌面主进程读资源路径 | 5 个文件 | `gamedata/sqlite.ts`（game.db）、`icons/index.ts`、`datasync/gamedetails-domain.ts`、`datasync/items-domain.ts`（素材）、`patches/service.ts`（patches.json）；开发时和打包后两种路径都要改。`gamefiles/index.ts` 读的是 `terms.json`，留在桌面，不用改 |
| 打包配置 | `electron-builder.yml` | 让 `shared/data`、`shared/assets` 打进安装包 |
| 管线脚本输出路径 | 12 个 | 写 `resources/` 的改为写 `shared/data` 或 `shared/assets` |
| 测试读取路径 | 8 个测试文件 | 读 `resources/` 的改为读 `shared/` |
| `.gitignore` | 2 条 | `tools/*`、`pipeline/**/cache/` 这类写了位置的规则 |
| 命令与配置 | `AGENTS.md`、`CLAUDE.md`、`.vibeflow/config.json` | 命令改为在 `desktop/` 下执行 |
| 文档路径引用 | 22 个文件、108 处 | `src/...` 等加 `desktop/` 前缀；`resources/` 下已搬走的改为 `shared/...` |

**搬迁验收**：
1. 在 `desktop/` 下 `npm run typecheck`、`npm test`、`npm run check:data`、`npm run build` 全部通过；
2. `POT_SHOT` 截图实时物价、物品、词缀库三页，图标和数据正常显示；
3. `npm run dist:mac` 打出的安装包启动后能读到 `game.db` 和图标（截图）；
4. 全仓搜索旧路径（`resources/game.db`、`resources/fx-assets` 等），除历史归档外没有残留引用。

## 取舍

| 备选 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| C SwiftUI 原生 | 手感最好；读库和网络都是系统原生能力，不需要 WebView 和 sql.js；内存占用更可控 | `src/shared` 要按需移植到 Swift，两套代码长期同步；做装求解器移植成本大 | **采用**（D1 用户拍板） |
| A Capacitor + WKWebView + React | `src/shared` 和 sql.js 读库原样复用；做装可跑在有即时编译的 Worker 里 | 手感要自己打磨；比原生多一层 WebView | 放弃（用户选择原生体验） |
| B React Native（Expo） | 原生控件；能复用 `src/shared` | 界面全部重写且不能用 HTML/CSS；Hermes 没有即时编译 | 放弃 |
| D 网页 + 添加到主屏幕 | 不需要 Xcode、签名和开发者账号 | poe2scout 不返回跨域头，网页里请求不了物价（2026-09-22 实测）；需要公网托管而仓库是私有的 | 放弃（物价这一核心功能做不了） |

## 影响面

- 代码：目录搬迁（第 7 节）会改桌面的资源路径和打包配置，由单独的搬迁 spec 负责并做全量回归；
  之后新增 `ios/`（M2 起）和 `scratchpad/ios-spike/`、`scratchpad/ios-prototype/`，以及导出比对样例和文案的 Node 脚本。
  除搬迁外，桌面功能代码不改。
- 开发工具：需要 iOS 模拟器运行时（数 GB）和 XcodeGen（Homebrew 安装），T3 前经用户同意再装。
- 数据：不改 `game.db` 表结构；手机只读。**以后 `game.db` 改表结构时，iOS 端的 SQL 也要一起改**——
  M2 起要把「iOS 端用到的表和字段」写进 `doc/architecture/database/design.md`，改表时有据可查。
- 兼容：桌面端不受影响。桌面改了已移植的逻辑（如物价字段映射），Swift 端要同步改，基准测试会暴露不一致。
- 文档：定稿后新增 `doc/product/ios-app.md`；`doc/standards/ui-design.md` 讲的是桌面，不改。
- 测试命令：M2 起把 iOS 单测命令（`xcodebuild test` 跑模拟器）登记进 `.vibeflow/config.json`。
- 风险：
  1. 两套逻辑长期不同步——靠移植基准测试兜底，桌面改动已移植逻辑时要重新导出基准数据。
  2. poe2scout 改接口或限流——桌面端已有同样风险，接口变化时两端一起改。
  3. 游戏图标和名称属于 GGG 版权——自用和内测问题不大，公开上架前要单独评估。
  4. 个人免费签名的 App 7 天后失效要重装——M4 走 TestFlight 需要付费开发者账号（每年 99 美元）。

## 测试策略（验收标准 → 测试层）

| 验收标准 | 测试层 | 怎么验 | 证据形式 |
|---|---|---|---|
| 1 必须问项全部用户拍板 | 文档检查 | `/vibe-flow:doc-check` 扫 decisions.md，必须问项都标「用户拍板」且问答原文在 | doc-check 输出 |
| 2 视图去留逐条有结论 | 文档检查 | 对照 `App.tsx` 的 `NAV_GROUPS` 逐个核对本文第 2 节表格 | 本文件 |
| 3 里程碑有前置和验收 | 文档检查 | 核对本文第 5 节表格每行三列非空且可判定 | 本文件 |
| 7 目录规划逐项有归属 | 文档检查 | `git ls-files` 列出的每个顶层目录、文件和 `resources/` 子项都能在第 7 节表格里找到归属 | 本文件 |
| 4.1 App 内读随包库 | 模拟器冒烟 | spike 启动后对 `modifier`、`item` 两表 `COUNT(*)` 并显示一条词缀的简中、繁中、英文；Mac 上用 `sqlite3` 对同一个库跑同样的 SQL 对比 | `scratchpad/ios-spike/evidence/db.log` + 模拟器截图 |
| 4.2 App 内请求物价 | 模拟器冒烟 | spike 用 `URLSession` 请求 `/poe2/Leagues`，显示联盟数和第一个联盟名 | `scratchpad/ios-spike/evidence/prices.log` + 模拟器截图 |
| 5 规划入文档中心 | 文档检查 | `doc/product/ios-app.md` 存在且 `doc/product/README.md` 有链接 | git diff |
| 6 后续 spec 清单 | 文档检查 | tasks.md 的 T6 列出 M1–M4 各自的 spec 名称和范围 | 本 spec 的 tasks.md |
