import type { HistoryEntry } from '@shared/history'
import { timeAgo } from '../components/ItemCard'
import { t } from '../i18n'
import { useAppStore } from '../store'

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
  const lang = useAppStore((s) => s.lang)
  if (entries.length === 0) {
    return <div className="empty-note">{t('history.empty', lang)}</div>
  }
  return (
    <div className="history-list">
      {entries.map((e) => (
        <div key={e.id} className="history-row">
          <div className="history-main">
            <div className="history-summary">{e.summary}</div>
            <div className="history-meta">
              {e.league} · {timeAgo(e.createdAt, lang)}
            </div>
          </div>
          <div className="history-actions">
            <button className="btn small primary" onClick={() => onApply(e)}>
              {t('history.copyToSearch', lang)}
            </button>
            <button className="icon-btn" aria-label={t('history.remove', lang)} onClick={() => onRemove(e.id)}>
              ×
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
