# Pot UI 设计规范

> 状态：现行。作者：wangjie。适用范围：主窗口、Overlay 和后续新增视图。

本文定义界面改动必须保持的视觉语言、布局、组件语义和验收标准。运行时取值的唯一事实源是 `desktop/src/renderer/src/styles/tokens.css`；本文与代码冲突时，以代码和视觉验证结果为准，并同步修正文档。

## 设计原则

- **PoE2 语境**：暖黑基底（默认）、金属金、衬线字和游戏 tooltip 结构服务于玩家认知，不套通用 SaaS 皮肤。另有浅色主题（见下文「主题」），只换底色与强调色的深浅，不换组件和布局。
- **信息密度优先**：暗黑奇幻是视觉语言，不以大留白、巨型标题或装饰动画牺牲单屏信息量。
- **语义一致**：同一种操作使用同一个组件；新页面先组合现有 tokens、控件和布局，不复制一套局部样式。
- **玩家肌肉记忆优先**：稀有度色、通货图标、物品 tooltip 结构不重新解释或柔化。
- **状态完整**：交互控件必须覆盖与其行为相关的 hover、active、focus-visible、disabled、loading、empty 和 error 状态。

## 视觉可信来源

| 优先级 | 来源 | 用途 |
|---|---|---|
| 1 | 游戏内截图与原始 UI 资产 | tooltip、稀有度、物品和通货表现 |
| 2 | `pathofexile2.com` | 官网整体视觉和技能树控件事实 |
| 3 | `pathofexile.com/trade2` | 交易与装备 tooltip 交互参考 |
| 4 | poe2db | 游戏数据、三语内容和原始资产镜像 |

官网和交易站是两个不同来源，不得混称。原始调研证据在 `doc/research/evidence/`。

## Design Tokens

功能代码和视图 CSS 应引用语义变量，禁止另起一套主题变量。只有无法复用且具有明确新语义的值，才可以进入 `tokens.css`。

### 颜色

| 语义 | Token | 深色值（浅色值见「主题」） |
|---|---|---|
| 页面最深背景 | `--bg-deep` | `#17130e` |
| 页面背景 | `--bg` | `#1d1913` |
| 一级表面 | `--surface` | `#26211a` |
| 二级表面 | `--surface-2` | `#2d2720` |
| 悬停表面 | `--surface-hover` | `#362f26` |
| 主金色 | `--gold` | `#c4a86f` |
| 高亮金色 | `--gold-bright` | `#ffe49c` |
| 弱化金色 | `--gold-dim` | `#9c7c45` |
| 金色边线 | `--gold-line` | `#5f4d31` |
| 默认边框 | `--border` | `#463c2e` |
| 主文字 | `--fg` | `#f7eed7` |
| 次级文字 | `--fg-2` | `#d4c7a0` |
| 提示文字 | `--muted` | `#aaa293` |
| 最弱文字 | `--faint` | `#928a7b` |
| 成功、警告、危险 | `--success` / `--warn` / `--danger` | `#6fa877` / `#c08a3e` / `#a8423c` |

颜色纪律：

- 普通界面文字、边框和选中态只使用上述暖黑、文字和金色体系，不新增饱和红绿蓝作为装饰色。
- `--success`、`--warn`、`--danger` 只表达状态，不承担品牌强调。
- 稀有度色是领域语义：`--rarity-normal`、`--rarity-magic`、`--rarity-rare`、`--rarity-unique`，禁止挪作普通 UI 配色。
- 做装领域色同为领域语义（定义见 `tokens.css` 做装段）：`--craft-prefix` / `--craft-suffix`（前后缀强调）、`--craft-ess` / `--craft-des` 系（精华青 / 渎灵绿 UI 强调）、`--affix-fracture` / `--affix-desecrate` / `--affix-essence` 系（词缀来源徽标还原色），禁止挪作普通 UI 配色。
- `components/poe-tooltip/poe-tooltip.css` 是游戏还原域，可使用 `--poe-*` 原色，不受普通界面金色纪律限制。

### 主题

设置 → 外观可选深色（默认）或浅色，写在 `<html data-theme>` 上；截图用 `POT_SHOT_ARGS='&theme=light'`。

- 深色主题 2026-09-27 评审后整体提亮为「暖炭」（上表取值）。
- 浅色主题是 2026-09-27 定稿的「纸白中性」加强版：白色面板、浅灰页面底、近黑正文，强调色为琥珀棕 `#8a5a12`。取值在 `tokens.css` 的 `:root[data-theme='light']` 块。
- 选中态统一加底色（`.chip` 选中为强调色 16% 底 + 强调色边线）；浅色主题下侧栏、页签、chip 的选中项再加粗文字与边线、去掉辉光（`shell.css` 末尾）。
- 视图 CSS 只引用变量，不写死深色值：
  - 控件底用 `--field-bg`（输入、下拉）、`--chip-bg`；按钮用 `--btn-bg` / `--btn-primary-bg` 等；弹层、标题栏、侧栏、抽屉各有专用变量。
  - 深浅不同的底和阴影用 `color-mix(in srgb, var(--well|--lift|--shadow|--gold) N%, transparent)`，两套主题自动适配。
- 游戏还原区（`.poe-tt` 物品 tooltip、`.cs2-card` 做装物品卡片、`.cs2-tip`）在浅色主题下仍用深色变量和游戏原色。新增模拟游戏画面的区域时，把选择器加入 `tokens.css` 深色块的选择器列表。
- 稀有度与做装领域色在浅色主题下换同色系深色版（如魔法蓝 `#4b4bc8`、稀有黄 `#857000`），保证浅底可读；游戏还原区不受影响。
- 正则速取浮层是叠在游戏上的独立窗口，不跟随主题。

### 字体

| Token | 用途 |
|---|---|
| `--font-display` | 页面分区、面板标题、导航和物品名称 |
| `--font-body` | 正文、按钮和表单 |
| `--font-smallcaps` | 仅用于 poe-tooltip 名称行和词缀行 |
| `--font-mono` | 价格、ID、路径、版本号和对齐数字 |

拉丁字形使用项目内嵌的 Cinzel、Fontin 与 Fontin SmallCaps，中文由 Noto Serif SC Variable 兜底。中文正文不得使用 `text-transform: uppercase`；大字距仅用于短标题和导航标签。

### 控件尺寸

| Token | 语义 |
|---|---|
| `--radius-ctl: 3px` | 输入、按钮、tab 和面板控件圆角 |
| `--radius-pill: 12px` | chip 圆角 |
| `--control-h: 28px` | 输入框和图标按钮基础高度 |
| `--seg-h: 26px` | 一级分类分段按钮高度 |
| `--fs-ctl: 13px` | 控件正文 |
| `--fs-chip: 11px` | 二级标签 |

新增间距优先复用相邻同类组件的现行尺寸。项目尚未建立完整 spacing token，不要仅为一次页面改动扩充抽象；当同一新间距在三个以上独立场景稳定复用时，再提升为全局 token。

## 应用骨架

当前产品是桌面端，不以移动端断点为目标：

- 主窗口最低尺寸 1120×720，默认 1440×900。
- `shell.css` 定义 198px 侧栏、42px 标题栏和主内容滚动区。
- 标题栏依次放置品牌、联盟、拖拽空白、语言切换和窗口按钮。语言切换与联盟选择同款下拉（无边框、金色文字），选项为 繁體中文 / 简体中文 / English，各用自己的语言书写（2026-09-27 画布评审）。
- 窗口底部不放状态栏（2026-09-27 去掉），版本号在设置页「系统说明」里。
- 主导航分工具（实时物价、模拟做装、正则工具、异界策略、补丁工具、特效屏蔽）与数据库两组；设置固定在侧栏底部。
- `.view` 是页面滚动边界，页面内部不得再让整个窗口出现第二套主滚动条。
- 页面骨架间距统一（2026-09-27）：页面四周留白 `--page-pad` 12px（右侧 `--page-pad-r` 3px，加上 `.view` 预留的 9px 滚动条宽度），面板、卡片、分栏、工具栏与内容之间 `--block-gap` 6px。新页面的外层布局一律引用这三个变量。

新增全局功能入口先判断是否属于已有导航域；不要为了单一功能新增一级导航组。

## 页面布局

页面优先复用以下模式：

| 模式 | 用途 | 规则 |
|---|---|---|
| 单列工具页 | 设置、简单列表 | 页面统一内边距，内容区自身滚动 |
| 主从视图 | 搜索结果、收藏、补丁 | 左侧主列表或内容，右侧详情；选中状态必须清晰 |
| 双列工作区 | 做装、汉化、特效 | 左宽右窄；主内容 `minmax(0, 1fr)`，控制栏固定档 |
| 工具栏 + 内容 | 物品、技能、词缀、物价 | 工具栏可换行，内容区承担剩余高度 |
| Drawer / Popover | 购买交接、选择和建议 | 不遮挡关闭入口，焦点与 Esc 行为明确 |

放在带边框面板里的表格不再画左右竖线和表头上方的横线，只保留行分隔线和底线，避免与面板边框叠成两条线（2026-09-27 画布评审）。表格本身就是页面容器时（如物价表），保留外框。

双列页面统一左宽右窄。视图专属 CSS 只负责布局组合和领域表现，不重新定义 `.btn`、`.input`、`.tabs`、`.seg-btn`、`.chip` 等基础控件。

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

禁止在视图 CSS 中复制同类控件。确需扩展时，先判断是基础组件的新语义，还是仅当前页面的布局钩子。

### 导航和过滤层级

| 层级 | 组件 | 示例 |
|---|---|---|
| 页面第一层页签 | `PageTabs`（`.tabs.page-tabs`） | 异界策略对象、物价类型、正则场景、物品大组、技能分类 |
| 页面内分区 | `.tabs` | 公告的原文/译文 |
| 一级分类 | `.seg-btn` | 探险页的石板词缀/岛屿传言 |
| 二级条件或可删标签 | `.chip` | 子分类、属性、基底和已选条件 |

同页出现时必须保持 页签 > `.seg-btn` > `.chip` 的视觉层级，不能让子级比父级更大或更醒目。

页面第一层页签统一用 `PageTabs`（2026-09-27 画布评审）：
- 放在页面最上方，每项前带 22px 游戏图标（取自 `shared/assets`；没有合适图标的项只写文字），不同类的页签之间可加竖分隔线。
- 不画整行底线，采用「底光」（2026-09-27 画布评审方案 A）：未选中无标记；选中项自下而上一层淡金光晕 + 底部 2px 金线，hover 为更淡的光晕。
- 页面的搜索框、同步按钮、统计放在页签行右侧（统计在搜索框前），不单独占一行。

### 领域组件

- `PoeTooltipSurface` / `PoeTooltipFrame`：物品、宝石和通货 tooltip 外壳。
- `ItemCard`：交易结果、收藏和 Overlay 共用的物品详情。
- `GamePatchStatusCard` / `GamePatchActions`：汉化与特效页的补丁状态和操作。
- `PurchaseDrawer`：购买交接流程。

领域组件可以使用领域色和特殊结构，但不得反向改变全局控件语义。

### 暂停使用的官网控件皮肤

`styles/poe2-ui.css` 和 `shared/assets/ui-kit/` 是保留的实验素材，目前没有页面应默认使用 `.poe2-btn`、`.poe2-select` 或 `.poe2-input`。重新引入前必须基于实际页面截图单独评审，不能全局换肤。

## 交互与内容状态

- 可点击元素必须有 hover 和按下反馈；键盘操作必须有 `focus-visible`。
- disabled 同时禁止操作并降低视觉权重，不能只改颜色。
- 异步主操作显示进行中状态并防止重复提交；错误信息放在操作上下文附近。
- 列表和数据面板必须区分加载、空数据、筛选无结果和请求失败。
- 删除、覆盖和应用游戏补丁等高风险动作必须明确结果与恢复路径。
- 图标使用现有 SVG 或资源图标，不使用表情符号代替功能图标。
- 文案面向玩家，不展示实现模型、内部版本或调试信息。

## 动效与可访问性

- 动效只用于状态变化，通常在 120–200ms 内；避免无限循环、视差和大面积位移动画。
- `prefers-reduced-motion: reduce` 下关闭非必要过渡。
- 主文字、操作标签和焦点环必须在当前表面上清晰可见；`--faint` 只用于非关键元信息。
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
- [ ] 深色与浅色两套主题都截图核验；视图 CSS 没有写死只适合深色的颜色。
- [ ] 页面在 1120×720 最小窗口和 1440×900 默认窗口下不溢出、不遮挡。
- [ ] 简中、繁中、英文的关键控件不截断重要信息。
- [ ] 主操作、危险操作、禁用、加载、空和错误状态清楚。
- [ ] 键盘焦点可见，图标按钮有可访问名称。
- [ ] Overlay 不启用噪点层，主窗口的滚动边界稳定。
- [ ] tooltip 使用对应 variant、行模型和领域色，没有被普通 UI 颜色覆盖。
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

