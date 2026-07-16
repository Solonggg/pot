import { useState } from 'react'
import { ItemCard, timeAgo } from '../components/ItemCard'
import { ResultRow } from './ResultsView'
import { useAppStore } from '../store'
import type { DisplayLang } from '../modifier/match'
import type { FavoriteEntry } from '@shared/favorites'
import { t } from '../i18n'

/** 我的收藏：物品快照主从视图与失效标注，遵守 doc/standards/ui-design.md */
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
    return (
      <div className="empty-note">
        <p>{t('favorites.empty', lang)}</p>
        <button className="btn" onClick={() => useAppStore.getState().setView('market')}>
          {t('favorites.goSearch', lang)}
        </button>
      </div>
    )
  }

  const active = favorites[Math.min(activeIdx, favorites.length - 1)]

  return (
    <div className="result-layout">
      <div className="result-list-panel">
        <div className="rate-note">
          <span>{t('favorites.count', lang, { n: favorites.length })}</span>
        </div>
        <div className="result-rows">
          {favorites.map((f, i) => (
            <ResultRow
              key={f.id}
              lang={lang}
              item={f.item}
              active={i === activeIdx}
              onClick={() => setActiveIdx(i)}
              meta={t('favorites.favoritedAt', lang, { time: timeAgo(f.createdAt, lang) })}
            />
          ))}
        </div>
      </div>
      <div className="item-detail-col">
        <div className="stale-note" style={{ maxWidth: 520, margin: '0 auto 10px' }}>
          <span>{t('favorites.staleNote', lang, { time: timeAgo(active.createdAt, lang), league: active.league })}</span>
          <span style={{ display: 'flex', gap: 6 }}>
            <button className="btn small primary" onClick={() => onCopyToSearch(active.item)}>
              {t('favorites.copyToSearch', lang)}
            </button>
            <button className="btn small" onClick={() => onRemove(active.id)}>
              {t('favorites.remove', lang)}
            </button>
          </span>
        </div>
        <ItemCard lang={lang} item={active.item} favored onToggleFavorite={() => onRemove(active.id)} />
      </div>
    </div>
  )
}
