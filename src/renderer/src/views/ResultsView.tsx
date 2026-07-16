import { currencyDisplay, itemRows } from '../modifier'
import { displayItemName, displayItemType } from '../modifier/items'
import { ItemCard, timeAgo } from '../components/ItemCard'
import { iconSrc } from '../lib/icon'
import type { DisplayLang } from '../modifier/match'
import type { SearchResult, TradeError, TradeItem } from '@shared/trade'
import { t } from '../i18n'

/** 搜索结果：官方式 tooltip 网格——摘要条 + 完整 ItemCard 逐条排列，宽屏并排多列 */
export function ResultsView({
  lang,
  result,
  error,
  favoredIds,
  loadingMore,
  onLoadMore,
  onToggleFavorite,
  onBuy
}: {
  lang: DisplayLang
  result: SearchResult | null
  error: TradeError | null
  favoredIds: Set<string>
  loadingMore: boolean
  onLoadMore(): void
  onToggleFavorite(item: TradeItem): void
  onBuy(item: TradeItem): void
}): JSX.Element {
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

  return (
    <div className="results-tooltip">
      <div className="rate-note">
        <span>
          {t('results.summary', lang, { total: result.total, fetched: result.items.length })}
          {result.fromCache ? t('results.cached', lang) : ''}
        </span>
      </div>
      <div className="result-grid">
        {result.items.map((item) => (
          <ItemCard
            key={item.id}
            lang={lang}
            item={item}
            favored={favoredIds.has(item.id)}
            onToggleFavorite={() => onToggleFavorite(item)}
            onBuy={() => onBuy(item)}
          />
        ))}
      </div>
      {/* 显式点击加载（不做无限滚动）：每次多消耗官方 fetch 配额，由用户主动决定 */}
      <div className="results-more">
        {result.items.length < result.resultIds.length ? (
          <button className="btn" disabled={loadingMore} onClick={onLoadMore}>
            {loadingMore ? t('results.loadingMore', lang) : t('results.loadMore', lang)}
          </button>
        ) : (
          result.total > result.resultIds.length && (
            <span className="results-cap-note">{t('results.fetchCap', lang, { cap: result.resultIds.length })}</span>
          )
        )}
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
