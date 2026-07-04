# Pot UI 设计规格（v2）

> 提取自 `prototype/index.html`（v2，2026-06-12 已确认方向）。本文档是 Electron + React 实现阶段的视觉还原依据：所有 token、尺寸、状态均与原型一致，实现时直接迁移，不重新发明。
> 配套文档：需求边界见 `prd.md`，实现方案见 `implementation-plan.md`。

## 1. 设计原则

1. **参照物是 PoE2 游戏 UI，不是金融终端。** 黑底、金属边框、衬线标题、tooltip 黑卡彩字。所有视觉决策先问"游戏玩家是否秒懂"。
2. **氛围不牺牲密度。** 暗黑奇幻是皮肤，信息密度是骨架；任何装饰不得降低单屏信息量。
3. **稀有度色、货币图标、tooltip 结构是玩家肌肉记忆，不做柔化、不做再设计。**
4. **去 AI 味纪律**（评审固化，违反即返工）：
   - 演示/版本/视口等元信息不进 UI（底部状态条一处声明除外）
   - 中点 `·` 每行最多 1 个
   - 禁装饰性编号、禁向用户解释实现细节的文案
   - 合规声明（不扣款、不自动操作）只出现在购买抽屉
   - 数字必须真实或显式标注演示

## 2. 色彩 Token

实现时定义为 CSS Variables（与原型同名），不引入第三方主题系统。

### 2.1 基底（暖黑）

| Token | 值 | 用途 |
|---|---|---|
| `--bg-deep` | `#0A0806` | 应用最底层背景 |
| `--bg` | `#100D09` | 视图背景 |
| `--surface` | `#17130D` | 面板 / 卡片 |
| `--surface-2` | `#1D1810` | 强调面板（展开的筛选区、词缀构建器） |
| `--surface-hover` | `#241E14` | hover 背景 |
| `--tooltip-bg` | `rgba(9,7,5,.94)` | 物品详情卡（接近游戏 tooltip 的近黑） |

### 2.2 金属金体系

2026-07-05 起对齐官网 pathofexile2.com（Ancients 页）CSS 提取值。

| Token | 值 | 用途 |
|---|---|---|
| `--gold` | `#AC9563` | 主金（官网沙金）：角饰线、选中光条、菱形 |
| `--gold-bright` | `#FFE08A` | 亮金（官网 hover 金）：激活态文字、hover 高亮 |
| `--gold-dim` | `#815F2D` | 暗金（官网次级金）：次级装饰、hover 边框 |
| `--gold-line` | `#4A3C22` | 金线边框（重要容器） |
| `--border` | `#332B1C` | 普通边框 |
| `--border-soft` | `#241F14` | 内部分隔线 |
| `--gold-gradient` | `linear-gradient(180deg,#BCB641,#FFF4B4 72%,#FFF9D7)` | 官网签名渐变金：品牌名、视图标题（`background-clip: text`） |
| `--gold-glow` | `#B9AD85` | 官网辉光色：激活态 `text-shadow` |

### 2.3 文字

| Token | 值 | 用途 |
|---|---|---|
| `--fg` | `#F1E4C2` | 主文字（官网羊皮纸） |
| `--fg-2` | `#B9AD85` | 次级文字（官网次级金）；**操作性标签**（表单字段标签、分组标签等必读文本）必须用此级 |
| `--muted` | `#67655C` | 辅助说明（官网弱灰橄榄）；仅限提示性文字（hint/计数/meta），对比约 3.4:1，禁用于必读标签（2026-07-05 用户实测反馈费眼） |
| `--faint` | `#4C4739` | 最弱（占位符、装饰性角标） |

### 2.4 功能色与领域色

| Token | 值 | 用途 |
|---|---|---|
| `--success` | `#6FA877` | 在线、已保存 |
| `--warn` | `#C08A3E` | 暂离、未保存、覆盖率警示 |
| `--danger` | `#A8423C` | 离线操作、冲突、关闭按钮 hover |
| `--rarity-normal` | `#C8C8C8` | 普通物品（游戏标准色，禁改） |
| `--rarity-magic` | `#8888FF` | 魔法物品（游戏标准色，禁改） |
| `--rarity-rare` | `#FFFF77` | 稀有物品（游戏标准色，禁改） |
| `--rarity-unique` | `#AF6025` | 传奇物品（游戏标准色，禁改） |
| `--mod-blue` | `#8888FF` | explicit 词缀文字（同游戏 tooltip） |

## 3. 字体系统

| 角色 | 栈 | 使用范围 |
|---|---|---|
| 显示衬线 `--font-display` | `Cinzel, "Noto Serif SC Variable", Palatino, "Palatino Linotype", "Songti SC", "STSong", "SimSun", Georgia, serif` | 视图标题、面板标题、物品名、账号名、联盟选择器、分区标题（`.filter-section summary`）、侧栏分组标签/导航项、分组标签（做装/词缀）、tab（词缀库/词库/补丁）、表头标题（物价/词库） |
| 正文无衬线 `--font-body` | 系统栈（`-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei"`） | 一切正文、表单、按钮 |
| 等宽 `--font-mono` | `"Cascadia Mono", "SFMono-Regular", Consolas` | 价格数字、stat ID、版本号、查询预览、徽标计数 |

理由：官网标题字体即 Cinzel（`--font-titles`，Trajan 风），已内嵌 latin 可变字重子集（OFL 许可，25KB，`src/renderer/src/assets/fonts/cinzel-latin.woff2`），管拉丁字形。Cinzel 无 CJK 字形，故 CJK 标题交给内嵌的 Noto Serif SC Variable（`@fontsource-variable/noto-serif-sc`，OFL，101 个按 unicode-range 切片的 woff2 共约 5.7MB，Chromium 按需加载、file:// 下同样生效，在 `bootstrap.tsx` 样式 import 前引入，主窗口与 Overlay 通吃），官网对 CJK styled 文本用 Noto Serif JP 同族做法。这样 Windows 下摆脱 SimSun 无真粗体/渲染质量差的问题；系统衬线（Songti/STSong/SimSun）作最终回退。官网正文 Fontin 亦无 CJK，本应用正文以中文为主故不引入。

排版纪律：中文不使用 `text-transform: uppercase` 和大字距 `letter-spacing`（对中文无效或拉散）；标题字距 `.03em–.08em` 只用于衬线标题。

## 4. 质感配方（关键 CSS，可直接迁移）

### 4.1 背景氛围

```css
body {
  background:
    radial-gradient(1100px 500px at 50% -10%, rgba(172,149,99,.07), transparent 60%),  /* 顶部金辉光 */
    radial-gradient(900px 600px at 85% 110%, rgba(120,50,30,.05), transparent 55%),    /* 右下暗红 */
    var(--bg-deep);
}
```

### 4.2 噪点层

SVG `feTurbulence` data-uri，**必须** `position:fixed; pointer-events:none`（性能纪律），透明度 `.35`，矩阵 alpha `.04`。见原型 `body::after`。

### 4.3 角饰面板（ornate）

四角 14×14 金色 L 线。实现：容器 `::before/::after` 做上两角，内部空元素 `<span class="corner">` 的 `::before/::after` 做下两角。仅用于：搜索摘要面板、账号卡。**不超过每视图 1 处**，泛滥即廉价。

### 4.4 菱形分隔（item-sep）

`flex` 两侧渐隐 hairline + 中央 5px 旋转 45° 金色方块。视图头已删（2026-07-05），gem-divider 变体不再使用，仅存 tooltip 卡内分区的 item-sep 变体。

### 4.5 金属主按钮

```css
background: linear-gradient(180deg, #DDB672, #B08646 52%, #946E35);
border-color: #5E4A23; color: #1C1305;
box-shadow: inset 0 1px 0 rgba(255,236,190,.5), 0 1px 4px rgba(0,0,0,.5);
text-shadow: 0 1px 0 rgba(255,240,200,.35);
/* :active → translateY(1px) 物理按压 */
```

### 4.6 选中光条（导航 / 列表行 / 补丁项通用）

左缘 2px 金条（两端渐隐、中心泛白，官网激活线形制）+ 辉光 + 背景金色渐变：

```css
.active::before {
  width: 2px;
  background: linear-gradient(180deg, transparent, var(--gold) 25%, #fff 50%, var(--gold) 75%, transparent);
  box-shadow: 0 0 7px rgba(172,149,99,.6);
}
.active { background: linear-gradient(90deg, rgba(172,149,99,.12), transparent 75%); text-shadow: 0 0 4px var(--gold-glow); }
```

### 4.7 货币图标

15px 圆形径向渐变占位（`#F2D88F → #A77A47 → #6E4A24`）。**正式版必须替换为官方货币图标资产**（崇高石/神圣石/混沌石需可区分），占位实现已在原型 CSS 注释标注。

## 5. 布局规格

### 5.1 应用骨架

```text
grid: 198px(侧栏) + 1fr  /  42px(标题栏) + 1fr(主区) + 26px(状态条)
min-width: 1120px；设计画布 1440×900
≤1280px 断点：侧栏 172px，结果列表 360px
```

- 标题栏：左品牌区（衬线金字 + 发光图标）→ 联盟选择（衬线金字，无「联盟」标签）→ 弹性拖拽空白 → 三语切换（窗口控制钮左侧）→ 右窗口控制（`-webkit-app-region: drag`，交互控件 no-drag）
- 2026-07-05 起取消全局栏：联盟选择与语言切换移入标题栏，纵向空间让给内容
- 2026-07-05 起取消视图头（title/subtitle/gem-divider）：侧栏导航已表意当前视图，纵向空间让给内容，各视图直接撑满主区
- 底部状态条：左侧唯一的"探索原型 · 全部内容为演示数据"声明（正式版替换为同步状态/版本号）

### 5.2 五视图布局

| 视图 | 布局 | 关键尺寸 |
|---|---|---|
| 市场搜索 | 顶部搜索摘要条 + 条件区(顶行 + 两大栏) + 内联结果区 | 对齐官方交易站：顶行三列(物品名/基底/卖家状态)常驻；其下两大栏 grid `5fr / 4fr`：左栏六属性分区纵向堆叠(官方组序 type→equipment→req→map→misc→trade，默认展开 type/equipment/req/trade)，分区内 range 字段两个一行(1fr/1fr)、下拉字段占整行；右栏词缀多组构建器(每组独立 AND/NOT/COUNT + 组尾「+添加词缀」+ 底部「+添加词缀组」)。顶部操作区含「收起/展开筛选」toggle(仅藏两大栏，顶行保留)。`@media(max-width:1500px)` 回退单栏纵向堆叠 |
| 搜索结果 | 官方式 tooltip 网格：摘要条 + `result-grid`(auto-fill minmax 470px, gap 14px) 逐条完整 ItemCard | 网格内卡片 `width:100%; max-width:none`；master-detail 已废弃(收藏视图仍沿用) |
| 官方补丁 | master-detail：列表(360px) + 阅读器(1fr) | 阅读器正文 `max-width: 720px`，行高 1.8 |
| 词库工作台 | 覆盖率条带 + tabs + 表格（单列纵向流） | 覆盖率条带 5 列 + 底部 3px 进度条 |
| 账号与设置 | 两列卡片 grid | `minmax(380px,480px) + minmax(320px,1fr)` |

### 5.3 物品详情卡（tooltip）结构契约

> 搜索结果区自 2026-07-05 起改为官方式 tooltip 网格（见 §5.2）：删除左列表+右单卡的 master-detail 与 activeIdx，改为 `result-grid` 逐条完整渲染本节 ItemCard，宽屏并排多列。以下卡内部结构契约不变；`ResultRow` 组件仍导出供收藏视图/Overlay 使用。

渲染顺序固定（与游戏一致，禁调整）：

```text
头部：物品名（rare 色衬线 19px 居中，顶部稀有度色 7% 渐变）→ 基底名
属性区：武器属性（数值白 #FFF，被词缀增益的数值用 --mod-blue）→ DPS
—— 菱形分隔 ——
需求区：等级 / 属性需求（数值白）、物品等级
—— 菱形分隔 ——
implicit 区：金色（--gold）
—— 菱形分隔 ——
explicit 区：魔法蓝（--mod-blue），全量词缀不截断
脚部（交易区，1px 金线上边框）：价格行（货币图标+数字+金币估算 | 上架时间）
  → 卖家行（状态点+ID | 即时购买标签）→ 操作行（复制私聊 | 进入游戏购买）
```

## 6. 组件状态规格

| 组件 | 状态要求 |
|---|---|
| 筛选折叠区 `<details>` | 收起（V 形箭头朝下）/ 展开（border 变金线、背景 surface-2、箭头转向）；summary 右侧 `section-tag` 仅在有已选值时显示摘要（金 mono），无值不显示 |
| 词缀输入 | focus 展开建议浮层（中文主行 + 英文 mono 副行）；选择后回填并触发摘要更新 |
| 结果列表行 | default / hover（金 5% 背景）/ active（光条 + 渐变）；含即时购买 tag（绿边框）与三态在线状态点 |
| 进入游戏购买按钮 | 仅 `instant: true` 条目可用；不可用时 `disabled + title 提示` |
| 复制私聊 | 点击 → "已复制" + disabled 1.4s 回弹 |
| 保存状态（词库） | 未校准(faint) / 有未保存修改(warn) / 已保存(success) / 冲突(danger) |
| 登录 | 已登录 ↔ 未登录双态，联动顶栏账号状态 |
| Toast | 底部居中，金边框，2.2s 自动消失，`role="status"` |
| 购买抽屉 | 440px 右滑入（.2s ease），背景 blur(2px) 遮罩，Esc 关闭，打开时焦点入抽屉 |

## 7. 动效纪律

- 仅 `transform / opacity / background-color / border-color` 过渡，时长 ≤ 200ms
- 无任何无限循环动画、无视差、无滚动劫持
- `prefers-reduced-motion: reduce` 下全部过渡禁用（原型已含该 media query）
- 焦点环：`box-shadow: 0 0 0 2px rgba(172,149,99,.5)`，全部可交互元素 `focus-visible` 必须可见

## 8. 多语言显示规则

- 顶栏三语切换（简中 / 繁中 / English）切换**显示语言**；搜索输入始终三语兼容（数据层逻辑见 implementation-plan）
- 词缀建议浮层固定双行：显示语言主行 + 英文原文副行（mono）——这是核实词条的安全网，不可省
- 翻译缺失回退英文，词库工作台提供校准入口

## 9. 原型未覆盖的增补组件（2026-06-12 需求对齐后新增）

以下组件在 v2 原型中不存在，实现时按本节规格制作，沿用既有 token 与质感配方：

### 9.1 物品收藏

- **收藏按钮**：tooltip 详情卡脚部操作行扩为三键（收藏 / 复制私聊 / 进入游戏购买）；收藏键为 icon-btn 样式星形，已收藏态填充 `--gold` 并微辉光
- **"我的收藏"视图**：侧栏导航在"搜索结果"下方新增一项（星形图标 + 收藏计数徽标）；布局复用结果页 master-detail——左列表行增加"收藏于 X 前"时间，右侧 tooltip 卡完整渲染快照
- **失效标注**：快照卡脚部固定提示条（`--warn` 色）："收藏于 X 前，价格与在售状态可能已变化"；旁置"重新查询"按钮（消耗一次正常搜索配额）
- 收藏行支持备注（note）展示与删除操作

### 9.2 Overlay 查价浮层（进 MVP，2026-06-12 确认）

- **窗口形态**：透明无边框置顶窗口，内容只有一张 tooltip 结果卡（复用 §5.3 结构契约）+ 顶部一行紧凑摘要条
- **摘要条**：左侧解析出的物品名（稀有度色）+ 匹配词缀数；右侧三个操作：「转入主窗口」「重新查询」「关闭 ×」
- **结果形态**：默认显示最低价 1 条完整 tooltip 卡 + 下方紧凑价格梯队（前 5 条：价格/卖家/在线状态单行），点击梯队行切换上方详情
- **视觉差异**：Overlay 上**禁用全局噪点层与背景辉光**（游戏内 GPU 敏感），卡片背景加深为 `rgba(7,5,4,.96)` 保证游戏画面上可读；边框用 `--gold-line`，不用角饰（降低视觉噪音）
- **位置**：出现在屏幕右侧垂直居中（固定位，避免遮挡鼠标处物品 tooltip）；位置后续可配置
- **状态**：解析失败 →"未识别到物品"轻提示 2s 自消失；限流冷却 → 显示剩余等待秒数；查询中 → 骨架卡（非转圈）
- **关闭**：Esc / 再按快捷键 / 点击「×」；浮层不抢游戏焦点（鼠标穿透区域外才可交互）

### 9.3 补丁原文 / 译文切换

- 补丁阅读器头部（标题与 meta 之间）加双 tab：「译文」「原文」，样式同词库工作台 tabs（金色下划线激活态）
- 历史补丁默认落在「译文」；发版后新增量补丁只有「原文」tab，并在 meta 行显示"译文将随下次数据更新提供"（`--muted` 色，非弹窗、非角标）
- 原文 tab 内英文正文行高 1.7，保持衬线标题、无衬线正文的同一排版体系
