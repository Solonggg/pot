# PoePocket 实现方案与 Goal 拆解

> 面向实现阶段（人或 AI agent）的执行文档。每个 Goal 自带验收标准，按序执行，验收不过不进入下一个。
> 前置阅读：`prd.md`（范围）、`research.md`（API 实测与政策风险）、`design-spec.md`（UI 还原依据）、`prototype/index.html`（v2 原型，交互真值）。

## 0. 关键决策与假设（动手前必读）

| # | 决策 | 理由 / 风险 |
|---|---|---|
| D1 | **无运行时后端 + 数据预处理管线（2026-06-12 用户澄清）**：Trade API 请求始终从用户本机直连官方（限流按用户 IP 分摊，research §1.3）；词条、历史补丁、翻译等数据由**开发者侧管线**处理一次，产物（SQLite 数据包）**随应用版本分发**——换电脑、新装、升级都不重复抓取和处理 | 用户原话："已经拿到的词条存入本地，不需要每次换个电脑就重新获取"。运行时只增量抓"发版之后新出的补丁"（见 D9） |
| D2 | 技术栈：**electron-vite + React 18 + TypeScript + better-sqlite3 + zustand** | better-sqlite3 同步 API 在 main 进程使用，渲染进程经 IPC 访问；样式直接沿用 design-spec 的 CSS Variables，**不引入 Tailwind / UI 库**（原型 CSS 可直接迁移，引入框架是重写而非复用） |
| D3 | 词库构建是**独立 Node 脚本**（`scripts/build-lexicon`），产物 `lexicon.db` 随应用打包 | 与应用解耦；新赛季重跑脚本 + 发版即更新（prd §3.3"随应用版本更新"） |
| D4 | OAuth 2.1 PKCE，**Public Client + loopback redirect**（`http://127.0.0.1:<port>/callback`） | GGG 桌面应用标准模式（research §4）；令牌存 Electron `safeStorage`（Win Credential Manager / macOS Keychain） |
| D5 | Cloudflare 兜底：弹出 `BrowserWindow` 让用户完成验证，与请求层**共享同一 Electron session** 的 cookie（`cf_clearance`）；**不读取、不保存 `POESESSID`** | 与 Awakened/EE2 同模式（research §2.1） |
| D6 | 购买交接按**保底方案**承诺（2026-06-12 用户确认）：复制定位信息 + 聚焦游戏窗口 + 步骤指引；更强机制（定位到具体交易条目）待 spike 验证后升级 | UI 文案按保底能力写，不过度承诺；spike 安排在 G8 内，验证不过不阻塞 MVP |
| D7 | 所有 `/api/trade2` 请求从 **main 进程**发出（Electron `net` 模块） | 渲染进程无 CORS 问题需求、统一限流器单点、cookie 与 BrowserWindow 共享 |
| D8 | 物品收藏进 MVP（2026-06-12 用户确认）：收藏的是**物品快照**（词缀、价格、卖家、时间），存本地 user.db；物品售出后快照仍可查看，UI 标注"可能已失效" | 不做自动失效检测（那等于轮询，违反 A8 政策边界）；提供手动"重新查询"按钮复用一次正常搜索 |
| D9 | 补丁数据双轨：**历史补丁（含翻译）走数据管线**——开发者侧抓取 → 解析 → LLM 翻译（术语用 G2 词库导出的对照表约束）→ 写入 `patches.db` 随版本打包；**发版后的新补丁走运行时增量**——客户端直接抓论坛展示原文 + 外链，并缓存到本地，翻译随下次版本数据包补齐 | 翻译只处理一次、全部用户共享，客户端零 LLM 成本；新补丁时效靠原文保证，译文容忍滞后。可选增强（后置）：设置页允许用户配置自己的 LLM API Key 即时翻译新补丁 |
| D10 | **Overlay 快捷键查价进 MVP（2026-06-12 用户确认，接受周期 +40%）**，主路径是**剪贴板**（模拟 Ctrl+C 读游戏物品文本），不是 OCR；截图 OCR（识别他人装备图）后置排 Overlay 之后 | 桌面端官方通道准确率 100%、毫秒级；与 Awakened/EE2 同构，"一次按键一次动作"在 GGG 政策安全区。解析器是最大单体工程（参照 EE2 Parser 约 1800 行），独立成 G9 |

## 1. 进程架构

```text
┌─ 开发者侧数据管线（发版前运行，不部署）───────────┐
│ build-lexicon：官方词条/物品/筛选数据 → lexicon.db │
│ build-patches：抓历史补丁 → 解析 → LLM 翻译        │
│   （术语表约束）→ patches.db                      │
│ 产物随应用版本打包分发，用户侧零重复处理            │
└──────────────────────────────────────────────┘

┌─ main 进程（用户运行时）───────────────────────┐
│ window 管理（主窗口 + Overlay 浮层窗口）/ 标题栏 IPC │
│ trade-api 适配层（net 直连官方 + 限流器 + 缓存）  │
│ lexicon 服务（better-sqlite3，内置库+用户层）    │
│ patches 服务（读打包数据 + 增量抓新补丁原文）     │
│ favorites 服务（物品快照读写，user.db）          │
│ overlay 服务（globalShortcut + uiohook 模拟     │
│   Ctrl+C + 剪贴板读取 + item-parser）           │
│ oauth 服务（PKCE + loopback server + safeStorage）│
│ cloudflare 兜底窗口                            │
└──────────────┬───────────────────────────────┘
               │ IPC（typed，contextBridge 白名单）
┌─ preload ────┴───────────────────────────────┐
│ window.api.{trade, lexicon, patches, favorites, auth} │
└──────────────┬───────────────────────────────┘
┌─ renderer（React）───────────────────────────┐
│ views: market / results / favorites / patches / lexicon / settings │
│ store(zustand): searchState, resultState, authState, uiState │
│ 纯展示组件直接迁移原型 CSS                       │
└──────────────────────────────────────────────┘
```

目录草案：

```text
src/
├── main/           # 主进程：index.ts, trade/, lexicon/, patches/, favorites/, overlay/, oauth/
├── preload/        # IPC bridge（单文件，类型从 shared 导入）
├── renderer/       # React：views/, components/, overlay/（浮层独立入口）, store/, styles/tokens.css
├── parser/         # 物品文本解析器（纯函数库，main 与单测共用，不依赖 Electron）
└── shared/         # IPC 类型契约、领域类型（Item, StatEntry, ParsedItem, RateLimitState…）
pipeline/           # 开发者侧数据管线（发版前运行）
├── build-lexicon/  # 词条/物品/筛选元数据 → lexicon.db
└── build-patches/  # 历史补丁抓取 + LLM 翻译 → patches.db
resources/
├── lexicon.db      # 管线产物，打包进 app
└── patches.db      # 管线产物（历史补丁含译文），打包进 app
```

## 2. 核心模块实现逻辑

### 2.1 Trade API 适配层（main/trade/）

请求链（一次用户搜索 = 1 search + 1~2 fetch，research §1.4）：

```text
SearchPayload（renderer 构造，shared 类型校验）
  → POST /api/trade2/search/poe2/{league}   → { id: queryId, result: string[] }
  → GET  /api/trade2/fetch/{ids前10个}?query={queryId}&realm=poe2（并发≤2）
  → ItemResult[] 映射为 shared.Item → IPC 返回 renderer
```

**限流器**（单例，所有请求过同一闸门）：

```text
1. 初始保守值：search 5s/次
2. 每次响应解析 X-Rate-Limit-Rules / X-Rate-Limit-Ip / X-Rate-Limit-Ip-State，
   更新各窗口（10s/60s/300s）剩余配额，服务端窗口 +2s 缓冲
3. 请求前估算等待：>1.5s → 直接 reject {code:'RATE_WAIT', waitMs}，
   renderer 显示"请求节奏"提示（rate-note 组件），不排队
4. 429 → 读 Retry-After，进入冷却，UI 保留当前结果
```

**缓存**：`Map<hash(SearchPayload+league), {ts, result}>`，TTL 5min，同 payload 命中直接返回（不发请求、不耗配额）。

**禁止**：后台轮询、自动重试搜索、live search（prd §4 排除项）。

### 2.2 词库（lexicon）

**SQLite schema**（内置库只读 + 用户覆盖层，应用升级只替换内置库）：

```sql
-- lexicon.db（内置，随版本替换）
CREATE TABLE stats (
  id        TEXT PRIMARY KEY,   -- 官方稳定 stat ID：explicit.stat_40211
  type      TEXT NOT NULL,      -- explicit/implicit/rune/enchant/pseudo
  text_en   TEXT NOT NULL,      -- 含 # 占位符
  text_tw   TEXT,               -- 官方繁中，可空（缺 2491 条）
  text_cn   TEXT,               -- OpenCC 繁→简直译，可空
  version   TEXT NOT NULL       -- 词库版本 poe2-2026.06.1
);
CREATE TABLE items_meta ( ... );      -- 物品基底：en/tw/cn 名称、类别（无稳定 ID，按 en 名为键）
CREATE TABLE filters_meta ( ... );    -- 56 个结构化筛选字段 + 选项（双语对齐，research §3）

-- user.db（用户数据目录，永不随升级覆盖）
CREATE TABLE user_overrides (
  stat_id    TEXT PRIMARY KEY,
  text_tw    TEXT, text_cn TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE user_aliases ( stat_id TEXT, alias TEXT, lang TEXT );
CREATE TABLE search_history ( id, payload_json, summary_text, league, created_at );
CREATE TABLE favorites (              -- 物品快照收藏（D8）
  id          INTEGER PRIMARY KEY,
  item_json   TEXT NOT NULL,          -- 完整 shared.Item 快照（词缀/属性/卖家/价格）
  league      TEXT NOT NULL,
  price_amt   REAL, price_cur TEXT,
  seller      TEXT,
  note        TEXT,                   -- 用户备注，可空
  created_at  TEXT NOT NULL
);
```

**三语输入 → stat ID 匹配**（搜索建议核心逻辑）：

```text
输入归一化（去空格/全半角）
  → 依次查：user_aliases → user_overrides 文本 → stats.text_cn → text_tw → text_en
  → 前缀+包含匹配，限 8 条，按匹配位置权重排序
  → 返回 {statId, 显示语言文本, text_en}（建议浮层双行）
查询发送时仅用 statId 构造官方 payload，文本不参与请求
```

**显示回退链**：`user_override[lang] → stats[lang] → text_en`，命中回退时 UI 标记"EN"角标并提供工作台跳转（design-spec §8）。

**构建管线**（scripts/build-lexicon，Node）：

```text
拉取官方 /api/trade2/data/{stats,items,filters,static}（en + zh-TW 两次）
  → 按 stat ID 对齐合并；物品按 en 名对齐（无 ID，差异告警人工确认）
  → OpenCC tw→cn（s2twp 反向），保护 # 与数值占位符不被转换
  → 写 lexicon.db + 输出覆盖率报告（en 总数 / tw 覆盖 / 缺失清单）
  → 与上一版本 diff：新增/删除/文本变更清单（发版说明素材）
```

### 2.3 补丁公告（pipeline/build-patches + main/patches/）

**双轨制（D9）**：

```text
轨道一：历史补丁（开发者侧 pipeline/build-patches，发版前运行）
  抓取 https://www.pathofexile.com/forum/view-forum/2212（SSR HTML）
    → cheerio 解析：标题/版本号(正则 \d+\.\d+\.\d+[a-z]?)/时间/作者/帖子 URL
    → 详情页抓首楼正文 → 简化 HTML（白名单标签）
    → LLM 翻译正文（prompt 注入 lexicon.db 导出的游戏术语对照表，保证译文用词与市集一致）
    → 写 patches.db（原文 + 译文 + 元数据），随版本打包
  增量执行：已入库的帖子跳过抓取与翻译，只处理新增（用户核心诉求：不重复处理）

轨道二：新补丁（用户运行时 main/patches/）
  启动时 + 手动刷新：抓论坛列表页，对比 patches.db 已有版本
    → 发现新帖：抓首楼原文 → 存本地缓存（user 数据目录，下次发版并入 patches.db）
    → 详情页展示：原文 + "译文将随下次数据更新提供"提示 + 官方外链
  无新帖时零网络请求；不做推送（prd §4）

详情页 UI：原文/译文 tab 切换（历史补丁两个 tab 都有；新补丁只有原文 tab）
```

### 2.4 OAuth（main/oauth/）

```text
登录：生成 code_verifier/challenge → shell.openExternal(官方授权 URL)
  → 本地 loopback server 收 code → 换 token → safeStorage 加密落盘
  → renderer 仅收 {accountName, expiresAt}，永不接触 token 本体
刷新：过期前用 refresh_token 静默刷新，失败则置为未登录态并 toast 提示
```

### 2.5 购买交接（依赖 D6 spike 结论）

抽屉内"进入游戏购买"：MVP 保底实现 = 复制定位信息 + 聚焦游戏窗口（若运行中）+ 步骤指引（原型已有三步 UI）。任何超出此承诺的能力（直接定位交易条目）必须先有验证结论。

### 2.6 物品文本解析器（src/parser/）+ Overlay（main/overlay/ + renderer/overlay/）

**解析器**（纯函数库，零 Electron 依赖，单测覆盖为主的模块）：

```text
输入：游戏 Ctrl+C 剪贴板文本（"--------" 分隔的多段结构：
      Item Class / Rarity / 名称 / 基底 → 属性段 → 需求段 → 词缀段…）
解析流程：
  分段 → 识别稀有度/名称/基底（en 与 zh-TW 客户端两套标签词表）
  → 属性段提取（伤害/暴击/攻速，含 (augmented) 标记）
  → 词缀段逐行：数值抽取为范围参数 + 文本归一化
  → 词库匹配 stat ID（复用 §2.2 匹配链，文本→ID 本来就支持三语）
  → 输出 shared.ParsedItem { base, rarity, props, implicits[], explicits[], reqs }
失败处理：无法识别的行保留原文标记 unknown，UI 显示并允许手动剔除，
  整体解析失败（非物品文本）→ Overlay 提示"未识别到物品"
测试策略：真实物品文本固定样本库（en/zh-TW 各类物品：武器/护甲/饰品/
  Waystone/通货），解析器迭代必须全量样本回归
```

**Overlay 链路**（main/overlay/）：

```text
globalShortcut 注册（默认 Ctrl+D，设置页可改）
  → 校验前台窗口是 PoE2（窗口标题匹配）→ uiohook 模拟 Ctrl+C → 延迟 ~50ms 读剪贴板
  → parser 解析 → 构造默认查询（基底+稀有度+核心词缀，预设可调）
  → trade-api（共用限流器与缓存）→ Overlay 窗口在鼠标侧显示 tooltip 结果卡
Overlay 窗口：独立 BrowserWindow（transparent/frameless/alwaysOnTop/skipTaskbar），
  常驻隐藏、查价时显示；Esc/再按快捷键/点击外部关闭；
  背景噪点层在 Overlay 禁用（游戏内 GPU 敏感）
边界：不监听剪贴板变化、不自动重查；游戏独占全屏时给出"切换无边框窗口"指引
"转入主窗口"：把 ParsedItem 映射为市场搜索视图的筛选状态，唤起主窗口
```

## 3. Goal 拆解

> 执行规则：按序执行；每个 Goal 完成即跑验收清单，全过才进入下一个；涉及 UI 的 Goal 以 `prototype/index.html` 对应视图为视觉真值，对照 design-spec 检查 token 与状态。

### G1 · 项目脚手架
- 内容：electron-vite 初始化（main/preload/renderer/shared 四层）、TS strict、CSS tokens 文件迁移（design-spec §2-4 全量变量）、自定义无边框窗口 + 标题栏拖拽与窗口控制 IPC、electron-builder 配置
- 验收：
  - [ ] `npm run dev` 启动出空壳窗口（暖黑背景 + 噪点层 + 标题栏三键可用）
  - [ ] `npm run build` 产出 Windows nsis + macOS dmg 并可启动
  - [ ] min-width 1120 生效，窗口可拖拽

### G2 · 词库构建管线
- 内容：§2.2 构建管线脚本 + lexicon.db 产出 + **游戏术语对照表导出**（en→tw/cn 键值对，供 G7 翻译 prompt 使用）
- 验收：
  - [ ] 跑通真实官方端点，en stats 条数与当日实际一致（参考量级 8,034）
  - [ ] 覆盖率报告输出 tw 覆盖率与缺失清单（参考量级 69% / 2,491）
  - [ ] 抽查 20 条 OpenCC 转换：`#` 与数值占位符无损、无明显错译
  - [ ] 重复执行幂等；与空库 diff 输出全量新增
  - [ ] 术语对照表导出可用（含物品名、词缀关键名词、联盟/货币名）

### G3 · Trade API 适配层 + 限流器
- 内容：§2.1 全部；shared 类型契约；单元测试（限流头解析、缓存命中、等待估算）
- 验收：
  - [ ] 真实环境（未登录）search+fetch 跑通，返回结构映射为 shared.Item 无丢字段
  - [ ] 限流头解析单测覆盖：多窗口规则、State 更新、+2s 缓冲
  - [ ] 连续触发请求：第二次命中 5min 缓存（无网络请求）；估算等待 >1.5s 时收到 RATE_WAIT
  - [ ] 断网 / 429 / Cloudflare 403 三种失败路径都有明确错误码到 renderer

### G4 · 市场搜索视图
- 内容：条件构建器（8 折叠区 + 全部官方筛选字段，由 filters_meta 动态生成）、词缀条件组（增删行/组、AND/OR/COUNT、三语建议浮层走 §2.2 匹配）、搜索摘要面板（chips 同步、查询预览、Ctrl+Enter）
- 验收：
  - [ ] 筛选字段覆盖官方 56 个结构化字段（与 filters_meta 对照清点）
  - [ ] 词缀输入"物理"/"物理傷害"/"physical"均能给出同一 statId 建议，浮层双行显示
  - [ ] 摘要 chips 与表单双向同步；重置清空全部
  - [ ] 视觉对照原型市场视图：角饰摘要面板、金属按钮、折叠区展开态一致

### G5 · 搜索结果 master-detail + 物品收藏
- 内容：列表行组件（稀有度色/货币图标/状态三态/即时购买 tag/选中光条）、tooltip 详情卡（design-spec §5.3 结构契约逐区渲染）、rate-note 状态条接限流器实时状态、购买抽屉动态填充；**收藏**：详情卡收藏按钮（写入 favorites 快照）、"我的收藏"视图（复用 master-detail 组件，附"重新查询"按钮与失效标注，design-spec §9）
- 验收：
  - [ ] 真实搜索结果渲染：rare/magic/unique 物品名颜色正确，implicit/explicit 分区与游戏 tooltip 一致
  - [ ] 词缀全量展示不截断；增益数值蓝色高亮
  - [ ] 非 instant 条目购买按钮 disabled；复制私聊写入剪贴板的 whisper 文本与官方格式一致
  - [ ] 限流冷却期间 rate-note 显示剩余配额与等待时间，结果保留可浏览
  - [ ] 收藏后重启应用快照完整可看（词缀/价格/卖家/时间）；"重新查询"消耗一次正常搜索并提示当前是否仍在售
  - [ ] 收藏快照展示"收藏于 X 前，价格可能已失效"标注；无自动后台校验（政策边界）

### G6 · 词库工作台
- 内容：覆盖率条带（实时查询 lexicon.db 统计）、缺失/已校准/冲突三 tab、行内编辑保存到 user_overrides、冲突检测（内置库更新后与用户翻译并存时标记）
- 验收：
  - [ ] 覆盖率数字来自真实 SQL 统计（禁硬编码）
  - [ ] 保存校准后：搜索建议立即可用新译文；重启不丢
  - [ ] 模拟内置库升级（替换 lexicon.db）：user_overrides 完整保留，受影响词条进入"冲突" tab
  - [ ] 恢复官方默认：删除 override 后回退内置文本

### G7 · 补丁数据管线 + 补丁视图
- 内容：§2.3 双轨全部——pipeline/build-patches（历史补丁抓取 + LLM 翻译 + patches.db 产出，依赖 G2 术语表）+ main/patches 运行时增量 + master-detail UI（衬线阅读器、原文/译文 tab）
- 验收：
  - [ ] build-patches 跑通：历史补丁全量入库（原文+译文），重复执行只处理新增（不重复翻译已有条目）
  - [ ] 抽查 3 篇译文：游戏术语与词库对照表一致（如 Exalted Orb → 崇高石）、数值与版本号无损
  - [ ] 应用启动后发现发版后新补丁：列表出现新条目，详情显示原文 + "译文将随下次数据更新提供"+ 外链
  - [ ] 历史补丁详情原文/译文 tab 切换正常；外链用系统浏览器打开
  - [ ] 断网时打包数据完整可读；论坛 HTML 结构变化时解析失败有降级提示（不白屏）

### G8 · OAuth 登录 + 购买交接
- 内容：§2.4 全流程 + 设置页账号卡双态 + 购买抽屉按**保底方案**实现（D6 已确认）：复制定位信息 + 聚焦游戏窗口 + 步骤指引；spike 验证更强机制（定位到具体交易条目），通过则升级、不通过不阻塞
- 验收：
  - [ ] 完整 OAuth：浏览器授权 → 回跳 → 顶栏显示账号名；token 仅存 safeStorage（renderer 取不到）
  - [ ] 退出登录清除本地令牌
  - [ ] 保底方案可用：游戏运行时点击购买 → 定位信息进剪贴板 + 游戏窗口被聚焦；游戏未运行有明确提示
  - [ ] 抽屉文案与实际能力一致（不过度承诺）；spike 结论书面记录
  - [ ] 免责声明 "This product isn't affiliated with or endorsed by Grinding Gear Games in any way." 在设置页与关于页显著展示

### G9 · 物品文本解析器
- 内容：§2.6 解析器纯函数库 + 真实样本库（en/zh-TW 双客户端、武器/护甲/饰品/Waystone/通货全类目）+ ParsedItem→搜索条件映射
- 验收：
  - [ ] 样本库 ≥ 40 条真实物品文本（游戏内 Ctrl+C 采集），解析全部通过
  - [ ] 数值范围抽取正确（`增加 148% 物理伤害` → stat ID + min:148）；(augmented) 属性标记保留
  - [ ] zh-TW 客户端文本与 en 客户端文本解析到同一 stat ID
  - [ ] 非物品文本输入返回明确错误（不崩溃、不误判）
  - [ ] 解析器零 Electron 依赖，`npm test` 独立可跑

### G10 · Overlay 快捷键查价
- 内容：§2.6 Overlay 链路全部——全局快捷键（可配置）、uiohook 模拟 Ctrl+C、Overlay 浮层窗口（复用 tooltip 结果卡，design-spec §9.2）、"转入主窗口继续筛选"、设置页快捷键配置项
- 验收：
  - [ ] Windows 11 + PoE2 无边框窗口模式实测：悬停物品按快捷键 → 2 秒内浮层显示真实市场结果
  - [ ] 浮层不抢游戏焦点（显示后可直接继续游戏操作）；Esc/再按快捷键关闭
  - [ ] 查价请求走共用限流器；冷却期触发快捷键显示等待提示而非排队
  - [ ] 游戏独占全屏 / 前台非 PoE2 / 剪贴板无物品文本，三种情形提示明确
  - [ ] "转入主窗口"后筛选条件与解析结果一致
  - [ ] macOS 上 Overlay 功能优雅降级（不注册快捷键或仅主窗口查价），不影响调试其他功能

### G11 · 收尾与打包验证
- 内容：i18n 三语全量走查、键盘可达性（Tab 顺序、Esc、焦点环）、`prefers-reduced-motion`、错误态/空态/加载态补全（搜索零结果、词库空 tab、补丁加载骨架）、双平台打包
- 验收：
  - [ ] 三语切换无漏翻 UI 字符串；繁中缺失词条按回退链显示并带 EN 角标
  - [ ] 全键盘完成一次"搜索 → 选中 → 打开抽屉 → 关闭"
  - [ ] Windows 实机 + macOS 各跑通完整流程（Windows 含 Overlay 全链路）
  - [ ] 去 AI 味纪律走查（design-spec §1.4 清单逐条过）

## 4. 里程碑依赖图

```text
G1 ─→ G2 ─→ G4 ─→ G5 ─→ G8 ──────→ G11
       │ └→ G3 ──┘        ↗
       ├→ G9（解析器，依赖 G2 词库匹配）─→ G10（Overlay，另依赖 G3 + G5 结果卡）
       └→ G7（依赖 G2 术语表；G1 后即可启动管线部分）
G6 在 G2 后任意时点可做
G9 是纯函数库，可与 G4-G8 并行推进
购买交接 spike 在 G8 内进行，不阻塞 MVP（保底方案已确认）
```

## 4.5 实现偏离记录（2026-06-12 实施期）

| 计划 | 实际 | 理由 |
|---|---|---|
| user.db SQLite | userData 下 JSON 文件（favorites/overrides/settings/patches-runtime） | 数据量千级以内，免 better-sqlite3 electron rebuild；量大再升级 |
| 词库运行时读 lexicon.db | 管线导出 lexicon.json：renderer 打包内联 + resources 副本（main/Overlay 用） | 只读静态数据无需运行时 SQLite；8000 条内存匹配 <50ms |
| main 补丁解析用 cheerio | 正则解析（parse.ts，单测护住） | cheerio→undici 依赖链顶层 require node:sqlite，Electron Node 20 崩溃 |
| Overlay 模拟按键 uiohook-napi | win32 PowerShell SendKeys / darwin 剪贴板调试模式 | 零 native 依赖；延迟可接受，后续可升级 |
| zustand 全局状态 | App 局部 state 提升 | 当前规模未达引入门槛 |

## 5. 风险登记

| 风险 | 影响 | 缓解 |
|---|---|---|
| GGG 政策（未文档化 API） | 正式发布被叫停 | 适配层隔离可替换；并行向 GGG 申请书面许可（research §6），获许可前不公开发布 |
| **补丁全文转载 + 翻译版权**（用户已知情选择） | 公开发布合规风险高于摘要方案 | 个人自用阶段风险低；公开发布前与 API 许可一并向 GGG 确认；详情页保留官方原文外链与来源署名 |
| Cloudflare 验证频率变化 | 搜索不可用 | D5 兜底窗口；失败路径在 G3 验收中强制覆盖 |
| 官方论坛 HTML 改版 | 补丁解析失败 | 解析器独立模块（管线与运行时共用）+ 失败降级提示（G7 验收） |
| LLM 翻译质量（数值/术语错译） | 玩家对照打架，信任受损 | 术语表注入 prompt + 数值占位保护 + G7 抽查验收；详情页始终保留原文 tab |
| SimSun 渲染质量（Windows 衬线） | 视觉档次跌落 | G11 前评估嵌入开源衬线字体子集 |
| 限流规则收紧 | 搜索体验下降 | 限流器全部动态读头，无硬编码数字 |
| 游戏版本更新改物品文本格式 | 解析器失效（Overlay 查价不可用） | 解析器独立模块 + 样本库回归（G9）；解析失败降级提示并引导主窗口手动搜索 |
| uiohook 原生模块构建/兼容 | Overlay 按键模拟失败 | electron-builder 预构建二进制锁版本；G10 验收覆盖 Win11 实机；失败时降级为"手动 Ctrl+C 后按快捷键" |
| 游戏独占全屏 | 浮层不可见 | 检测并指引切换无边框窗口（同类工具通行做法，玩家已有认知） |
