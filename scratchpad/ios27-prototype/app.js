/* Pot iOS 27 Liquid Glass — Complete Interactive Prototype (12 Pages + 23 Sheets) */

// =========================================================================
// SF SYMBOLS-STYLE CRISP VECTOR ICONS
// =========================================================================
const ICO = {
  back: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`,
  chevron: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>`,
  chevronDown: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`,
  close: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>`,
  search: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg>`,
  searchSm: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg>`,
  gear: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z"/></svg>`,
  sync: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-15.5-6.3L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15.5 6.3L21 16"/><path d="M16 16h5v5"/></svg>`,
  filter: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M3 6h18M6 12h12M10 18h4"/></svg>`,
  star: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/></svg>`,
  starFill: `<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/></svg>`,
  undo: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>`,
  retry: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>`,
  reset: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`,
  safari: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9.5"/><polygon points="15.8 8.2 13.7 13.7 8.2 15.8 10.3 10.3 15.8 8.2" fill="currentColor" stroke="none"/></svg>`,
  list: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>`,
  scope: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>`,
  link: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>`,
  plusCircle: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>`,
  check: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>`,
  hammer: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4l6 6-3.5 3.5-6-6z"/><path d="M11 10.5L4 17.5l2.5 2.5 7-7"/></svg>`,
  expand: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>`,
  clock: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  trash: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>`,

  // 4 Primary Tabs (unified optical grid matching PotApp)
  tabEconomy: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 19.5h17"/><path d="M4.5 14.5l4.5-5 4 3 6.5-7"/><path d="M15 5.5h4.5V10"/></svg>`,
  tabBuilds: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4l4 0.5 8.5 8.5-3.5 3.5-8.5-8.5z"/><path d="M12.5 17.5l5-5M15.5 15.5l4 4"/><path d="M20 4l-4 0.5-4 4M20 4l-0.5 4-4 4M8.5 12l-1 1M12 15.5l-1 1M6.5 12.5l5 5M8.5 15.5l-4 4"/></svg>`,
  tabCraft: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13.2 3.8l7 7-3.8 3.8-7-7z"/><path d="M11.6 10.2L4.2 17.6l2.2 2.2 7.4-7.4"/></svg>`,
  tabCodex: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.8 4h11.2a1.5 1.5 0 0 1 1.5 1.5v11H6.8A2.3 2.3 0 0 0 4.5 18.8V6.3A2.3 2.3 0 0 1 6.8 4z"/><path d="M4.5 18.3A2.1 2.1 0 0 0 6.8 20h12.4M8.5 4v12.5M11.6 8.8h4.4"/></svg>`
};

// =========================================================================
// PAGE & SHEET CATALOG (12 FULL SCREENS + 23 SHEETS)
// =========================================================================
const PAGE_GROUPS = [
  {
    group: "行情域 · Economy",
    pages: [
      { id: "prices-currency", title: "实时物价 · 通货", sub: "Tab 1", tab: "economy", sheets: ["sheet-price-cat", "sheet-currency-detail"] },
      { id: "prices-unique", title: "实时物价 · 暗金", sub: "Tab 1", tab: "economy", sheets: ["sheet-price-cat", "sheet-unique-detail"] },
      { id: "market-home", title: "国际服市集 · 首页", sub: "Tab 1", tab: "economy", sheets: ["sheet-market-classes"] },
      { id: "market-build", title: "市集 · 条件构建", sub: "Push", tab: "economy", sheets: ["sheet-market-classes", "sheet-market-stats"] },
      { id: "market-results", title: "市集 · 搜索结果", sub: "Push", tab: "economy", sheets: ["sheet-market-listing", "sheet-trade-login"] }
    ]
  },
  {
    group: "热门 BD 域 · Builds",
    pages: [
      { id: "builds-list", title: "热门 BD · 列表", sub: "Tab 2", tab: "builds", sheets: ["sheet-builds-filter"] },
      { id: "build-detail", title: "BD 详情 (技能/装备/天赋)", sub: "Push", tab: "builds", sheets: ["sheet-gem-detail", "sheet-unique-detail"] },
      { id: "passive-tree", title: "全屏交互式天赋树", sub: "Cover", tab: "builds", sheets: ["sheet-passive-summary"] }
    ]
  },
  {
    group: "模拟做装域 · Craft",
    pages: [
      { id: "craft-sim", title: "模拟做装主舞台", sub: "Tab 3", tab: "craft", sheets: ["sheet-craft-base", "sheet-craft-use", "sheet-craft-manual-add", "sheet-craft-edit-affix", "sheet-craft-pool", "sheet-craft-steps", "sheet-craft-market"] }
    ]
  },
  {
    group: "百科域 · Codex",
    pages: [
      { id: "codex-items", title: "百科 · 物品与宝石", sub: "Tab 4", tab: "codex", sheets: ["sheet-codex-item-cat", "sheet-unique-detail", "sheet-gem-detail"] },
      { id: "codex-mods", title: "百科 · 词缀池", sub: "Tab 4", tab: "codex", sheets: ["sheet-mods-base", "sheet-mods-ilvl"] }
    ]
  },
  {
    group: "系统与设置 · System",
    pages: [
      { id: "settings", title: "设置", sub: "Push", tab: null, sheets: ["sheet-league-picker", "sheet-trade-login", "sheet-settings-info"] }
    ]
  }
];

const ALL_SHEETS = [
  { id: "sheet-price-cat", label: "物价分类弹层", page: "prices-currency" },
  { id: "sheet-currency-detail", label: "通货详情卡", page: "prices-currency" },
  { id: "sheet-unique-detail", label: "暗金详情卡", page: "prices-unique" },
  { id: "sheet-market-classes", label: "市集全部类别", page: "market-home" },
  { id: "sheet-market-stats", label: "市集词缀选择器", page: "market-build" },
  { id: "sheet-market-listing", label: "挂单详情卡", page: "market-results" },
  { id: "sheet-trade-login", label: "官网登录页", page: "settings" },
  { id: "sheet-builds-filter", label: "BD 筛选宫格", page: "builds-list" },
  { id: "sheet-gem-detail", label: "技能宝石详情", page: "build-detail" },
  { id: "sheet-passive-summary", label: "天赋属性汇总", page: "passive-tree" },
  { id: "sheet-craft-base", label: "做装选择底材", page: "craft-sim" },
  { id: "sheet-craft-use", label: "通货与预兆弹层", page: "craft-sim" },
  { id: "sheet-craft-manual-add", label: "手动添加词缀", page: "craft-sim" },
  { id: "sheet-craft-edit-affix", label: "编辑已有词缀", page: "craft-sim" },
  { id: "sheet-craft-pool", label: "剩余词缀池几率", page: "craft-sim" },
  { id: "sheet-craft-steps", label: "做装步骤记录", page: "craft-sim" },
  { id: "sheet-craft-market", label: "做装查市价", page: "craft-sim" },
  { id: "sheet-codex-item-cat", label: "物品大组与子类", page: "codex-items" },
  { id: "sheet-mods-base", label: "词缀基底选择", page: "codex-mods" },
  { id: "sheet-mods-ilvl", label: "物品等级区间", page: "codex-mods" },
  { id: "sheet-league-picker", label: "联盟选择弹层", page: "settings" },
  { id: "sheet-settings-info", label: "数据来源/免责", page: "settings" },
  { id: "sheet-global-search", label: "iOS 27 独立搜索球", page: "prices-currency" }
];

const HIG_NOTES = {
  "prices-currency": {
    title: "实时物价 · 通货",
    summary: "严格遵守 iOS 27「导航层液态玻璃 · 内容层纯实分组列表」原则，大标题滚动平滑收拢，底部悬浮玻璃 TabBar 自动收缩让出纵深视野。",
    rules: [
      "顶部采用原生 Large Title (32pt Bold) + 连续玻璃工具胶囊 [同步 | 设置]",
      "子域切换「通货 / 暗金 / 市集」升级为 iOS 27 原生 Liquid Glass 分段胶囊",
      "行情列表回归 Inset Grouped 20pt 同心圆角卡片，零多余背景玻璃干扰数字对比度",
      "右下角独立悬浮搜索球遵循 Tab(role: .search) 规范，支持全站一键跳转搜索"
    ],
    apis: ["TabView", ".tabBarMinimizeBehavior(.onScrollDown)", "Tab(role: .search)", ".toolbar", ".glassEffect(.regular, in: .capsule)", ".scrollEdgeEffectStyle(.soft)"]
  },
  "prices-unique": {
    title: "实时物价 · 暗金",
    summary: "严格按 Apple HIG 消除弹窗内套娃色块：内容直接铺在液态玻璃弹层上，以留白、0.5pt 细线和官方居中排版构筑层次。",
    rules: [
      "暗金详情弹层零内嵌色块、零图标光晕，仅保留 1 枚主操作胶囊「在市集搜索」",
      "顶部采用原生 Button(role: .close) 圆形关闭钮与克制的纯文本稀有度标识",
      "现价 / 7 日趋势 / 在售数参照 Apple Stocks 采用无框三列竖细线横排"
    ],
    apis: ["List(.insetGrouped)", ".sheet(item:)", "Button(role: .close)", "Divider"]
  },
  "market-home": {
    title: "国际服市集 · 首页",
    summary: "融合剪贴板链接卡片、iOS 27 原生容器滑动操作（关注刷新/移除）与三列圆角类别网格。",
    rules: [
      "关注列表原生采用 iOS 27 .swipeActionsContainer()，可在非 List 容器内实现丝滑左滑操作",
      "剪贴板检测到官方交易站链接时，以柔和强调胶囊承接原生 PasteButton",
      "右上角当前联盟使用轻玻璃胶囊展示，与设置按钮自然成组"
    ],
    apis: [".swipeActionsContainer()", "PasteButton", ".glassEffect()", "LazyVGrid"]
  },
  "market-build": {
    title: "市集 · 条件构建页",
    summary: "NavigationStack 推入页：取消/清空收进顶部玻璃胶囊，底部固定悬浮玻璃「搜索」CTA 含实时限流计数。",
    rules: [
      "统一搜索框输入即切换「实时联想建议态」，零跳转直接 ⊕ 加入词缀条件",
      "词缀阶位采用横向可滚动胶囊，属性/状态/价格全面对齐 iOS 27 Inset Grouped Form 间距",
      "底部搜索按钮悬浮于渐变滚边之上，单手拇指触达且不硬切列表内容"
    ],
    apis: ["NavigationStack", ".searchable", "Form / Section", "ToolbarItemGroup(placement: .keyboard)", ".safeAreaBar(edge: .bottom)"]
  },
  "market-results": {
    title: "市集 · 搜索结果页",
    summary: "结果卡片直接沿用详情页的官方居中排版：左列轻标前/后 T 阶，居中词缀行内随值附带等宽淡色范围，列表与详情视觉 100% 同构。",
    rules: [
      "数值范围直接紧跟词缀数值行内显示（如 附加 38(34–42) 至 71(64–74) 点物理伤害），单行居中不折行",
      "右侧保留与左列等宽的对称留白，确保所有词缀文本严格视觉居中；暗金无阶数时自动铺满整行居中",
      "点开挂单弹层可一键切换「阶数 · 开 / 阶数」同步显隐 T 阶与行内范围，整窗仅留 1 枚金色主 CTA"
    ],
    apis: ["NavigationStack", ".toolbar { ToolbarItemGroup }", "Button(role: .close)", ".sheet"]
  },
  "builds-list": {
    title: "热门 BD · 列表",
    summary: "将赛季库/常驻库切换做成顶部玻璃分段胶囊，列表行保留「升华头像 + 主技能图标」双标识与天梯占比。",
    rules: [
      "顶部导航右侧将 1.0 / STD 切换胶囊与设置按钮分组成对，一眼分清当前赛季库",
      "无冗余描边与嵌套卡片，使用 100pt 缩进细线连接头像与主文案，视觉干净通透",
      "点筛选弹出包含「阶段 + 10 职业头像三列宫格」的 iOS 27 液态玻璃半屏弹层"
    ],
    apis: ["NavigationStack", "Picker(.segmented)", "LazyVStack", ".glassEffect()"]
  },
  "build-detail": {
    title: "BD 详情页",
    summary: "推入详情页采用紧凑英雄区 + 吸顶玻璃「技能 / 装备 / 天赋」三页签 + 「毕业 / 异界 / 开荒」阶段切换。",
    rules: [
      "顶部返回球独立左侧，右侧单枚连续玻璃胶囊容纳 [1.0/STD | Safari 跳转 poe.ninja]",
      "阶段说明、1.0 改动与避坑地图词缀收纳为单张可折叠卡片，不挤占核心技能/装备首屏",
      "天赋页签内嵌黑曜石星盘迷你预览，轻点无闪烁展开全屏 120fps 交互星图"
    ],
    apis: ["NavigationStack", ".safeAreaInset", "DisclosureGroup", ".fullScreenCover"]
  },
  "passive-tree": {
    title: "全屏交互式天赋树",
    summary: "天作之合的 Liquid Glass 场景！底层 100% 满屏黑曜石星盘画布，所有 HUD 控键均化为真实折射星光的液态玻璃浮岛。",
    rules: [
      "顶部左关闭圆球、中间升华点数玻璃条、右侧 [搜索 | 汇总 | 居中] 连续玻璃胶囊",
      "下方横向玻璃芯片条控制阶段、主树/升华、仅看已点、武器套 I/II，完全不遮挡星图主体",
      "右下角悬浮升华圆盘玻璃 FAB 一键切入升华轮盘；点任意星点从底部升起玻璃节点检查卡"
    ],
    apis: ["Canvas (120fps ProMotion)", ".fullScreenCover", "GlassEffectContainer", ".glassEffect(.regular.interactive(), in: .capsule)"]
  },
  "craft-sim": {
    title: "模拟做装主舞台",
    summary: "上半区保留高对比 PoE2 黑曜石做装舞台，下半区升级为悬浮在底部 TabBar 之上的 4 组 Liquid Glass 通货操作坞。",
    rules: [
      "顶部工具栏把 [回退 | 重试 | 重置] 聚合成单枚连续玻璃操作胶囊，防误触且语义清晰",
      "物品舞台严格保持 PoE2 暗黑保真域（即便在浅色模式下也保持原版高可读做装卡片）",
      "底部 4 组通货台（基础/稀有/定向/插槽）采用悬浮圆角玻璃坞，单手拇指高频点选通货"
    ],
    apis: ["GlassEffectContainer", ".glassEffect(.regular, in: .rect(cornerRadius: 26))", ".sensoryFeedback", ".sheet"]
  },
  "codex-items": {
    title: "百科 · 物品与宝石",
    summary: "与行情域保持 100% 一致的 iOS 27 头部骨架：大标题 + 玻璃分段「物品 / 词缀」 + 分区 Inset Grouped 列表。",
    rules: [
      "32pt 透明物品/宝石原画直接贴合分组白/炭黑卡片，不画多余方框",
      "稀有度与宝石色在深浅主题下自动适配，点击任意条目直接滑出同源 PoE2 居中详情卡",
      "大组 + 子类筛选收进 iOS 27 同心圆角弹层，列表本体始终保持极简聚焦"
    ],
    apis: ["List(.insetGrouped)", "Section", ".glassEffect()", ".sheet"]
  },
  "codex-mods": {
    title: "百科 · 词缀池",
    summary: "右上角 iLv 玻璃过滤胶囊 + 可折叠来源分段（基础/渎灵/精华/完美精华/增幅器/瓦尔），展开即看完整 T 阶与权重。",
    rules: [
      "来源段采用原生分组折叠卡，段内清晰标示蓝色前缀条与金色后缀条",
      "点词缀族行顺滑展开等宽对齐的 T 阶 / 等级 / 权重 / 原文表格",
      "激活物品等级过滤后顶部滑入柔和提示条并支持一键清除"
    ],
    apis: ["DisclosureGroup", "List(.insetGrouped)", ".monospacedDigit()", ".sheet"]
  },
  "settings": {
    title: "设置",
    summary: "最纯正的 Apple iOS 27 Settings 风格：Inset Grouped 分组表单、原生玻璃语言分段、联盟单选与 GitHub 热更新。",
    rules: [
      "完全遵循 iOS 27 系统设置页规范：大标题/内联标题 + 4 组圆角分组卡片（通用/市集/数据/说明）",
      "「显示语言」采用原生三段切换，联盟、官网账号、数据说明均使用标准右箭头披露行",
      "「数据包热更新」行内原地流转「检查更新 → 发现新版本 → 立即更新」状态，零弹窗打扰"
    ],
    apis: ["Form", "Section", "Picker(.segmented)", "LabeledContent", ".navigationTitle"]
  }
};

// =========================================================================
// INTERACTIVE APP STATE
// =========================================================================
const state = {
  mode: "single",        // single | gallery
  theme: "dark",         // dark | light
  glass: "default",      // clear | default | tinted | solid
  showInspector: true,
  page: "prices-currency",
  prevPage: "prices-currency",
  sheet: null,           // null or sheet id
  sheetPayload: null,
  scrolled: false,       // drives Large Title collapse + Tab Bar minimize

  // Interactive per-page state
  priceCat: "all",
  priceSearch: "",
  syncing: false,
  marketSearchText: "",
  marketWatched: true,
  marketSort: "price",
  marketSwipeId: null,
  marketMode: "securable",
  marketRarity: "rare",
  marketDefense: ["ev", "es"],
  marketDps: 650,
  marketIlvl: 82,
  marketShowTiers: true,
  marketTraveled: false,
  marketCopied: false,
  buildsTrack: "season",
  buildsScope: "all",
  buildsClass: "all",
  buildDetailTab: "skills",  // skills | gear | passive
  buildStage: "endgame_bis",
  buildNotesOpen: false,
  passiveAscMode: false,
  passiveFocusOnly: false,
  passiveWs1: true,
  passiveWs2: true,
  passiveSelectedNode: "n2",
  craftDockTab: "rare",      // basic | rare | det | socket
  craftIlvl: 82,
  craftBase: "双子之弓 · 敏捷",
  craftAffixes: [
    { id: 1, side: "prefix", text: "物理伤害提高 174%", tier: 1, ilvl: 82, fractured: true, isNew: false },
    { id: 2, side: "prefix", text: "附加 38 至 71 点物理伤害", tier: 1, ilvl: 77, fractured: false, isNew: true },
    { id: 3, side: "suffix", text: "全部投射物技能等级 +4", tier: 1, ilvl: 81, fractured: false, isNew: false },
    { id: 4, side: "suffix", text: "攻击速度提高 24%", tier: 1, ilvl: 77, fractured: false, isNew: false }
  ],
  craftStepsCount: 5,
  craftSpent: "6.4 div",
  craftOmenSide: "prefix",
  craftOmenDouble: false,
  codexItemGroup: "weapon",
  codexModOpen: { normal: true, desecrated: false, essence: false, perfect: false, socket: false, corrupted: false },
  codexModExpanded: { phys_pct: true, proj_lvl: true },
  codexIlvlMin: "75",
  codexIlvlMax: "82",
  settingsLang: "cn",
  settingsLeague: "Conquerors of Wraeclast",
  settingsLoggedIn: true,
  settingsDefPref: ["ev", "es"],
  settingsUpdateState: "idle", // idle | checking | available | done
  globalSearchText: ""
};

// Apply URL params for deterministic viewing/screenshots
(function initFromQuery() {
  const sp = new URLSearchParams(location.search);
  if (sp.get("mode")) state.mode = sp.get("mode");
  if (sp.get("theme")) state.theme = sp.get("theme");
  if (sp.get("glass")) state.glass = sp.get("glass");
  if (sp.get("page")) state.page = sp.get("page");
  if (sp.get("sheet")) state.sheet = sp.get("sheet");
  if (sp.get("buildTab")) state.buildDetailTab = sp.get("buildTab");
  if (sp.get("insp") === "0") state.showInspector = false;
})();

function getPageMeta(pageId) {
  for (const g of PAGE_GROUPS) {
    const p = g.pages.find(x => x.id === pageId);
    if (p) return p;
  }
  return PAGE_GROUPS[0].pages[0];
}

function activeTabForPage(pageId) {
  const m = getPageMeta(pageId);
  return m.tab;
}

function hasBottomTabBar(pageId) {
  return ["prices-currency", "prices-unique", "market-home", "builds-list", "craft-sim", "codex-items", "codex-mods"].includes(pageId);
}

// =========================================================================
// STATUS BAR & FLOATING TAB BAR RENDERERS
// =========================================================================
function renderStatusBar(forceLightIcons = false) {
  return `
    <div class="ios-statusbar" ${forceLightIcons ? 'style="color:#ffffff"' : ""}>
      <div class="ios-time">9:41</div>
      <div class="dynamic-island"><div class="island-lens"></div></div>
      <div class="ios-status-icons">
        <svg width="17" height="12" viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="7" width="3" height="5" rx="0.8"/><rect x="4.5" y="5" width="3" height="7" rx="0.8"/><rect x="9" y="2.5" width="3" height="9.5" rx="0.8"/><rect x="13.5" y="0" width="3" height="12" rx="0.8"/></svg>
        <svg width="15" height="12" viewBox="0 0 16 12" fill="currentColor"><path d="M8 9.6a1.4 1.4 0 1 1 0 2.4 1.4 1.4 0 0 1 0-2.4zm-3.2-2.2a4.6 4.6 0 0 1 6.4 0 .8.8 0 0 1-1.1 1.2 3 3 0 0 0-4.2 0 .8.8 0 0 1-1.1-1.2zm-2.8-2.8a8.5 8.5 0 0 1 12 0 .8.8 0 0 1-1.1 1.2 6.9 6.9 0 0 0-9.8 0 .8.8 0 0 1-1.1-1.2z"/></svg>
        <svg width="25" height="12" viewBox="0 0 26 12" fill="none"><rect x="0.7" y="0.7" width="21.6" height="10.6" rx="3" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.2"/><rect x="2.4" y="2.4" width="16.5" height="7.2" rx="1.6" fill="currentColor"/><path d="M24 4.2v3.6a1.6 1.6 0 0 0 0-3.6z" fill="currentColor" fill-opacity="0.45"/></svg>
      </div>
    </div>
  `;
}

function renderTabBar(pageId, minimized = false) {
  if (!hasBottomTabBar(pageId)) return "";
  const curTab = activeTabForPage(pageId);
  const tabs = [
    { id: "economy", label: "行情", icon: ICO.tabEconomy, target: "prices-currency" },
    { id: "builds", label: "BD", icon: ICO.tabBuilds, target: "builds-list" },
    { id: "craft", label: "做装", icon: ICO.tabCraft, target: "craft-sim" },
    { id: "codex", label: "百科", icon: ICO.tabCodex, target: "codex-items" }
  ];
  return `
    <div class="ios-tabbar-dock ${minimized ? "minimized" : ""}" id="ios-tabbar-dock">
      <nav class="ios-tabbar-capsule lg-surface" aria-label="主导航">
        ${tabs.map(t => `
          <button class="ios-tab-item ${curTab === t.id ? "active" : ""}" data-nav-tab="${t.target}">
            ${t.icon}
            <span>${t.label}</span>
          </button>
        `).join("")}
      </nav>
      <button class="ios-search-orb lg-surface" data-open-sheet="sheet-global-search" aria-label="全局搜索">
        ${ICO.search}
      </button>
    </div>
  `;
}

// =========================================================================
// RENDER ALL 12 FULL PAGES
// =========================================================================
function renderPageContent(pageId, isGallery = false) {
  switch (pageId) {
    case "prices-currency": return renderPricesPage(false, isGallery);
    case "prices-unique": return renderPricesPage(true, isGallery);
    case "market-home": return renderMarketHome();
    case "market-build": return renderMarketBuild();
    case "market-results": return renderMarketResults();
    case "builds-list": return renderBuildsList();
    case "build-detail": return renderBuildDetail();
    case "passive-tree": return renderPassiveTreeFull();
    case "craft-sim": return renderCraftSim();
    case "codex-items": return renderCodexItems();
    case "codex-mods": return renderCodexMods();
    case "settings": return renderSettings();
    default: return renderPricesPage(false, isGallery);
  }
}

// -------------------------------------------------------------------------
// PAGE 1 & 2: 实时物价 · 通货 / 暗金
// -------------------------------------------------------------------------
function renderPricesPage(isUnique) {
  const econKey = isUnique ? "unique" : "currency";
  const rows = isUnique ? POT_DATA.uniques : POT_DATA.currencies;
  const q = state.priceSearch.trim().toLowerCase();
  const filtered = q ? rows.filter(r => r.name.toLowerCase().includes(q) || (r.base && r.base.toLowerCase().includes(q))) : rows;
  const catObj = POT_DATA.priceCategoriesCurrency.find(c => c.id === state.priceCat) || POT_DATA.priceCategoriesCurrency[0];

  return `
    <div class="ios-screen-wrap">
      <div class="ios-nav-top">
        <div class="ios-nav-row">
          <div class="lg-segment compact lg-surface" style="width:188px">
            <button class="${econKey === "currency" ? "active" : ""}" data-go="prices-currency">通货</button>
            <button class="${econKey === "unique" ? "active" : ""}" data-go="prices-unique">暗金</button>
            <button data-go="market-home">市集</button>
          </div>
          <div style="display:flex;align-items:center;gap:6px">
            <span style="font-size:11px;color:var(--ios-label-3);font-variant-numeric:tabular-nums">${state.syncing ? "4/8" : "3分钟前"}</span>
            <div class="lg-bar-group lg-surface">
              <button class="lg-icon-btn accent" data-action="sync-prices" aria-label="同步">${ICO.sync}</button>
              <button class="lg-icon-btn muted" data-go="settings" aria-label="设置">${ICO.gear}</button>
            </div>
          </div>
        </div>
      </div>

      <div class="ios-scroll" data-scroll-host="1">
        <div class="ios-large-header">
          <div class="ios-large-title-row">
            <h2 class="ios-large-title">${isUnique ? "暗金行情" : "通货行情"}</h2>
            <span class="ios-large-count">${POT_DATA.league}</span>
          </div>
        </div>

        <div class="ios-toolbar-row">
          <div class="ios-search-field">
            ${ICO.searchSm}
            <input type="text" placeholder="搜索通货、暗金或底材…" value="${state.priceSearch}" data-bind="priceSearch" />
          </div>
          <button class="ios-filter-pill ${state.priceCat !== "all" ? "active" : ""}" data-open-sheet="sheet-price-cat">
            ${ICO.filter}
            <span>${catObj.label}</span>
          </button>
        </div>

        <div class="ios-group-card">
          ${filtered.map(r => {
            const trendCls = r.trend > 0.5 ? "ios-trend-up" : r.trend < -0.5 ? "ios-trend-down" : "ios-trend-flat";
            const trendTxt = `${r.trend > 0 ? "+" : ""}${r.trend.toFixed(1)}%`;
            const sub = isUnique ? `${r.base} · 在售 ${r.listings}` : `${r.cat} · 24h ${r.vol}`;
            const sheetTarget = isUnique ? "sheet-unique-detail" : "sheet-currency-detail";
            return `
              <button class="ios-row" data-open-sheet="${sheetTarget}" data-payload="${r.id}">
                <img class="ios-row-icon" src="${r.icon}" alt="" />
                <div class="ios-row-main">
                  <div class="ios-row-title-line">
                    <span class="ios-row-title ${isUnique ? "unique" : ""}">${r.name}</span>
                    ${r.variant ? `<span class="ios-tag rune">${r.variant}</span>` : ""}
                  </div>
                  <span class="ios-row-sub">${sub}</span>
                </div>
                <div class="ios-row-trail">
                  <span class="ios-price">${r.price}</span>
                  <span class="${trendCls}">${trendTxt}</span>
                </div>
              </button>
            `;
          }).join("")}
        </div>

        <div class="ios-footnote">
          共 ${filtered.length} 项 · 1 div = 148.5 ex<br/>数据来源 poe.ninja
        </div>
      </div>
    </div>
  `;
}

// -------------------------------------------------------------------------
// PAGE 3: 国际服市集 · 首页
// -------------------------------------------------------------------------
function renderMarketHome() {
  return `
    <div class="ios-screen-wrap">
      <div class="ios-nav-top">
        <div class="ios-nav-row">
          <div class="lg-segment compact lg-surface" style="width:188px">
            <button data-go="prices-currency">通货</button>
            <button data-go="prices-unique">暗金</button>
            <button class="active" data-go="market-home">市集</button>
          </div>
          <div class="lg-bar-group lg-surface">
            <button class="lg-icon-btn accent" data-open-sheet="sheet-league-picker" style="width:auto;padding:0 10px;font-size:11.5px;font-weight:600;border-radius:999px">1.0 赛季</button>
            <button class="lg-icon-btn muted" data-go="settings" aria-label="设置">${ICO.gear}</button>
          </div>
        </div>
      </div>

      <div class="ios-scroll" data-scroll-host="1">
        <div class="ios-large-header">
          <div class="ios-large-title-row">
            <h2 class="ios-large-title">国际服市集</h2>
            <span class="ios-large-count">trade2</span>
          </div>
        </div>

        <div class="ios-toolbar-row">
          <button class="ios-search-field" style="justify-content:flex-start" data-go="market-build">
            ${ICO.searchSm}
            <span style="font-size:14.5px;color:var(--ios-label-3)">搜物品类别、底材、传奇或词缀…</span>
          </button>
        </div>

        <div class="paste-banner">
          <span style="color:var(--ios-accent)">${ICO.link}</span>
          <span class="paste-banner-text">检测到剪贴板交易站链接</span>
          <button class="paste-banner-btn" data-go="market-results">粘贴打开</button>
        </div>

        <div class="ios-section-head">
          <span class="ios-section-title">关注 · ${POT_DATA.marketWatches.length}</span>
          <button class="ios-section-action" data-action="toggle-watch-swipe">${state.marketSwipeId ? "收起左滑" : "左滑操作演示"}</button>
        </div>
        <div class="ios-group-card">
          ${POT_DATA.marketWatches.map((w, idx) => `
            <div class="swipe-row-wrap ${state.marketSwipeId === w.id ? "swiped" : ""}">
              <div class="swipe-actions">
                <button class="swipe-btn refresh" data-action="toggle-watch-swipe">${ICO.sync}<span>刷新</span></button>
                <button class="swipe-btn delete" data-action="toggle-watch-swipe">${ICO.trash}<span>取消</span></button>
              </div>
              <div class="swipe-content" style="${idx > 0 ? "border-top:0.5px solid var(--ios-sep)" : ""}">
                <button class="ios-row" data-go="market-results">
                  <img class="ios-row-icon" src="${w.icon}" alt="" />
                  <div class="ios-row-main">
                    <span class="ios-row-title">${w.title}</span>
                    <span class="ios-row-sub">${w.sub}</span>
                  </div>
                  <div class="ios-row-trail">
                    ${w.fresh > 0 ? `<span class="fresh-badge">+${w.fresh}</span>` : ""}
                    <span style="font-size:11px;color:var(--ios-label-4)">${w.ago}</span>
                  </div>
                </button>
              </div>
            </div>
          `).join("")}
        </div>

        <div class="ios-section-head">
          <span class="ios-section-title">最近搜索</span>
          <button class="ios-section-action" style="color:var(--ios-label-3)">清空</button>
        </div>
        <div class="ios-hscroll">
          ${POT_DATA.marketRecents.map(r => `
            <button class="ios-chip" data-go="market-results">
              <span style="color:var(--ios-label-4)">${ICO.clock}</span>
              <span>${r}</span>
            </button>
          `).join("")}
        </div>

        <div class="ios-section-head">
          <span class="ios-section-title">按类别开始</span>
        </div>
        <div class="cat-grid">
          ${POT_DATA.marketQuickClasses.map(c => `
            <button class="cat-cell" data-go="market-build">${c.label}</button>
          `).join("")}
          <button class="cat-cell" style="color:var(--ios-accent)" data-open-sheet="sheet-market-classes">更多…</button>
        </div>
      </div>
    </div>
  `;
}

// -------------------------------------------------------------------------
// PAGE 4: 市集 · 条件构建页 (Push View)
// -------------------------------------------------------------------------
function renderMarketBuild() {
  const typing = state.marketSearchText.trim().length > 0;
  return `
    <div class="ios-screen-wrap">
      <div class="ios-nav-top">
        <div class="ios-nav-row">
          <button class="lg-text-btn lg-surface" data-go="market-home">取消</button>
          <span class="ios-inline-title">新建搜索</span>
          <button class="lg-text-btn lg-surface" style="color:var(--ios-label-2)" data-action="clear-market-build">清空</button>
        </div>
      </div>

      <div class="ios-scroll with-bottom-cta" data-scroll-host="1">
        <div class="ios-toolbar-row" style="padding-top:4px">
          <div class="ios-search-field">
            ${ICO.searchSm}
            <input type="text" placeholder="搜底材、暗金或词缀（试试输入 物理）" value="${state.marketSearchText}" data-bind="marketSearchText" />
            ${typing ? `<button data-action="clear-market-search" style="color:var(--ios-label-3)">${ICO.close}</button>` : ""}
          </div>
        </div>

        ${typing ? `
          <div class="ios-section-head"><span class="ios-section-title">词缀建议</span></div>
          <div class="ios-group-card">
            ${[
              { side: "prefix", tag: "前缀", text: "物理伤害提高 #%", added: true },
              { side: "prefix", tag: "前缀", text: "附加 # 至 # 点物理伤害", added: false },
              { side: "pseudo", tag: "合计", text: "合计物理伤害提高 #%", added: false }
            ].map(s => `
              <button class="ios-row indent-sm" data-action="clear-market-search">
                <span class="ios-tag ${s.side}">${s.tag}</span>
                <div class="ios-row-main"><span class="ios-row-title" style="font-size:14px">${s.text}</span></div>
                <span style="color:${s.added ? "var(--ios-green)" : "var(--ios-accent)"}">${s.added ? ICO.check : ICO.plusCircle}</span>
              </button>
            `).join("")}
          </div>
          <div class="ios-section-head"><span class="ios-section-title">匹配物品</span></div>
          <div class="ios-group-card">
            <button class="ios-row" data-action="clear-market-search">
              <img class="ios-row-icon" style="width:28px;height:28px" src="${ASSET("item-icons/bow06.webp")}" alt="" />
              <div class="ios-row-main"><span class="ios-row-title">双子之弓</span></div>
              <span style="font-size:12px;color:var(--ios-label-3)">底材</span>
            </button>
          </div>
        ` : `
          <div class="ios-section-head" style="padding-top:6px"><span class="ios-section-title">物品</span></div>
          <div class="ios-group-card">
            <button class="ios-row" data-open-sheet="sheet-market-classes">
              <img class="ios-row-icon" style="width:30px;height:30px" src="${ASSET("item-icons/bow06.webp")}" alt="" />
              <div class="ios-row-main"><span class="ios-row-title">弓 · 双子之弓</span></div>
              <span style="font-size:13px;color:var(--ios-accent);margin-right:4px">更换</span>
              <span class="ios-chevron">${ICO.chevron}</span>
            </button>
            <div class="ios-row indent-sm" style="justify-content:space-between">
              <span class="ios-row-title" style="font-weight:500">稀有度</span>
              <div class="lg-segment compact" style="background:var(--ios-surface-2)">
                ${[["any","不限"],["rare","稀有"],["nonunique","非传奇"]].map(([k,l]) => `
                  <button class="${state.marketRarity === k ? "active" : ""}" data-set="marketRarity:${k}">${l}</button>
                `).join("")}
              </div>
            </div>
          </div>

          <div class="ios-section-head"><span class="ios-section-title">词缀条件 · 2</span></div>
          <div class="ios-group-card">
            <div style="padding:12px 14px">
              <div style="display:flex;align-items:center;gap:7px">
                <span class="ios-tag prefix">前缀</span>
                <span style="flex:1;font-size:14px;font-weight:550">物理伤害提高 #%</span>
                <span style="font-size:13.5px;font-weight:650;color:var(--ios-accent-bright);font-variant-numeric:tabular-nums">≥ 155</span>
              </div>
              <div class="ios-hscroll" style="padding:10px 0 0">
                <button class="ios-chip">不限</button>
                <button class="ios-chip">T1 170+</button>
                <button class="ios-chip active">T2 155+</button>
                <button class="ios-chip">T3 135+</button>
                <button class="ios-chip">自定</button>
              </div>
            </div>
            <div style="border-top:0.5px solid var(--ios-sep);padding:12px 14px">
              <div style="display:flex;align-items:center;gap:7px">
                <span class="ios-tag suffix">后缀</span>
                <span style="flex:1;font-size:14px;font-weight:550">全部投射物技能等级 +#</span>
                <span style="font-size:13.5px;font-weight:650;color:var(--ios-accent-bright);font-variant-numeric:tabular-nums">≥ 4</span>
              </div>
              <div class="ios-hscroll" style="padding:10px 0 0">
                <button class="ios-chip">不限</button>
                <button class="ios-chip active">T1 4+</button>
                <button class="ios-chip">T2 3+</button>
                <button class="ios-chip">自定</button>
              </div>
            </div>
            <button class="ios-row indent-sm" style="border-top:0.5px solid var(--ios-sep)" data-open-sheet="sheet-market-stats">
              <span style="color:var(--ios-accent)">${ICO.plusCircle}</span>
              <div class="ios-row-main"><span class="ios-row-title" style="color:var(--ios-accent)">添加词缀条件</span></div>
              <span class="ios-chevron">${ICO.chevron}</span>
            </button>
          </div>

          <div class="ios-section-head"><span class="ios-section-title">物品属性</span></div>
          <div class="ios-group-card">
            <div class="ios-row indent-sm" style="justify-content:space-between">
              <span class="ios-row-title" style="font-weight:500">每秒物理伤害 ≥</span>
              <div class="stepper">
                <button class="stepper-btn" data-step="marketDps:-50">−</button>
                <span class="stepper-val">${state.marketDps}</span>
                <button class="stepper-btn" data-step="marketDps:50">+</button>
              </div>
            </div>
            <div class="ios-row indent-sm" style="justify-content:space-between">
              <span class="ios-row-title" style="font-weight:500">物品等级 ≥</span>
              <div class="stepper">
                <button class="stepper-btn" data-step="marketIlvl:-1">−</button>
                <span class="stepper-val">${state.marketIlvl}</span>
                <button class="stepper-btn" data-step="marketIlvl:1">+</button>
              </div>
            </div>
          </div>

          <div class="ios-section-head"><span class="ios-section-title">物品状态</span></div>
          <div class="ios-group-card">
            ${[["已腐化", ["不限","是","否","双重"], "否"], ["分裂的", ["不限","是","否"], "不限"], ["渎灵的", ["不限","是","否"], "不限"]].map(([lbl, opts, cur]) => `
              <div class="ios-row indent-sm" style="justify-content:space-between">
                <span class="ios-row-title" style="font-weight:500">${lbl}</span>
                <div class="lg-segment compact" style="background:var(--ios-surface-2)">
                  ${opts.map(o => `<button class="${o === cur ? "active" : ""}">${o}</button>`).join("")}
                </div>
              </div>
            `).join("")}
          </div>

          <div class="ios-section-head"><span class="ios-section-title">交易方式与价格上限</span></div>
          <div style="padding:0 16px 10px">
            <div class="lg-segment full" style="background:var(--ios-surface);border:0.5px solid var(--ios-sep);padding:3px">
              ${[["securable","即刻购买"],["online","在线"],["any","全部"]].map(([k,l]) => `
                <button class="${state.marketMode === k ? "active" : ""}" data-set="marketMode:${k}">${l}</button>
              `).join("")}
            </div>
          </div>
          <div class="ios-group-card">
            <div class="ios-row indent-sm" style="justify-content:space-between">
              <span class="ios-row-title" style="font-weight:500">价格上限</span>
              <div style="display:flex;align-items:center;gap:8px">
                <span class="stepper-val" style="min-width:auto">30</span>
                <span class="ios-chip" style="height:30px;padding:0 10px"><img src="${ASSET("item-icons/currencymodvalues.webp")}" width="16" height="16"/>神圣石</span>
              </div>
            </div>
          </div>
        `}
      </div>

      <div class="ios-bottom-cta-dock">
        <button class="ios-primary-btn" data-go="market-results">
          ${ICO.searchSm}
          <span>搜索市集</span>
        </button>
      </div>
    </div>
  `;
}

function renderModBodyHtml(m, showRanges) {
  if (m.veiled) return "░░ 未显现的渎灵后缀 ░░";
  let core = "";
  if (showRanges && Array.isArray(m.rich) && m.rich.length) {
    core = m.rich.map(seg => seg.startsWith("(") && seg.endsWith(")")
      ? `<span class="mod-range">${seg}</span>`
      : seg
    ).join("");
  } else {
    core = m.text;
  }
  return core + (m.src === "fractured" ? "（分裂）" : "");
}

// -------------------------------------------------------------------------
// PAGE 5: 市集 · 搜索结果页 (Push View)
// -------------------------------------------------------------------------
function renderMarketResults() {
  const histo = [14, 34, 52, 46, 38, 28, 22, 16, 11, 8];
  return `
    <div class="ios-screen-wrap">
      <div class="ios-nav-top">
        <div class="ios-nav-row">
          <button class="lg-circle-btn lg-surface" data-go="market-home" aria-label="返回">${ICO.back}</button>
          <span class="ios-inline-title">双子之弓</span>
          <div class="lg-bar-group lg-surface">
            <button class="lg-icon-btn accent" data-action="toggle-watch" aria-label="关注">${state.marketWatched ? ICO.starFill : ICO.star}</button>
            <button class="lg-icon-btn muted" data-action="noop" aria-label="刷新">${ICO.retry}</button>
          </div>
        </div>
      </div>

      <div class="ios-scroll no-tabbar" data-scroll-host="1">
        <div class="ios-hscroll" style="padding-top:4px;padding-bottom:8px">
          ${["双子之弓", "物理伤害 ≥ 155%", "投射物等级 ≥ 4", "即刻购买", "≤ 30 神圣石"].map(c => `
            <button class="ios-chip" data-go="market-build">${c}</button>
          `).join("")}
        </div>

        <div class="market-summary-card">
          <div>
            <div style="font-size:12px;color:var(--ios-label-3)">在售 47 件</div>
            <div style="display:flex;align-items:center;gap:6px;margin-top:4px">
              <img src="${ASSET("item-icons/currencymodvalues.webp")}" width="24" height="24" alt=""/>
              <span style="font-size:24px;font-weight:750;color:var(--ios-accent-bright);font-variant-numeric:tabular-nums">18</span>
              <span style="font-size:13px;color:var(--ios-label-2)">神圣石</span>
            </div>
          </div>
          <div class="histogram" aria-label="价格分布">
            ${histo.map((h, i) => `<div class="histo-bar ${i < 2 ? "peak" : ""}" style="height:${h}px"></div>`).join("")}
          </div>
        </div>

        <div class="ios-hscroll" style="padding-bottom:10px">
          ${[["price","↓ 价格"], ["dps","DPS"], ["pdps","物理 DPS"], ["crit","暴击率"], ["aps","攻速"]].map(([k,l]) => `
            <button class="ios-chip ${state.marketSort === k ? "active" : ""}" data-set="marketSort:${k}">${l}</button>
          `).join("")}
        </div>

        ${POT_DATA.marketListings.map(item => {
          const isUnique = item.rarity === "Unique";
          const tone = isUnique ? (item.variant ? "runic" : "unique") : "rare";
          const titleColor = isUnique ? "var(--poe-list-unique)" : "var(--poe-list-rare)";
          const allMods = isUnique
            ? (item.uniqueMods || []).map(m => ({ ...m, side: null, tier: null, src: null }))
            : [...item.prefixes.map(m => ({ ...m, side: "prefix" })), ...item.suffixes.map(m => ({ ...m, side: "suffix" }))];
          const hasTiers = allMods.some(m => m.tier || m.veiled);
          return `
            <div class="listing-card" data-open-sheet="sheet-market-listing" data-payload="${item.id}">
              <!-- Top Compact Meta + Price Strip -->
              <div class="listing-top-meta">
                <div class="listing-top-left">
                  <img src="${item.icon}" width="34" height="34" style="object-fit:contain;flex-shrink:0" alt="" />
                  <div style="display:flex;flex-direction:column;gap:2px;min-width:0">
                    <div style="font-size:11.5px;color:var(--ios-label-3);font-family:var(--font-mono);white-space:nowrap">
                      iLv ${item.ilvl}${item.dps ? ` · <span style="color:var(--ios-label);font-weight:650">DPS ${item.dps}</span>` : ""}
                    </div>
                    ${item.sockets.length ? `
                      <div style="display:flex;align-items:center;gap:4px">
                        ${item.sockets.map(s => s
                          ? `<img src="${s}" width="14" height="14" alt=""/>`
                          : `<span style="width:12px;height:12px;border-radius:50%;border:1.3px solid #8a734b;display:inline-block"></span>`
                        ).join("")}
                      </div>
                    ` : ""}
                  </div>
                </div>
                <div class="ios-row-trail">
                  <div style="display:flex;align-items:center;gap:4px">
                    <img src="${item.priceIcon}" width="18" height="18" alt=""/>
                    <span style="font-size:18px;font-weight:750;color:var(--ios-accent-bright)">${item.priceAmount}</span>
                    <span style="font-size:11.5px;color:var(--ios-label-2)">${item.priceCur}</span>
                  </div>
                  <span style="font-size:11px;color:var(--ios-label-4)">${item.priceConvert ? item.priceConvert + " · " : ""}${item.ago}</span>
                </div>
              </div>

              <!-- Official Centered Body (mirrors Detail Sheet with per-line props/req + inline roll ranges) -->
              <div class="listing-center-body">
                <div class="listing-center-title" style="color:${titleColor}">${item.name}</div>
                <div class="listing-center-sub" style="color:${titleColor}">
                  ${item.base}${item.variant ? ` · <span style="color:var(--poe-list-rune)">${item.variant}</span>` : ""}
                </div>
                ${item.flags.length ? `
                  <div style="margin-top:4px;font-size:11.5px;font-weight:600;color:var(--ios-label-2)">
                    ${item.flags.map(f => `<span style="color:${f.includes("腐化") ? "var(--ios-red)" : "var(--ios-label-2)"}">${f}</span>`).join('<span style="color:var(--ios-label-4)"> · </span>')}
                  </div>
                ` : ""}

                <div class="listing-center-stats">
                  ${item.props.map(([k, v, aug]) => `<div><span style="color:var(--ios-label-3)">${k}：</span><span style="color:${aug ? "var(--poe-list-magic)" : "var(--ios-label)"};font-weight:500">${v}</span></div>`).join("")}
                  ${item.req ? `<div style="margin-top:4px"><span style="color:var(--ios-label-3)">需求：</span><span style="color:var(--ios-label);font-weight:500">${item.req}</span></div>` : ""}
                  ${item.implicit ? `<div style="color:var(--poe-list-magic);margin-top:5px">${item.implicit}</div>` : ""}
                  ${item.runeMod ? `<div style="color:var(--poe-list-rune);margin-top:2px">${item.runeMod}</div>` : ""}
                </div>

                <div class="detail-glow-line ${tone}" style="margin:8px 16px"></div>

                <div style="display:flex;flex-direction:column;gap:2.5px">
                  ${allMods.map(m => {
                    const left = m.veiled ? "后?" : m.tier ? `${m.side === "prefix" ? "前" : "后"}T${m.tier}` : "";
                    const color = m.src === "fractured" ? "var(--poe-list-fractured)" : m.src === "desecrated" ? "var(--poe-list-desecrated)" : m.src === "crafted" ? "var(--poe-list-crafted)" : "var(--poe-list-magic)";
                    return `
                      <div class="detail-3col-mod ${hasTiers ? "" : "plain"}">
                        ${hasTiers ? `<span style="text-align:left;font-family:var(--font-mono);font-size:10.5px;font-weight:650;color:${m.tier === 1 ? "var(--ios-accent-bright)" : "var(--ios-label-3)"}">${left}</span>` : ""}
                        <span style="text-align:center;font-size:12.5px;line-height:1.42;color:${color}">${renderModBodyHtml(m, true)}</span>
                        ${hasTiers ? `<span></span>` : ""}
                      </div>
                    `;
                  }).join("")}
                </div>
              </div>

              <!-- Quiet Footer Line (no shaded box) -->
              <div class="listing-foot">
                <div style="display:flex;align-items:center;gap:6px;min-width:0">
                  <span style="width:6px;height:6px;border-radius:50%;background:${item.online ? "var(--ios-green)" : "var(--ios-label-4)"};flex-shrink:0"></span>
                  <span style="color:var(--ios-label-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${item.seller}</span>
                </div>
                <span style="font-weight:600;color:${item.instant ? "var(--ios-accent)" : "var(--ios-green)"};white-space:nowrap">${item.instant ? "即刻购买" : "在线"}</span>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

// -------------------------------------------------------------------------
// PAGE 6: 热门 BD · 列表
// -------------------------------------------------------------------------
function renderBuildsList() {
  const list = POT_DATA.builds.filter(b => {
    if (state.buildsClass !== "all" && b.clsCode !== state.buildsClass) return false;
    if (state.buildsScope === "starter" && b.trType === "endgame_only") return false;
    if (state.buildsScope === "endgame" && b.trType === "direct") return false;
    return true;
  });
  const filterActive = state.buildsClass !== "all" || state.buildsScope !== "all";
  const filterTitle = [
    state.buildsClass !== "all" ? (POT_DATA.buildClasses.find(c => c.code === state.buildsClass)?.label || "") : "",
    state.buildsScope === "starter" ? "开荒" : state.buildsScope === "endgame" ? "后期" : ""
  ].filter(Boolean).join("·") || "筛选";

  return `
    <div class="ios-screen-wrap">
      <div class="ios-nav-top">
        <div class="ios-nav-row">
          <div class="lg-segment compact lg-surface" style="width:116px">
            <button class="${state.buildsTrack === "season" ? "active" : ""}" data-set="buildsTrack:season">1.0</button>
            <button class="${state.buildsTrack === "standard" ? "active" : ""}" data-set="buildsTrack:standard">STD</button>
          </div>
          <div class="lg-bar-group lg-surface">
            <button class="lg-icon-btn muted" data-go="settings" aria-label="设置">${ICO.gear}</button>
          </div>
        </div>
      </div>

      <div class="ios-scroll" data-scroll-host="1">
        <div class="ios-large-header">
          <div class="ios-large-title-row">
            <h2 class="ios-large-title">热门 BD</h2>
            <span class="ios-large-count">${list.length} 套</span>
          </div>
        </div>

        <div class="ios-toolbar-row">
          <div class="ios-search-field">
            ${ICO.searchSm}
            <input type="text" placeholder="搜索流派、职业或核心技能…" />
          </div>
          <button class="ios-filter-pill ${filterActive ? "active" : ""}" data-open-sheet="sheet-builds-filter">
            ${ICO.filter}
            <span>${filterTitle}</span>
          </button>
        </div>

        <div class="ios-group-card">
          ${list.map(b => `
            <button class="ios-row indent-lg" data-go="build-detail">
              <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
                <img class="portrait-box" src="${b.ascIcon}" alt="" />
                <img src="${b.skillIcon}" width="28" height="28" style="border-radius:7px;object-fit:contain" alt="" />
              </div>
              <div class="ios-row-main">
                <span class="ios-row-title">${b.title}</span>
                <span class="ios-row-sub">${b.asc} · <span style="color:${b.trType === "endgame_only" ? "var(--ios-red)" : "var(--ios-label-3)"}">${b.transition}</span></span>
              </div>
              <div class="ios-row-trail">
                <span style="font-size:15px;font-weight:700;color:${b.share >= 6 ? "var(--ios-ember)" : "var(--ios-accent-bright)"}">${b.share.toFixed(1)}%</span>
                <span style="font-size:11.5px;color:var(--ios-label-3)">${b.cost}</span>
              </div>
            </button>
          `).join("")}
        </div>
      </div>
    </div>
  `;
}

// -------------------------------------------------------------------------
// PAGE 7: BD 详情页 (Push View — 技能 / 装备 / 天赋 三页签完整可切换)
// -------------------------------------------------------------------------
function renderBuildDetail() {
  const b = POT_DATA.builds[0];
  return `
    <div class="ios-screen-wrap">
      <div class="ios-nav-top">
        <div class="ios-nav-row">
          <button class="lg-circle-btn lg-surface" data-go="builds-list" aria-label="返回">${ICO.back}</button>
          <span class="ios-inline-title">${b.title}</span>
          <div class="lg-bar-group lg-surface">
            <button class="lg-icon-btn accent" style="width:auto;padding:0 9px;font-size:11.5px;font-weight:650;border-radius:999px">1.0</button>
            <button class="lg-icon-btn accent" aria-label="在浏览器打开">${ICO.safari}</button>
          </div>
        </div>
      </div>

      <div class="ios-scroll no-tabbar" data-scroll-host="1">
        <div class="build-hero-card">
          <img class="portrait-box" style="width:46px;height:46px" src="${b.ascIcon}" alt="" />
          <img src="${b.skillIcon}" width="32" height="32" style="border-radius:8px" alt="" />
          <div class="ios-row-main">
            <div style="display:flex;align-items:center;gap:6px">
              <span style="font-size:14px;font-weight:650;color:var(--ios-accent)">${b.cls} · ${b.asc}</span>
              <span class="ios-tag ember">${b.share}%</span>
            </div>
            <div class="build-ratings">
              <span>开荒 <b>${b.ratings.starter}</b></span>
              <span>刷图 <b>${b.ratings.clear}</b></span>
              <span>攻坚 <b>${b.ratings.boss}</b></span>
              <span>生存 <b>${b.ratings.tank}</b></span>
            </div>
          </div>
        </div>

        <div style="padding:0 16px 12px;display:flex;align-items:center;gap:8px">
          <div class="lg-segment lg-surface" style="flex:1">
            ${[["skills","技能"],["gear","装备"],["passive","天赋"]].map(([k,l]) => `
              <button class="${state.buildDetailTab === k ? "active" : ""}" data-set="buildDetailTab:${k}">${l}</button>
            `).join("")}
          </div>
          <div class="lg-segment compact" style="background:var(--ios-surface);border:0.5px solid var(--ios-sep);padding:2px">
            ${[["endgame_bis","毕业"],["endgame_budget","异界"],["starter","开荒"]].map(([k,l]) => `
              <button class="${state.buildStage === k ? "active" : ""}" data-set="buildStage:${k}" style="padding:0 8px">${l}</button>
            `).join("")}
          </div>
        </div>

        ${state.buildDetailTab !== "passive" ? `
          <div class="notes-card">
            <button style="width:100%;text-align:left" data-action="toggle-build-notes">
              <div style="display:flex;align-items:center;gap:6px;margin-bottom:5px">
                <span style="font-size:12px;font-weight:650;color:var(--ios-accent);font-variant-numeric:tabular-nums">${b.levelRange}</span>
                <span class="ios-tag ember">1.0</span>
                <span class="ios-tag danger">避坑 ${b.avoid.length}</span>
                <span style="margin-left:auto;font-size:11.5px;color:var(--ios-label-3)">${state.buildNotesOpen ? "收起" : "展开"}</span>
              </div>
              <div style="font-size:12.5px;color:var(--ios-label-2);line-height:1.5">${b.summary}</div>
            </button>
            ${state.buildNotesOpen ? `
              <div style="border-top:0.5px solid var(--ios-sep);margin-top:10px;padding-top:10px;display:flex;flex-direction:column;gap:8px;font-size:12px">
                <div><span class="ios-tag success" style="margin-right:5px">加强</span><span style="color:var(--ios-label-2)">${b.delta}</span></div>
                <div>
                  <div style="color:var(--ios-red);font-weight:600;margin-bottom:3px">避坑地图词缀</div>
                  ${b.avoid.map(a => `<div style="color:var(--ios-red);opacity:0.9">• ${a}</div>`).join("")}
                </div>
              </div>
            ` : ""}
          </div>
        ` : ""}

        ${state.buildDetailTab === "skills" ? renderBuildSkillsBody()
          : state.buildDetailTab === "gear" ? renderBuildGearBody()
          : renderBuildPassiveBody()}
      </div>
    </div>
  `;
}

function renderBuildSkillsBody() {
  return `
    <div class="ios-group-card">
      ${POT_DATA.buildDetailSkills.map(sg => `
        <div class="skill-group-row ${sg.core ? "primary" : ""}">
          <button style="display:flex;align-items:center;gap:9px;width:100%" data-open-sheet="sheet-gem-detail">
            <img src="${sg.icon}" width="26" height="26" style="border-radius:6px" alt="" />
            <span style="font-size:15px;font-weight:650;color:${sg.core ? "var(--ios-accent-bright)" : "var(--ios-label)"}">${sg.name}</span>
            ${sg.core ? `<span class="ios-tag gold">核心</span>` : ""}
          </button>
          <div class="support-chips">
            ${sg.supports.map(sup => `
              <button class="support-chip" data-open-sheet="sheet-gem-detail">
                <img src="${sup.icon}" width="16" height="16" style="border-radius:4px" alt="" />
                <span style="color:${sup.lineage ? "var(--ios-accent)" : "inherit"}">${sup.name}</span>
              </button>
            `).join("")}
          </div>
        </div>
      `).join("")}
    </div>
  `;
}

function renderBuildGearBody() {
  return `
    <div class="ios-group-card" style="margin-bottom:10px">
      <div class="ios-row indent-sm" style="min-height:42px;justify-content:space-between">
        <span style="font-size:13px;color:var(--ios-label-3)">必需暗金预估造价</span>
        <span style="font-size:14px;font-weight:700;color:var(--ios-accent-bright);font-variant-numeric:tabular-nums">≈ 156 div</span>
      </div>
    </div>
    <div class="ios-group-card">
      ${POT_DATA.buildDetailGear.map((g, idx) => `
        <div style="padding:12px 14px;${idx > 0 ? "border-top:0.5px solid var(--ios-sep)" : ""}">
          <div style="display:flex;align-items:center;gap:10px">
            <img src="${g.icon}" width="36" height="36" style="object-fit:contain;flex-shrink:0" alt="" data-open-sheet="${g.kind === "unique" ? "sheet-unique-detail" : ""}" />
            <div class="ios-row-main">
              <div class="ios-row-title-line">
                <span class="ios-tag muted">${g.slot}</span>
                <span class="ios-row-title ${g.kind === "unique" ? "unique" : "rare"}">${g.name}</span>
              </div>
              <span class="ios-row-sub">${g.kind === "unique" ? g.base : `iLv ${g.ilvl}+`}${g.optional ? " · 可选" : ""}</span>
            </div>
            <button class="ios-chip active" style="height:28px;padding:0 10px;font-size:12px" data-go="market-results">${g.price || "查市集"}</button>
          </div>
          <div style="font-size:12px;color:var(--ios-label-2);margin-top:6px;padding-left:46px;line-height:1.45">${g.note}</div>
          ${g.targets ? `
            <div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:7px;padding-left:46px">
              ${g.targets.map(t => `<span class="ios-tag ${t.gen}">T${t.tier} ${t.text}</span>`).join("")}
            </div>
          ` : ""}
        </div>
      `).join("")}
    </div>
  `;
}

function renderPassiveSVG(mini = true) {
  // Stylized authentic PoE2 star-map constellation with golden allocated path + WS1 cyan + WS2 amber
  return `
    <svg viewBox="0 0 360 220" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id="starGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#f2c86c" stop-opacity="0.32"/>
          <stop offset="100%" stop-color="#0b0907" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <circle cx="180" cy="112" r="95" fill="url(#starGlow)"/>
      <!-- Background unallocated web -->
      <g stroke="rgba(165,136,92,0.22)" stroke-width="1.2" fill="none">
        <circle cx="180" cy="112" r="34"/><circle cx="180" cy="112" r="68"/><circle cx="180" cy="112" r="102"/>
        <path d="M180 112 L90 50 L45 78 M180 112 L275 56 L322 86 M180 112 L104 176 L54 162 M180 112 L262 174 L318 158"/>
        <path d="M145 78 L180 42 L222 72 M138 145 L180 182 L226 146"/>
      </g>
      <!-- Allocated golden main path -->
      <g stroke="#f0c766" stroke-width="2.4" stroke-linecap="round" fill="none">
        <path d="M180 112 L212 96 L246 92 L274 72 L302 84"/>
        <path d="M246 92 L264 124 L292 136 L274 162"/>
        <path d="M212 96 L202 64 L228 44"/>
      </g>
      <!-- Weapon Set I (cyan) & Weapon Set II (amber) -->
      <path d="M274 72 L292 44 L322 50" stroke="#4dc8ff" stroke-width="2.2" fill="none"/>
      <path d="M264 124 L240 156 L218 174" stroke="#ff9f43" stroke-width="2.2" fill="none"/>
      <!-- Center Medallion -->
      <circle cx="180" cy="112" r="24" fill="#17120c" stroke="#d9ae58" stroke-width="1.8"/>
      <circle cx="180" cy="112" r="18" fill="none" stroke="rgba(240,199,102,0.35)" stroke-dasharray="3 3"/>
      <text x="180" y="116" text-anchor="middle" fill="#ffe194" font-size="10" font-weight="700">升华</text>
      <!-- Allocated nodes -->
      ${[
        [212,96,4,"#ffe08e"],[246,92,6,"#f5c55a"],[274,72,5,"#ffe08e"],[302,84,8,"#ffd46b"],
        [264,124,5,"#ffe08e"],[292,136,7,"#ffd46b"],[274,162,5,"#ffe08e"],[202,64,4,"#ffe08e"],[228,44,7,"#ffd46b"],
        [292,44,4,"#4dc8ff"],[322,50,6,"#4dc8ff"],[240,156,4,"#ff9f43"],[218,174,6,"#ff9f43"]
      ].map(([cx,cy,r,c]) => `
        <circle cx="${cx}" cy="${cy}" r="${r + 2.5}" fill="${c}" opacity="0.22"/>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="#1a140d" stroke="${c}" stroke-width="1.8"/>
      `).join("")}
    </svg>
  `;
}

function renderBuildPassiveBody() {
  return `
    <div style="padding:0 16px;display:flex;flex-direction:column;gap:12px">
      <div style="display:flex;align-items:center;justify-content:space-between">
        <div>
          <div style="font-size:15px;font-weight:650">天赋星盘</div>
          <div style="font-size:12px;color:var(--ios-label-3)">主树 118 点 · 升华 8 点</div>
        </div>
        <button class="ios-chip active" data-go="passive-tree">全屏交互 ${ICO.expand}</button>
      </div>

      <div class="passive-canvas-box" data-go="passive-tree">
        ${renderPassiveSVG(true)}
        <div style="position:absolute;left:10px;bottom:10px;display:flex;gap:8px;padding:4px 10px;border-radius:999px;background:rgba(12,10,8,0.72);backdrop-filter:blur(12px);font-size:10.5px;color:#eee">
          <span>● 118 点</span>
          <span style="color:#4dc8ff">● 武器 I</span>
          <span style="color:#ff9f43">● 武器 II</span>
        </div>
      </div>

      <div>
        <div style="font-size:12px;font-weight:600;color:var(--ios-label-3);margin-bottom:6px">武器大师 · 升华顺序</div>
        <div class="ios-hscroll" style="padding:0">
          ${["1 精准兵器", "2 绝境反击", "3 双锋专精", "4 战神姿态"].map((s, i) => `
            <button class="ios-chip ${i === 0 ? "active" : ""}" data-go="passive-tree">${s}</button>
          `).join("")}
        </div>
      </div>

      <div class="ios-group-card" style="margin:0;padding:12px 14px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
          <div>
            <div style="font-size:11px;color:var(--ios-label-3)">推荐项链涂油</div>
            <div style="font-size:14.5px;font-weight:650;color:var(--ios-accent-bright)">致命锋芒</div>
          </div>
          <div style="display:flex;gap:4px">
            <span class="ios-tag muted">孤独</span><span class="ios-tag muted">贪婪</span><span class="ios-tag muted">嫉妒</span>
          </div>
        </div>
        <div style="font-size:12px;color:var(--ios-label-2)">暴击几率提高 30%，暴击伤害加成 +25%</div>
      </div>

      <div>
        <div style="font-size:12px;font-weight:600;color:var(--ios-label-3);margin-bottom:6px">核心基石与大点</div>
        <div class="ios-hscroll" style="padding:0">
          ${["坚毅之心", "钢铁反射", "刀锋大师", "疾风步", "处刑本能"].map(k => `
            <button class="ios-chip" data-go="passive-tree">${k}</button>
          `).join("")}
        </div>
      </div>
    </div>
  `;
}

// -------------------------------------------------------------------------
// PAGE 8: 全屏交互式天赋树 (Full-Screen Cover — Pure Liquid Glass HUD!)
// -------------------------------------------------------------------------
function renderPassiveTreeFull() {
  const nodes = {
    n1: { name: "钢铁反射", en: "Iron Reflexes", kind: "基石", stats: ["将全部闪避值转化为护甲", "敏捷不再提供额外闪避加成"], recipe: null },
    n2: { name: "致命锋芒", en: "Deadly Precision", kind: "核心大点", stats: ["暴击几率提高 30%", "暴击伤害加成 +25%", "攻击命中率提高 18%"], recipe: ["孤独", "贪婪", "嫉妒"] },
    n3: { name: "双锋专精", en: "Twin Blade Mastery", kind: "升华大点", stats: ["双持或单手剑攻击速度提高 20%", "主手暴击时额外触发一次副手斩击"], recipe: null }
  };
  const activeNode = state.passiveSelectedNode ? nodes[state.passiveSelectedNode] : null;

  return `
    <div class="passive-fullscreen">
      <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center">
        <svg viewBox="0 0 393 852" width="393" height="852">
          <defs>
            <radialGradient id="ptCore" cx="50%" cy="46%" r="55%">
              <stop offset="0%" stop-color="#e5b864" stop-opacity="0.22"/>
              <stop offset="55%" stop-color="#18120b" stop-opacity="0.08"/>
              <stop offset="100%" stop-color="#050403" stop-opacity="0"/>
            </radialGradient>
          </defs>
          <rect width="393" height="852" fill="url(#ptCore)"/>
          ${!state.passiveFocusOnly ? `
            <g stroke="rgba(165,136,92,0.18)" stroke-width="1.2" fill="none">
              <circle cx="196" cy="400" r="68"/><circle cx="196" cy="400" r="132"/><circle cx="196" cy="400" r="196"/><circle cx="196" cy="400" r="260"/>
              <path d="M196 400 L40 240 M196 400 L352 240 M196 400 L40 560 M196 400 L352 560 M196 140 L196 660 M20 400 L373 400"/>
            </g>
          ` : ""}
          <!-- Lit Golden Path -->
          <g stroke="#f0c766" stroke-width="3" stroke-linecap="round" fill="none">
            <path d="M196 400 L248 368 L286 320 L318 264"/>
            <path d="M248 368 L296 410 L334 456 L290 520"/>
            <path d="M196 400 L150 352 L116 296 L154 240"/>
          </g>
          ${state.passiveWs1 ? `<path d="M286 320 L344 300 L362 242" stroke="#4dc8ff" stroke-width="2.6" fill="none"/>` : ""}
          ${state.passiveWs2 ? `<path d="M296 410 L264 494 L228 548" stroke="#ff9f43" stroke-width="2.6" fill="none"/>` : ""}
          <!-- Ascendancy Center Medallion -->
          <circle cx="196" cy="400" r="46" fill="#17120c" stroke="#e5b864" stroke-width="2.2"/>
          <circle cx="196" cy="400" r="36" fill="none" stroke="rgba(229,184,100,0.4)" stroke-dasharray="4 4"/>
          <text x="196" y="396" text-anchor="middle" fill="#ffe29a" font-size="13" font-weight="700">${state.passiveAscMode ? "升华轮盘" : "武器大师"}</text>
          <text x="196" y="413" text-anchor="middle" fill="#a89e8c" font-size="10.5">8 / 8 点</text>
          <!-- Interactive Selectable Nodes -->
          <g style="cursor:pointer" data-set="passiveSelectedNode:n1">
            <circle cx="154" cy="240" r="18" fill="#ffd46b" opacity="${state.passiveSelectedNode === "n1" ? "0.38" : "0.14"}"/>
            <circle cx="154" cy="240" r="12" fill="#1c150c" stroke="#ffd46b" stroke-width="2.4"/>
            <text x="154" y="218" text-anchor="middle" fill="#f5e6c4" font-size="11.5" font-weight="600">钢铁反射</text>
          </g>
          <g style="cursor:pointer" data-set="passiveSelectedNode:n2">
            <circle cx="318" cy="264" r="18" fill="#ffd46b" opacity="${state.passiveSelectedNode === "n2" ? "0.42" : "0.14"}"/>
            <circle cx="318" cy="264" r="11" fill="#1c150c" stroke="#ffd46b" stroke-width="2.4"/>
            <text x="318" y="294" text-anchor="middle" fill="#ffe29a" font-size="11" font-weight="600">致命锋芒 ★</text>
          </g>
          <g style="cursor:pointer" data-set="passiveSelectedNode:n3">
            <circle cx="290" cy="520" r="18" fill="#ffd46b" opacity="${state.passiveSelectedNode === "n3" ? "0.38" : "0.14"}"/>
            <circle cx="290" cy="520" r="11" fill="#1c150c" stroke="#ffd46b" stroke-width="2.4"/>
            <text x="290" y="548" text-anchor="middle" fill="#f5e6c4" font-size="11" font-weight="600">双锋专精</text>
          </g>
        </svg>
      </div>

      <!-- Floating iOS 27 Liquid Glass Top HUD -->
      <div class="passive-hud-top">
        <div class="passive-hud-row">
          <button class="lg-circle-btn lg-surface" style="color:#fff" data-go="build-detail" aria-label="关闭">${ICO.close}</button>
          <div class="passive-hud-pill lg-surface">
            <img src="${ASSET("class-icons/master_at_arms.webp")}" width="28" height="28" style="border-radius:50%;object-fit:cover;border:1px solid #e5b864" alt="" />
            <div style="line-height:1.15">
              <div style="font-size:13px;font-weight:650;color:#fff">武器大师</div>
              <div style="font-size:10.5px;color:rgba(255,255,255,0.65)">118 点 · 升华 8 点</div>
            </div>
          </div>
          <div class="lg-bar-group lg-surface">
            <button class="lg-icon-btn" style="color:#fff" data-open-sheet="sheet-passive-summary" aria-label="属性汇总">${ICO.list}</button>
            <button class="lg-icon-btn" style="color:#fff" data-action="noop" aria-label="居中">${ICO.scope}</button>
          </div>
        </div>
        <div class="ios-hscroll" style="padding:0;gap:5px">
          ${[["endgame_bis","毕业"],["endgame_budget","异界"],["starter","开荒"]].map(([k,l]) => `
            <button class="lg-pill-btn lg-surface ${state.buildStage === k ? "active" : ""}" style="height:29px;padding:0 9px;font-size:11.5px;color:${state.buildStage === k ? "#ffe29a" : "#e5e7eb"}" data-set="buildStage:${k}">${l}</button>
          `).join("")}
          <button class="lg-pill-btn lg-surface ${state.passiveFocusOnly ? "active" : ""}" style="height:29px;padding:0 9px;font-size:11.5px;color:${state.passiveFocusOnly ? "#ffe29a" : "#e5e7eb"}" data-action="toggle-passive-focus">${state.passiveFocusOnly ? "仅看已点" : "星图"}</button>
          <button class="lg-pill-btn lg-surface" style="height:29px;padding:0 9px;font-size:11.5px;color:${state.passiveWs1 ? "#4dc8ff" : "rgba(255,255,255,0.45)"}" data-action="toggle-ws1">武器I</button>
          <button class="lg-pill-btn lg-surface" style="height:29px;padding:0 9px;font-size:11.5px;color:${state.passiveWs2 ? "#ff9f43" : "rgba(255,255,255,0.45)"}" data-action="toggle-ws2">武器II</button>
        </div>
      </div>

      ${activeNode ? `
        <div class="passive-node-card lg-surface">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
            <div style="display:flex;align-items:center;gap:7px">
              <span class="ios-tag gold">${activeNode.kind}</span>
              <span style="font-size:15px;font-weight:700;color:#ffe29a">${activeNode.name}</span>
              <span style="font-size:11.5px;color:rgba(255,255,255,0.55)">${activeNode.en}</span>
            </div>
            <button class="sheet-close-orb" style="width:28px;height:28px;background:rgba(255,255,255,0.10);color:#fff" data-set="passiveSelectedNode:">${ICO.close}</button>
          </div>
          ${activeNode.stats.map(s => `<div style="font-size:13px;color:#9eb0ff;line-height:1.5">• ${s}</div>`).join("")}
          ${activeNode.recipe ? `
            <div style="display:flex;align-items:center;gap:5px;margin-top:8px">
              <span style="font-size:11.5px;color:rgba(255,255,255,0.6)">涂油配方：</span>
              ${activeNode.recipe.map(r => `<span class="ios-tag gold">${r}</span>`).join("")}
            </div>
          ` : ""}
        </div>
      ` : `
        <button class="passive-fab lg-surface" data-action="toggle-passive-asc">
          <img src="${ASSET("class-icons/master_at_arms.webp")}" width="32" height="32" style="border-radius:50%;object-fit:cover;border:1px solid #ffe08e" alt="" />
          <span>${state.passiveAscMode ? "返回主树" : "升华圆盘"}</span>
        </button>
      `}
    </div>
  `;
}

// -------------------------------------------------------------------------
// PAGE 9: 模拟做装主舞台
// -------------------------------------------------------------------------
function renderCraftSim() {
  const prefixes = state.craftAffixes.filter(a => a.side === "prefix");
  const suffixes = state.craftAffixes.filter(a => a.side === "suffix");
  const dock = POT_DATA.craftOrbs[state.craftDockTab];
  const isGraded = Array.isArray(dock[0]);

  return `
    <div class="craft-layout">
      <div class="ios-nav-top">
        <div class="ios-nav-row">
          <h2 style="font-family:var(--font-display);font-size:22px;font-weight:700;letter-spacing:-0.02em">模拟做装</h2>
          <div style="display:flex;align-items:center;gap:6px">
            <div class="lg-bar-group lg-surface">
              <button class="lg-icon-btn accent" data-action="craft-undo" aria-label="回退">${ICO.undo}</button>
              <button class="lg-icon-btn accent" data-action="craft-retry" aria-label="重试">${ICO.retry}</button>
              <button class="lg-icon-btn muted" data-action="craft-reset" aria-label="重置">${ICO.reset}</button>
            </div>
            <button class="lg-circle-btn lg-surface" style="color:var(--ios-label-2)" data-go="settings" aria-label="设置">${ICO.gear}</button>
          </div>
        </div>
      </div>

      <div class="craft-stage-scroll">
        <div style="display:flex;gap:8px;margin-bottom:10px">
          <button class="ios-filter-pill" style="flex:1;justify-content:space-between" data-open-sheet="sheet-craft-base">
            <span style="display:flex;align-items:center;gap:6px;color:var(--ios-label);font-weight:600">
              ${ICO.filter} ${state.craftBase}
              <span style="font-weight:400;color:var(--ios-label-3)">· iLv ${state.craftIlvl}</span>
            </span>
            <span class="ios-chevron">${ICO.chevronDown}</span>
          </button>
          <button class="ios-filter-pill active" data-open-sheet="sheet-craft-market">查市价</button>
        </div>

        <!-- Game-Fidelity Obsidian Craft Stage -->
        <div class="craft-item-stage">
          <div class="craft-item-head">
            <div data-open-sheet="sheet-craft-base" style="cursor:pointer">
              <div style="font-size:17px;font-weight:650;color:var(--poe-rare)">${state.craftBase}</div>
              <div style="font-size:12px;color:rgba(235,235,245,0.55);margin-top:2px;font-variant-numeric:tabular-nums">
                稀有 · iLv ${state.craftIlvl} · <span style="color:#e5b864">已花 ${state.craftSpent}</span>
              </div>
            </div>
            <button class="ios-tag gold" style="height:28px;padding:0 10px;border-radius:9px;font-size:12px" data-open-sheet="sheet-craft-manual-add">+ 添加词缀</button>
          </div>

          <div class="craft-divider"></div>

          <div style="display:flex;flex-direction:column;gap:12px">
            <!-- Prefix -->
            <div>
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">
                <span style="font-size:11.5px;font-weight:650;color:var(--poe-magic)">前缀 <span style="color:rgba(255,255,255,0.38)">${prefixes.length}/3</span></span>
                <span style="font-size:10.5px;color:rgba(255,255,255,0.34)">阶 · 词缀等级</span>
              </div>
              ${prefixes.map(a => `
                <button class="craft-affix-row ${a.isNew ? "is-new" : ""}" data-open-sheet="sheet-craft-edit-affix">
                  <span style="font-size:13.5px;color:${a.fractured ? "var(--poe-fractured)" : "var(--poe-magic)"}">${a.text}</span>
                  <span style="display:flex;align-items:center;gap:5px;flex-shrink:0">
                    ${a.isNew ? `<span class="ios-tag" style="background:#e5b864;color:#12100b;height:16px">新</span>` : ""}
                    ${a.fractured ? `<span class="ios-tag fractured">分裂</span>` : ""}
                    <span style="font-size:11.5px;color:rgba(255,255,255,0.5);font-variant-numeric:tabular-nums">T${a.tier}·${a.ilvl}</span>
                  </span>
                </button>
              `).join("")}
              ${Array.from({ length: Math.max(0, 3 - prefixes.length) }).map(() => `
                <button class="craft-empty-slot" data-open-sheet="sheet-craft-manual-add">
                  ${ICO.plusCircle} <span>空前缀位</span>
                </button>
              `).join("")}
            </div>

            <!-- Suffix -->
            <div>
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">
                <span style="font-size:11.5px;font-weight:650;color:#e5b864">后缀 <span style="color:rgba(255,255,255,0.38)">${suffixes.length}/3</span></span>
              </div>
              ${suffixes.map(a => `
                <button class="craft-affix-row ${a.isNew ? "is-new" : ""}" data-open-sheet="sheet-craft-edit-affix">
                  <span style="font-size:13.5px;color:var(--poe-magic)">${a.text}</span>
                  <span style="font-size:11.5px;color:rgba(255,255,255,0.5);font-variant-numeric:tabular-nums;flex-shrink:0">T${a.tier}·${a.ilvl}</span>
                </button>
              `).join("")}
              ${Array.from({ length: Math.max(0, 3 - suffixes.length) }).map(() => `
                <button class="craft-empty-slot" data-open-sheet="sheet-craft-manual-add">
                  ${ICO.plusCircle} <span>空后缀位</span>
                </button>
              `).join("")}
            </div>
          </div>
        </div>

        <div class="craft-utility-row">
          <button style="display:flex;align-items:center;gap:4px;font-size:12.5px;color:var(--ios-label-2)" data-open-sheet="sheet-craft-pool">
            <span>剩余词缀池 · 前缀 11 · 后缀 14</span>
            <span class="ios-chevron">${ICO.chevron}</span>
          </button>
          <button style="display:flex;align-items:center;gap:4px;font-size:12.5px;font-weight:600;color:var(--ios-accent)" data-open-sheet="sheet-craft-steps">
            <span>步骤 ${state.craftStepsCount} · ${state.craftSpent}</span>
            <span class="ios-chevron">${ICO.chevron}</span>
          </button>
        </div>
      </div>

      <!-- Floating Liquid Glass 4-Group Currency Dock -->
      <div class="craft-dock-wrap">
        <div class="craft-dock-glass lg-surface">
          <div class="lg-segment full compact" style="background:rgba(128,128,140,0.14)">
            ${[["basic","基础"],["rare","稀有"],["det","定向"],["socket","插槽"]].map(([k,l]) => `
              <button class="${state.craftDockTab === k ? "active" : ""}" data-set="craftDockTab:${k}">${l}</button>
            `).join("")}
          </div>
          ${isGraded ? `
            <div class="craft-orb-grid">
              ${dock.map(col => `
                <div class="craft-orb-col">
                  ${col.map(orb => `
                    <button class="craft-orb-tile ${orb.usable ? "" : "disabled"}" data-open-sheet="${orb.usable ? "sheet-craft-use" : ""}">
                      <div class="craft-orb-icon-wrap">
                        <img src="${orb.icon}" width="28" height="28" alt=""/>
                        ${orb.grade > 0 ? `<span class="craft-orb-grade">${orb.grade === 1 ? "II" : "III"}</span>` : ""}
                      </div>
                      <span class="craft-orb-name">${orb.name}</span>
                      ${orb.price ? `<span class="craft-orb-price">${orb.price}</span>` : ""}
                    </button>
                  `).join("")}
                </div>
              `).join("")}
            </div>
          ` : `
            <div class="craft-orb-grid" style="min-height:196px;align-content:start">
              ${dock.map(orb => `
                <button class="craft-orb-tile ${orb.usable ? "" : "disabled"}" data-open-sheet="${orb.usable ? "sheet-craft-use" : ""}">
                  <div class="craft-orb-icon-wrap"><img src="${orb.icon}" width="30" height="30" alt=""/></div>
                  <span class="craft-orb-name">${orb.name}</span>
                  ${orb.price ? `<span class="craft-orb-price">${orb.price}</span>` : ""}
                </button>
              `).join("")}
            </div>
          `}
        </div>
      </div>
    </div>
  `;
}

// -------------------------------------------------------------------------
// PAGE 10: 百科 · 物品与宝石
// -------------------------------------------------------------------------
function renderCodexItems() {
  return `
    <div class="ios-screen-wrap">
      <div class="ios-nav-top">
        <div class="ios-nav-row">
          <div class="lg-segment compact lg-surface" style="width:136px">
            <button class="active" data-go="codex-items">物品</button>
            <button data-go="codex-mods">词缀</button>
          </div>
          <div class="lg-bar-group lg-surface">
            <button class="lg-icon-btn muted" data-go="settings" aria-label="设置">${ICO.gear}</button>
          </div>
        </div>
      </div>

      <div class="ios-scroll" data-scroll-host="1">
        <div class="ios-large-header">
          <div class="ios-large-title-row">
            <h2 class="ios-large-title">物品与宝石</h2>
            <span class="ios-large-count">3,418</span>
          </div>
        </div>

        <div class="ios-toolbar-row">
          <div class="ios-search-field">
            ${ICO.searchSm}
            <input type="text" placeholder="搜索底材、暗金、宝石或通货…" />
          </div>
          <button class="ios-filter-pill active" data-open-sheet="sheet-codex-item-cat">
            ${ICO.filter}
            <span>武器</span>
          </button>
        </div>

        ${POT_DATA.codexItems.map(sec => `
          <div class="ios-section-head">
            <span class="ios-section-title" style="color:var(--ios-accent)">${sec.sec} · ${sec.items.length}</span>
          </div>
          <div class="ios-group-card">
            ${sec.items.map(it => {
              const target = it.kind === "unique" ? "sheet-unique-detail" : it.kind === "gem" ? "sheet-gem-detail" : "sheet-currency-detail";
              return `
                <button class="ios-row" data-open-sheet="${target}">
                  <img class="ios-row-icon" src="${it.icon}" alt="" />
                  <div class="ios-row-main">
                    <div class="ios-row-title-line">
                      <span class="ios-row-title ${it.kind === "unique" ? "unique" : it.kind === "gem" ? "gem" : ""}">${it.name}</span>
                      ${it.variant ? `<span class="ios-tag rune">${it.variant}</span>` : ""}
                    </div>
                  </div>
                  ${it.base ? `<span style="font-size:12.5px;color:var(--ios-label-3)">${it.base}</span>` : ""}
                  <span class="ios-chevron">${ICO.chevron}</span>
                </button>
              `;
            }).join("")}
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

// -------------------------------------------------------------------------
// PAGE 11: 百科 · 词缀池
// -------------------------------------------------------------------------
function renderCodexMods() {
  const hasRange = state.codexIlvlMin || state.codexIlvlMax;
  return `
    <div class="ios-screen-wrap">
      <div class="ios-nav-top">
        <div class="ios-nav-row">
          <div class="lg-segment compact lg-surface" style="width:136px">
            <button data-go="codex-items">物品</button>
            <button class="active" data-go="codex-mods">词缀</button>
          </div>
          <div style="display:flex;align-items:center;gap:6px">
            <button class="lg-pill-btn lg-surface ${hasRange ? "active" : ""}" style="height:36px;font-size:12px" data-open-sheet="sheet-mods-ilvl">
              ${ICO.filter}
              <span>${hasRange ? `${state.codexIlvlMin}~${state.codexIlvlMax}` : "iLv"}</span>
            </button>
            <button class="lg-circle-btn lg-surface" style="color:var(--ios-label-2)" data-go="settings" aria-label="设置">${ICO.gear}</button>
          </div>
        </div>
      </div>

      <div class="ios-scroll" data-scroll-host="1">
        <div class="ios-large-header">
          <div class="ios-large-title-row">
            <h2 class="ios-large-title">词缀库</h2>
            <span class="ios-large-count">186 条</span>
          </div>
        </div>

        <div class="ios-toolbar-row">
          <div class="ios-search-field">
            ${ICO.searchSm}
            <input type="text" placeholder="搜索词缀文本或属性…" />
          </div>
          <button class="ios-filter-pill active" data-open-sheet="sheet-mods-base">
            ${ICO.filter}
            <span>弓 · 敏捷</span>
          </button>
        </div>

        ${hasRange ? `
          <div class="ios-banner" style="background:var(--ios-accent-soft);color:var(--ios-accent-bright)">
            ${ICO.filter}
            <span>物品等级 ${state.codexIlvlMin}~${state.codexIlvlMax}</span>
            <button class="ios-banner-action" data-action="clear-mod-ilvl">清除</button>
          </div>
        ` : ""}

        <div style="display:flex;flex-direction:column;gap:10px">
          ${POT_DATA.codexMods.map(sec => {
            const isOpen = !!state.codexModOpen[sec.id];
            return `
              <div class="ios-group-card">
                <button class="mod-section-header" data-toggle-mod-sec="${sec.id}">
                  <div style="display:flex;align-items:baseline;gap:8px">
                    <span>${sec.title}</span>
                    <span style="font-size:12px;font-weight:450;color:var(--ios-label-3)">${sec.summary}</span>
                  </div>
                  <span style="color:var(--ios-label-3);transform:rotate(${isOpen ? 180 : 0}deg);transition:transform 0.18s">${ICO.chevronDown}</span>
                </button>
                ${isOpen ? `
                  ${sec.prefix.length ? `
                    <div class="mod-side-bar" style="color:var(--poe-list-magic)">
                      <span class="bar-pip" style="background:var(--poe-list-magic)"></span>前缀 ${sec.prefix.length}
                    </div>
                    ${sec.prefix.map(m => renderModFamilyRow(m)).join("")}
                  ` : ""}
                  ${sec.suffix.length ? `
                    <div class="mod-side-bar" style="color:var(--ios-accent)">
                      <span class="bar-pip" style="background:var(--ios-accent)"></span>后缀 ${sec.suffix.length}
                    </div>
                    ${sec.suffix.map(m => renderModFamilyRow(m)).join("")}
                  ` : ""}
                ` : ""}
              </div>
            `;
          }).join("")}
        </div>
      </div>
    </div>
  `;
}

function renderModFamilyRow(m) {
  const open = !!state.codexModExpanded[m.key];
  return `
    <div style="border-top:0.5px solid var(--ios-sep)">
      <button class="ios-row indent-sm" style="min-height:46px;padding:8px 14px" data-toggle-mod-fam="${m.key}">
        <span style="color:var(--ios-label-3);transform:rotate(${open ? 90 : 0}deg);transition:transform 0.16s">${ICO.chevron}</span>
        <div class="ios-row-main"><span class="ios-row-title" style="font-size:14px">${m.title}</span></div>
        <span style="font-size:12px;color:var(--ios-label-3);font-variant-numeric:tabular-nums">${m.summary}</span>
      </button>
      ${open ? `
        <div class="mod-tier-panel">
          ${m.tiers.map(t => `
            <div class="mod-tier-row">
              <span style="font-weight:700;color:var(--ios-accent-bright)">T${t.t}</span>
              <span style="color:var(--ios-label-2)">${t.ilvl}级</span>
              <span style="color:var(--ios-label-3);text-align:right">${t.w}</span>
              <span style="color:var(--ios-label)">${t.text}</span>
            </div>
          `).join("")}
        </div>
      ` : ""}
    </div>
  `;
}

// -------------------------------------------------------------------------
// PAGE 12: 设置 (Push View — Pure iOS 27 Inset Grouped Settings)
// -------------------------------------------------------------------------
function renderSettings() {
  const upState = state.settingsUpdateState;
  const upLabel = upState === "idle" ? "检查更新" : upState === "available" ? "立即更新" : "检查更新";
  const upSub = upState === "available" ? "发现新版本（1.0.0 · 20261223.1）" : upState === "done" ? "当前已是最新数据" : "";

  return `
    <div class="ios-screen-wrap">
      <div class="ios-nav-top">
        <div class="ios-nav-row">
          <button class="lg-circle-btn lg-surface" data-go="${state.prevPage === "settings" ? "prices-currency" : state.prevPage}" aria-label="返回">${ICO.back}</button>
          <span class="ios-inline-title">设置</span>
          <div style="width:40px"></div>
        </div>
      </div>

      <div class="ios-scroll no-tabbar" data-scroll-host="1">
        <div class="ios-section-head" style="padding-top:4px"><span class="ios-section-title">通用</span></div>
        <div class="ios-group-card">
          <div class="ios-row indent-sm" style="justify-content:space-between">
            <span class="ios-row-title" style="font-weight:500">显示语言</span>
            <div class="lg-segment compact" style="background:var(--ios-surface-2)">
              ${[["cn","简中"],["tw","繁中"],["en","English"]].map(([k,l]) => `
                <button class="${state.settingsLang === k ? "active" : ""}" data-set="settingsLang:${k}">${l}</button>
              `).join("")}
            </div>
          </div>
          <button class="ios-row indent-sm" data-open-sheet="sheet-league-picker">
            <span class="ios-row-title" style="font-weight:500">当前联盟</span>
            <span style="margin-left:auto;font-size:14px;color:var(--ios-label-2)">${state.settingsLeague}</span>
            <span class="ios-chevron">${ICO.chevron}</span>
          </button>
        </div>

        <div class="ios-section-head"><span class="ios-section-title">市集</span></div>
        <div class="ios-group-card">
          ${state.settingsLoggedIn ? `
            <div class="ios-row indent-sm">
              <span style="width:8px;height:8px;border-radius:50%;background:var(--ios-green);flex-shrink:0"></span>
              <span class="ios-row-title" style="font-weight:500">官网账号 · Wangjie#1024</span>
              <button style="margin-left:auto;font-size:14px;font-weight:550;color:var(--ios-red)" data-action="toggle-trade-login">退出</button>
            </div>
          ` : `
            <button class="ios-row indent-sm" data-open-sheet="sheet-trade-login">
              <span class="ios-row-title" style="font-weight:500">官网账号</span>
              <span style="margin-left:auto;font-size:14px;color:var(--ios-accent)">登录</span>
              <span class="ios-chevron">${ICO.chevron}</span>
            </button>
          `}
          <div style="border-top:0.5px solid var(--ios-sep);padding:12px 14px">
            <div style="font-size:15px;font-weight:500;margin-bottom:10px">防御偏好</div>
            <div class="defense-picker">
              ${[["ar","护甲"],["ev","闪避"],["es","能量护盾"]].map(([k,l]) => `
                <button class="defense-btn ${state.settingsDefPref.includes(k) ? "active" : ""}" data-toggle-def="${k}">${l}</button>
              `).join("")}
            </div>
          </div>
        </div>

        <div class="ios-section-head"><span class="ios-section-title">数据</span></div>
        <div class="ios-group-card">
          ${[
            ["游戏版本", POT_DATA.meta.gameVersion],
            ["数据修订", POT_DATA.meta.dataRev],
            ["词缀数据", POT_DATA.meta.modifierVer],
            ["做装数据", POT_DATA.meta.craftVer],
            ["数据库结构", POT_DATA.meta.schema]
          ].map(([k,v]) => `
            <div class="ios-row indent-sm" style="min-height:46px;justify-content:space-between">
              <span class="ios-row-title" style="font-weight:500">${k}</span>
              <span style="font-size:13px;color:var(--ios-label-3);font-variant-numeric:tabular-nums">${v}</span>
            </div>
          `).join("")}
          <div class="ios-row indent-sm" style="justify-content:space-between">
            <div class="ios-row-main">
              <span class="ios-row-title" style="font-weight:500">数据包热更新</span>
              ${upSub ? `<span class="ios-row-sub" style="color:${upState === "available" ? "var(--ios-accent)" : "var(--ios-green)"}">${upSub}</span>` : ""}
            </div>
            <button class="ios-chip ${upState === "available" ? "active" : ""}" style="${upState === "available" ? "background:var(--ios-accent);color:var(--ios-accent-fg);font-weight:650" : ""}" data-action="cycle-data-update">${upLabel}</button>
          </div>
        </div>

        <div class="ios-section-head"><span class="ios-section-title">说明</span></div>
        <div class="ios-group-card">
          <button class="ios-row indent-sm" data-open-sheet="sheet-settings-info">
            <span class="ios-row-title" style="font-weight:500">数据来源</span>
            <span class="ios-chevron" style="margin-left:auto">${ICO.chevron}</span>
          </button>
          <button class="ios-row indent-sm" data-open-sheet="sheet-settings-info">
            <span class="ios-row-title" style="font-weight:500">免责声明</span>
            <span class="ios-chevron" style="margin-left:auto">${ICO.chevron}</span>
          </button>
        </div>

        <div class="ios-footnote">${POT_DATA.meta.appVersion}</div>
      </div>
    </div>
  `;
}

// =========================================================================
// ALL 23 MODAL SHEETS & OVERLAYS
// =========================================================================
function renderActiveSheet(sheetId) {
  if (!sheetId) return "";
  if (sheetId === "sheet-global-search") return renderGlobalSearchOverlay();

  // Unified iOS 27 Liquid Glass Item / Market Detail Sheets (preserving official PoE2 typography & colors, zero icon halo)
  if (["sheet-currency-detail", "sheet-unique-detail", "sheet-gem-detail", "sheet-market-listing"].includes(sheetId)) {
    return `
      <div class="ios-sheet-backdrop" data-close-sheet="backdrop">
        <div class="ios-sheet item-detail-sheet">
          <div class="sheet-grabber"></div>
          ${sheetId === "sheet-currency-detail" ? renderCurrencyDetailSheet()
            : sheetId === "sheet-unique-detail" ? renderUniqueDetailSheet()
            : sheetId === "sheet-gem-detail" ? renderGemDetailSheet()
            : renderMarketListingSheet()}
        </div>
      </div>
    `;
  }

  let title = "", body = "", trailing = `<button class="sheet-close-orb" data-close-sheet="1">${ICO.close}</button>`;

  switch (sheetId) {
    case "sheet-price-cat":
      title = "选择分类";
      body = `
        <div class="sheet-pill-flow">
          ${POT_DATA.priceCategoriesCurrency.map(c => `
            <button class="sheet-pill ${state.priceCat === c.id ? "active" : ""}" data-pick-price-cat="${c.id}">
              <span>${c.label}</span><span class="cnt">${c.count}</span>
            </button>
          `).join("")}
        </div>
      `;
      break;

    case "sheet-market-classes":
      title = "选择物品类别";
      body = [
        ["护甲", ["胸甲", "头盔", "手套", "鞋子"]],
        ["饰品", ["项链", "戒指", "腰带"]],
        ["单手武器", ["单手剑", "单手锤", "匕首", "法杖", "短杖"]],
        ["双手武器", ["弓", "弩", "长杖", "法器", "双手锤"]],
        ["异界与珠宝", ["珠宝", "碑牌", "换界石", "圣物"]]
      ].map(([g, arr]) => `
        <div style="margin-bottom:14px">
          <div style="font-size:12px;font-weight:600;color:var(--ios-label-3);margin-bottom:7px">${g}</div>
          <div class="sheet-pill-flow">
            ${arr.map(x => `<button class="sheet-pill ${x === "弓" ? "active" : ""}" data-close-sheet="1">${x}</button>`).join("")}
          </div>
        </div>
      `).join("");
      break;

    case "sheet-market-stats":
      title = "添加词缀条件";
      trailing = `<button class="sheet-done-pill" data-close-sheet="1">完成</button>`;
      body = `
        <div class="ios-search-field" style="margin-bottom:10px">${ICO.searchSm}<input type="text" placeholder="搜索当前底材可用词缀…"/></div>
        <div class="lg-segment full compact" style="background:var(--ios-surface);border:0.5px solid var(--ios-sep);margin-bottom:12px">
          <button class="active">全部</button><button>前缀</button><button>后缀</button><button>合计</button>
        </div>
        <div class="ios-group-card" style="margin:0">
          ${[
            ["prefix", "前缀", "物理伤害提高 #%", true],
            ["prefix", "前缀", "附加 # 至 # 点物理伤害", false],
            ["suffix", "后缀", "全部投射物技能等级 +#", true],
            ["suffix", "后缀", "攻击速度提高 #%", false],
            ["suffix", "后缀", "暴击几率提高 #%", false],
            ["pseudo", "合计", "合计元素抗性 +#%", false]
          ].map(([cls, tag, txt, on]) => `
            <button class="ios-row indent-sm" data-close-sheet="1">
              <span class="ios-tag ${cls}">${tag}</span>
              <span class="ios-row-main"><span class="ios-row-title" style="font-size:14px">${txt}</span></span>
              <span style="color:${on ? "var(--ios-green)" : "var(--ios-accent)"}">${on ? ICO.check : ICO.plusCircle}</span>
            </button>
          `).join("")}
        </div>
      `;
      break;

    case "sheet-trade-login":
      title = "官网账号登录";
      body = `
        <div style="border-radius:16px;border:0.5px solid var(--ios-sep);background:var(--ios-surface);padding:20px 16px;text-align:center;margin-bottom:12px">
          <div style="font-size:12px;color:var(--ios-label-3);font-family:var(--font-mono);margin-bottom:10px">https://www.pathofexile.com/login</div>
          <div style="font-size:16px;font-weight:650;margin-bottom:14px">Path of Exile 国际服账号</div>
          <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px">
            <div class="ios-search-field" style="border-radius:12px;height:42px"><input type="text" placeholder="电子邮箱或账号" value="exile@wraeclast.gg"/></div>
            <div class="ios-search-field" style="border-radius:12px;height:42px"><input type="password" value="••••••••••"/></div>
          </div>
          <button class="ios-primary-btn" style="height:44px;font-size:14.5px" data-action="complete-trade-login">登录并同步会话</button>
        </div>
        <div style="font-size:12px;color:var(--ios-label-3);line-height:1.5">登录态仅保存在系统网页容器内并直接发往 pathofexile.com，Pot 不读取账号密码。</div>
      `;
      break;

    case "sheet-builds-filter":
      title = "筛选流派";
      trailing = `<button style="font-size:13.5px;font-weight:600;color:var(--ios-accent)" data-action="reset-builds-filter">重置</button>`;
      body = `
        <div style="margin-bottom:14px">
          <div style="font-size:12px;font-weight:600;color:var(--ios-label-3);margin-bottom:7px">阶段定位</div>
          <div class="lg-segment full" style="background:var(--ios-surface);border:0.5px solid var(--ios-sep)">
            ${[["all","全部"],["starter","开荒"],["endgame","后期"]].map(([k,l]) => `
              <button class="${state.buildsScope === k ? "active" : ""}" data-set="buildsScope:${k}">${l}</button>
            `).join("")}
          </div>
        </div>
        <div style="font-size:12px;font-weight:600;color:var(--ios-label-3);margin-bottom:8px">职业</div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">
          <button class="cat-cell" style="height:74px;flex-direction:column;${state.buildsClass === "all" ? "background:var(--ios-accent-soft);border-color:rgba(229,184,100,0.45);color:var(--ios-accent-bright)" : ""}" data-pick-build-class="all">
            <span style="font-size:16px">❖</span>
            <span style="font-size:12px">全部 50</span>
          </button>
          ${POT_DATA.buildClasses.map(c => `
            <button class="cat-cell" style="height:74px;flex-direction:column;${state.buildsClass === c.code ? "background:var(--ios-accent-soft);border-color:rgba(229,184,100,0.45);color:var(--ios-accent-bright)" : ""}" data-pick-build-class="${c.code}">
              <img src="${c.icon}" width="34" height="34" style="border-radius:8px;object-fit:cover" alt=""/>
              <span style="font-size:11.5px">${c.label} <span style="color:var(--ios-label-3)">${c.count}</span></span>
            </button>
          `).join("")}
        </div>
      `;
      break;

    case "sheet-passive-summary":
      title = "天赋属性汇总";
      body = `
        <div class="ios-group-card" style="margin:0">
          ${[
            "暴击几率提高 185%",
            "暴击伤害加成 +112%",
            "物理伤害提高 248%",
            "攻击速度提高 44%",
            "护甲提高 140%",
            "+128 敏捷 · +96 力量",
            "格挡几率提高 18%",
            "击杀回复 2% 最大生命"
          ].map(s => `<div class="ios-row indent-sm" style="min-height:42px"><span style="font-size:13.5px;color:var(--ios-label-2)">• ${s}</span></div>`).join("")}
        </div>
      `;
      break;

    case "sheet-craft-base":
      title = "选择底材";
      body = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:14px">
          <span style="font-size:13.5px;font-weight:550">物品等级</span>
          <div style="display:flex;gap:6px">
            ${[75, 80, 81, 82].map(n => `
              <button class="sheet-pill ${state.craftIlvl === n ? "active" : ""}" style="height:32px;padding:0 11px" data-set="craftIlvl:${n}">${n}</button>
            `).join("")}
          </div>
        </div>
        ${[
          ["双手武器", ["弓 · 敏捷", "长杖 · 敏智", "弩 · 力敏"]],
          ["护甲", ["胸甲 · 闪避+护盾", "头盔 · 护盾", "鞋子 · 闪避"]],
          ["饰品", ["戒指", "幽暗戒指 前缀-1 后缀+1", "项链", "腰带"]]
        ].map(([g, items]) => `
          <div style="margin-bottom:12px">
            <div style="font-size:12px;font-weight:600;color:var(--ios-label-3);margin-bottom:6px">${g}</div>
            <div class="sheet-pill-flow">
              ${items.map(b => `<button class="sheet-pill ${state.craftBase.includes(b.split(" ")[0]) ? "active" : ""}" data-pick-craft-base="${b}">${b}</button>`).join("")}
            </div>
          </div>
        `).join("")}
      `;
      break;

    case "sheet-craft-use":
      title = "完美崇高石 · 预兆配置";
      body = `
        <div style="font-size:12px;font-weight:600;color:var(--ios-label-3);margin-bottom:6px">定向预兆</div>
        <div class="ios-group-card" style="margin:0 0 12px">
          ${[
            ["prefix", "左旋崇高预兆", "下一颗崇高石必定添加一条前缀词缀", ASSET("item-icons/voodooomens2yellow.webp")],
            ["suffix", "右旋崇高预兆", "下一颗崇高石必定添加一条后缀词缀", ASSET("item-icons/voodooomens3yellow.webp")]
          ].map(([k, name, desc, icon]) => `
            <button class="ios-row" style="${state.craftOmenSide === k ? "background:var(--ios-accent-soft)" : ""}" data-set="craftOmenSide:${state.craftOmenSide === k ? "" : k}">
              <img class="ios-row-icon" style="width:30px;height:30px" src="${icon}" alt=""/>
              <div class="ios-row-main">
                <span class="ios-row-title" style="font-size:14px">${name}</span>
                <span class="ios-row-sub">${desc}</span>
              </div>
              ${state.craftOmenSide === k ? `<span style="color:var(--ios-accent)">${ICO.check}</span>` : ""}
            </button>
          `).join("")}
        </div>

        <div style="font-size:12px;font-weight:600;color:var(--ios-label-3);margin-bottom:6px">组合预兆</div>
        <div class="ios-group-card" style="margin:0 0 12px">
          <button class="ios-row" style="${state.craftOmenDouble ? "background:var(--ios-accent-soft)" : ""}" data-action="toggle-craft-double">
            <img class="ios-row-icon" style="width:30px;height:30px" src="${ASSET("item-icons/voodooomens1yellow.webp")}" alt=""/>
            <div class="ios-row-main">
              <span class="ios-row-title" style="font-size:14px">强效崇高预兆</span>
              <span class="ios-row-sub">下一颗崇高石同时添加 2 条词缀</span>
            </div>
            ${state.craftOmenDouble ? `<span style="color:var(--ios-accent)">${ICO.check}</span>` : ""}
          </button>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;font-size:12.5px;margin-bottom:12px;padding:0 2px">
          <span style="color:var(--ios-label-3)">消耗：完美崇高石 ×1${state.craftOmenSide ? " + 定向预兆 ×1" : ""}</span>
          <span style="font-weight:700;color:var(--ios-accent-bright)">≈ ${state.craftOmenSide ? "3.4 div" : "2.8 div"}</span>
        </div>
        <button class="ios-primary-btn" data-action="craft-apply-orb">使用</button>
      `;
      break;

    case "sheet-craft-manual-add":
      title = "手动添加词缀";
      trailing = `<button class="sheet-done-pill" data-close-sheet="1">完成</button>`;
      body = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
          <div class="lg-segment compact" style="background:var(--ios-surface);border:0.5px solid var(--ios-sep)">
            <button class="active">前缀 2/3</button><button>后缀 2/3</button>
          </div>
          <span class="ios-tag fractured" style="height:28px;padding:0 10px;border-radius:999px">○ 分裂词缀</span>
        </div>
        <div class="ios-search-field" style="margin-bottom:10px">${ICO.searchSm}<input type="text" placeholder="搜索可添加的词缀…"/></div>
        <div class="ios-group-card" style="margin:0">
          ${[
            ["T1", "物理伤害提高 79%，命中值 +190", "83"],
            ["T1", "附加 41 至 78 点火焰伤害", "81"],
            ["T1", "附加 38 至 72 点冰霜伤害", "81"],
            ["T1", "附加 6 至 138 点闪电伤害", "82"]
          ].map(([t, txt, lv]) => `
            <button class="ios-row indent-sm" data-close-sheet="1">
              <span style="font-weight:700;color:var(--ios-accent-bright);font-size:12.5px;width:26px">${t}</span>
              <span class="ios-row-main"><span class="ios-row-title" style="font-size:13.5px">${txt}</span></span>
              <span style="font-size:11.5px;color:var(--ios-label-3)">iLv ${lv}</span>
              <span style="color:var(--ios-accent)">${ICO.plusCircle}</span>
            </button>
          `).join("")}
        </div>
      `;
      break;

    case "sheet-craft-edit-affix":
      title = "编辑词缀";
      body = `
        <div style="font-size:12px;color:var(--ios-label-3);margin-bottom:7px">切换 T 阶</div>
        <div class="ios-group-card" style="margin:0 0 14px">
          ${[
            ["T1", "附加 38 至 71 点物理伤害", "iLv 77", true],
            ["T2", "附加 28 至 58 点物理伤害", "iLv 65", false],
            ["T3", "附加 21 至 44 点物理伤害", "iLv 54", false]
          ].map(([t, txt, lv, cur]) => `
            <button class="ios-row indent-sm" style="${cur ? "background:var(--ios-accent-soft)" : ""}" data-close-sheet="1">
              <span style="font-weight:700;color:var(--ios-accent-bright);width:26px">${t}</span>
              <span class="ios-row-main"><span class="ios-row-title" style="font-size:13.5px">${txt}</span></span>
              <span style="font-size:11.5px;color:var(--ios-label-3)">${lv}</span>
              ${cur ? `<span style="color:var(--ios-accent)">${ICO.check}</span>` : ""}
            </button>
          `).join("")}
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <button class="cat-cell" style="background:rgba(201,179,126,0.16);color:#c9b37e" data-close-sheet="1">设为分裂</button>
          <button class="cat-cell" style="background:rgba(255,69,58,0.14);color:var(--ios-red)" data-close-sheet="1">移除词缀</button>
        </div>
      `;
      break;

    case "sheet-craft-pool":
      title = "剩余词缀池";
      body = `
        <div style="font-size:12px;font-weight:650;color:var(--poe-list-magic);margin-bottom:6px">前缀 11 · 合计 48.2%</div>
        <div class="ios-group-card" style="margin:0 0 12px">
          ${[
            ["物理伤害提高 #%，命中值 +#", "8.4%"],
            ["附加 # 至 # 点火焰伤害", "12.6%"],
            ["附加 # 至 # 点冰霜伤害", "12.6%"],
            ["附加 # 至 # 点闪电伤害", "14.6%"]
          ].map(([txt, pct]) => `
            <div class="ios-row indent-sm" style="min-height:42px;justify-content:space-between">
              <span style="font-size:13.5px;color:var(--poe-list-magic)">${txt}</span>
              <span style="font-size:13px;font-weight:650;font-variant-numeric:tabular-nums">${pct}</span>
            </div>
          `).join("")}
        </div>
        <div style="font-size:12px;font-weight:650;color:var(--ios-accent);margin-bottom:6px">后缀 14 · 合计 51.8%</div>
        <div class="ios-group-card" style="margin:0">
          ${[
            ["暴击几率提高 #%", "11.2%"],
            ["暴击伤害加成 +#%", "9.8%"],
            ["击中回复生命 +#", "15.4%"]
          ].map(([txt, pct]) => `
            <div class="ios-row indent-sm" style="min-height:42px;justify-content:space-between">
              <span style="font-size:13.5px;color:var(--ios-accent-bright)">${txt}</span>
              <span style="font-size:13px;font-weight:650;font-variant-numeric:tabular-nums">${pct}</span>
            </div>
          `).join("")}
        </div>
      `;
      break;

    case "sheet-craft-steps":
      title = "步骤记录";
      trailing = `<span style="font-size:13px;font-weight:700;color:var(--ios-accent-bright)">已花 ${state.craftSpent}</span>`;
      body = `
        <div class="ios-group-card" style="margin:0">
          ${[
            ["5 · 完美崇高石 · 左旋崇高预兆", "＋ 附加 38 至 71 点物理伤害", "几率 6.2% · 单次 3.4 div", "中位 ≈ 37.4 div"],
            ["4 · 破溃宝珠", "分裂 物理伤害提高 174%", "几率 25.0% · 单次 4.6 div", "中位 ≈ 13.8 div"],
            ["3 · 高级崇高石", "＋ 攻击速度提高 24%", "几率 11.4% · 单次 14 ex", "中位 ≈ 84 ex"]
          ].map(([t, ev, f, med], i) => `
            <div style="padding:11px 14px;${i > 0 ? "border-top:0.5px solid var(--ios-sep)" : ""}">
              <div style="font-size:13.5px;font-weight:600">${t}</div>
              <div style="font-size:12.5px;color:var(--poe-list-magic);margin:3px 0">${ev}</div>
              <div style="display:flex;justify-content:space-between;font-size:11.5px;font-variant-numeric:tabular-nums">
                <span style="color:var(--ios-label-3)">${f}</span>
                <span style="color:var(--ios-accent-bright);font-weight:600">${med}</span>
              </div>
            </div>
          `).join("")}
        </div>
      `;
      break;

    case "sheet-craft-market":
      title = "市集同款查价";
      body = `
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
          <div class="lg-segment compact" style="background:var(--ios-surface);border:0.5px solid var(--ios-sep)">
            <button>非传奇</button><button class="active">稀有</button><button>魔法</button>
          </div>
          <span class="ios-tag fractured" style="height:28px;padding:0 10px;border-radius:999px">✓ 分裂</span>
        </div>
        <div class="ios-group-card" style="margin:0 0 12px">
          ${state.craftAffixes.map(a => `
            <div class="ios-row indent-sm" style="min-height:44px;background:var(--ios-accent-soft)">
              <span class="ios-tag ${a.side}">${a.side === "prefix" ? "前缀" : "后缀"}</span>
              <span class="ios-row-main"><span style="font-size:13.5px">${a.text}</span></span>
              <span style="font-size:12px;font-weight:650;color:var(--ios-accent-bright)">T${a.tier}</span>
            </div>
          `).join("")}
        </div>
        <div class="sheet-hairline" style="margin:10px 0 10px"></div>
        <div class="detail-kpi-strip" style="margin-bottom:14px">
          <div class="detail-kpi-cell"><span style="font-size:11px;color:var(--ios-label-3)">在售</span><span style="font-size:17px;font-weight:750;font-variant-numeric:tabular-nums">23</span></div>
          <div class="detail-kpi-cell"><span style="font-size:11px;color:var(--ios-label-3)">最低</span><span style="font-size:17px;font-weight:750;color:var(--ios-accent-bright);font-variant-numeric:tabular-nums">18 div</span></div>
          <div class="detail-kpi-cell"><span style="font-size:11px;color:var(--ios-label-3)">已花</span><span style="font-size:17px;font-weight:750;font-variant-numeric:tabular-nums">${state.craftSpent}</span></div>
        </div>
        <button class="ios-primary-btn" data-go-close="market-results">查看全部 23 件挂单</button>
      `;
      break;

    case "sheet-codex-item-cat":
      title = "选择物品分类";
      body = `
        <div class="ios-hscroll" style="padding:0 0 12px">
          ${[["weapon","武器"],["armour","护甲"],["jewellery","饰品"],["unique","传奇"],["gem","宝石"],["currency","通货"]].map(([k,l]) => `
            <button class="ios-chip ${state.codexItemGroup === k ? "active" : ""}" data-set="codexItemGroup:${k}">${l}</button>
          `).join("")}
        </div>
        <div class="sheet-pill-flow">
          ${[["全部", 248], ["弓", 34], ["长杖", 28], ["单手剑", 42], ["法杖", 31], ["弩", 26], ["匕首", 29], ["双手锤", 32], ["长矛", 26]].map(([l, n], i) => `
            <button class="sheet-pill ${i === 1 ? "active" : ""}" data-close-sheet="1"><span>${l}</span><span class="cnt">${n}</span></button>
          `).join("")}
        </div>
      `;
      break;

    case "sheet-mods-base":
      title = "选择词缀基底";
      body = [
        ["双手武器", ["弓", "长杖", "弩", "双手剑", "双手锤"]],
        ["护甲", ["胸甲·护甲", "胸甲·闪避", "胸甲·护盾", "胸甲·闪盾", "头盔·护盾", "鞋子·闪避"]],
        ["饰品与珠宝", ["戒指", "项链", "腰带", "红玉珠宝", "翡翠珠宝", "蓝玉珠宝"]]
      ].map(([g, arr]) => `
        <div style="margin-bottom:12px">
          <div style="font-size:12px;font-weight:600;color:var(--ios-label-3);margin-bottom:6px">${g}</div>
          <div class="sheet-pill-flow">
            ${arr.map(x => `<button class="sheet-pill ${x === "弓" ? "active" : ""}" data-close-sheet="1">${x}</button>`).join("")}
          </div>
        </div>
      `).join("");
      break;

    case "sheet-mods-ilvl":
      title = "物品等级区间";
      trailing = `<button class="sheet-done-pill" data-close-sheet="1">完成</button>`;
      body = `
        <div style="display:flex;align-items:center;gap:10px;padding:6px 0 8px">
          <div class="ios-search-field" style="border-radius:14px;height:44px;justify-content:center">
            <input type="text" style="text-align:center;font-weight:650" value="${state.codexIlvlMin}" placeholder="最低" data-bind="codexIlvlMin"/>
          </div>
          <span style="color:var(--ios-label-3)">~</span>
          <div class="ios-search-field" style="border-radius:14px;height:44px;justify-content:center">
            <input type="text" style="text-align:center;font-weight:650" value="${state.codexIlvlMax}" placeholder="最高" data-bind="codexIlvlMax"/>
          </div>
        </div>
      `;
      break;

    case "sheet-league-picker":
      title = "选择联盟";
      body = `
        <div class="ios-group-card" style="margin:0">
          ${POT_DATA.leagues.map(l => {
            const on = state.settingsLeague === l.value;
            return `
              <button class="ios-row indent-sm" data-pick-league="${l.value}">
                <span class="ios-row-title" style="color:${on ? "var(--ios-accent-bright)" : "var(--ios-label)"}">${l.value}</span>
                ${l.isCurrent ? `<span class="ios-tag gold">当前赛季</span>` : ""}
                ${on ? `<span style="margin-left:auto;color:var(--ios-accent)">${ICO.check}</span>` : ""}
              </button>
            `;
          }).join("")}
        </div>
      `;
      break;

    case "sheet-settings-info":
      title = "数据来源与免责声明";
      body = `
        <div style="font-size:14px;color:var(--ios-label-2);line-height:1.65">
          基础物品、词缀池、天赋树与三语译文来自本地打包的只读游戏资料库；实时行情直连 poe.ninja；国际服市集直连 pathofexile.com/api/trade2。<br/><br/>
          本应用与 Grinding Gear Games 无官方隶属关系，所有游戏资产版权归原作者所有。
        </div>
      `;
      break;
  }

  return `
    <div class="ios-sheet-backdrop" data-close-sheet="backdrop">
      <div class="ios-sheet">
        <div class="sheet-grabber"></div>
        <div class="sheet-header">
          <h3 class="sheet-title">${title}</h3>
          ${trailing}
        </div>
        <div class="sheet-body">${body}</div>
      </div>
    </div>
  `;
}

// Unified Detail Sheet 1: Currency (Apple HIG zero-nested-box sheet, official centered typography, no icon halo)
function renderCurrencyDetailSheet() {
  const c = POT_DATA.currencies.find(x => x.id === state.sheetPayload) || POT_DATA.currencies[1];
  return `
    <div class="item-detail-topbar">
      <span class="item-detail-kicker">${c.cat}</span>
      <span></span>
      <div style="text-align:right"><button class="sheet-close-orb" style="margin-left:auto" data-close-sheet="1">${ICO.close}</button></div>
    </div>
    <div class="sheet-body" style="padding:0 20px 22px">
      <div class="item-detail-title-block">
        <div class="item-detail-title" style="color:var(--ios-accent-bright)">${c.name}</div>
      </div>
      <div class="detail-art-clean">
        <img src="${c.icon}" width="46" height="46" alt=""/>
      </div>
      <div class="detail-glow-line"></div>
      <div style="text-align:center;font-size:13.5px;color:var(--ios-label-2);line-height:1.62;padding:0 10px">${c.desc}</div>

      <div class="sheet-hairline"></div>
      <div class="detail-kpi-strip">
        <div class="detail-kpi-cell">
          <span style="font-size:11px;color:var(--ios-label-3)">现价</span>
          <span style="font-size:16px;font-weight:750;color:var(--ios-accent-bright);font-variant-numeric:tabular-nums">${c.price}</span>
        </div>
        <div class="detail-kpi-cell">
          <span style="font-size:11px;color:var(--ios-label-3)">7 日趋势</span>
          <span style="font-size:16px;font-weight:750;color:${c.trend >= 0 ? "var(--ios-green)" : "var(--ios-red)"};font-variant-numeric:tabular-nums">${c.trend >= 0 ? "+" : ""}${c.trend.toFixed(1)}%</span>
        </div>
        <div class="detail-kpi-cell">
          <span style="font-size:11px;color:var(--ios-label-3)">24h 交易量</span>
          <span style="font-size:16px;font-weight:750;color:var(--ios-label);font-variant-numeric:tabular-nums">${c.vol}</span>
        </div>
      </div>
      <div style="text-align:center;font-size:11.5px;color:var(--ios-label-3);margin-top:10px">1 div = 148.5 ex · ${POT_DATA.league}</div>
    </div>
  `;
}

// Unified Detail Sheet 2: Unique (Apple HIG zero-nested-box sheet, official centered typography, no icon halo)
function renderUniqueDetailSheet() {
  const u = POT_DATA.uniques.find(x => x.id === state.sheetPayload) || POT_DATA.uniques[1];
  const isRunic = !!u.variant;
  return `
    <div class="item-detail-topbar">
      <span class="item-detail-kicker">
        <span>传奇</span>
        ${u.variant ? `<span style="color:var(--poe-list-rune);font-weight:600">· ${u.variant}</span>` : ""}
      </span>
      <span></span>
      <div style="text-align:right"><button class="sheet-close-orb" style="margin-left:auto" data-close-sheet="1">${ICO.close}</button></div>
    </div>
    <div class="sheet-body" style="padding:0 20px 22px">
      <div class="item-detail-title-block">
        <div class="item-detail-title" style="color:var(--poe-list-unique)">${u.name}</div>
        <div class="item-detail-sub" style="color:var(--poe-list-unique)">${u.base}</div>
      </div>
      <div class="detail-art-clean">
        <img src="${u.icon}" width="48" height="48" alt=""/>
      </div>
      <div style="text-align:center;font-size:12.5px;color:var(--ios-label-2);line-height:1.58">
        ${u.props.map(([k,v]) => `<div><span style="color:var(--ios-label-3)">${k}：</span><span style="color:var(--ios-label);font-weight:500">${v}</span></div>`).join("")}
        ${(u.implicits || []).map(im => `<div style="color:var(--poe-list-magic);margin-top:4px">${im}</div>`).join("")}
      </div>
      <div class="detail-glow-line ${isRunic ? "runic" : "unique"}"></div>
      <div style="text-align:center;font-size:13.5px;color:var(--poe-list-magic);line-height:1.65">
        ${u.mods.map(m => `<div>${m}</div>`).join("")}
      </div>
      <div style="text-align:center;font-size:12px;font-style:italic;color:var(--poe-list-unique);opacity:0.78;margin-top:10px">${u.flavour}</div>

      <div class="sheet-hairline"></div>
      <div class="detail-kpi-strip" style="margin-bottom:14px">
        <div class="detail-kpi-cell">
          <span style="font-size:11px;color:var(--ios-label-3)">现价</span>
          <span style="font-size:16px;font-weight:750;color:var(--ios-accent-bright);font-variant-numeric:tabular-nums">${u.price}</span>
        </div>
        <div class="detail-kpi-cell">
          <span style="font-size:11px;color:var(--ios-label-3)">7 日趋势</span>
          <span style="font-size:16px;font-weight:750;color:${u.trend >= 0 ? "var(--ios-green)" : "var(--ios-red)"};font-variant-numeric:tabular-nums">${u.trend >= 0 ? "+" : ""}${u.trend}%</span>
        </div>
        <div class="detail-kpi-cell">
          <span style="font-size:11px;color:var(--ios-label-3)">在售数量</span>
          <span style="font-size:16px;font-weight:750;color:var(--ios-label);font-variant-numeric:tabular-nums">${u.listings}</span>
        </div>
      </div>
      <button class="ios-primary-btn" style="height:46px" data-go-close="market-results">在市集搜索</button>
    </div>
  `;
}

// Unified Detail Sheet 3: Skill Gem (Apple HIG zero-nested-box sheet, official centered typography, no icon halo)
function renderGemDetailSheet() {
  return `
    <div class="item-detail-topbar">
      <span class="item-detail-kicker">技能宝石</span>
      <span></span>
      <div style="text-align:right"><button class="sheet-close-orb" style="margin-left:auto" data-close-sheet="1">${ICO.close}</button></div>
    </div>
    <div class="sheet-body" style="padding:0 20px 24px">
      <div class="item-detail-title-block">
        <div class="item-detail-title" style="color:var(--poe-list-gem)">剔骨</div>
        <div class="item-detail-sub" style="color:var(--poe-list-gem)">攻击 · 近战 · 斩击 · 物理</div>
      </div>
      <div class="detail-art-clean">
        <img src="${ASSET("skill-icons/duelistkillzone.webp")}" width="46" height="46" alt=""/>
      </div>
      <div style="max-width:250px;margin:0 auto;font-size:12.5px;line-height:1.72;font-variant-numeric:tabular-nums">
        <div style="display:flex;justify-content:space-between"><span style="color:var(--ios-label-3)">魔力消耗</span><span style="color:var(--ios-label);font-weight:500">24</span></div>
        <div style="display:flex;justify-content:space-between"><span style="color:var(--ios-label-3)">攻击伤害</span><span style="color:var(--ios-label);font-weight:500">基础伤害的 265%</span></div>
        <div style="display:flex;justify-content:space-between"><span style="color:var(--ios-label-3)">需求</span><span style="color:var(--ios-label);font-weight:500">等级 72, 148 敏捷</span></div>
      </div>
      <div class="detail-glow-line gem"></div>
      <div style="text-align:center;font-size:13px;color:var(--ios-label-2);line-height:1.62;margin-bottom:10px">
        瞬步切入前方区域并发动交叉斩击，对流血目标造成额外终结伤害。
      </div>
      <div style="text-align:center;font-size:13.5px;color:var(--poe-list-magic);line-height:1.65">
        <div>对处于流血状态的敌人总伤害提高 35%</div>
        <div>品质 +20%：攻击速度提高 10%</div>
      </div>
    </div>
  `;
}

// Unified Detail Sheet 4: Market Listing (Apple HIG zero-nested-box sheet, official centered 3-column typography, no icon halo)
function renderMarketListingSheet() {
  const item = POT_DATA.marketListings.find(x => x.id === state.sheetPayload) || POT_DATA.marketListings[0];
  const isUnique = item.rarity === "Unique";
  const tone = isUnique ? (item.variant ? "runic" : "unique") : "rare";
  const titleColor = isUnique ? "var(--poe-list-unique)" : "var(--poe-list-rare)";
  const allMods = isUnique
    ? (item.uniqueMods || []).map(m => ({ ...m, side: null, tier: null, src: null }))
    : [...item.prefixes.map(m => ({ ...m, side: "prefix" })), ...item.suffixes.map(m => ({ ...m, side: "suffix" }))];

  return `
    <div class="item-detail-topbar">
      <span class="item-detail-kicker">
        <span>${isUnique ? "传奇" : "稀有"}</span>
        ${item.variant ? `<span style="color:var(--poe-list-rune);font-weight:600">· ${item.variant}</span>` : ""}
      </span>
      <span></span>
      <div style="display:flex;align-items:center;justify-content:flex-end;gap:6px">
        <button class="detail-toggle-text ${state.marketShowTiers ? "active" : ""}" data-action="toggle-market-tiers">${state.marketShowTiers ? "阶数 · 开" : "阶数"}</button>
        <button class="sheet-close-orb" style="width:28px;height:28px" data-close-sheet="1">${ICO.close}</button>
      </div>
    </div>
    <div class="sheet-body" style="padding:0 18px 20px">
      <div class="item-detail-title-block" style="padding-bottom:6px">
        <div class="item-detail-title" style="color:${titleColor}">${item.name}</div>
        <div class="item-detail-sub" style="color:${titleColor}">${item.base}</div>
      </div>

      <div class="detail-art-clean" style="margin-bottom:6px">
        <img src="${item.icon}" width="42" height="42" alt=""/>
        <div style="display:flex;flex-direction:column;gap:3px;text-align:left">
          <div style="font-size:11.5px;color:var(--ios-label-3);font-family:var(--font-mono)">iLv ${item.ilvl}${item.dps ? ` · <span style="color:var(--ios-label);font-weight:650">DPS ${item.dps}</span>` : ""}</div>
          ${item.sockets.length ? `<div style="display:flex;gap:5px">${item.sockets.map(s => s ? `<img src="${s}" width="16" height="16" alt=""/>` : `<span style="width:14px;height:14px;border-radius:50%;border:1.5px solid #8a734b;display:inline-block"></span>`).join("")}</div>` : ""}
        </div>
      </div>

      ${item.flags.length ? `
        <div style="text-align:center;font-size:12px;font-weight:600;color:var(--ios-label-2);margin-bottom:6px">
          ${item.flags.map(f => `<span style="color:${f.includes("腐化") ? "var(--ios-red)" : "var(--ios-label-2)"}">${f}</span>`).join('<span style="color:var(--ios-label-4)"> · </span>')}
        </div>
      ` : ""}

      <div style="text-align:center;font-size:12.5px;color:var(--ios-label-2);line-height:1.5;font-variant-numeric:tabular-nums">
        ${item.props.map(([k,v,aug]) => `<div><span style="color:var(--ios-label-3)">${k}：</span><span style="color:${aug ? "var(--poe-list-magic)" : "var(--ios-label)"};font-weight:500">${v}</span></div>`).join("")}
        <div style="margin-top:3px"><span style="color:var(--ios-label-3)">需求：</span><span style="color:var(--ios-label);font-weight:500">${item.req}</span></div>
        ${item.implicit ? `<div style="color:var(--poe-list-magic);margin-top:5px">${item.implicit}</div>` : ""}
        ${item.runeMod ? `<div style="color:var(--poe-list-rune);margin-top:2px">${item.runeMod}</div>` : ""}
      </div>

      <div class="detail-glow-line ${tone}" style="margin:9px 14px"></div>

      <div style="display:flex;flex-direction:column;gap:2.5px">
        ${(() => {
          const showTierCols = state.marketShowTiers && allMods.some(m => m.tier || m.veiled);
          return allMods.map(m => {
            const left = m.veiled ? "后?" : m.tier ? `${m.side === "prefix" ? "前" : "后"}T${m.tier}` : "";
            const color = m.src === "fractured" ? "var(--poe-list-fractured)" : m.src === "desecrated" ? "var(--poe-list-desecrated)" : m.src === "crafted" ? "var(--poe-list-crafted)" : "var(--poe-list-magic)";
            return `
              <div class="detail-3col-mod ${showTierCols ? "" : "plain"}">
                ${showTierCols ? `<span style="text-align:left;font-family:var(--font-mono);font-size:10.5px;font-weight:650;color:${m.tier === 1 ? "var(--ios-accent-bright)" : "var(--ios-label-3)"}">${left}</span>` : ""}
                <span style="text-align:center;font-size:13px;line-height:1.44;color:${color}">${renderModBodyHtml(m, state.marketShowTiers)}</span>
                ${showTierCols ? `<span></span>` : ""}
              </div>
            `;
          }).join("");
        })()}
      </div>

      <div class="sheet-hairline" style="margin:12px 0 10px"></div>

      <!-- Borderless Price + Seller Row (zero background color block) -->
      <div class="detail-price-row">
        <div style="display:flex;align-items:center;gap:7px">
          <img src="${item.priceIcon}" width="24" height="24" alt=""/>
          <span style="font-size:20px;font-weight:750;color:var(--ios-accent-bright);font-variant-numeric:tabular-nums">${item.priceAmount}</span>
          <span style="font-size:13.5px;color:var(--ios-label-2)">${item.priceCur}</span>
        </div>
        <div style="text-align:right;font-size:12px;color:var(--ios-label-3)">
          ${item.fee ? `<div>${item.fee}</div>` : ""}
        </div>
      </div>

      <div style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--ios-label-3);padding:0 2px">
        <span style="width:6.5px;height:6.5px;border-radius:50%;background:var(--ios-green)"></span>
        <span style="color:var(--ios-label-2)">${item.seller}</span>
        <span>· ${item.instant ? "即刻购买" : "在线"} · ${item.ago}</span>
      </div>

      <!-- Single Hairline Secondary Actions Row -->
      <div class="detail-ghost-actions">
        <button class="detail-ghost-btn" data-go-close="market-build">${ICO.searchSm}<span>找相似</span></button>
        <button class="detail-ghost-btn" data-go-close="craft-sim">${ICO.hammer}<span>放进做装</span></button>
        <button class="detail-ghost-btn" data-action="copy-listing-link">${state.marketCopied ? ICO.check : ICO.link}<span>${state.marketCopied ? "已复制" : "复制链接"}</span></button>
      </div>

      <button class="ios-primary-btn ${state.marketTraveled ? "success" : ""}" style="height:46px" data-action="travel-hideout">
        ${state.marketTraveled ? "已发送传送请求" : item.instant ? "前往藏身处" : "复制私聊"}
      </button>
    </div>
  `;
}

// iOS 27 Detached Search Orb Overlay (Tab(role: .search))
function renderGlobalSearchOverlay() {
  return `
    <div class="search-overlay" data-close-sheet="backdrop">
      <div style="display:flex;align-items:center;gap:8px">
        <div class="lg-surface" style="flex:1;height:46px;border-radius:999px;padding:0 16px;display:flex;align-items:center;gap:9px">
          <span style="color:var(--ios-accent)">${ICO.search}</span>
          <input type="text" placeholder="全局搜索：通货、暗金、BD、词缀、市集…" value="${state.globalSearchText}" data-bind="globalSearchText" style="flex:1;font-size:15px"/>
        </div>
        <button class="lg-circle-btn lg-surface" style="width:46px;height:46px" data-close-sheet="1">${ICO.close}</button>
      </div>
      <div class="lg-surface" style="border-radius:24px;padding:12px;display:flex;flex-direction:column;gap:8px">
        <div style="font-size:11.5px;font-weight:600;color:var(--ios-label-3);padding:0 4px">快捷直达</div>
        ${[
          { icon: ASSET("item-icons/currencymodvalues.webp"), title: "神圣石 · 148.5 ex (+6.4%)", sub: "通货行情", go: "prices-currency" },
          { icon: ASSET("unique-icons/astramentis.webp"), title: "均衡之符 · 符炼 (94 div)", sub: "暗金行情", go: "prices-unique" },
          { icon: ASSET("class-icons/master_at_arms.webp"), title: "武器大师剔骨瞬闪 (13.8%)", sub: "热门 BD", go: "build-detail" },
          { icon: ASSET("item-icons/bow06.webp"), title: "市集 · 双子之弓 物理 DPS ≥ 680", sub: "国际服市集", go: "market-results" }
        ].map(r => `
          <button class="ios-row" style="min-height:48px;border-radius:14px;padding:8px 10px" data-go-close="${r.go}">
            <img src="${r.icon}" width="30" height="30" style="border-radius:7px;object-fit:contain" alt=""/>
            <div class="ios-row-main">
              <span class="ios-row-title" style="font-size:14px">${r.title}</span>
              <span class="ios-row-sub">${r.sub}</span>
            </div>
            <span class="ios-chevron">${ICO.chevron}</span>
          </button>
        `).join("")}
      </div>
    </div>
  `;
}

// =========================================================================
// RENDER PHONE INSTANCE (USED BY BOTH SINGLE & GALLERY MODE)
// =========================================================================
function renderPhone(pageId, sheetId = null, minimized = false, isGallery = false) {
  const isDarkCanvas = pageId === "passive-tree";
  return `
    <div class="iphone-screen ios-root" data-theme="${state.theme}" data-glass="${state.glass}">
      ${renderStatusBar(isDarkCanvas)}
      ${renderPageContent(pageId, isGallery)}
      ${renderTabBar(pageId, minimized)}
      ${sheetId ? renderActiveSheet(sheetId) : ""}
      <div class="ios-home-indicator" ${isDarkCanvas ? 'style="background:#ffffff"' : ""}></div>
    </div>
  `;
}

// =========================================================================
// STUDIO CHROME: SIDEBAR, STAGE, GALLERY & HIG INSPECTOR
// =========================================================================
function renderSidebar() {
  const el = document.getElementById("studio-sidebar");
  el.innerHTML = `
    ${PAGE_GROUPS.map(g => `
      <div class="dir-group">
        <div class="dir-group-title"><span>${g.group}</span><span>${g.pages.length}</span></div>
        ${g.pages.map(p => `
          <button class="dir-item ${state.page === p.id && !state.sheet ? "active" : ""}" data-go="${p.id}">
            <span>${p.title}</span>
            <span class="dir-item-sub">${p.sub}</span>
          </button>
        `).join("")}
      </div>
    `).join("")}
    <div class="dir-group">
      <div class="dir-group-title"><span>全部弹层与模态视图</span><span>${ALL_SHEETS.length}</span></div>
      <div class="dir-sheets">
        ${ALL_SHEETS.map(s => `
          <button class="dir-sheet-btn ${state.sheet === s.id ? "active" : ""}" data-jump-sheet="${s.id}" data-jump-page="${s.page}">${s.label}</button>
        `).join("")}
      </div>
    </div>
  `;
}

function renderInspector() {
  const el = document.getElementById("studio-inspector");
  const note = HIG_NOTES[state.page] || HIG_NOTES["prices-currency"];
  const meta = getPageMeta(state.page);
  const pageSheets = (meta.sheets || []).map(id => ALL_SHEETS.find(s => s.id === id)).filter(Boolean);

  el.innerHTML = `
    <div class="insp-section">
      <div class="insp-title">当前页面</div>
      <div class="insp-card">
        <h3>${note.title}</h3>
        <p style="margin-top:6px;color:#9fb0c8">${note.summary}</p>
      </div>
    </div>

    <div class="insp-section">
      <div class="insp-title">iOS 27 HIG 落点</div>
      <div class="insp-card">
        <ul class="insp-list">
          ${note.rules.map(r => `<li><span class="insp-dot"></span><span>${r}</span></li>`).join("")}
        </ul>
      </div>
    </div>

    <div class="insp-section">
      <div class="insp-title">对应 SwiftUI 27 原生 API</div>
      <div class="insp-code-list">
        ${note.apis.map(a => `<span class="insp-code">${a}</span>`).join("")}
      </div>
    </div>

    ${pageSheets.length ? `
      <div class="insp-section">
        <div class="insp-title">本页关联弹层（点击预览）</div>
        <div class="insp-sheet-grid">
          ${pageSheets.map(s => `
            <button class="insp-sheet-chip" data-open-sheet="${s.id}">${s.label}</button>
          `).join("")}
        </div>
      </div>
    ` : ""}

    <div class="insp-section">
      <div class="insp-title">交互提示</div>
      <div class="insp-card" style="font-size:12px;color:#94a3b8">
        • 在手机画面内<b style="color:#fff">上下滚动</b>，可实时体验 iOS 27 底部液态玻璃标签栏收缩。<br/>
        • 点击顶部工具栏切换<b style="color:#fff">深色/浅色</b>与<b style="color:#fff">玻璃强度</b>（Clear / 均衡 / Tinted / 降低透明）。<br/>
        • 切换「<b style="color:#fff">全页画廊</b>」可一屏俯瞰全部 12 页与关键弹层。
      </div>
    </div>
  `;
}

function renderStage() {
  const stage = document.getElementById("studio-stage");
  const body = document.getElementById("studio-body");
  body.classList.toggle("gallery-mode", state.mode === "gallery");
  body.classList.toggle("hide-inspector", !state.showInspector && state.mode === "single");

  if (state.mode === "single") {
    stage.innerHTML = `
      <div class="iphone-frame">
        ${renderPhone(state.page, state.sheet, state.scrolled, false)}
      </div>
    `;
    bindScrollBehavior();
  } else {
    const allPages = PAGE_GROUPS.flatMap(g => g.pages);
    const featuredSheets = [
      { id: "sheet-market-listing", page: "market-results", title: "挂单三栏详情弹层", tag: "Sheet" },
      { id: "sheet-unique-detail", page: "prices-unique", title: "1.0 符炼暗金详情", tag: "Sheet" },
      { id: "sheet-builds-filter", page: "builds-list", title: "BD 10职业宫格筛选", tag: "Sheet" },
      { id: "sheet-craft-use", page: "craft-sim", title: "做装通货与预兆弹层", tag: "Sheet" },
      { id: "sheet-craft-market", page: "craft-sim", title: "做装查市价弹层", tag: "Sheet" },
      { id: "sheet-global-search", page: "prices-currency", title: "iOS 27 独立搜索球", tag: "Search" }
    ];

    stage.innerHTML = `
      <div class="gallery-grid">
        <div class="gallery-section-banner">
          <h2>全部 12 个页面（点击任意画面进入单机交互）</h2>
          <span>iOS 27 Liquid Glass · ${state.theme === "dark" ? "深色" : "浅色"} · 强度：${state.glass}</span>
        </div>
        ${allPages.map((p, idx) => `
          <div class="gallery-card" data-gallery-open="${p.id}">
            <div class="gallery-card-meta">
              <span class="gallery-card-title">${idx + 1}. ${p.title}</span>
              <span class="gallery-card-tag">${p.sub}</span>
            </div>
            <div class="gallery-phone-wrap">
              <div class="gallery-phone-scale">${renderPhone(p.id, null, false, true)}</div>
            </div>
          </div>
        `).join("")}

        <div class="gallery-section-banner" style="margin-top:12px">
          <h2>核心液态玻璃弹层与游戏还原详情卡（共 23 个，全部可在单机模式交互）</h2>
          <span>点击直接打开对应弹层</span>
        </div>
        ${featuredSheets.map(s => `
          <div class="gallery-card" data-gallery-sheet="${s.id}" data-gallery-page="${s.page}">
            <div class="gallery-card-meta">
              <span class="gallery-card-title">${s.title}</span>
              <span class="gallery-card-tag">${s.tag}</span>
            </div>
            <div class="gallery-phone-wrap">
              <div class="gallery-phone-scale">${renderPhone(s.page, s.id, false, true)}</div>
            </div>
          </div>
        `).join("")}
      </div>
    `;
  }
}

function bindScrollBehavior() {
  const scroller = document.querySelector(".iphone-screen [data-scroll-host]");
  if (!scroller) return;
  scroller.addEventListener("scroll", () => {
    const isDown = scroller.scrollTop > 44;
    if (isDown !== state.scrolled) {
      state.scrolled = isDown;
      const dock = document.getElementById("ios-tabbar-dock");
      if (dock) dock.classList.toggle("minimized", isDown);
    }
  }, { passive: true });
}

function renderAll() {
  // Sync studio topbar buttons
  document.querySelectorAll("#ctrl-mode button").forEach(b => b.classList.toggle("active", b.dataset.mode === state.mode));
  document.querySelectorAll("#ctrl-theme button").forEach(b => b.classList.toggle("active", b.dataset.theme === state.theme));
  document.querySelectorAll("#ctrl-glass button").forEach(b => b.classList.toggle("active", b.dataset.glass === state.glass));
  document.querySelector("#ctrl-inspector button").classList.toggle("active", state.showInspector);

  renderSidebar();
  renderStage();
  renderInspector();
}

// =========================================================================
// GLOBAL EVENT DELEGATION
// =========================================================================
document.addEventListener("click", (e) => {
  // Studio top bar controls
  const modeBtn = e.target.closest("#ctrl-mode button");
  if (modeBtn) { state.mode = modeBtn.dataset.mode; renderAll(); return; }
  const themeBtn = e.target.closest("#ctrl-theme button");
  if (themeBtn) { state.theme = themeBtn.dataset.theme; renderAll(); return; }
  const glassBtn = e.target.closest("#ctrl-glass button");
  if (glassBtn) { state.glass = glassBtn.dataset.glass; renderAll(); return; }
  if (e.target.closest("#ctrl-inspector button")) { state.showInspector = !state.showInspector; renderAll(); return; }

  // Gallery open
  const gSheet = e.target.closest("[data-gallery-sheet]");
  if (gSheet) {
    state.mode = "single";
    state.page = gSheet.dataset.galleryPage;
    state.sheet = gSheet.dataset.gallerySheet;
    state.scrolled = false;
    renderAll();
    return;
  }
  const gPage = e.target.closest("[data-gallery-open]");
  if (gPage) {
    state.mode = "single";
    state.page = gPage.dataset.galleryOpen;
    state.sheet = null;
    state.scrolled = false;
    renderAll();
    return;
  }

  // Sidebar jump to sheet
  const jumpSheet = e.target.closest("[data-jump-sheet]");
  if (jumpSheet) {
    state.page = jumpSheet.dataset.jumpPage;
    state.sheet = jumpSheet.dataset.jumpSheet;
    state.scrolled = false;
    renderAll();
    return;
  }

  // Close sheet backdrop
  if (e.target.dataset && e.target.dataset.closeSheet === "backdrop") {
    state.sheet = null;
    renderAll();
    return;
  }
  if (e.target.closest('[data-close-sheet="1"]')) {
    state.sheet = null;
    renderAll();
    return;
  }

  // Navigate and close sheet
  const goClose = e.target.closest("[data-go-close]");
  if (goClose) {
    state.prevPage = state.page;
    state.page = goClose.dataset.goClose;
    state.sheet = null;
    state.scrolled = false;
    renderAll();
    return;
  }

  // Open sheet
  const openSheet = e.target.closest("[data-open-sheet]");
  if (openSheet && openSheet.dataset.openSheet) {
    state.sheet = openSheet.dataset.openSheet;
    state.sheetPayload = openSheet.dataset.payload || null;
    renderAll();
    return;
  }

  // Tab navigation
  const navTab = e.target.closest("[data-nav-tab]");
  if (navTab) {
    state.prevPage = state.page;
    state.page = navTab.dataset.navTab;
    state.sheet = null;
    state.scrolled = false;
    renderAll();
    return;
  }

  // Direct page navigation
  const go = e.target.closest("[data-go]");
  if (go) {
    state.prevPage = state.page;
    state.page = go.dataset.go;
    state.sheet = null;
    state.scrolled = false;
    renderAll();
    return;
  }

  // Generic state setter (data-set="key:val")
  const setter = e.target.closest("[data-set]");
  if (setter) {
    const [k, v] = setter.dataset.set.split(":");
    state[k] = v === "" ? null : (isNaN(Number(v)) ? v : Number(v));
    renderAll();
    return;
  }

  // Steppers
  const step = e.target.closest("[data-step]");
  if (step) {
    const [k, delta] = step.dataset.step.split(":");
    state[k] = Math.max(1, (state[k] || 0) + Number(delta));
    renderAll();
    return;
  }

  // Pickers
  const pCat = e.target.closest("[data-pick-price-cat]");
  if (pCat) { state.priceCat = pCat.dataset.pickPriceCat; state.sheet = null; renderAll(); return; }

  const pCls = e.target.closest("[data-pick-build-class]");
  if (pCls) { state.buildsClass = pCls.dataset.pickBuildClass; state.sheet = null; renderAll(); return; }

  const pBase = e.target.closest("[data-pick-craft-base]");
  if (pBase) { state.craftBase = pBase.dataset.pickCraftBase; state.sheet = null; renderAll(); return; }

  const pLeague = e.target.closest("[data-pick-league]");
  if (pLeague) { state.settingsLeague = pLeague.dataset.pickLeague; state.sheet = null; renderAll(); return; }

  const tDef = e.target.closest("[data-toggle-def]");
  if (tDef) {
    const k = tDef.dataset.toggleDef;
    state.settingsDefPref = state.settingsDefPref.includes(k)
      ? state.settingsDefPref.filter(x => x !== k)
      : [...state.settingsDefPref, k];
    renderAll();
    return;
  }

  const mSec = e.target.closest("[data-toggle-mod-sec]");
  if (mSec) {
    const k = mSec.dataset.toggleModSec;
    state.codexModOpen[k] = !state.codexModOpen[k];
    renderAll();
    return;
  }

  const mFam = e.target.closest("[data-toggle-mod-fam]");
  if (mFam) {
    const k = mFam.dataset.toggleModFam;
    state.codexModExpanded[k] = !state.codexModExpanded[k];
    renderAll();
    return;
  }

  // Named interactive actions
  const act = e.target.closest("[data-action]");
  if (act) {
    switch (act.dataset.action) {
      case "sync-prices":
        state.syncing = true; renderAll();
        setTimeout(() => { state.syncing = false; renderAll(); }, 900);
        break;
      case "toggle-watch-swipe":
        state.marketSwipeId = state.marketSwipeId ? null : "w1"; renderAll();
        break;
      case "clear-market-search":
        state.marketSearchText = ""; renderAll();
        break;
      case "clear-market-build":
        state.marketSearchText = ""; state.marketDps = 500; renderAll();
        break;
      case "toggle-watch":
        state.marketWatched = !state.marketWatched; renderAll();
        break;
      case "toggle-build-notes":
        state.buildNotesOpen = !state.buildNotesOpen; renderAll();
        break;
      case "reset-builds-filter":
        state.buildsClass = "all"; state.buildsScope = "all"; state.sheet = null; renderAll();
        break;
      case "toggle-passive-focus":
        state.passiveFocusOnly = !state.passiveFocusOnly; renderAll();
        break;
      case "toggle-passive-asc":
        state.passiveAscMode = !state.passiveAscMode; renderAll();
        break;
      case "toggle-ws1":
        state.passiveWs1 = !state.passiveWs1; renderAll();
        break;
      case "toggle-ws2":
        state.passiveWs2 = !state.passiveWs2; renderAll();
        break;
      case "toggle-craft-double":
        state.craftOmenDouble = !state.craftOmenDouble; renderAll();
        break;
      case "craft-apply-orb": {
        const side = state.craftOmenSide || "prefix";
        const newMod = side === "prefix"
          ? { id: Date.now(), side: "prefix", text: "物理伤害提高 76%，命中值 +164", tier: 2, ilvl: 73, fractured: false, isNew: true }
          : { id: Date.now(), side: "suffix", text: "暴击几率提高 4.6%", tier: 1, ilvl: 73, fractured: false, isNew: true };
        state.craftAffixes = state.craftAffixes.map(a => ({ ...a, isNew: false }));
        if (state.craftAffixes.filter(a => a.side === side).length < 3) {
          state.craftAffixes.push(newMod);
        }
        state.craftStepsCount += 1;
        state.craftSpent = "9.8 div";
        state.sheet = null;
        renderAll();
        break;
      }
      case "craft-undo":
        if (state.craftAffixes.length > 2) {
          state.craftAffixes.pop();
          state.craftStepsCount = Math.max(0, state.craftStepsCount - 1);
        }
        renderAll();
        break;
      case "craft-retry":
        state.craftStepsCount += 1;
        state.craftSpent = "12.6 div";
        renderAll();
        break;
      case "craft-reset":
        state.craftAffixes = [
          { id: 1, side: "prefix", text: "物理伤害提高 174%", tier: 1, ilvl: 82, fractured: true, isNew: false },
          { id: 2, side: "prefix", text: "附加 38 至 71 点物理伤害", tier: 1, ilvl: 77, fractured: false, isNew: true }
        ];
        state.craftStepsCount = 2;
        state.craftSpent = "4.6 div";
        renderAll();
        break;
      case "clear-mod-ilvl":
        state.codexIlvlMin = ""; state.codexIlvlMax = ""; renderAll();
        break;
      case "toggle-market-tiers":
        state.marketShowTiers = !state.marketShowTiers; renderAll();
        break;
      case "copy-listing-link":
        state.marketCopied = true; renderAll();
        setTimeout(() => { state.marketCopied = false; renderAll(); }, 1200);
        break;
      case "travel-hideout":
        state.marketTraveled = true; renderAll();
        break;
      case "toggle-trade-login":
        state.settingsLoggedIn = false; renderAll();
        break;
      case "complete-trade-login":
        state.settingsLoggedIn = true; state.sheet = null; renderAll();
        break;
      case "cycle-data-update":
        state.settingsUpdateState = state.settingsUpdateState === "idle" ? "available" : "done";
        renderAll();
        break;
    }
  }
});

// Input binding without losing focus
document.addEventListener("input", (e) => {
  const key = e.target.dataset && e.target.dataset.bind;
  if (!key) return;
  const pos = e.target.selectionStart;
  state[key] = e.target.value;
  renderStage();
  const next = document.querySelector(`[data-bind="${key}"]`);
  if (next) {
    next.focus();
    try { next.setSelectionRange(pos, pos); } catch (_) {}
  }
});

renderAll();
