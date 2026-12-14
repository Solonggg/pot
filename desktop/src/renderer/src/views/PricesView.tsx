import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Pager } from '../components/Pager'
import { iconSrc } from '../lib/icon'
import {
  getPricesCurrencyDetails,
  getPricesUniqueDetails,
  peekPricesCurrencyDetails,
  peekPricesUniqueDetails
} from '../lib/gamedataCache'
import { useAppStore } from '../store'
import { useT } from '../i18n'
import { itemRows } from '../modifier'
import { displayPriceName, displayPriceBase, priceSearchMatches } from '../lib/price-name'
import { PoeTooltipFrame } from '../components/poe-tooltip/PoeTooltipFrame'
import { PoeSeparator } from '../components/poe-tooltip/PoeTooltipSurface'
import { LineSegs } from '../components/poe-tooltip/LineSegs'
import type {
  CurrencyDetail,
  CurrencyDetails,
  CurrencyTooltip,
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
 * 全局联盟 → poe2scout 联盟解析（§28）：Value 精确匹配；未命中回退 IsCurrent 联盟并标记 fellBack。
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

/** 详情查找键归一化：去未切割宝石 poe2scout 名的 " (Level N)" 后缀，对齐 currency_detail popup 基名键。 */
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

/** 实时物价：poe2scout 通货 / 暗金行情，当前价 + 7 天趋势；联盟随全局设置，三语物品名 */
export function PricesView(): JSX.Element {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const globalLeague = useAppStore((s) => s.league)
  const [meta, setMeta] = useState<Meta | null>(null)
  // 通货 / 暗金悬浮详情表走渲染层记忆化缓存，切页返回免重复跨进程克隆数 MB
  const [currencyDetails, setCurrencyDetails] = useState<CurrencyDetails>(() => peekPricesCurrencyDetails() ?? {})
  const [uniqueDetails, setUniqueDetails] = useState<UniqueDetails>(() => peekPricesUniqueDetails() ?? {})
  const [kind, setKind] = useState<PriceKind>('currency')
  const [category, setCategory] = useState('')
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

  const categories = kind === 'currency' ? meta?.currency ?? [] : meta?.unique ?? []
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
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 切换通货/暗金时，分类重置为「全部」；顺手清掉旧类目行，避免新页签下短暂显示旧数据
  useEffect(() => {
    if (!meta) return
    setCategory('')
    setEntries([])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind])

  // 请求序号：只采纳最新一次请求的响应，过期响应（含错误）直接丢弃。
  // 若无此保护，切换大类瞬间会先以「新 kind + 旧 category」发一次非法请求（缓存必 miss、
  // 走网络慢返回），其晚到的空数据/错误会覆盖正确响应——即「来回切换列表加载不出」的根因。
  const reqSeq = useRef(0)

  useEffect(() => {
    if (!league || !meta) return
    // category 为空 = 「全部」：并发取本大类全部分类后合并；否则单分类。
    // 大类刚切换、category 还是旧类目时跳过；等分类重置 effect 落地后再发正确请求
    if (category && !categories.some((c) => c.apiId === category)) return
    const targets = category ? [category] : categories.map((c) => c.apiId)
    if (targets.length === 0) return
    const seq = ++reqSeq.current
    setLoading(true)
    setError('')
    // allSettled 合并：个别分类失败不拖垮整页，仅全军覆没时报错。
    Promise.allSettled(targets.map((c) => window.pot.prices.list(league, kind, c)))
      .then((results) => {
        if (seq !== reqSeq.current) return
        const oks = results.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof window.pot.prices.list>>> => r.status === 'fulfilled')
        if (oks.length === 0) {
          const firstErr = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
          setError(parseErr(firstErr?.reason, t('prices.loadFail')))
          setEntries([])
        } else {
          // 合并后统一按现价降序（各分类缓存本就降序，合并需重排）。
          const merged = oks.flatMap((r) => r.value.entries).sort((a, b) => b.currentPrice - a.currentPrice)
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
  }, [league, kind, category, nonce, meta])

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

  /** 预翻译显示名/基底（与搜索解耦，打字时不重跑全量名称映射） */
  const translated = useMemo(
    () =>
      entries.map((e) => ({
        entry: e,
        name: displayPriceName(itemRows, e.name, lang, currencyDetails),
        base: e.baseType ? displayPriceBase(itemRows, e.baseType, lang) : undefined
      })),
    [entries, lang, currencyDetails]
  )

  /** 归一化搜索匹配（延后消费 deferredSearch 保持输入顺滑） */
  const shown = useMemo(() => {
    const q = deferredSearch.trim()
    if (!q) return translated
    return translated.filter((x) => priceSearchMatches(x.name, x.entry.name, x.entry.baseType, q))
  }, [translated, deferredSearch])

  // 过滤后分页：切换大类/分类/搜索/重取数据时 page 归 0 并隐藏旧悬浮卡
  useEffect(() => {
    setPage(0)
    setHover(null)
  }, [kind, category, deferredSearch, entries])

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
    const variant = kind === 'currency' ? 'currency' : 'unique'
    hoverTimer.current = setTimeout(() => setHover({ entry, name, base, variant, anchor: rect }), HOVER_DELAY)
  }

  // 离开行/滚动：取消待显示定时器并隐藏（滚动使锚点矩形失效）。
  const onRowLeave = (): void => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    setHover(null)
  }

  const syncLabel = syncedAt ? relativeTime(syncedAt, t) : ''

  return (
    <div className="prices-layout">
      <PageTabs
        ariaLabel={t('prices.kindAria')}
        value={kind}
        onChange={setKind}
        tabs={[
          { key: 'currency', label: t('prices.kindCurrency'), icon: 'item-icons/currencyaddmodtorare.webp' },
          { key: 'unique', label: t('prices.kindUnique'), icon: 'unique-icons/mageblood.webp' }
        ]}
      >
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
      </PageTabs>

      {/* 横排分类条（二级，chip 小标签）：首个「全部」合并展示本大类所有分类，选具体分类即过滤（允许换行） */}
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
            {categoryLabel(kind, c.apiId, lang, c.label)}
          </button>
        ))}
      </div>

      {fellBack && league && (
        <div className="prices-notice">{t('prices.leagueFellBack', { global: globalLeague, league })}</div>
      )}

      {error ? (
        <div className="empty-note">{error}</div>
      ) : loading && shown.length === 0 ? (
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
                <th className="num">{t('prices.th.vol24h')}</th>
              </tr>
            </thead>
            <tbody>
              {paged.map(({ entry: e, name, base }) => {
                const tr = trendPct(e.history)
                return (
                  <tr
                    key={`${kind}-${e.id}`}
                    onMouseEnter={(ev) => onRowEnter(e, name, base, ev.currentTarget)}
                    onMouseLeave={onRowLeave}
                  >
                    <td className="price-name">
                      <img src={iconSrc(e.iconUrl)} alt="" loading="lazy" />
                      <span>
                        {name}
                        {base && <i className="price-base">{base}</i>}
                      </span>
                      {/* 「全部」合并视图下标注条目所属分类，便于扫读与区分同名项 */}
                      {!category && <i className="price-cat">{categoryLabel(kind, e.category, lang)}</i>}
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
          {shown.length > 0 ? t('prices.footCount', { n: shown.length }) : ''}
        </span>
        {shown.length > 0 && <Pager page={safePage} pageCount={pageCount} onPage={setPage} />}
        <span className="prices-source">
          {t('prices.source')}
          {syncLabel ? t('prices.sync.lastAt', { time: syncLabel }) : ''}
        </span>
      </div>

      {hover &&
        (() => {
          // 命中详情表 → 按 lines 渲染（去大图标，仿游戏内）；未命中 → 现价大图兜底。
          // 通货用通货详情表 + 通货分隔线；暗金用暗金详情表 + 暗金分隔线。
          // 通货键做后缀归一（未切割宝石 poe2scout 名带 " (Level N)"，详情键为基名）。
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
              headIcon={isGem ? iconSrc(hover.entry.iconUrl) : undefined}
              anchor={hover.anchor}
              recalcKey={`${hover.variant}-${hover.entry.id}-${tt ? 1 : 0}`}
            >
              {tt ? (
                <>
                  {tt.lines.map((line, i) => renderDetailLine(line, i, sepVariant))}
                  {priceRow}
                </>
              ) : (
                <>
                  {/* 无详情：物品大图 + 现价行（数据未命中时的兜底视图）。 */}
                  <img className="poe-tt-cur-icon" src={iconSrc(hover.entry.iconUrl)} alt="" />
                  {priceRow}
                </>
              )}
            </PoeTooltipFrame>
          )
        })()}
    </div>
  )
}
