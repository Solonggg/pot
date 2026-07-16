/**
 * Trade API 领域类型契约（main 与 renderer 共用）
 * author: wangjie
 */

/** 官方 search 请求体（透传官方 schema，renderer 构造） */
export interface SearchPayload {
  query: Record<string, unknown>
  sort?: Record<string, string>
}

/** 物品在售状态 */
export type ListingStatus = 'online' | 'afk' | 'offline'

/** 标准化后的物品结果（由官方 fetch 响应映射） */
export interface TradeItem {
  /** 官方结果 id（fetch 用） */
  id: string
  name: string
  baseType: string
  rarity: 'normal' | 'magic' | 'rare' | 'unique'
  ilvl: number
  /**
   * 属性行（武器伤害/暴击/攻速等）。每个 value 为官方原始元组 [显示文本, 显示类型]，
   * 类型决定值的颜色（0 白 / 1 被强化蓝 / 4 火 / 5 冰 / 6 电 / 7 混沌），渲染层逐值着色。
   */
  properties: { name: string; values: [string, number][] }[]
  requirements: { name: string; value: string }[]
  implicitMods: string[]
  explicitMods: string[]
  /** 附魔词缀（enchant，官方 enchant 色 #b4b4ff） */
  enchantMods: string[]
  runeMods: string[]
  /** 完整官方原始 item（收藏快照与 tooltip 渲染兜底） */
  raw: unknown
  listing: {
    price: { amount: number; currency: string } | null
    seller: string
    sellerStatus: ListingStatus
    indexedAt: string
    whisper: string | null
  }
}

export interface SearchResult {
  queryId: string
  total: number
  items: TradeItem[]
  /** 本次 search 官方返回的全部结果 id（上限约 100），「加载更多」按批 fetch 其余 id */
  resultIds: string[]
  /** 命中本地缓存时为 true（未消耗官方配额） */
  fromCache: boolean
}

/** 限流器当前对外状态（renderer 展示 rate-note 用） */
export interface RateLimitSnapshot {
  /** 各策略窗口：已用/上限/窗口秒 */
  windows: { used: number; max: number; periodS: number }[]
  /** 当前处于服务端封禁的剩余秒数，0 为正常 */
  banRemainS: number
}

export type TradeErrorCode =
  | 'RATE_WAIT' // 本地估算需等待，未发请求
  | 'RATE_BANNED' // 服务端 429/封禁
  | 'CLOUDFLARE' // 需要人机验证
  | 'NETWORK'
  | 'HTTP'

export interface TradeError {
  code: TradeErrorCode
  /** RATE_WAIT/RATE_BANNED 时的建议等待毫秒 */
  waitMs?: number
  message: string
}

/** 官方 .com 市场接口的物品名/基底只认英文；含 CJK 字符的输入应在发请求前拦截提示 */
export function hasCjkText(s: string): boolean {
  return /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/.test(s)
}
