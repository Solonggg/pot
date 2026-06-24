import { useState } from 'react'
import { currencyDisplay, itemRows } from '../lexicon'
import { displayItemName, displayItemType } from '../lexicon/items'
import { ItemCard, timeAgo } from '../components/ItemCard'
import { iconSrc } from '../lib/icon'
import type { DisplayLang } from '../lexicon/match'
import type { SearchResult, TradeError, TradeItem } from '@shared/trade'
import { t } from '../i18n'

/** 搜索结果 master-detail：左紧凑列表 + 右 tooltip 详情卡 */
export function ResultsView({
  lang,
  result,
  error,
  favoredIds,
  onToggleFavorite,
  onBuy
}: {
  lang: DisplayLang
  result: SearchResult | null
  error: TradeError | null
  favoredIds: Set<string>
  onToggleFavorite(item: TradeItem): void
  onBuy(item: TradeItem): void
}): JSX.Element {
  const [activeIdx, setActiveIdx] = useState(0)

  if (error) {
    return (
      <div style={{ padding: '14px 22px' }}>
        <div className="error-note">
          {error.message}
          {error.waitMs ? t('results.retryAfter', lang, { sec: Math.ceil(error.waitMs / 1000) }) : ''}
        </div>
      </div>
    )
  }
  if (!result) {
    return <div className="empty-note">{t('results.empty', lang)}</div>
  }
  if (result.items.length === 0) {
    return <div className="empty-note">{t('results.noMatch', lang)}</div>
  }

  const active = result.items[Math.min(activeIdx, result.items.length - 1)]

  return (
    <div className="result-layout">
      <div className="result-list-panel">
        <div className="rate-note">
          <span>
            {t('results.summary', lang, { total: result.total, fetched: result.items.length })}
            {result.fromCache ? t('results.cached', lang) : ''}
          </span>
        </div>
        <div className="result-rows">
          {result.items.map((item, i) => (
            <ResultRow key={item.id} lang={lang} item={item} active={i === activeIdx} onClick={() => setActiveIdx(i)} />
          ))}
        </div>
      </div>
      <div className="item-detail-col">
        <ItemCard
          lang={lang}
          item={active}
          favored={favoredIds.has(active.id)}
          onToggleFavorite={() => onToggleFavorite(active)}
          onBuy={() => onBuy(active)}
        />
      </div>
    </div>
  )
}

export function ResultRow({
  lang,
  item,
  active,
  onClick,
  meta
}: {
  lang: DisplayLang
  item: TradeItem
  active: boolean
  onClick(): void
  /** 覆盖右下角 meta（收藏视图显示收藏时间） */
  meta?: string
}): JSX.Element {
  const cur = item.listing.price ? currencyDisplay(item.listing.price.currency, lang) : null
  return (
    <button className={`result-row selectable${active ? ' active' : ''}`} onClick={onClick}>
      <span className={`row-name ${item.rarity}`}>
        {item.name ? displayItemName(itemRows, item.name, lang) : displayItemType(itemRows, item.baseType, lang)}
      </span>
      <span className="row-price">
        {cur?.image && <img className="currency-icon" src={iconSrc(cur.image)} alt={cur.text} />}
        {item.listing.price ? `${item.listing.price.amount} ${cur!.text}` : t('item.unpriced', lang)}
      </span>
      <span className="row-base">
        {displayItemType(itemRows, item.baseType, lang)} · {t('item.ilvl', lang)} {item.ilvl}
      </span>
      <span className="row-meta">
        {meta ?? (
          <>
            <span
              className={`status-label ${item.listing.sellerStatus === 'online' ? 'online' : item.listing.sellerStatus === 'afk' ? 'away' : ''}`}
            >
              {t(item.listing.sellerStatus === 'online' ? 'item.online' : item.listing.sellerStatus === 'afk' ? 'item.afk' : 'item.offline', lang)}
            </span>
            <span>{item.listing.indexedAt ? timeAgo(item.listing.indexedAt, lang) : ''}</span>
          </>
        )}
      </span>
    </button>
  )
}
