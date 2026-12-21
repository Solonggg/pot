# Pot UI 设计规范

> 状态：现行。作者：wangjie。适用范围：主窗口、Overlay 和后续新增视图。

本文定义界面改动必须保持的视觉语言、布局、组件语义和验收标准。运行时取值的唯一事实源是 `desktop/src/renderer/src/styles/tokens.css`；本文与代码冲突时，以代码和视觉验证结果为准，并同步修正文档。

## 设计原则

- **简洁高效的浅色工坊**：桌面端采用**唯一一套浅色主题**（素石浅灰画布 `#F2F4F7` + 纯白卡片 `#FFFFFF` + 克制深古铜强调 `#9A6118`），去掉厚重暗黑渐变、噪点纹理和复古装饰角，突出数据与操作效率。
- **游戏还原域独立保真**：物品/技能/通货 tooltip（`.poe-tt`）、模拟做装物品卡（`.cs2-card`）、游戏内悬浮 HUD（`.nav-hud` / `.craft-hud-surface` / `.hud-root`）、异界效果图（`.game-shot`）、过滤器地面掉落预览（`.flt-ground`）与天赋树星盘画布（`.bd-passive-mini-wrap` / `.pt-*`）独立保留 PoE2 原版深色与游戏字体，确保玩家肌肉记忆不受影响。
- **信息密度优先**：留白克制、层次清晰，不以装饰性留白、巨型标题或动画牺牲单屏信息量。
- **命名自明，默认零补充说明**：用简洁明了的控件、标题和标签命名直接表达页面元素，严禁在卡片头、开关项、表单项或页脚堆砌说明段、副文案、括号注释或实现思路（如“零浮层·纯原生”“基于本地缓存离线计算”“自动展开 N 态”等）。除非缺少说明会导致误操作、功能不可发现（如高风险后果、不可推断的快捷键、真实错误/阻断提示）或法律免责，否则不添加任何补充说明。
- **语义一致**：同一种操作使用同一个组件；新页面先组合现有 tokens、控件和布局，不复制一套局部样式。
- **状态完整**：交互控件必须覆盖与其行为相关的 hover、active、focus-visible、disabled、loading、empty 和 error 状态。

## 视觉可信来源

| 优先级 | 来源 | 用途 |
|---|---|---|
| 1 | 游戏内截图与原始 UI 资产 | tooltip、稀有度、物品和通货表现 |
| 2 | `pathofexile2.com` | 官网技能树与天赋星盘事实 |
| 3 | `pathofexile.com/trade2` | 交易与装备 tooltip 交互参考 |
| 4 | poe2db | 游戏数据、三语内容和原始资产镜像 |

官网和交易站是两个不同来源，不得混称。原始调研证据在 `doc/research/evidence/`。

## Design Tokens

功能代码和视图 CSS 应引用语义变量，禁止另起一套主题变量。只有无法复用且具有明确新语义的值，才可以进入 `tokens.css`。

### 颜色（单一浅色工坊主题）

| 语义 | Token | 取值 |
|---|---|---|
| 页面最深画布 | `--bg-deep` | `#f2f4f7` |
| 页面次级画布 | `--bg` | `#f5f6f8` |
| 一级卡片表面 | `--surface` | `#ffffff` |
| 二级嵌套表面 | `--surface-2` | `#f8f9fb` |
| 悬停表面 | `--surface-hover` | `#f1f3f6` |
| 主强调（深古铜琥珀） | `--gold` / `--gold-bright` / `--gold-dim` | `#9a6118` / `#7a4b0e` / `#b5823b` |
| 强调浅底与边线 | `--gold-soft` / `--gold-line` | `rgba(154, 97, 24, 0.09)` / `#decba8` |
| 默认边框与细分隔线 | `--border` / `--border-soft` | `#e2e5eb` / `#eceef2` |
| 文字阶梯 | `--fg` / `--fg-2` / `--muted` / `--faint` | `#111827` / `#374151` / `#6b7280` / `#9ca3af` |
| 成功、警告、危险 | `--success` / `--warn` / `--danger` | `#15803d` / `#b45309` / `#b91c1c` |
| 轻阴影 | `--card-shadow` | `0 1px 2px rgba(15, 23, 42, 0.04)` |

颜色纪律：

- 普通界面使用上述浅灰、纯白、深灰文字与深古铜强调体系，不新增饱和红绿蓝作为装饰色。
- `--success`、`--warn`、`--danger` 只表达状态或盈亏语义，不承担品牌强调。
- 稀有度色是浅底高可读领域语义：`--rarity-normal`、`--rarity-magic`（`#3b4cca`）、`--rarity-rare`（`#946c00`）、`--rarity-unique`（`#b45309`），禁止挪作普通 UI 配色。
- 做装领域色同为领域语义（定义见 `tokens.css` 做装段）：`--craft-prefix` / `--craft-suffix`（前后缀强调）、`--craft-ess` / `--craft-des` 系（精华青 / 渎灵绿）、`--affix-fracture` / `--affix-desecrate` / `--affix-essence` 系（词缀来源徽标），禁止挪作普通 UI 配色。
- `components/poe-tooltip/poe-tooltip.css` 是游戏还原域，使用 `--poe-*` 原色，不受普通界面颜色纪律限制。

### 主题与局部深色游戏还原域

- 桌面端**已去除深色主题切换**，不再提供「设置 → 外观」深浅切换器，`tokens.css` 的 `:root` 直接输出唯一浅色主题。
- 历史 `settings.json` 中的 `theme` 字段保留可选兼容读取，但渲染层不再写入 `data-theme`。
- 白卡片内部嵌套子区块优先使用 `--surface-2`（`#f8f9fb`）拉开层级，输入框/下拉触发器用 `--field-bg`（`#ffffff`），不再用 `color-mix(in srgb, var(--well) ...)` 制造发脏的灰底。
- 需要保持 PoE 原版深色画面的游戏还原区域，统一挂入 `tokens.css` 的局部深色作用域选择器：
  `:is(.poe-tt, .cs2-card, .cs2-tip, .nav-hud, .craft-hud-surface, .game-shot, .hud-root)`。新增模拟游戏画面的区域时，将其根类加入该作用域列表。

### 字体

| Token | 用途 |
|---|---|
| `--font-display` | 桌面主界面标题、导航、卡片头（系统现代无衬线栈，清晰锐利） |
| `--font-body` | 正文、按钮、表单、表格（系统现代无衬线栈） |
| `--font-smallcaps` | 仅用于 `.poe-tt` 与 `.game-shot` 名称行和词缀行（内嵌 FontinSmallCaps） |
| `--font-mono` | 价格、概率、ID、路径、版本号和对齐数字 |

在局部深色游戏还原域内，`--font-display` 与 `--font-body` 自动切回内嵌 `Cinzel` / `Fontin` / `Noto Serif SC Variable`，确保物品和技能 tooltip 100% 保持原版游戏观感。中文正文不得使用 `text-transform: uppercase`。

### 控件尺寸

| Token | 语义 |
|---|---|
| `--radius-ctl: 6px` | 输入、按钮、分段控件和嵌套子块圆角 |
| `--radius-card: 8px` | 一级卡片、表格容器、弹层圆角 |
| `--radius-pill: 999px` | chip 标签、进度条和状态胶囊圆角 |
| `--control-h: 30px` | 输入框、按钮与下拉基础高度 |
| `--seg-h: 28px` | 一级分类分段按钮高度 |
| `--fs-ctl: 13px` | 控件正文 |
| `--fs-chip: 11px` | 二级标签 |
| `--page-pad: 16px` / `--page-pad-r: 7px` | 页面四周留白（右侧扣掉 `.view` 9px 滚动条） |
| `--block-gap: 10px` | 面板、卡片、分栏与工具栏间距 |

## 应用骨架

当前产品是桌面端，不以移动端断点为目标：

- 主窗口最低尺寸 1120×720，默认 1440×900，初始窗口背景 `#F2F4F7`。
- `shell.css` 定义 188px 侧栏（`#F9FAFB`）、44px 纯白标题栏和 `#F2F4F7` 主内容滚动区。
- 标题栏依次放置品牌、联盟选择、拖拽空白、语言切换和窗口按钮。语言切换选项为 繁體中文 / 简体中文 / English，各用自己的语言书写。
- 窗口底部不放状态栏，版本号在设置页「系统说明」里。
- 主导航分工具（实时物价、热门 Build、做装工坊、正则工具、过滤器、异界、补丁工具、特效屏蔽）与数据库（词缀、技能、物品、官方公告）两组；设置固定在侧栏底部。侧栏选中态采用柔和浅古铜胶囊（`--gold-soft`），去掉发光竖条与文字阴影。
- `.view` 是页面滚动边界，页面内部不得再让整个窗口出现第二套主滚动条。

新增全局功能入口先判断是否属于已有导航域；不要为了单一功能新增一级导航组。

## 页面布局

页面优先复用以下模式：

| 模式 | 用途 | 规则 |
|---|---|---|
| 单列工具页 | 补丁工具等 | 合理限宽（如 `minmax(520px, 720px)`），内容区自身滚动 |
| 主从视图 | 热门 Build、官方公告、做装盈利推荐 | 左侧主列表或正文，右侧详情/目录；选中态清晰 |
| 双列工作区 | 做装、正则、过滤器、异界、特效、设置 | 左宽右窄；主内容 `minmax(0, 1fr)`，控制栏固定档 |
| 工具栏 + 网格/表 | 物品、技能、词缀、物价 | 工具栏可换行，卡片/表格容器承担剩余高度 |
| Drawer / Popover / Modal | 购买交接、PoB2 导入、维度弹层 | 纯白高对比浮层配现代轻阴影，焦点与 Esc 行为明确 |

放在带边框面板里的表格不再画左右竖线和表头上方的横线，只保留表头浅灰底、行分隔线和底线。视图专属 CSS 只负责布局组合和领域表现，不重新定义 `.btn`、`.input`、`.tabs`、`.seg-btn`、`.chip` 等基础控件。

## 组件层级

### 基础控件

事实源是 `styles/controls.css` 和 `components/`：

- `.input`、`.select`、`Select.tsx`
- `.btn` 及 `.primary`、`.ghost`、`.small`、`.sm`
- `.icon-btn`
- `.tabs`、`.seg-btn`、`.chip`
- `.field-row`、`.range-row`、`.filter-section`
- `.switch`、`Switch.tsx`（布尔选项统一用开关滑块；`type="checkbox"` 只用于列表/网格的多选勾选，如特效页技能网格）
- `Pager.tsx`

禁止在视图 CSS 中复制同类控件。若视图 CSS 需要覆写 `.input`/`.select` 的宽度，务必使用双类选择器（如 `.input.cw-price-inp`）以规避 Vite 分包 CSS 顺序差异。

### 导航和过滤层级

| 层级 | 组件 | 示例 |
|---|---|---|
| 页面第一层页签 | `PageTabs`（`.tabs.page-tabs`） | 做装工坊三页签、异界对象、物价类型、正则场景、物品大组、技能分类 |
| 页面内分区 | `.tabs` | 公告的原文/译文 |
| 一级分类 | `.seg-btn` | 阶段筛选、探险页的碑牌/遗物/符文/岛屿传言 |
| 二级条件或可删标签 | `.chip` | 子分类、属性、基底和已选条件 |

同页出现时必须保持 页签 > `.seg-btn` > `.chip` 的视觉层级，不能让子级比父级更大或更醒目。

页面第一层页签统一用 `PageTabs`：
- 放在页面最上方，可选 20–22px 游戏图标；选中项采用简洁 2px 底部主色指示线与加粗文字，去掉厚重光晕。
- 页面的搜索框、同步按钮、统计放在页签行右侧（统计在搜索框前），不单独占一行。

### 领域组件

- `PoeTooltipSurface` / `PoeTooltipFrame`：物品、宝石和通货深色游戏 tooltip 外壳。
- `ItemCard`：交易结果、收藏和 Overlay 共用的物品详情。
- `SidebarPatchDock`：侧栏底部全局补丁入口（汇总异界、补丁工具、特效屏蔽未应用改动，一键全量写入与还原）。
- `PurchaseDrawer`：购买交接流程。

领域组件可以使用领域色和特殊结构，但不得反向改变全局控件语义。

### 暂停使用的官网控件皮肤

`styles/poe2-ui.css` 和 `shared/assets/ui-kit/` 是保留的实验素材，目前没有页面应默认使用 `.poe2-btn`、`.poe2-select` 或 `.poe2-input`。

## 交互与内容状态

- 可点击元素必须有 hover 和按下反馈；键盘操作必须有 `focus-visible`。
- disabled 同时禁止操作并降低视觉权重，不能只改颜色。
- 异步主操作显示进行中状态并防止重复提交；错误信息放在操作上下文附近。
- 列表和数据面板必须区分加载、空数据、筛选无结果和请求失败。
- 删除、覆盖和应用游戏补丁等高风险动作必须明确结果与恢复路径。
- 图标使用现有 SVG 或资源图标，不使用表情符号代替功能图标。
- 文案面向玩家，不展示实现模型、内部版本、求解器指标或调试信息。
- `Switch` 默认只传简洁的 `label`，不挂 `hint`；卡片和面板标题下不默认跟 `<p>` 说明段，控件名本身须自明。

## 动效与可访问性

- 动效只用于状态变化，通常在 120–200ms 内；避免无限循环、视差和大面积位移动画。
- `prefers-reduced-motion: reduce` 下关闭非必要过渡。
- 主文字、操作标签和焦点环必须在浅色表面上清晰可见；`--faint` 只用于非关键元信息。
- 图标按钮必须提供 `aria-label`；tab、选择和可切换按钮使用正确的 `role`、`aria-selected` 或 `aria-pressed`。
- 简中、繁中和英文都要验证截断、换行和控件宽度，不能只按中文长度设计。

## 新功能执行流程

1. 从现有页面模式中选择布局，不先创建新视觉语言。
2. 从 `tokens.css`、`controls.css` 和 `components/` 组合界面。
3. 页面特殊样式留在视图 CSS；只有稳定复用的语义才上提全局。
4. 补齐交互、加载、空、错误和禁用状态。
5. 运行类型检查和相关测试，再用 `POT_SHOT` 在目标视图截图核验。

## UI 验收清单

- [ ] 没有新增可被现有 token 替代的颜色或全局控件样式。
- [ ] 单一浅色主题下全视图清晰高对比；不存在残留的深色硬编码或 `data-theme` 分支。
- [ ] 游戏还原域（物品/技能/通货 tooltip、做装卡片、悬浮 HUD、星盘画布、掉落预览）完整保留深色原版观感。
- [ ] 页面在 1120×720 最小窗口和 1440×900 默认窗口下不溢出、不遮挡。
- [ ] 简中、繁中、英文的关键控件不截断重要信息。
- [ ] 页面元素命名简洁自明，没有冗余的说明段、开关副文案、括号注释或实现思路暴露。
- [ ] 主操作、危险操作、禁用、加载、空和错误状态清楚。
- [ ] 键盘焦点可见，图标按钮有可访问名称。
- [ ] `npm run typecheck`、相关测试和 `POT_SHOT` 视觉核验通过。

## 参考

- `desktop/src/renderer/src/styles/tokens.css`
- `desktop/src/renderer/src/styles/shell.css`
- `desktop/src/renderer/src/styles/controls.css`
- `desktop/src/renderer/src/components/`
- `desktop/src/renderer/src/components/poe-tooltip/`
- `desktop/src/renderer/src/App.tsx`
- `desktop/src/main/index.ts`
- `doc/research/evidence/tooltip/official-item-popup-facts.json`
- `doc/research/evidence/poe2-skilltree-ui/`
