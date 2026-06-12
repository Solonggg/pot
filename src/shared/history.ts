/**
 * 搜索历史类型
 * author: wangjie
 */
import type { SearchPayload } from './trade'

export interface HistoryEntry {
  id: string
  league: string
  payload: SearchPayload
  /** 人读摘要（筛选 chips + 词缀），生成于搜索时 */
  summary: string
  createdAt: string
}
