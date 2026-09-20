import { currencyDisplay, itemRows } from '../modifier'
import { displayItemName, displayItemType } from '../modifier/items'
import { timeAgo } from './ItemCard'
import { iconSrc } from '../lib/icon'
import type { DisplayLang } from '../modifier/match'
import type { TradeItem } from '@shared/trade'
import { t } from '../i18n'

/** 结果行：Overlay 查价浮层的价格梯队逐行渲染，样式见 results.css */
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
  /** 覆盖右下角 meta */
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
