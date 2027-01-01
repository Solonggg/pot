import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Pager } from '../components/Pager'
import { fxAssetSrc, iconSrc } from '../lib/icon'
import {
  getItemDetails,
  getPricesCurrencyDetails,
  getPricesUniqueDetails,
  peekItemDetails,
  peekPricesCurrencyDetails,
  peekPricesUniqueDetails
} from '../lib/gamedataCache'
import { useAppStore } from '../store'
import { useT } from '../i18n'
import { itemRows } from '../modifier'
import {
  displayPriceName,
  displayPriceBase,
  priceSearchMatches,
  uniqueVariantKind,
  uniqueVariantLabel
} from '../lib/price-name'
import { PoeTooltipFrame } from '../components/poe-tooltip/PoeTooltipFrame'
import { PoeSeparator } from '../components/poe-tooltip/PoeTooltipSurface'
import { LineSegs } from '../components/poe-tooltip/LineSegs'
import type {
  CurrencyDetail,
  CurrencyDetails,
  CurrencyTooltip,
  ItemDetail,
  ItemDetails,
  UniqueDetail,
  UniqueDetails,
  UniqueTooltip,
  Line
} from '@shared/gamefiles'
import { PageTabs } from '../components/PageTabs'
import type { PoeVariant } from '../components/poe-tooltip/PoeTooltipSurface'
import type { DisplayLang } from '@shared/modifier'
import {
  categoryLabel,
  formatPrice,
  trendPct,
  type PriceCategory,
  type PriceEntry,
  type PriceLeague,
  type PriceKind
} from '@shared/prices'
import {
  computeArbitrage,
  computeMovers,
  type ArbitrageCategory
} from '@shared/prices-arbitrage'
import { PriceCheckTab } from './prices/PriceCheckTab'

type PricesTab = PriceKind | 'radar' | 'checker'
type RadarMode = 'all' | ArbitrageCategory | 'gainers' | 'losers'

/** 带符号差额格式化（正数冠 '+'，负数冠 '-'，数值按 ex/div 自动换算）。 */
function formatSignedPrice(profitEx: number, divinePrice: number): string {
  const abs = Math.abs(profitEx)
  if (abs < 0.005) return '0.00 ex'
  const sign = profitEx > 0 ? '+' : '-'
  return `${sign}${formatPrice(abs, divinePrice)}`
}

/** 悬浮显示延时（ms），避免快速划过时闪现（同 FxView 宝石悬浮）。 */
const HOVER_DELAY = 150

/** 每页行数：合并「全部」时数百行不宜一次全渲染，分页切片。 */
const PAGE = 50

/** 悬浮态：当前行的价格条目 + 三语显示名/基底 + variant + 触发行矩形。 */
type PriceHover = {
  entry: PriceEntry
  name: string
  base?: string
  variant: 'currency' | 'unique'
  anchor: DOMRect
}

interface Meta {
  leagues: PriceLeague[]
  currency: PriceCategory[]
  unique: PriceCategory[]
}

/** main 以 PRICES_ERR:{json} 抛出结构化错误 */
function parseErr(err: unknown, fallback: string): string {
  const msg = (err as Error)?.message ?? ''
  const idx = msg.indexOf('PRICES_ERR:')
  if (idx >= 0) {
    try {
      return (JSON.parse(msg.slice(idx + 'PRICES_ERR:'.length)) as { message?: string }).message ?? msg
    } catch {
      /* 落到原始 msg */
    }
  }
  return msg || fallback
}

/**
 * 全局联盟 → poe.ninja 联盟解析（§28）：Value 精确匹配；未命中回退 IsCurrent 联盟并标记 fellBack。
 * meta 未就绪返回空值。
 */
function resolveLeague(meta: Meta | null, globalLeague: string): { value: string; fellBack: boolean } {
  if (!meta || meta.leagues.length === 0) return { value: '', fellBack: false }
  const exact = meta.leagues.find((l) => l.value === globalLeague)
  if (exact) return { value: exact.value, fellBack: false }
  const current = meta.leagues.find((l) => l.isCurrent) ?? meta.leagues[0]
  return { value: current.value, fellBack: true }
}

/** ISO 时刻 → 相对时间文案（刚刚 / N 分钟前 / N 小时前 / N 天前），t 取三语文案 */
function relativeTime(iso: string, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const ms = Date.now() - Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const min = Math.floor(ms / 60000)
  if (min < 1) return t('prices.sync.justNow')
  if (min < 60) return t('prices.sync.minutesAgo', { n: min })
  const hr = Math.floor(min / 60)
  if (hr < 24) return t('prices.sync.hoursAgo', { n: hr })
  return t('prices.sync.daysAgo', { n: Math.floor(hr / 24) })
}

/** 按显示语言取通货正文，缺省回退英文（en 必备）。 */
function pickCurrency(detail: CurrencyDetail, lang: DisplayLang): CurrencyTooltip {
  if (lang === 'cn') return detail.cn ?? detail.en
  if (lang === 'tw') return detail.tw ?? detail.en
  return detail.en
}

/** 按显示语言取暗金正文，缺省回退英文（en 必备）。 */
function pickUnique(detail: UniqueDetail, lang: DisplayLang): UniqueTooltip {
  if (lang === 'cn') return detail.cn ?? detail.en
  if (lang === 'tw') return detail.tw ?? detail.en
  return detail.en
}

/** 详情查找键归一化：去未切割宝石行情名的 " (Level N)" 后缀，对齐 currency_detail popup 基名键。 */
function detailKey(name: string): string {
  return name.replace(/ \(Level \d+\)$/, '')
}

/**
 * 详情 tooltip 单行渲染（通货 / 暗金共用）：sep 用对应 variant 的分隔线图，
 * 其余按 k 套类名（复用 poe-tooltip.css）。
 */
function renderDetailLine(line: Line, i: number, sepVariant: PoeVariant): JSX.Element {
  if (line.k === 'sep') return <PoeSeparator variant={sepVariant} key={i} />
  return (
    <div className={`poe-tt-line poe-tt-${line.k}`} key={i}>
      <LineSegs line={line} />
    </div>
  )
}

/** 实时物价：poe.ninja 通货 / 暗金行情，当前价 + 7 天趋势；联盟随全局设置，三语物品名 */
export function PricesView(): JSX.Element {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const globalLeague = useAppStore((s) => s.league)
  const [meta, setMeta] = useState<Meta | null>(null)
  // 通货 / 暗金 / 底材悬浮详情表走渲染层记忆化缓存，切页返回免重复跨进程克隆数 MB
  const [currencyDetails, setCurrencyDetails] = useState<CurrencyDetails>(() => peekPricesCurrencyDetails() ?? {})
  const [uniqueDetails, setUniqueDetails] = useState<UniqueDetails>(() => peekPricesUniqueDetails() ?? {})
  const [itemDetails, setItemDetails] = useState<ItemDetails>(() => peekItemDetails() ?? {})
  const [tab, setTab] = useState<PricesTab>(() => {
    const p = new URLSearchParams(window.location.search).get('ptab')
    return p === 'radar' || p === 'unique' || p === 'currency' || p === 'checker' ? p : 'currency'
  })
  const [radarMode, setRadarMode] = useState<RadarMode>('all')
  const [onlyProfit, setOnlyProfit] = useState(false)
  const [category, setCategory] = useState(() => new URLSearchParams(window.location.search).get('pcat') ?? '')
  const [entries, setEntries] = useState<PriceEntry[]>([])
  const [syncedAt, setSyncedAt] = useState('')
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [page, setPage] = useState(0)
  const [nonce, setNonce] = useState(0)
  // 行悬浮官方 tooltip 态 + 延时句柄（卸载/滚动/离开时清理）。
  const [hover, setHover] = useState<PriceHover | null>(null)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchKind: PriceKind = tab === 'unique' ? 'unique' : 'currency'
  const categories = fetchKind === 'currency' ? meta?.currency ?? [] : meta?.unique ?? []
  const { value: league, fellBack } = resolveLeague(meta, globalLeague)
  const divinePrice = meta?.leagues.find((l) => l.value === league)?.divinePrice ?? 0

  useEffect(() => {
    let alive = true
    window.pot.prices
      .meta()
      .then((m) => {
        if (alive) setMeta(m)
      })
      .catch((e) => {
        if (alive) {
          setError(parseErr(e, t('prices.loadFail')))
          setLoading(false)
        }
      })
    getPricesCurrencyDetails()
      .then((d) => {
        if (alive) setCurrencyDetails(d)
      })
      .catch(() => {})
    getPricesUniqueDetails()
      .then((d) => {
        if (alive) setUniqueDetails(d)
      })
      .catch(() => {})
    if (typeof window.pot?.gamefiles?.itemDetails === 'function') {
      getItemDetails()
        .then((d) => {
          if (alive) setItemDetails(d)
        })
        .catch(() => {})
    }
    const offSynced = window.pot.prices.onSynced?.(() => {
      window.pot.prices
        .meta()
        .then((m) => {
          if (alive) setMeta(m)
        })
        .catch(() => {})
      if (alive) setNonce((n) => n + 1)
    })
    return () => {
      alive = false
      offSynced?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 切换通货/暗金/套利雷达时，分类重置为「全部」；切离/进入暗金时清掉旧类目行，避免短暂显示旧数据
  useEffect(() => {
    if (!meta) return
    setCategory('')
    if (tab === 'unique') setEntries([])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  // 请求序号：只采纳最新一次请求的响应，过期响应（含错误）直接丢弃。
  // 若无此保护，切换大类瞬间会先以「新 kind + 旧 category」发一次非法请求（缓存必 miss、
  // 走网络慢返回），其晚到的空数据/错误会覆盖正确响应——即「来回切换列表加载不出」的根因。
  const reqSeq = useRef(0)

  useEffect(() => {
    if (!league || !meta || tab === 'checker') return
    // radar 模式始终拉全量通货分类（已在 prices-cache.json 中，零额外网络请求）。
    const effectiveCat = tab === 'radar' ? '' : category
    // 大类刚切换、category 还是旧类目时跳过；等分类重置 effect 落地后再发正确请求
    if (effectiveCat && !categories.some((c) => c.apiId === effectiveCat)) return
    const targets = effectiveCat ? [effectiveCat] : categories.map((c) => c.apiId)
    if (targets.length === 0) return
    const seq = ++reqSeq.current
    setLoading(true)
    setError('')
    // allSettled 合并：个别分类失败不拖垮整页，仅全军覆没时报错。
    Promise.allSettled(targets.map((c) => window.pot.prices.list(league, fetchKind, c)))
      .then((results) => {
        if (seq !== reqSeq.current) return
        const oks = results.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof window.pot.prices.list>>> => r.status === 'fulfilled')
        if (oks.length === 0) {
          const firstErr = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
          setError(parseErr(firstErr?.reason, t('prices.loadFail')))
          setEntries([])
        } else {
          // 合并后按名称去重（通货冷缓存多源并发兜底防重）并统一按现价降序。
          const rawMerged = oks.flatMap((r) => r.value.entries)
          const merged =
            fetchKind === 'currency' && !effectiveCat
              ? (() => {
                  const seen = new Set<string>()
                  const uniq: PriceEntry[] = []
                  for (const e of rawMerged) {
                    const k = e.name.trim().toLowerCase()
                    if (seen.has(k)) continue
                    seen.add(k)
                    uniq.push(e)
                  }
                  return uniq.sort((a, b) => b.currentPrice - a.currentPrice)
                })()
              : rawMerged.sort((a, b) => b.currentPrice - a.currentPrice)
          setEntries(merged)
          // 该标签只反映全量同步时刻：仅取 syncedAt，不回退 fetchedAt，
          // 否则按需网络拉取的时刻会顶替全量同步时刻，导致底部时间频繁刷新。
          setSyncedAt(oks[0].value.syncedAt ?? '')
        }
      })
      .finally(() => {
        if (seq === reqSeq.current) setLoading(false)
      })
    return () => {
      reqSeq.current++
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [league, fetchKind, tab, category, nonce, meta])

  // 手动全量同步（走 main 单飞）：完成后刷新 meta（含 divinePrice）与当前分类
  const syncNow = (): void => {
    if (!league || syncing) return
    setSyncing(true)
    setError('')
    window.pot.prices
      .sync(league)
      .then(async () => {
        try {
          const freshMeta = await window.pot.prices.meta()
          setMeta(freshMeta)
        } catch {
          /* meta 刷新失败不阻断列表重拉 */
        }
        setNonce((n) => n + 1)
      })
      .catch((e) => setError(parseErr(e, t('prices.loadFail'))))
      .finally(() => setSyncing(false))
  }

  /** 基础底材英文名 → 详情与三语兜底名（补足 trade_item 少数 1.0 符文底材与变体悬浮属性） */
  const { baseDetailByEn, baseFallbackNames } = useMemo(() => {
    const details = new Map<string, ItemDetail>()
    const names = new Map<string, { cn?: string; tw?: string }>()
    for (const d of Object.values(itemDetails)) {
      const en = d?.en?.name
      if (!en || details.has(en)) continue
      details.set(en, d)
      if (d.cn?.name || d.tw?.name) {
        names.set(en, { cn: d.cn?.name, tw: d.tw?.name })
      }
    }
    return { baseDetailByEn: details, baseFallbackNames: names }
  }, [itemDetails])

  /** 预翻译显示名/基底与符文变体标记（与搜索解耦，打字时不重跑全量名称映射） */
  const translated = useMemo(
    () =>
      entries.map((e) => {
        const variant = fetchKind === 'unique' ? uniqueVariantKind(e.baseType) : null
        return {
          entry: e,
          name: displayPriceName(itemRows, e.name, lang, currencyDetails),
          base: e.baseType ? displayPriceBase(itemRows, e.baseType, lang, baseFallbackNames) : undefined,
          variant
        }
      }),
    [entries, fetchKind, lang, currencyDetails, baseFallbackNames]
  )

  /** 归一化搜索匹配（延后消费 deferredSearch 保持输入顺滑） */
  const shown = useMemo(() => {
    const q = deferredSearch.trim()
    if (!q) return translated
    return translated.filter((x) =>
      priceSearchMatches(
        x.name,
        x.entry.name,
        x.entry.baseType,
        q,
        x.base,
        x.variant ? uniqueVariantLabel(x.variant, lang) : undefined
      )
    )
  }, [translated, deferredSearch, lang])

  /** 套利机会（仅在 radar 页签下计算，零额外请求） */
  const arbitrageRows = useMemo(() => {
    if (tab !== 'radar') return []
    const all = computeArbitrage(entries)
    const q = deferredSearch.trim()
    return all
      .filter((op) => {
        if (radarMode !== 'all' && radarMode !== 'gainers' && radarMode !== 'losers' && op.recipe.category !== radarMode) {
          return false
        }
        if (onlyProfit && op.profitEx <= 0) return false
        return true
      })
      .map((op) => ({
        op,
        inName: displayPriceName(itemRows, op.input.name, lang, currencyDetails),
        outName: displayPriceName(itemRows, op.output.name, lang, currencyDetails)
      }))
      .filter((row) => {
        if (!q) return true
        return (
          priceSearchMatches(row.inName, row.op.input.name, undefined, q) ||
          priceSearchMatches(row.outName, row.op.output.name, undefined, q)
        )
      })
  }, [tab, entries, radarMode, onlyProfit, deferredSearch, lang, currencyDetails])

  /** 7 日异动榜（仅在 radar 的涨/跌幅子页签计算） */
  const moverRows = useMemo(() => {
    if (tab !== 'radar' || (radarMode !== 'gainers' && radarMode !== 'losers')) return []
    const { gainers, losers } = computeMovers(entries)
    const list = radarMode === 'gainers' ? gainers : losers
    const q = deferredSearch.trim()
    return list
      .map((m) => ({
        mover: m,
        name: displayPriceName(itemRows, m.entry.name, lang, currencyDetails)
      }))
      .filter((row) => (!q ? true : priceSearchMatches(row.name, row.mover.entry.name, undefined, q)))
  }, [tab, entries, radarMode, deferredSearch, lang, currencyDetails])

  const isMoversMode = tab === 'radar' && (radarMode === 'gainers' || radarMode === 'losers')

  // 过滤后分页：切换大类/分类/搜索/重取数据时 page 归 0 并隐藏旧悬浮卡
  useEffect(() => {
    setPage(0)
    setHover(null)
  }, [tab, radarMode, onlyProfit, category, deferredSearch, entries])

  const pageCount = Math.max(1, Math.ceil(shown.length / PAGE))
  const safePage = Math.min(page, pageCount - 1)
  const paged = shown.slice(safePage * PAGE, safePage * PAGE + PAGE)

  // 卸载时清掉悬浮定时器，防止回调操作已卸载组件。
  useEffect(() => {
    return () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current)
    }
  }, [])

  // 进入行：延时 HOVER_DELAY 后显示官方 tooltip；variant 随当前大类（通货/暗金）。
  // 锚点取名称文本（收缩到内容宽），不能用整行：行宽横贯全表，右侧定位放不下、
  // 翻左又为负，最终被夹到视口右缘，卡片会出现在离物品很远的位置。
  const onRowEnter = (entry: PriceEntry, name: string, base: string | undefined, el: HTMLElement): void => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    const rect = (el.querySelector('.price-name span') ?? el).getBoundingClientRect()
    const variant = fetchKind === 'currency' ? 'currency' : 'unique'
    hoverTimer.current = setTimeout(() => setHover({ entry, name, base, variant, anchor: rect }), HOVER_DELAY)
  }

  // 离开行/滚动：取消待显示定时器并隐藏（滚动使锚点矩形失效）。
  const onRowLeave = (): void => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    setHover(null)
  }

  /** 条目图标：优先随包本地图标（0ms / 离线可用），缺失时回退远程 CDN 缓存协议 */
  const resolveEntryIcon = (entry: PriceEntry, isUnique: boolean): string | undefined => {
    const local = isUnique
      ? uniqueDetails[entry.name]?.icon
      : currencyDetails[detailKey(entry.name)]?.icon
    return local ? fxAssetSrc(local) : iconSrc(entry.iconUrl)
  }

  const syncLabel = syncedAt ? relativeTime(syncedAt, t) : ''

  return (
    <div className="prices-layout">
      <PageTabs
        ariaLabel={t('prices.kindAria')}
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'currency', label: t('prices.kindCurrency'), icon: 'item-icons/currencyaddmodtorare.webp' },
          { key: 'unique', label: t('prices.kindUnique'), icon: 'unique-icons/mageblood.webp' },
          { key: 'radar', label: t('prices.kindRadar'), icon: 'item-icons/currencymodvalues.webp' },
          { key: 'checker', label: t('prices.kindChecker'), icon: 'item-icons/currencyidentification.webp' }
        ]}
      >
        {tab !== 'checker' && (
          <>
            <input
              className="input"
              type="search"
              aria-label={t('prices.searchPlaceholder')}
              style={{ width: 240 }}
              placeholder={t('prices.searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button className="btn ghost" disabled={syncing} onClick={syncNow}>
              {syncing ? t('prices.sync.syncing') : t('prices.sync.now')}
            </button>
          </>
        )}
      </PageTabs>

      {tab === 'checker' ? (
        <PriceCheckTab league={league || globalLeague} divinePriceEx={divinePrice} />
      ) : (
        <>
      {tab === 'radar' ? (
        <div className="prices-cats" role="toolbar" aria-label={t('prices.radar.modeAria')}>
          {(
            [
              ['all', t('prices.radar.all')],
              ['combine', t('prices.radar.combine')],
              ['rune', t('prices.radar.rune')],
              ['emotion', t('prices.radar.emotion')],
              ['gainers', t('prices.radar.gainers')],
              ['losers', t('prices.radar.losers')]
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              className="chip"
              aria-pressed={radarMode === k}
              onClick={() => setRadarMode(k)}
            >
              {label}
            </button>
          ))}
          {!isMoversMode && (
            <>
              <span className="prices-cats-sep" aria-hidden="true" />
              <button
                className="chip"
                aria-pressed={onlyProfit}
                onClick={() => setOnlyProfit((v) => !v)}
              >
                {t('prices.radar.onlyProfit')}
              </button>
            </>
          )}
        </div>
      ) : (
        /* 横排分类条（二级，chip 小标签）：首个「全部」合并展示本大类所有分类，选具体分类即过滤（允许换行） */
        <div className="prices-cats" role="toolbar" aria-label={t('prices.categoryAria')}>
          <button
            className="chip"
            aria-pressed={category === ''}
            onClick={() => setCategory('')}
          >
            {t('prices.allCategories')}
          </button>
          {categories.map((c) => (
            <button
              key={c.apiId}
              className="chip"
              aria-pressed={category === c.apiId}
              onClick={() => setCategory(c.apiId)}
            >
              {categoryLabel(fetchKind, c.apiId, lang, c.label)}
            </button>
          ))}
        </div>
      )}

      {fellBack && league && (
        <div className="prices-notice">{t('prices.leagueFellBack', { global: globalLeague, league })}</div>
      )}

      {error ? (
        <div className="empty-note">{error}</div>
      ) : loading && entries.length === 0 ? (
        /* 骨架屏：按最终表格行形占位，避免加载完成后布局跳动；静态灰块（项目纪律不用循环动画） */
        <div className="prices-table-wrap prices-skeleton" aria-label={t('prices.loadingList')}>
          {Array.from({ length: 10 }, (_, i) => (
            <div className="prices-skel-row" key={i}>
              <span className="skel skel-icon" />
              <span className="skel skel-name" />
              <span className="skel skel-num" />
              <span className="skel skel-num" />
              <span className="skel skel-num short" />
            </div>
          ))}
        </div>
      ) : tab === 'radar' ? (
        isMoversMode ? (
          moverRows.length === 0 ? (
            <div className="empty-note">{t('prices.radar.empty')}</div>
          ) : (
            <div className="prices-table-wrap" onScroll={onRowLeave}>
              <table className="prices-table">
                <thead>
                  <tr>
                    <th>{t('prices.th.name')}</th>
                    <th className="num">{t('prices.th.current')}</th>
                    <th className="num">{t('prices.th.trend7d')}</th>
                    <th className="num">{t('prices.th.vol24h')}</th>
                  </tr>
                </thead>
                <tbody>
                  {moverRows.map(({ mover, name }) => (
                    <tr
                      key={`mover-${mover.entry.id}`}
                      onMouseEnter={(ev) => onRowEnter(mover.entry, name, undefined, ev.currentTarget)}
                      onMouseLeave={onRowLeave}
                    >
                      <td className="price-name">
                        <img src={resolveEntryIcon(mover.entry, false)} alt="" loading="lazy" />
                        <span>{name}</span>
                        <i className="price-cat">{categoryLabel('currency', mover.entry.category, lang)}</i>
                      </td>
                      <td className="num price-cur">{formatPrice(mover.entry.currentPrice, divinePrice)}</td>
                      <td className="num">
                        <span className={`trend ${mover.changePct > 0 ? 'up' : 'down'}`}>
                          {mover.changePct > 0 ? '+' : ''}
                          {mover.changePct.toFixed(1)}%
                        </span>
                      </td>
                      <td className="num price-qty">{mover.entry.quantity ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : arbitrageRows.length === 0 ? (
          <div className="empty-note">{t('prices.radar.empty')}</div>
        ) : (
          <div className="prices-table-wrap" onScroll={onRowLeave}>
            <table className="prices-table">
              <thead>
                <tr>
                  <th>{t('prices.radar.thRecipe')}</th>
                  <th className="num">{t('prices.radar.thCost')}</th>
                  <th className="num">{t('prices.radar.thOutput')}</th>
                  <th className="num">{t('prices.radar.thProfit')}</th>
                  <th className="num">{t('prices.radar.thRoi')}</th>
                  <th className="num">{t('prices.radar.thLiquidity')}</th>
                </tr>
              </thead>
              <tbody>
                {arbitrageRows.map(({ op, inName, outName }) => {
                  const profitCls =
                    op.profitEx > 0.005 ? 'arb-profit-pos' : op.profitEx < -0.005 ? 'arb-profit-neg' : 'arb-profit-flat'
                  const roiCls = op.roiPct > 0.5 ? 'up' : op.roiPct < -0.5 ? 'down' : 'flat'
                  return (
                    <tr key={op.recipe.id}>
                      <td>
                        <div className="arb-pair">
                          <span
                            className="arb-side"
                            onMouseEnter={(ev) => onRowEnter(op.input, inName, undefined, ev.currentTarget)}
                            onMouseLeave={onRowLeave}
                          >
                            <span className="arb-mult">{op.recipe.inputCount}×</span>
                            <img src={resolveEntryIcon(op.input, false)} alt="" loading="lazy" />
                            <span>{inName}</span>
                          </span>
                          <span className="arb-arrow">→</span>
                          <span
                            className="arb-side"
                            onMouseEnter={(ev) => onRowEnter(op.output, outName, undefined, ev.currentTarget)}
                            onMouseLeave={onRowLeave}
                          >
                            <img src={resolveEntryIcon(op.output, false)} alt="" loading="lazy" />
                            <span>{outName}</span>
                          </span>
                          <i className="price-cat">{t(`prices.radar.cat.${op.recipe.category}`)}</i>
                        </div>
                      </td>
                      <td className="num price-qty">{formatPrice(op.inputCost, divinePrice)}</td>
                      <td className="num price-cur">{formatPrice(op.outputValue, divinePrice)}</td>
                      <td className={`num ${profitCls}`}>{formatSignedPrice(op.profitEx, divinePrice)}</td>
                      <td className="num">
                        <span className={`trend ${roiCls}`}>
                          {op.roiPct > 0 ? '+' : ''}
                          {op.roiPct.toFixed(1)}%
                        </span>
                      </td>
                      <td className="num price-qty">{op.minVolume ?? '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )
      ) : shown.length === 0 ? (
        <div className="empty-note">{t('prices.empty')}</div>
      ) : (
        <div className="prices-table-wrap" onScroll={onRowLeave}>
          <table className="prices-table">
            <thead>
              <tr>
                <th>{t('prices.th.name')}</th>
                <th className="num">{t('prices.th.current')}</th>
                <th className="num">{t('prices.th.trend7d')}</th>
                <th className="num">{t(fetchKind === 'unique' ? 'prices.th.listings' : 'prices.th.vol24h')}</th>
              </tr>
            </thead>
            <tbody>
              {paged.map(({ entry: e, name, base, variant }) => {
                const tr = trendPct(e.history)
                return (
                  <tr
                    key={`${fetchKind}-${e.id}`}
                    onMouseEnter={(ev) => onRowEnter(e, name, base, ev.currentTarget)}
                    onMouseLeave={onRowLeave}
                  >
                    <td className="price-name">
                      <img src={resolveEntryIcon(e, fetchKind === 'unique')} alt="" loading="lazy" />
                      <span>
                        <b className="price-title-row">
                          {name}
                          {variant && <i className="price-variant">{uniqueVariantLabel(variant, lang)}</i>}
                        </b>
                        {base && <i className="price-base">{base}</i>}
                      </span>
                      {/* 「全部」合并视图下标注条目所属分类，便于扫读与区分同名项 */}
                      {!category && <i className="price-cat">{categoryLabel(fetchKind, e.category, lang)}</i>}
                    </td>
                    <td className="num price-cur">{formatPrice(e.currentPrice, divinePrice)}</td>
                    <td className="num">
                      {tr == null ? (
                        <span className="trend flat">—</span>
                      ) : (
                        <span className={`trend ${tr > 0.5 ? 'up' : tr < -0.5 ? 'down' : 'flat'}`}>
                          {tr > 0 ? '+' : ''}
                          {tr.toFixed(1)}%
                        </span>
                      )}
                    </td>
                    <td className="num price-qty">{e.quantity ?? '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="prices-foot">
        <span className="prices-foot-count">
          {tab === 'radar'
            ? isMoversMode
              ? moverRows.length > 0
                ? t('prices.radar.moversFoot', { n: moverRows.length })
                : ''
              : arbitrageRows.length > 0
                ? t('prices.radar.footCount', { n: arbitrageRows.length })
                : ''
            : shown.length > 0
              ? t('prices.footCount', { n: shown.length })
              : ''}
        </span>
        {tab !== 'radar' && shown.length > 0 && <Pager page={safePage} pageCount={pageCount} onPage={setPage} />}
        <span className="prices-source">
          {t('prices.source')}
          {syncLabel ? t('prices.sync.lastAt', { time: syncLabel }) : ''}
        </span>
      </div>
        </>
      )}

      {hover &&
        (() => {
          // 命中详情表 → 按 lines 渲染（去大图标，仿游戏内）；未命中 → 现价大图兜底。
          // 通货用通货详情表 + 通货分隔线；暗金用暗金详情表 + 暗金分隔线。
          // 通货键做后缀归一（未切割宝石行情名带 " (Level N)"，详情键为基名）。
          const curDetail =
            hover.variant === 'currency' ? currencyDetails[detailKey(hover.entry.name)] : undefined
          const tt: CurrencyTooltip | UniqueTooltip | undefined =
            hover.variant === 'currency'
              ? curDetail
                ? pickCurrency(curDetail, lang)
                : undefined
              : uniqueDetails[hover.entry.name]
                ? pickUnique(uniqueDetails[hover.entry.name], lang)
                : undefined
          // 血脉辅助宝石：走宝石头框（图标 + 名称 + 类别副标签）。
          const isGem = curDetail?.variant === 'gem'
          const gemHeadTag = isGem ? (tt as CurrencyTooltip | undefined)?.headTag : undefined
          const sepVariant: PoeVariant = isGem ? 'gem' : hover.variant
          const variantKind = hover.variant === 'unique' ? uniqueVariantKind(hover.entry.baseType) : null
          const variantBaseDetail = variantKind && hover.entry.baseType ? baseDetailByEn.get(hover.entry.baseType) : undefined
          const variantBaseTooltip = variantBaseDetail
            ? lang === 'cn'
              ? (variantBaseDetail.cn ?? variantBaseDetail.en)
              : lang === 'tw'
                ? (variantBaseDetail.tw ?? variantBaseDetail.en)
                : variantBaseDetail.en
            : undefined
          const variantBaseLines = (variantBaseTooltip?.lines ?? []).filter((l) => l.k === 'prop' || l.k === 'implicit')
          // 现价行：命中详情时作 app 增强小字（正文之后），否则沿用 property 风格。
          const priceRow = (
            <div className={`poe-tt-line ${tt ? 'poe-tt-cur-price' : 'poe-tt-eq-prop'}`}>
              {t('prices.th.current')}
              {lang === 'en' ? ': ' : '：'}
              <b>{formatPrice(hover.entry.currentPrice, divinePrice)}</b>
            </div>
          )
          return (
            <PoeTooltipFrame
              variant={isGem ? 'gem' : hover.variant}
              // 宝石/通货单行头框；暗金有基底则 [名, 基底] 双行，否则单行。
              nameLines={
                hover.variant === 'unique' && hover.base ? [hover.name, hover.base] : [hover.name]
              }
              headTag={gemHeadTag}
              headIcon={isGem ? resolveEntryIcon(hover.entry, false) : undefined}
              anchor={hover.anchor}
              recalcKey={`${hover.variant}-${hover.entry.id}-${tt ? 1 : 0}-${variantBaseLines.length}`}
            >
              {tt ? (
                <>
                  {variantBaseLines.length > 0 && (
                    <>
                      {variantBaseLines.map((line, i) => renderDetailLine(line, i, sepVariant))}
                      <PoeSeparator variant={sepVariant} />
                    </>
                  )}
                  {tt.lines.map((line, i) => renderDetailLine(line, i, sepVariant))}
                  {priceRow}
                </>
              ) : (
                <>
                  {/* 无详情：物品大图 + 现价行（数据未命中时的兜底视图）。 */}
                  <img className="poe-tt-cur-icon" src={resolveEntryIcon(hover.entry, hover.variant === 'unique')} alt="" />
                  {priceRow}
                </>
              )}
            </PoeTooltipFrame>
          )
        })()}
    </div>
  )
}
