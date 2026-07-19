import { useState } from 'react'
import { currencyDisplay, itemRows, propLabel } from '../modifier'
import { displayItemName, displayItemType } from '../modifier/items'
import { buildModDisplays, type ModLineDisplay } from '../modifier/mods'
import { useEffectiveStats } from '../modifier/effective'
import { iconSrc } from '../lib/icon'
import { t } from '../i18n'
import { useAppStore } from '../store'
import type { DisplayLang } from '../modifier/match'
import type { TradeItem } from '@shared/trade'
import { PoeTooltipSurface, PoeSeparator, type PoeVariant } from './poe-tooltip/PoeTooltipSurface'

/** 交易稀有度 → tooltip variant（其余值兜底 normal）。 */
const RARITY_VARIANT: Record<TradeItem['rarity'], PoeVariant> = {
  normal: 'normal',
  magic: 'magic',
  rare: 'rare',
  unique: 'unique'
}

/**
 * 官方属性值「显示类型」→ 颜色类（色值落 poe-tooltip.css 的 --poe-* token）：
 * 0 默认白 / 1 被强化蓝 / 4 火 / 5 冰 / 6 电 / 7 混沌；未知类型兜底白（v-def）。
 */
const VALUE_TYPE_CLASS: Record<number, string> = {
  0: 'v-def',
  1: 'v-aug',
  4: 'v-fire',
  5: 'v-cold',
  6: 'v-lightning',
  7: 'v-chaos'
}

/** 单个属性值（含颜色类）：文本 + 显示类型对应的色类。 */
interface ValuePart {
  text: string
  cls: string
}

/**
 * 归一化属性行的 values，兼容两种持久化形态：
 * - 新结构：values 为元组数组 [文本, 类型]（类型逐值决定颜色）；
 * - 旧收藏：values 为 string[] 且行级带 augmented 布尔（整行统一按 augmented 蓝/白）。
 * 防御式处理避免旧快照渲染崩溃。
 */
function normValues(p: { values?: unknown[]; augmented?: boolean }): ValuePart[] {
  const aug = p.augmented === true
  return (p.values ?? []).map((v) => {
    if (Array.isArray(v)) {
      const type = Number(v[1]) || 0
      return { text: String(v[0] ?? ''), cls: VALUE_TYPE_CLASS[type] ?? 'v-def' }
    }
    // 旧收藏：裸字符串值，颜色沿用行级 augmented 布尔
    return { text: String(v ?? ''), cls: aug ? 'v-aug' : 'v-def' }
  })
}

/** 附魔技能行（官方 item.grantedSkills 防御式解析结果）。 */
interface GrantedSkill {
  /** 行前缀名（官方本地化文本，如 "Grants Skill"），缺失为空 */
  name: string
  /** 技能名（values 内文本拼接，如 "Spear Throw"） */
  text: string
  /** 官方 CDN 技能图标 URL（web.poecdn.com），缺失为 null */
  icon: string | null
}

/**
 * 从官方原始 item 解析 grantedSkills（附魔授予技能）。
 * 官方结构形如 [{ name, values: [[text, type], ...], displayMode, icon? }]——字段可能缺失，
 * 全程防御式取值：非数组/非对象跳过，name 与 text 皆空则丢弃，缺 icon 不渲染图标。
 */
function parseGrantedSkills(raw: Record<string, unknown>): GrantedSkill[] {
  const arr = raw['grantedSkills']
  if (!Array.isArray(arr)) return []
  const out: GrantedSkill[] = []
  for (const g of arr) {
    if (!g || typeof g !== 'object') continue
    const o = g as Record<string, unknown>
    const name = typeof o['name'] === 'string' ? o['name'] : ''
    const values = Array.isArray(o['values']) ? o['values'] : []
    const text = values
      .map((v) => (Array.isArray(v) ? String(v[0] ?? '') : typeof v === 'string' ? v : ''))
      .filter((s) => s.trim().length > 0)
      .join('，')
    const icon = typeof o['icon'] === 'string' ? o['icon'] : null
    if (!name && !text) continue
    out.push({ name, text, icon })
  }
  return out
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

/**
 * 校准快捷入口：仅当该词条行因缺翻译回退英文（fallback）且有官方 stat id 时渲染。
 * 默认低调（低透明度小图标），hover 该词条行时显现；点击跳市场汉化并定位该词条。
 * 视觉样式见 results.css .mod-calib（金色系，不破坏 poe-tooltip 观感）。
 */
function CalibrateBtn({ mod, lang, onCalibrate }: { mod: ModLineDisplay; lang: DisplayLang; onCalibrate(statId: string): void }): JSX.Element | null {
  if (!mod.fallback || !mod.statId) return null
  const statId = mod.statId
  return (
    <button className="mod-calib" title={t('item.calibrate', lang)} aria-label={t('item.calibrate', lang)} onClick={() => onCalibrate(statId)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 5h7M7.5 3v2c0 4-1.8 7.5-4.5 9.5M5.5 9c1.4 2.6 3.8 4.6 6.5 5.5M13 19l4-9 4 9m-7-2.5h6" />
      </svg>
    </button>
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
 * 游戏 tooltip 风格详情卡（结构契约见 doc/standards/ui-design.md，渲染顺序禁调整）：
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
  // 校准叠加后的词库（与搜索建议共用同一引用，令 mods 索引缓存命中）
  const stats = useEffectiveStats()
  const openModifierCalib = useAppStore((s) => s.openModifierCalib)
  const colon = lang === 'en' ? ': ' : '：'
  const cur = item.listing.price ? currencyDisplay(item.listing.price.currency, lang) : null
  const raw = (item.raw ?? {}) as Record<string, unknown>
  const implicits: ModLineDisplay[] = buildModDisplays(item.implicitMods, 'implicit', raw, stats, lang)
  const explicits: ModLineDisplay[] = buildModDisplays(item.explicitMods, 'explicit', raw, stats, lang)
  const runes: ModLineDisplay[] = buildModDisplays(item.runeMods, 'rune', raw, stats, lang)
  // 旧收藏快照可能无 enchantMods 字段，兜底空数组
  const enchants: ModLineDisplay[] = buildModDisplays(item.enchantMods ?? [], 'enchant', raw, stats, lang)
  // 附魔授予技能行（官方 grantedSkills，缺失则不渲染；文案为官方原文，词库翻译后续另议）
  const grantedSkills = parseGrantedSkills(raw)
  // 需求行分隔符：英文用 ", "，中文用全角逗号，贴合官方观感
  const listSep = lang === 'en' ? ', ' : '，'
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
        {item.properties.map((p, i) => {
          const parts = normValues(p)
          return (
            <div key={`p${i}`} className="poe-tt-line poe-tt-eq-prop">
              {parts.length === 0 ? (
                propLabel(p.name, lang) // 类别行（如 Bow），无值不带冒号、灰色居中
              ) : (
                <>
                  {p.name ? `${propLabel(p.name, lang)}：` : ''}
                  {/* 逐值着色：物理蓝、火/冰/电/混沌各自色、攻速白（官方每值带显示类型） */}
                  {parts.map((part, j) => (
                    <span key={j}>
                      {j > 0 ? '，' : ''}
                      <span className={part.cls}>{part.text}</span>
                    </span>
                  ))}
                </>
              )}
            </div>
          )
        })}

        {item.requirements.length > 0 && (
          <>
            <PoeSeparator variant={variant} />
            {/* 官方顺序：等级在前「Level 79」，属性为「值 属性名」；数值白、文字灰、无粗体 */}
            <div className="poe-tt-line poe-tt-eq-prop">
              {t('item.requirements', lang)}{colon}
              {item.requirements.map((q, i) => {
                const isLevel = q.name === 'Level'
                return (
                  <span key={i}>
                    {i > 0 ? listSep : ''}
                    {isLevel ? (
                      <>
                        {propLabel(q.name, lang)} <span className="v-def">{q.value}</span>
                      </>
                    ) : (
                      <>
                        <span className="v-def">{q.value}</span> {propLabel(q.name, lang)}
                      </>
                    )}
                  </span>
                )
              })}
            </div>
          </>
        )}

        {(grantedSkills.length > 0 || enchants.length > 0) && (
          <>
            <PoeSeparator variant={variant} />
            {/* 附魔区：授予技能整行蓝 #8888ff（含官方 CDN 技能图标），enchant 词缀 crafted 蓝 #b4b4ff */}
            {grantedSkills.map((g, i) => (
              <div key={`gs${i}`} className="poe-tt-line poe-tt-grants">
                {g.icon && <img className="poe-tt-skill-icon" src={iconSrc(g.icon)} alt="" />}
                {g.name ? `${g.name}: ` : ''}
                {g.text}
              </div>
            ))}
            {enchants.map((mod, i) => (
              <div key={`en${i}`} className="poe-tt-line poe-tt-enchant">
                {mod.text}
                <TierTag tier={mod.tier} lang={lang} />
                <CalibrateBtn mod={mod} lang={lang} onCalibrate={openModifierCalib} />
              </div>
            ))}
          </>
        )}

        {item.implicitMods.length > 0 && (
          <>
            <PoeSeparator variant={variant} />
            {implicits.map((mod, i) => (
              <div key={`i${i}`} className="poe-tt-line poe-tt-implicit">
                {mod.text}
                <TierTag tier={mod.tier} lang={lang} />
                <CalibrateBtn mod={mod} lang={lang} onCalibrate={openModifierCalib} />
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
                <CalibrateBtn mod={mod} lang={lang} onCalibrate={openModifierCalib} />
              </div>
            ))}
            {explicits.map((mod, i) => (
              <div key={`e${i}`} className="poe-tt-line poe-tt-explicit">
                {mod.text}
                <TierTag tier={mod.tier} lang={lang} />
                <CalibrateBtn mod={mod} lang={lang} onCalibrate={openModifierCalib} />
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
        {/* 物品等级：游戏内 tooltip 无此行，移至交易区展示（样式随交易区） */}
        {item.ilvl > 0 && (
          <div className="trade-row trade-ilvl">
            <span>
              {t('item.ilvl', lang)}{colon}{item.ilvl}
            </span>
          </div>
        )}
        <div className="trade-row">
          <span className="trade-seller">
            <span
              className={`status-label ${item.listing.sellerStatus === 'online' ? 'online' : item.listing.sellerStatus === 'afk' ? 'away' : ''}`}
            >
              {statusText}
            </span>
            <span className="trade-seller-name">{item.listing.seller}</span>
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
