/**
 * 简中文案源（i18n 基准语言）。
 * 新增语言：复制本表新建 <lang>.ts（保持相同 key），并在 i18n/index.ts 的 LOCALES 登记。
 * 文案带 {var} 占位，由 t()/useT() 插值。
 * author: wangjie
 */
const cn: Record<string, string> = {
  // —— 搜索结果区 ——
  'results.empty': '尚未执行搜索，请先在市场搜索构建条件。',
  'results.noMatch': '没有符合条件的在售物品，试着放宽筛选条件。',
  'results.summary': '共 {total} 条，已取回 {fetched} 条',
  'results.cached': '（缓存）',
  'results.retryAfter': '（约 {sec} 秒后可重试）',

  // —— 物品卡 / 行 ——
  'item.online': '在线',
  'item.afk': '暂离',
  'item.offline': '离线',
  'item.ilvl': '物品等级',
  'item.unpriced': '未标价',
  'item.requirements': '需求',
  'item.copyWhisper': '复制私聊',
  'item.copied': '已复制',
  'item.buy': '进入游戏购买',
  'item.buyLocked': '购买交接将在 G8 提供',
  'item.fav': '收藏',
  'item.unfav': '取消收藏',
  'item.listedAt': '{time}上架',
  'mod.prefixTier': '前缀 T{n}',
  'mod.suffixTier': '后缀 T{n}',

  // —— 相对时间 ——
  'time.justNow': '刚刚',
  'time.minutesAgo': '{n} 分钟前',
  'time.hoursAgo': '{n} 小时前',
  'time.daysAgo': '{n} 天前',

  // —— 全局框架 ——
  'app.workspace': '工作区',
  'app.serviceOk': '官方市场服务正常',
  'app.league': '联盟',
  'app.appName': 'Path of Exile 2 工具',
  'app.langSwitch': '显示语言',
  'app.min': '最小化',
  'app.max': '最大化',
  'app.close': '关闭',
  'app.devBuild': '开发版',

  // —— 视图标题 / 副标题 ——
  'view.market.title': '市场搜索',
  'view.market.subtitle': '覆盖官网全部筛选条件，支持简中 / 繁中 / English 检索',
  'view.results.title': '搜索结果',
  'view.results.subtitle': '',
  'view.results.subtitleDynamic': '{league}（{total} 条结果）',
  'view.prices.title': '实时物价',
  'view.prices.subtitle': '通货与暗金物品行情，当前价 + 7 天趋势（数据来自 poe2scout）',
  'view.history.title': '搜索历史',
  'view.history.subtitle': '最近 50 次搜索条件，一键复制回市场搜索',
  'view.favorites.title': '我的收藏',
  'view.favorites.subtitle': '物品快照本地保存，价格与在售状态可能已变化',
  'view.regex.title': '正则工具',
  'view.regex.subtitle': '为游戏内商店 / 市场 / 仓库搜索框生成最短高亮正则',
  'view.patches.title': '官方补丁',
  'view.patches.subtitle': '官方公告与原文入口',
  'view.lexicon.title': '词库工作台',
  'view.lexicon.subtitle': '本地多语言词缀库，你的校准不会因应用更新丢失',
  'view.l10n.title': '汉化补丁',
  'view.l10n.subtitle': '游戏客户端简中化（规划中）',
  'view.fx.title': '特效屏蔽',
  'view.fx.subtitle': '技能与环境特效精简（规划中）',
  'view.settings.title': '账号与设置',
  'view.settings.subtitle': '登录、默认偏好与本地数据边界',

  // —— 查价页 MarketView ——
  'market.group.type_filters': '物品类别与稀有度',
  'market.group.equipment_filters': '装备属性',
  'market.group.req_filters': '等级与属性需求',
  'market.group.map_filters': '换界石与地图',
  'market.group.misc_filters': '杂项',
  'market.group.trade_filters': '交易筛选',
  'market.searchConditions': '搜索条件',
  'market.enabledCount': '{n} 项已启用',
  'market.emptyHint': '尚未选择条件，下方构建后点「搜索市场」',
  'market.removeCondition': '移除条件',
  'market.reset': '重置',
  'market.searching': '搜索中…',
  'market.search': '搜索市场',
  'market.itemName': '物品名称',
  'market.sellerStatus': '卖家状态',
  'market.itemNamePlaceholder': '传奇物品名，支持中文（如：猎首）',
  'market.any': '任意',
  'market.min': '最小',
  'market.max': '最大',
  'market.noCondition': '无条件搜索',
  'market.summaryExclude': '排除：',
  'market.summaryCount': '命中≥{n}：',

  // —— 词缀条件组 AffixBuilder ——
  'affix.title': '词缀条件组',
  'affix.subtitle': '支持简中 / 繁中 / English 检索',
  'affix.logicAnd': 'AND 全部',
  'affix.logicNot': 'NOT 排除',
  'affix.logicCount': 'COUNT 计数',
  'affix.countMin': '命中 ≥',
  'affix.countMinAria': '至少命中条数',
  'affix.placeholder': '输入词缀，如：增加物理伤害 / increased physical damage',
  'affix.remove': '删除词缀',
  'affix.add': '+ 添加词缀',
  'affix.logicAria': '条件逻辑'
}

export default cn
