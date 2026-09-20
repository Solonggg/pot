# Pot × Astryx 迁移对照原型

> 作者：wangjie。状态：方向评审中，未接入正式代码。
> 用途：验证「改用 Astryx + gothic 基座」这个决定的真实视觉与工程后果，对照 `../ui-redesign-prototype/`（保留 PoE2 视觉语言的方案 C）。

启动：`npm --prefix scratchpad/astryx-prototype run dev`，访问 `http://localhost:5178/?page=market|prices`。
截图在 `shots/`。

## 一、已验证可行

| 项 | 结果 |
|---|---|
| 基座接入 | `astryx init` + `astryx theme add gothic`，主题引 gothic-dense，层序 reset → tailwind → astryx → 主题 → app |
| 构建 | `vite build` 通过；StyleX 插件排在 React 前 |
| 壳 | AppShell + SideNav 承载 pot 的四组 15 项导航 + 底部设置，1120×720 下 16 项全可见 |
| 页面 | 市场搜索（主区 + 右面板 380）、实时物价（填满 + 表格）两页可运行 |
| 布局硬规则 | 裸 HTML 布局 0、内联样式 0、裸像素 0、样式漏 @layer 外 0、xstyle 内联对象 0 |

右面板固定 380 需要 `stylex.create({panel:{flexShrink:0,flexGrow:0}})` 传 `xstyle`，组件本身没有 shrink prop。

## 二、硬前置：React 19

`@astryxdesign/core@0.6.2` 的 peer 要求 `react >= 19.0.0`，pot 现在是 18.3.1。
迁移前必须先升 React 19，并回归 Electron 渲染层、zustand、@testing-library/react。本原型直接用 React 19。

## 三、视觉后果（已在截图里看到）

| 项 | gothic-dense | pot 现行 | 原型实际表现 |
|---|---|---|---|
| 底色 / 文字 | 冷灰 `#101314` / `#E8F1F6` | 暖黑 `#100d09` / `#f1e4c2` | 已变冷灰 |
| 主色 | 界面无色相主色，accent 指向文字色 | 金色 `#ac9563` 主按钮 | 「搜索」「立即同步」是灰底按钮，金色消失 |
| 字体 | 系统字体栈 | Cinzel / Fontin 衬线 | 衬线消失 |
| 字号 | 界面只用 12/14/16/20 | 11/13/15/16 | 密度低一档 |

`theme/README.md` 的「不许做的」写死两条：不在 app 里自写 `defineTheme`、不加第二条 `extends` 链。
所以 pot **不能在自己项目里建「暖黑 + 金」主题层**；要改取值只能改基座共享的 `gothic-dense/`。

## 四、未解缺口：PoE 领域语义色

稀有度（普通 / 魔法 / 稀有 / 传奇）、做装前后缀、精华 / 渎灵、词缀来源色是玩家肌肉记忆，
gothic 的十色相分类色不承载这些语义，硬规则又禁止裸色值。
原型在市场搜索右面板用 Badge 的 neutral/blue/yellow/orange 做了近似映射，**颜色对不上游戏**，
正式方案要走 `npx astryx gap-report` 提缺口。

`components/poe-tooltip/` 按约定维持原状，不在迁移范围内。

## 五、design-check 结论

`node <design模块>/scripts/design-check.mjs .`

- 静态检查：**失败**，248 条裸色值全部落在主题产物文件（`src/themes/gothic/gothicTheme.ts`、`gothic-dense.css`、`theme.template.ts`）。
  这些是主题事实源本身，基座 preview 把主题放在项目 src 之外才不被扫到；原型为自包含复制进了 `src/themes/`，属工程布局导致的误报。
  四条布局规则在本原型自写的 4 个文件里 0 违规。
- 渲染检查：未执行（需 `--url` 与场景清单）。
- 视觉评审：已看图，结论见第三节。

## 六、模板起手（2026-09-20 补做）

第一轮两页是手写组件拼的，跳过了 workflow.md 规定的「build → template → skeleton → component」第二三步。
`astryx build` 回了「No page template fits」，这句被当成了跳过模板的许可；但同一份文档第三步写明没有整页匹配时要
`--skeleton` 看近似页面骨架再放 block，build 自己也列了 BLOCKS。补跑 `astryx template --list --type page` 后，
53 个页面模板里有直接对得上的形状：

| pot 页面 | 模板 | 模板自带、手写版没有的能力 |
|---|---|---|
| 市场搜索 | `table-filter`（Filterable Table） | token 筛选条 + 可删条件标签、结果计数与 Clear all、列筛选弹层、保存视图、View options、分组表格、可调详情面板 |
| 实时物价 | `table-page`（Searchable Table） | 页头记录级事实块、范围切换、全文搜索、列排序与筛选、随筛选重算的汇总 |
| 设置 | `settings-sidebar` / `settings` | 待验 |
| 搜索结果 / 我的收藏 | `table-inbox`（Inbox Table） | 两栏列表 + 阅读面板，分隔条可拖 |
| 词缀 / 技能 / 物品 | `card-grid` 或 `table-grouped` | 待验 |

`form-two-column` 试过但不适用：它是居中 1100 宽的营销联系表单（插图 + 卡片），不是桌面工具的高密度条件页。

12 页均已从模板起手、注入后改数据与文案；模板原件消化完即删除（需要时按上表重新 `npx astryx template <name>` 注入）。
技能 / 物品 / 特效屏蔽三页同构，抽出 `pages/grid-page.tsx` 共用，只换数据与右面板。

### 壳也漏了对齐（同日补）

workflow.md 写的是「壳……改自 shell-side-nav 或 shell-top-nav」，第一轮却直接照抄了参考实现
`preview/src/apps/side.tsx`。注入 `shell-side-nav`（模板真名，显示名是 Side Nav）对照后，手抄版有四处偏差：

| 偏差 | 模板写法 | 已修 |
|---|---|---|
| 导航项图标套了三层 `NavIcon`+`Icon`，每项顶着圆形徽章 | `icon` 直接收 IconType，`NavIcon` 只给 SideNavHeading | 是 |
| 导航项右侧无状态位 | `endContent` 可挂 StatusDot / MoreMenu | 是，市场汉化挂待校准数、实时物价挂同步态 |
| 页面结构手拼 Section 页头 + HStack 主区 + stylex `flexShrink:0` 撑右面板 + 手插 Divider | `Layout` 五槽 header / start / content / end / footer，`contentWidth` 封顶，`defaultHasDividers` 自动分隔线 | 是，market 已改写；stylex hack 删除 |
| 分组固定不可折 | `SideNavItem` 支持 `collapsible`，分组本身可带子项 | 否，pot 现状是固定分组，保留；需要时可换 |

`Layout` 的 `contentWidth` 正是布局契约里「表单封顶 640、混合内容 960」的落点，手写版完全没有这一层。

## 七、12 页模板对照表

> 2026-09-20 更新：市场搜索、市场汉化、搜索历史、我的收藏四项功能已下线；Overlay 查价随后一并下线。
> 12 页全部按模板做出可运行原型，路由见 `?page=<name>`，截图在 `shots/<page>-<宽度>.png`。

模板真名用 `npx astryx search <词>` 查得，和列表显示名不一致。「已做」指已注入或已实现，其余是待注入的判断。

| # | 页面 | 模板（真名） | 模板自带、pot 正好要的能力 | pot 必须保住的细节 | 状态 |
|---|---|---|---|---|---|
| 1 | 实时物价 | `table-page` | 页头记录级事实块、范围切换、全文搜索、列排序筛选、随筛选重算的汇总 | 通货 / 暗金进页头分页；同步状态与「立即同步」进页头；行高 32 | 已完成 |
| 2 | 模拟做装 | 不用整页模板，只取 Layout 五槽 | —— | **保留现行 chip 矩阵**：14 行类别一屏全览、一击直达，选完按右上角折叠成一行摘要（基底 + 物等），词缀区随即拿到全部空间；前后缀两列行式勾选；方案面板固定右侧 380 | 已完成 |
| 3 | 异界策略 | `detail-page`（Order Detail） | 摘要页头 + 重复条目列表 + 汇总块 + 右 rail | 8 个玩法进页头分页；概述与推荐组合在主区封顶 960，推荐组合保留卡片；我的策略、想要 / 排除词缀、仓库过滤串在右面板 | 已完成 |
| 4 | 正则工具 | `editor`（Page Editor） | 三窗格创作区：源面板 + 实时画布 + 随选中项重定向的检查器 | 场景分区进页头分页；条件组（卡片）与测试预览在主区；搜索串、复制、收藏公式、已收藏在右面板 320 | 已完成 |
| 5 | 补丁工具 | `settings`（Settings Form） + Layout `end` 槽 | 一列连续滚动表单，分区顺序堆叠，无区间导航 | 应用 / 还原进页头；选项按「汉化」「画面」分区、行式开关；表单封顶 640；补丁状态移到右侧 320（现状右侧整片空着） | 已完成 |
| 6 | 语言工坊 | `table-page` | 同实时物价 | 扫描、去补丁工具页应用进页头；未翻译 / 已校准进页头分页；表格出血到边 | 已完成 |
| 7 | 特效屏蔽 | `library`（Card Grid） + Layout `end` 槽 | 可搜可筛的卡片网格、筛选标签页、真空状态 | 应用 / 还原进页头；技能网格去边框、行高 36；屏蔽维度与补丁状态在右侧 320 | 已完成 |
| 8 | 词缀 | `file-explorer` | 层级浏览：相邻列钻取而非整列替换、面包屑、列表 / 网格密度切换、选中项元数据面板 | 基底 chip 矩阵改左侧树 220；每条词缀一张卡改行式 | 已完成 |
| 9 | 技能 | `library`（Card Grid） | 同特效屏蔽 | 大类进页头分页；搜索与子类同一行工具栏；网格去边框、行高 36 | 已完成 |
| 10 | 物品 | `library`（Card Grid） | 同技能 | 与技能同构 | 已完成 |
| 11 | 补丁 | `documentation-technical` | 线性走读式正文，分段推进，前置与延伸卡片 | 正文封顶 960；译文 / 原文 / AI 翻译改工具栏分段按钮（模板不自带，需自加）；检查新补丁、查看官方原文进页头 | 已完成 |
| 12 | 设置 | `settings-sidebar`（Settings Panels） | 持久分区列表切换面板，行内编辑而非跳转表单 | 卡片套卡片改分区 + 行；同步域为行式列表；右侧 320 | 已完成 |

试过但不适用：`form-two-column` 是居中 1100 宽的营销联系表单（插图 + 卡片），不是桌面工具的高密度条件页。

### 一次判断失误：做装页的基底选择器（2026-09-20 已纠正）

第一阶段 `ui-redesign-prototype` 写的「基底 chip 矩阵改为左侧树」是错的，本轮照做后被用户指出易用性倒退，已回退。

| | 现行 chip 矩阵 | 误改成的 TreeList |
|---|---|---|
| 选中「戒指」 | 1 次点击 | 2–3 次（先展开「首饰」） |
| 可见性 | 14 类全部基底一屏平铺，可横向比较 | 默认折叠，看不见有哪些基底 |
| 占屏问题 | 现行早有「折叠」按钮：选完收成一行摘要 | 树常驻左侧，始终占 220 |

错因：把「chip 矩阵占掉上半屏」当成矩阵本身的问题，其实现行设计已用折叠解决；树适合层级深、要逐层收敛的浏览（文件系统），
而选基底是总量有限、一次选一个、需要横向比较的场景。**模板给的形状不一定比现行设计更好，替换前先确认现行为什么那样做。**

### 壳层（不属于任何一页，第一轮整条漏掉）

标题栏与状态条不在 17 页内，SideNav 模板也不含它们，第一轮因此全丢了。已补 `src/titlebar.tsx`、`src/statusbar.tsx`：

| 区域 | 内容与顺序 | 实现 |
|---|---|---|
| 标题栏（高 40） | 品牌 Pot → **联盟切换** → 弹性拖拽空白 → 语言（简中 / 繁中 / English）→ 窗口按钮（最小化 / 最大化 / 关闭） | AppShell `topNav` 槽；联盟用 `Selector variant="ghost"`，语言用 `ToggleButton` 组，窗口按钮用 `IconButton` |
| 侧栏（208，可收 52） | 四组 11 项 + 底部设置，无品牌（品牌在标题栏） | `SideNav collapsible resizable`；`SideNavItem` 的 `icon` 直接收 IconType；`endContent` 挂 StatusDot |
| 状态条（高 24） | 游戏数据同步态、物价更新时间 | AppShell children 底部，`StatusDot` + `Text` |

Electron 的 `-webkit-app-region: drag/no-drag` 和 40 / 24 两个高度没有对应 token，走 stylex 加 `design-allow` 注释，design-check 已接受。

### 自研组件的去向

| pot 现有 | Astryx 对应 | 说明 |
|---|---|---|
| `components/Select.tsx` | `Selector` | 直接替换 |
| `components/Switch.tsx` | `Switch` | 直接替换 |
| `components/Pager.tsx` | Table 的分页 plugin | 随表格模板一起换 |
| `components/ItemCard.tsx` | `Card` + 领域色 | 仅 Overlay 查价用；稀有度色是缺口，见第四节 |
| `components/GamePatchStatusCard.tsx` | `Card` / `Section` | 补丁工具与特效屏蔽共用 |

| `components/PotLogo.tsx` | 保留 | 标题栏品牌 |
| `components/poe-tooltip/` | **保留原样** | 游戏还原域，不迁移 |

`styles/overlay.css` 对应的游戏内覆盖窗口是独立窗口，不在主窗口 17 页内，本次不动。

## 八、待定

17 个视图 / 8963 行 tsx / 3646 行 CSS 全量重写的排期，等视觉方向确认后再拆。
