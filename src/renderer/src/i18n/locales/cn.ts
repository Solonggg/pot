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
  'time.daysAgo': '{n} 天前'
}

export default cn
