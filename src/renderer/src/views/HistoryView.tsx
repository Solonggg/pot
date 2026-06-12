import type { HistoryEntry } from '@shared/history'
import { timeAgo } from '../components/ItemCard'

/** 搜索历史：最近 50 次条件，一键复制回市场搜索 */
export function HistoryView({
  entries,
  onApply,
  onRemove
}: {
  entries: HistoryEntry[]
  onApply(entry: HistoryEntry): void
  onRemove(id: string): void
}): JSX.Element {
  if (entries.length === 0) {
    return <div className="empty-note">还没有搜索历史。在市场搜索执行一次搜索后会自动记录。</div>
  }
  return (
    <div className="history-list">
      {entries.map((e) => (
        <div key={e.id} className="history-row">
          <div className="history-main">
            <div className="history-summary">{e.summary}</div>
            <div className="history-meta">
              {e.league} · {timeAgo(e.createdAt)}
            </div>
          </div>
          <div className="history-actions">
            <button className="btn small primary" onClick={() => onApply(e)}>
              复制到市场搜索
            </button>
            <button className="icon-btn" aria-label="删除" onClick={() => onRemove(e.id)}>
              ×
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
