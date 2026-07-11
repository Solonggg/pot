import { useState } from 'react'
import { currencyDisplay, lexicon, itemRows, propLabel } from '../lexicon'
import { displayItemName, displayItemType } from '../lexicon/items'
import { buildModDisplays, type ModLineDisplay } from '../lexicon/mods'
import { iconSrc } from '../lib/icon'
import { t } from '../i18n'
import type { DisplayLang } from '../lexicon/match'
import type { TradeItem } from '@shared/trade'
import { PoeTooltipSurface, PoeSeparator, type PoeVariant } from './poe-tooltip/PoeTooltipSurface'

/** 交易稀有度 → tooltip variant（其余值兜底 normal）。 */
const RARITY_VARIANT: Record<TradeItem['rarity'], PoeVariant> = {
  normal: 'normal',
  magic: 'magic',
  rare: 'rare',
  unique: 'unique'
}

/** T 阶徽标（P=前缀 / S=后缀），无 tier 数据不渲染 */
function TierTag({ tier, lang }: { tier: string | null; lang: DisplayLang }): JSX.Element | null {
  if (!tier) return null
  const n = tier.replace(/^[PS]/, '')
  const title = tier.startsWith('P') ? t('mod.prefixTier', lang, { n }) : tier.startsWith('S') ? t('mod.suffixTier', lang, { n }) : tier
  return (
    <span className="mod-tier" title={title}>
      T{n}
    </span>
  )
}

export function timeAgo(iso: string, lang: DisplayLang = 'cn'): string {
  const ms = Date.now() - new Date(iso).getTime()
  const m = Math.floor(ms / 60000)
  if (m < 1) return t('time.justNow', lang)
  if (m < 60) return t('time.minutesAgo', lang, { n: m })
  const h = Math.floor(m / 60)
  if (h < 24) return t('time.hoursAgo', lang, { n: h })
  return t('time.daysAgo', lang, { n: Math.floor(h / 24) })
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
  const colon = lang === 'en' ? ': ' : '：'
  const cur = item.listing.price ? currencyDisplay(item.listing.price.currency, lang) : null
  const raw = (item.raw ?? {}) as Record<string, unknown>
  const implicits: ModLineDisplay[] = buildModDisplays(item.implicitMods, 'implicit', raw, lexicon.stats, lang)
  const explicits: ModLineDisplay[] = buildModDisplays(item.explicitMods, 'explicit', raw, lexicon.stats, lang)
  const runes: ModLineDisplay[] = buildModDisplays(item.runeMods, 'rune', raw, lexicon.stats, lang)
  const dispName = item.name ? displayItemName(itemRows, item.name, lang) : ''
  const dispBase = displayItemType(itemRows, item.baseType, lang)
  const variant = RARITY_VARIANT[item.rarity] ?? 'normal'
  // 名行：有 name 且 ≠ baseType → [name, base] 双行（rare/unique 触发双行头框），否则单行。
  const nameLines = item.name && item.name !== item.baseType ? [dispName, dispBase] : [dispName || dispBase]
  // 已腐化：官方原始 item 的 corrupted 布尔（raw 存的是官方 item 对象）。
  const corrupted = raw['corrupted'] === true
  // 传奇 flavour 文本：官方 item.flavourText 为字符串数组，仅 unique 渲染（其余稀有度无此段）。
  const flavour: string[] =
    variant === 'unique' && Array.isArray(raw['flavourText'])
      ? (raw['flavourText'] as unknown[]).map((x) => String(x)).filter((s) => s.trim().length > 0)
      : []
  const statusText = t(
    item.listing.sellerStatus === 'online' ? 'item.online' : item.listing.sellerStatus === 'afk' ? 'item.afk' : 'item.offline',
    lang
  )

  const copyWhisper = async (): Promise<void> => {
    if (!item.listing.whisper) return
    await navigator.clipboard.writeText(item.listing.whisper)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  return (
    <div className="item-card">
      {/* 物品区（头部至词缀区）：官方 tooltip 视觉壳，内容行全部居中，各块用 variant 官方分隔线。 */}
      <PoeTooltipSurface variant={variant} nameLines={nameLines}>
        {item.properties.map((p, i) => (
          <div key={`p${i}`} className="poe-tt-line poe-tt-eq-prop">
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

        {item.requirements.length > 0 && (
          <>
            <PoeSeparator variant={variant} />
            <div className="poe-tt-line poe-tt-eq-prop">
              {t('item.requirements', lang)}{colon}
              {item.requirements.map((q, i) => (
                <span key={i}>
                  {i > 0 && '，'}
                  {propLabel(q.name, lang)} <b>{q.value}</b>
                </span>
              ))}
            </div>
            <div className="poe-tt-line poe-tt-eq-prop">
              {t('item.ilvl', lang)}{colon}<b>{item.ilvl}</b>
            </div>
          </>
        )}

        {item.implicitMods.length > 0 && (
          <>
            <PoeSeparator variant={variant} />
            {implicits.map((mod, i) => (
              <div key={`i${i}`} className="poe-tt-line poe-tt-implicit">
                {mod.text}
                <TierTag tier={mod.tier} lang={lang} />
              </div>
            ))}
          </>
        )}

        {(item.explicitMods.length > 0 || item.runeMods.length > 0) && (
          <>
            <PoeSeparator variant={variant} />
            {runes.map((mod, i) => (
              <div key={`r${i}`} className="poe-tt-line poe-tt-rune">
                {mod.text}
                <TierTag tier={mod.tier} lang={lang} />
              </div>
            ))}
            {explicits.map((mod, i) => (
              <div key={`e${i}`} className="poe-tt-line poe-tt-explicit">
                {mod.text}
                <TierTag tier={mod.tier} lang={lang} />
              </div>
            ))}
          </>
        )}

        {corrupted && (
          <>
            <PoeSeparator variant={variant} />
            <div className="poe-tt-line poe-tt-corrupted">{t('item.corrupted', lang)}</div>
          </>
        )}

        {flavour.length > 0 && (
          <>
            <PoeSeparator variant={variant} />
            {flavour.map((ln, i) => (
              <div key={`f${i}`} className="poe-tt-line poe-tt-flavour">
                {ln}
              </div>
            ))}
          </>
        )}
      </PoeTooltipSurface>

      <div className="item-card-foot">
        <div className="trade-row">
          <span className="trade-price">
            {cur?.image && <img className="currency-icon" src={iconSrc(cur.image)} alt={cur.text} />}
            {item.listing.price ? `${item.listing.price.amount} ${cur!.text}` : t('item.unpriced', lang)}
          </span>
          <span className="listed-at">{item.listing.indexedAt ? t('item.listedAt', lang, { time: timeAgo(item.listing.indexedAt, lang) }) : ''}</span>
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
          <button className={`fav-btn${favored ? ' on' : ''}`} aria-label={t('item.fav', lang)} title={favored ? t('item.unfav', lang) : t('item.fav', lang)} onClick={onToggleFavorite}>
            <svg viewBox="0 0 24 24" fill={favored ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6">
              <path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2-5.6-3.1-5.6 3.1 1.2-6.2L3 9.5l6.3-.8z" />
            </svg>
          </button>
          <button className="btn" disabled={!item.listing.whisper} onClick={copyWhisper}>
            {copied ? t('item.copied', lang) : t('item.copyWhisper', lang)}
          </button>
          <button className="btn primary" disabled={!onBuy} title={onBuy ? undefined : t('item.buyLocked', lang)} onClick={onBuy}>
            {t('item.buy', lang)}
          </button>
        </div>
      </div>
    </div>
  )
}
