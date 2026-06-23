import { useState } from 'react'
import { currencyDisplay, lexicon, itemRows, propLabel } from '../lexicon'
import { displayItemName, displayItemType } from '../lexicon/items'
import { buildModDisplays, type ModLineDisplay } from '../lexicon/mods'
import { iconSrc } from '../lib/icon'
import type { DisplayLang } from '../lexicon/match'
import type { TradeItem } from '@shared/trade'

/** T 阶徽标（P=前缀 / S=后缀），无 tier 数据不渲染 */
function TierTag({ tier }: { tier: string | null }): JSX.Element | null {
  if (!tier) return null
  const n = tier.replace(/^[PS]/, '')
  return (
    <span className="mod-tier" title={tier.startsWith('P') ? `前缀 T${n}` : tier.startsWith('S') ? `后缀 T${n}` : tier}>
      T{n}
    </span>
  )
}

export function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  const m = Math.floor(ms / 60000)
  if (m < 1) return '刚刚'
  if (m < 60) return `${m} 分钟前`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} 小时前`
  return `${Math.floor(h / 24)} 天前`
}

/**
 * 游戏 tooltip 风格详情卡（design-spec §5.3 结构契约，渲染顺序禁调整）：
 * 头部 → 属性 → 需求 → implicit → explicit/rune → 交易区
 */
export function ItemCard({
  lang,
  item,
  favored,
  onToggleFavorite,
  onBuy
}: {
  lang: DisplayLang
  item: TradeItem
  favored: boolean
  onToggleFavorite(): void
  onBuy?: () => void
}): JSX.Element {
  const [copied, setCopied] = useState(false)
  const cur = item.listing.price ? currencyDisplay(item.listing.price.currency, lang) : null
  const raw = (item.raw ?? {}) as Record<string, unknown>
  const implicits: ModLineDisplay[] = buildModDisplays(item.implicitMods, 'implicit', raw, lexicon.stats, lang)
  const explicits: ModLineDisplay[] = buildModDisplays(item.explicitMods, 'explicit', raw, lexicon.stats, lang)
  const runes: ModLineDisplay[] = buildModDisplays(item.runeMods, 'rune', raw, lexicon.stats, lang)
  const dispName = item.name ? displayItemName(itemRows, item.name, lang) : ''
  const dispBase = displayItemType(itemRows, item.baseType, lang)
  const statusText =
    item.listing.sellerStatus === 'online' ? '在线' : item.listing.sellerStatus === 'afk' ? '暂离' : '离线'

  const copyWhisper = async (): Promise<void> => {
    if (!item.listing.whisper) return
    await navigator.clipboard.writeText(item.listing.whisper)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  return (
    <div className="item-card">
      <div className={`item-card-head ${item.rarity}`}>
        <div className="name">{dispName || dispBase}</div>
        {item.name && item.name !== item.baseType && <div className="base">{dispBase}</div>}
      </div>

      {item.properties.length > 0 && (
        <div className="item-block" style={{ paddingTop: 11 }}>
          {item.properties.map((p, i) => (
            <div key={i} className="item-prop">
              {p.values.length === 0 ? (
                propLabel(p.name, lang) // 类别行（如 Bow），无值不带冒号
              ) : (
                <>
                  {p.name ? `${propLabel(p.name, lang)}：` : ''}
                  <b className={p.augmented ? 'aug' : ''}>{p.values.join('，')}</b>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {item.requirements.length > 0 && (
        <>
          <div className="item-sep">
            <i />
          </div>
          <div className="item-block">
            <div className="item-req">
              需求：
              {item.requirements.map((q, i) => (
                <span key={i}>
                  {i > 0 && '，'}
                  {propLabel(q.name, lang)} <b>{q.value}</b>
                </span>
              ))}
            </div>
            <div className="item-req">
              物品等级：<b>{item.ilvl}</b>
            </div>
          </div>
        </>
      )}

      {item.implicitMods.length > 0 && (
        <>
          <div className="item-sep">
            <i />
          </div>
          <div className="item-block">
            {implicits.map((mod, i) => (
              <div key={i} className="mod-line implicit">
                {mod.text}
                <TierTag tier={mod.tier} />
              </div>
            ))}
          </div>
        </>
      )}

      {(item.explicitMods.length > 0 || item.runeMods.length > 0) && (
        <>
          <div className="item-sep">
            <i />
          </div>
          <div className="item-block">
            {runes.map((mod, i) => (
              <div key={`r${i}`} className="mod-line rune">
                {mod.text}
                <TierTag tier={mod.tier} />
              </div>
            ))}
            {explicits.map((mod, i) => (
              <div key={i} className="mod-line explicit">
                {mod.text}
                <TierTag tier={mod.tier} />
              </div>
            ))}
          </div>
        </>
      )}

      <div className="item-card-foot">
        <div className="trade-row">
          <span className="trade-price">
            {cur?.image && <img className="currency-icon" src={iconSrc(cur.image)} alt={cur.text} />}
            {item.listing.price ? `${item.listing.price.amount} ${cur!.text}` : '未标价'}
          </span>
          <span className="listed-at">{item.listing.indexedAt ? `${timeAgo(item.listing.indexedAt)}上架` : ''}</span>
        </div>
        <div className="trade-row">
          <span className="trade-seller">
            <span
              className={`status-label ${item.listing.sellerStatus === 'online' ? 'online' : item.listing.sellerStatus === 'afk' ? 'away' : ''}`}
            >
              {statusText}
            </span>
            <b>{item.listing.seller}</b>
          </span>
        </div>
        <div className="trade-actions">
          <button className={`fav-btn${favored ? ' on' : ''}`} aria-label="收藏" title={favored ? '取消收藏' : '收藏'} onClick={onToggleFavorite}>
            <svg viewBox="0 0 24 24" fill={favored ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6">
              <path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2-5.6-3.1-5.6 3.1 1.2-6.2L3 9.5l6.3-.8z" />
            </svg>
          </button>
          <button className="btn" disabled={!item.listing.whisper} onClick={copyWhisper}>
            {copied ? '已复制' : '复制私聊'}
          </button>
          <button className="btn primary" disabled={!onBuy} title={onBuy ? undefined : '购买交接将在 G8 提供'} onClick={onBuy}>
            进入游戏购买
          </button>
        </div>
      </div>
    </div>
  )
}
