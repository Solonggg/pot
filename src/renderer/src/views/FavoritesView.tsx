import { useState } from 'react'
import { ItemCard, timeAgo } from '../components/ItemCard'
import { ResultRow } from './ResultsView'
import type { DisplayLang } from '../lexicon/match'
import type { FavoriteEntry } from '@shared/favorites'

/** 我的收藏：物品快照 master-detail，失效标注（design-spec §9.1） */
export function FavoritesView({
  lang,
  favorites,
  onRemove,
  onCopyToSearch
}: {
  lang: DisplayLang
  favorites: FavoriteEntry[]
  onRemove(id: string): void
  /** 用快照的基底+词缀回填市场搜索（找同款） */
  onCopyToSearch(item: FavoriteEntry['item']): void
}): JSX.Element {
  const [activeIdx, setActiveIdx] = useState(0)

  if (favorites.length === 0) {
    return <div className="empty-note">还没有收藏。在搜索结果的物品详情里点星标即可收藏快照。</div>
  }

  const active = favorites[Math.min(activeIdx, favorites.length - 1)]

  return (
    <div className="result-layout">
      <div className="result-list-panel">
        <div className="rate-note">
          <span>
            共 <strong>{favorites.length}</strong> 条收藏快照
          </span>
        </div>
        <div className="result-rows">
          {favorites.map((f, i) => (
            <ResultRow
              key={f.id}
              lang={lang}
              item={f.item}
              active={i === activeIdx}
              onClick={() => setActiveIdx(i)}
              meta={`收藏于 ${timeAgo(f.createdAt)}`}
            />
          ))}
        </div>
      </div>
      <div className="item-detail-col">
        <div className="stale-note" style={{ maxWidth: 520, margin: '0 auto 10px' }}>
          <span>
            收藏于 {timeAgo(active.createdAt)}（{active.league}），价格与在售状态可能已变化。
          </span>
          <span style={{ display: 'flex', gap: 6 }}>
            <button className="btn small primary" onClick={() => onCopyToSearch(active.item)}>
              复制到市场搜索
            </button>
            <button className="btn small" onClick={() => onRemove(active.id)}>
              移除收藏
            </button>
          </span>
        </div>
        <ItemCard lang={lang} item={active.item} favored onToggleFavorite={() => onRemove(active.id)} />
      </div>
    </div>
  )
}
