# UI 设计规范

作者：wangjie

> pot 前端现行视觉与交互规范。续接开发的界面改动以本文为准；取值一律以 `src/renderer/src/styles/tokens.css` 与各视图 CSS 实况为准，本文若与代码冲突以代码为准并回来订正。

## 1. 设计原则

1. 参照物是 PoE2 游戏 UI，不是金融终端：暖黑基底、金属边框、衬线标题、tooltip 黑卡彩字。视觉决策先问"游戏玩家是否秒懂"。
2. 氛围不牺牲密度：暗黑奇幻是皮肤，信息密度是骨架，装饰不得降低单屏信息量。
3. 稀有度色、货币图标、tooltip 结构是玩家肌肉记忆，不柔化、不再设计。
4. 去 AI 味：演示/版本/视口等元信息不进 UI；中点 `·` 每行最多 1 个；禁装饰性编号；不向用户解释实现细节。

## 2. 金色纪律（硬性）

UI 文字颜色一律取 tokens.css 金色系 / 文字系（已对齐官网 pathofexile2.com Ancients 页提取值），**不引入饱和红绿蓝**。例外仅两处：

- **稀有度四色**（游戏肌肉记忆）：`--rarity-normal #c8c8c8`、`--rarity-magic #8888ff`、`--rarity-rare #ffff77`、`--rarity-unique #af6025`。
- **poe-tooltip 还原区**：`poe-tooltip.css`（含旧 `gem-tooltip.css` 先例）为游戏内观感 100% 还原区，域内豁免金色纪律，允许游戏原色（见 §6）。

### 2.1 色彩 Token（tokens.css `:root` 现值）

基底：`--bg-deep #0a0806`、`--bg #100d09`、`--surface #17130d`、`--surface-2 #1d1810`、`--surface-hover #241e14`、`--tooltip-bg rgba(9,7,5,.94)`。

金属金：`--gold #ac9563`（主金/角饰/选中光条）、`--gold-bright #ffe08a`（激活/hover 高亮）、`--gold-dim #815f2d`（次级装饰/hover 边框）、`--gold-line #4a3c22`（金线边框）、`--border #332b1c`、`--border-soft #241f14`、`--gold-gradient linear-gradient(180deg,#bcb641,#fff4b4 72%,#fff9d7)`（标题/激活态文字 `background-clip:text`）、`--gold-glow #b9ad85`（激活 `text-shadow`）。

文字：`--fg #f1e4c2`（主文字/羊皮纸）、`--fg-2 #b9ad85`（次级；**操作性标签必读文本必须用此级**）、`--muted #67655c`（仅提示性 hint/计数/meta，禁用于必读标签）、`--faint #4c4739`（占位符/装饰角标）。

功能色：`--success #6fa877`、`--warn #c08a3e`、`--danger #a8423c`。领域色：`--mod-blue #8888ff`（explicit 词缀）。

### 2.2 质感配方（tokens.css / shell.css 现行）

- 背景：顶部金辉光 + 右下暗红双径向渐变叠 `--bg-deep`（tokens.css `body`）。
- 噪点层：`body:not(.no-grain)::after`，SVG `feTurbulence` data-uri，`position:fixed; pointer-events:none; opacity:.35`，矩阵 alpha `.04`；Overlay 窗口挂 `body.no-grain` 禁用（游戏内 GPU 敏感）。
- 焦点环：`box-shadow:0 0 0 2px rgba(172,149,99,.5)`，全部可交互元素 `focus-visible` 必须可见（tokens.css 已全局声明）。
- 动效纪律：仅 `transform/opacity/background-color/border-color` 过渡，≤200ms；无无限循环动画、无视差；`prefers-reduced-motion:reduce` 下全部过渡禁用（tokens.css 尾部 media query）。

## 3. 字体栈（tokens.css `@font-face` + 变量）

| 变量 | 栈 | 用途 |
|---|---|---|
| `--font-display` | `Cinzel, "Noto Serif SC Variable", Palatino, …, serif` | 视图/面板标题、物品名、分区标题、侧栏分组与导航项 |
| `--font-body` | `Fontin, "Noto Serif SC Variable", Songti SC, …, serif` | 正文、表单、按钮（对齐官网 Fontin 正文） |
| `--font-smallcaps` | `FontinSmallCaps, "Noto Serif SC Variable", …, serif` | **仅 poe-tooltip 名称行/词缀行**（游戏内 tooltip 小型大写字形） |
| `--font-mono` | `"Cascadia Mono", "SFMono-Regular", Consolas, monospace` | 价格数字、stat ID、路径/ID、版本号 |

内嵌字体文件在 `src/renderer/src/assets/fonts/`：`cinzel-latin.woff2`（OFL）、`Fontin-{Regular,Bold,Italic}-Hinted.ttf`（exljbris）、`fontin-smallcaps-webfont.woff`（exljbris）。拉丁字形由 Cinzel/Fontin 承接，CJK 统一由内嵌 Noto Serif SC Variable 兜底（摆脱 SimSun/雅黑渲染差异），系统衬线作最终回退。

排版纪律：中文不用 `text-transform:uppercase` 与大 `letter-spacing`；标题字距 `.03em–.08em` 只用于衬线标题。

## 4. 应用骨架与导航（App.tsx / shell.css）

- 骨架：左侧栏 + 主区；标题栏含品牌区（`PotLogoMark`）+ 联盟选择 + 弹性拖拽空白 + 三语切换 + 窗口控制（`-webkit-app-region:drag`，交互控件 no-drag）。全局栏与视图头已于 2026-07-05 移除，纵向空间让给内容。
- 显示语言三语：简中 `cn` / 繁中 `tw` / English `en`（`LANGS` 登记，新增语言在此加一项 + 对应 locale 文件）。
- **导航分组**（App.tsx `NAV_GROUPS`，组标题 i18n `nav.group.*`；设置在底部独立区不入分组）：

| 组 `group` | 视图 `ViewKey` |
|---|---|
| `trade` 交易 | market 市场 / prices 物价 / history 历史 / favorites 收藏 |
| `endgame` 终局 | craftsim 模拟做装 / atlas 异界策略 / regex 正则工具 |
| `tools` 工具 | modifier 词库工作台 / l10n 汉化补丁 / fx 特效屏蔽 |
| `database` 数据库 | mods 词缀库 / skills 技能 / items 物品 / patches 官方补丁 |

导航图标为内联 SVG（`NAV_ICONS`），统一 `stroke="currentColor"`。

## 5. 双列布局纪律（硬性）

主内容在左（`minmax(0,1fr)`）、控制/列表窄栏在右（固定档），统一**左宽右窄**。参考 `.fx-layout`（gamefiles.css）与 patch/atlas 各视图布局。表单折叠区用原生 `<details>`：收起箭头朝下、展开时 border 变金线、背景 `--surface-2`、summary 右侧 `section-tag` 仅在有已选值时显示金 mono 摘要。

## 6. poe-tooltip 家族（游戏内 tooltip 100% 还原）

组件位于 `src/renderer/src/components/poe-tooltip/`，样式 `poe-tooltip.css`（金色纪律豁免区，全部游戏原色落 `--poe-*` token）。

### 6.1 组件与 variant

- `PoeTooltipSurface.tsx` / `PoeTooltipFrame.tsx`：440px 黑底容器 + variant 头框（三段切片，左右 `no-repeat` + 中段 `repeat-x`）+ variant 分隔线。
- `PoeVariant = 'normal' | 'magic' | 'rare' | 'unique' | 'gem' | 'currency'`：决定头框切片组、分隔线图、名字颜色。
- 头框 `HeadKind = 'gem' | 'single' | 'double'`：单行 34px / 双行 54px；双行按是否有基底行选择资产。
- `GemTooltip.tsx`（宝石）、`LineSegs.tsx`（行/段渲染）、`usePopupPosition.ts`（悬浮定位）、`uiManifest.ts`（UI 切片清单加载）。

### 6.2 行模型 Line / Seg 与 CSS 类对照（`src/shared/gamefiles.ts`）

`Line.k`（行语义，决定配色/对齐）：`prop`（属性，宝石左对齐 `#6e9a97`；装备/通货居中 `#7f7f7f`）/ `req`（需求）/ `sep`（分隔线）/ `desc`（描述，斜体 `#baad85`）/ `title`（分段标题）/ `mod`（词缀数值）/ `qhead`（品质标题）/ `hint`（提示）；暗金另增 `implicit` / `explicit` / `enchant` / `corrupted` / `flavour`。

`Seg`（行内片段，`LineSegs` 逐段渲染，可并存）：

| 字段 | 语义 | CSS 类 |
|---|---|---|
| `t` | 文本 | — |
| `hl:1` | 高亮段（数值白 `#ffffff` 等，配色随行类型） | `.hl` |
| `u:1` | 关键词段（下划线，颜色随文字） | `.u` |
| `v:'aug'\|'fire'\|'cold'\|'lightning'\|'chaos'` | 属性值逐值着色（被强化蓝 / 元素伤害四色） | `.v-<value>` |

对齐总则：装备/通货 tooltip 头部与全部内容行居中；宝石 tooltip property/requirements/标签行左对齐、desc/词缀/品质/hint 居中。颜色规范全表见 `doc/feat/feat_20260711_poe_tooltip_fidelity.md` §1.3，几何/对齐事实源见 `doc/research/official-item-popup-facts.json`。

### 6.3 UI 切片素材（poe2db CDN → 本地）

头框/分隔线切片为游戏原版 UI 资产，经 `pipeline/build-fx-skills`（复用缓存 + Referer 绕防盗链）一次拉取入库，运行时经 `pot-icon://r/` 协议加载，零外网请求。

- 分目录存储：`resources/fx-assets/skill-icons/`（技能图标）、`hover-art/`（宝石悬浮艺术图）、`ui/`（头框/分隔线切片 + `manifest.json`）。JSON 引用值带分类前缀（如 `skill-icons/toxicgrenade.webp`）。
- `ui/manifest.json`：逻辑名 → 裸文件名映射，`uiManifest.ts` 模块级缓存；缺素材时 header 无背景但布局不塌。

## 7. 组件惯例

- **Select**（`components/Select.tsx` + tokens.css `.ui-select*`）：自绘下拉与原生 `<select>` 同貌（金色雪佛龙 caret、暗色弹层、`.suggestions` 同视觉）。原生 `select` 全局统一金色箭头，各视图只用 `background-color` 微调底色（`background` 简写会冲掉箭头图）。
- **settings-card / toggle-row**：设置卡与开关行沿用既有 token 与质感配方（见 settings.css / gamefiles.css）。
- 词缀输入建议浮层固定双行：显示语言主行 + 英文原文 mono 副行——核实词条的安全网，不可省。
- 稀有度着色、货币图标、tooltip 结构在结果卡/收藏/Overlay 一致复用。

### 7.1 poe2-ui 官网控件套件（`styles/poe2-ui.css`）

官网 pathofexile2.com skilltree 面板的按钮/下拉/输入框素材，经 `pipeline/fetch-ui-assets`
（一次性抓取，`npm run pipeline:ui-assets`）落 `resources/fx-assets/ui-kit/` + `manifest.json`，
运行时经 `pot-icon://r/ui-kit/<file>.webp` 协议加载（该子目录已入 pot-icon `ASSET_DIRS` 白名单，
独立于 tooltip 的 `ui/` 目录，互不 prune）。CSS 直接写协议字面量 `url('pot-icon://r/ui-kit/...')`。

- **`.poe2-btn`**：general-button 三态九宫格（`border-image` slice `6 12 fill` / width `6px 12px` /
  outset `4px 8px 5px`），文字 `--gold-bright`（hover→`--fg`、active→`#6f604a`），`--font-display`。
  官方按钮字体 Optimus Princeps Semibold pot 无内置，统一用 Cinzel（`--font-display`）**近似**。
- **`.poe2-select`**：套在 `components/Select.tsx` 的 `.ui-select` 外（`<Select className="poe2-select">`）。
  触发器 select-bg 皮肤高 3rem 透明无边框；菜单黑底 + `#6f604a` 边；选项 hover/选中 金字 + 上下金边 +
  select-box-selected 花饰底 + 左侧 select-box-trim 花（`::before`）。
- **`.poe2-input`**：input-bg 九宫格（slice `8 14 fill`），focus 换 input-bg-focus 图。

**缩放约定**：控件尺寸一律 rem，根字号即整体缩放锚点；九宫格 `border-image` 天然支持任意缩放。

**使用范围（当前无页引用，2026-07-12 决策）**：官网皮肤先经全局基类换肤被否决回滚，后又经
用户实测**否决**全局官方化方向——各视图回归 app 组件风格。故该套件当前全仓无页面引用。

因此 `poe2-btn`/`poe2-select`/`poe2-select-label`/`poe2-input` 全仓已无任何页面引用；`poe2-ui.css`
文件**予以保留**（仍在 `bootstrap.tsx` 全局 import，仅规则空转，`resources/fx-assets/ui-kit/` 素材与
`pipeline/fetch-ui-assets` 亦保留），备后续游戏还原区复用；其他视图欲重新引入须先实拍评审。

### 7.2 搜索 / 过滤工具条（`styles/controls.css` 全局控件层）

**动机（2026-07-12 用户反馈）**：10 个视图的过滤条曾分裂为 8 种流派——同类过滤逻辑每页一种风格，反复返工。
遂抽全局控件层 `controls.css`（import 序在 `tokens.css` 之后、各视图样式之前，落 `App.tsx` 首条样式 import），
把跨视图基类原样上提并改用尺寸 token。**新增控件先来这里查，禁止在各视图 CSS 里再造同类样式。**

**尺寸 token（tokens.css `:root`）**：`--radius-ctl 3px`（输入框/按钮/分段按钮/tab 圆角）、
`--radius-pill 12px`（chip 胶囊圆角）、`--control-h 28px`（输入框等控件最小高度）、
`--seg-h 26px`（一级分段按钮高度，克制小于输入框）、`--fs-ctl 13px`（控件文字）、
`--fs-chip 11px`（chip 文字，一级 seg-btn 用 12px）。控件层视觉参数一律引 token，不再散落硬编码。

**层级原则（硬性，2026-07-12 二次裁决）**：

- 同页过滤控件必须有清晰视觉层级——**主分类的视觉权重必须大于其下的细分/条件**；任何"子级比父级大"都是错的（本轮返工起因：上一轮把二级条件也升成大号分段按钮，层级颠倒被否决）。
- **同类语义全 app 用同一控件**（同一种过滤逻辑不得每页一种风格）。
- **密度与比例要和谐**：一级、二级、三级控件之间的大小对比要成体系，同页并置时观感平衡。

**默认范式（从上述原则推导的推荐选型；可依据 UI/UX 审美判断偏离，偏离时须在评审里说明理由）**：

| 层级 | 默认控件 | 典型场景 | 激活写法 |
|---|---|---|---|
| 页面级分区导航（切换整页内容） | **`.tabs` / `.tabs button`**（下划线） | 版本原文/译文、词库分类页、异界八机制、补丁 tab | 子 `button.active`（下划线 + 金字 + glow） |
| 一级分类（页面主分类切换，单选） | **`.seg-btn`（可套 `.seg-group`）** 紧凑分段按钮（`--seg-h 26px`） | 物品库大组、技能库分类、物价通货/暗金物品 | `[aria-pressed='true']` 或 `.active`（金边金字 + 亮渐变） |
| 二级分类（一级之下的细分/条件，单选或多选皆可）+ 可删标签 | **`.chip`（`.chip-list`）** 小标签（明显小于一级按钮） | 物品子分类、技能属性、物价分类条、词缀库基底、特效技能筛选、可删过滤标签 | `[aria-pressed='true']` 或 `.active`（金字金边，激活态已上提基类） |

> 选型由 UI/UX 判断从层级原则推导，规范存在的目的是防止"每页一种风格"，**不是取代设计判断**。上表是默认起点，不是死条文；一级 > 二级的层级关系与"同类同控件"才是不可违背的硬性要求。

- **搜索框统一用 `.input`**，标准宽 **240px**（物品/技能用 `{view}-search` 宽度类，物价用内联 `style`）；
  原本 flex 撑满的（如特效页 `.fx-skill-toolbar .input`）保持 flex，不强改。
- 其它基类：`.btn`（含 `.primary/.ghost/.small/.sm`）、`.select`、`.icon-btn`、`.field-row/.range-row/.quick-zero`、
  `.filter-section`（`<details>` 手风琴）、`.suggestions/.suggestion`、`.ornate` 角饰面板——全部在 `controls.css`。
- **组合类保留视图专属布局/钩子**：如词缀库基底按钮 `chip craft-base-btn`（chip 管观感，craft-base-btn 管分组/测试定位；二级降级后仍用 `.active` 作测试钩子）、
  词库/补丁/异界 tab 用 `tabs {view}-tabs`（tabs 管观感，视图类管间距/换行/计数）。
- **金色纪律不破**：选中态一律金色系（`--gold`/`--gold-bright` + 暗金渐变），不引入饱和红绿蓝。
- 可删标签度量对齐 chip（圆角 `--radius-pill`、字号 `--fs-chip`）但保留自身激活观感的特例：做装 `.cs2-tag-filter`（已选过滤 chip 用金底金字 + × 删除）。

