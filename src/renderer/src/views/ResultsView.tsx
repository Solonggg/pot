import { useState } from 'react'
import { currencyDisplay, itemRows } from '../lexicon'
import { displayItemName, displayItemType } from '../lexicon/items'
import { ItemCard, timeAgo } from '../components/ItemCard'
import { iconSrc } from '../lib/icon'
import type { DisplayLang } from '../lexicon/match'
import type { SearchResult, TradeError, TradeItem } from '@shared/trade'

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
          {error.waitMs ? `（约 ${Math.ceil(error.waitMs / 1000)} 秒后可重试）` : ''}
        </div>
      </div>
    )
  }
  if (!result) {
    return <div className="empty-note">尚未执行搜索，请先在市场搜索构建条件。</div>
  }
  if (result.items.length === 0) {
    return <div className="empty-note">没有符合条件的在售物品，试着放宽筛选条件。</div>
  }

  const active = result.items[Math.min(activeIdx, result.items.length - 1)]

  return (
    <div className="result-layout">
      <div className="result-list-panel">
        <div className="rate-note">
          <span>
            共 <strong>{result.total}</strong> 条，已取回 {result.items.length} 条
            {result.fromCache ? '（缓存）' : ''}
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
        {item.listing.price ? `${item.listing.price.amount} ${cur!.text}` : '未标价'}
      </span>
      <span className="row-base">
        {displayItemType(itemRows, item.baseType, lang)} · 物品等级 {item.ilvl}
      </span>
      <span className="row-meta">
        {meta ?? (
          <>
            <span
              className={`status-label ${item.listing.sellerStatus === 'online' ? 'online' : item.listing.sellerStatus === 'afk' ? 'away' : ''}`}
            >
              {item.listing.sellerStatus === 'online' ? '在线' : item.listing.sellerStatus === 'afk' ? '暂离' : '离线'}
            </span>
            <span>{item.listing.indexedAt ? timeAgo(item.listing.indexedAt) : ''}</span>
          </>
        )}
      </span>
    </button>
  )
}
