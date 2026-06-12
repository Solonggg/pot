/**
 * 物品收藏快照类型（implementation-plan D8）
 * author: wangjie
 */
import type { TradeItem } from './trade'

export interface FavoriteEntry {
  /** 收藏自身 id（时间戳+随机） */
  id: string
  /** 完整物品快照（售出后仍可查看） */
  item: TradeItem
  league: string
  note: string
  createdAt: string
}
