import { useEffect, useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { iconSrc } from '../lib/icon'
import { useT } from '../i18n'
import {
  formatPrice,
  trendPct,
  type PriceCategory,
  type PriceEntry,
  type PriceLeague,
  type PriceKind
} from '@shared/prices'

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

/** 实时物价：poe2scout 通货 / 暗金行情，当前价 + 7 天趋势 */
export function PricesView(): JSX.Element {
  const t = useT()
  const [meta, setMeta] = useState<Meta | null>(null)
  const [league, setLeague] = useState('')
  const [kind, setKind] = useState<PriceKind>('currency')
  const [category, setCategory] = useState('')
  const [entries, setEntries] = useState<PriceEntry[]>([])
  const [fetchedAt, setFetchedAt] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [nonce, setNonce] = useState(0)

  const categories = kind === 'currency' ? meta?.currency ?? [] : meta?.unique ?? []
  const divinePrice = meta?.leagues.find((l) => l.value === league)?.divinePrice ?? 0

  useEffect(() => {
    window.pot.prices
      .meta()
      .then((m: Meta) => {
        setMeta(m)
        const cur = m.leagues.find((l) => l.isCurrent) ?? m.leagues[0]
        setLeague(cur?.value ?? '')
        setCategory(m.currency[0]?.apiId ?? '')
      })
      .catch((e) => setError(parseErr(e, t('prices.loadFail'))))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 切换通货/暗金时，分类重置为该类第一个
  useEffect(() => {
    if (!meta) return
    setCategory((categories[0]?.apiId ?? ''))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind])

  useEffect(() => {
    if (!league || !category) return
    setLoading(true)
    setError('')
    window.pot.prices
      .list(league, kind, category)
      .then((snap) => {
        setEntries(snap.entries)
        setFetchedAt(snap.fetchedAt)
      })
      .catch((e) => {
        setError(parseErr(e, t('prices.loadFail')))
        setEntries([])
      })
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [league, kind, category, nonce])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return entries
    return entries.filter((e) => e.name.toLowerCase().includes(q) || e.baseType?.toLowerCase().includes(q))
  }, [entries, search])

  const fetchedLabel = fetchedAt ? new Date(fetchedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : ''

  return (
    <div className="prices-layout">
      <div className="prices-toolbar">
        <div className="kind-switch" role="tablist" aria-label={t('prices.kindAria')}>
          <button role="tab" aria-selected={kind === 'currency'} className={kind === 'currency' ? 'active' : ''} onClick={() => setKind('currency')}>
            {t('prices.kindCurrency')}
          </button>
          <button role="tab" aria-selected={kind === 'unique'} className={kind === 'unique' ? 'active' : ''} onClick={() => setKind('unique')}>
            {t('prices.kindUnique')}
          </button>
        </div>
        <Select
          className="prices-select"
          ariaLabel={t('prices.categoryAria')}
          value={category}
          onChange={setCategory}
          options={categories.map((c) => ({ value: c.apiId, label: c.label }))}
        />
        <Select
          className="prices-select"
          ariaLabel={t('prices.leagueAria')}
          value={league}
          onChange={setLeague}
          options={(meta?.leagues ?? []).map((l) => ({ value: l.value, label: l.isCurrent ? t('prices.leagueCurrent', { league: l.value }) : l.value }))}
        />
        <input
          className="prices-search"
          placeholder={t('prices.searchPlaceholder')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="prices-toolbar-grow" />
        <button className="btn ghost" disabled={loading} onClick={() => setNonce((n) => n + 1)}>
          {loading ? t('prices.loading') : t('prices.refresh')}
        </button>
      </div>

      {error ? (
        <div className="empty-note">{error}</div>
      ) : loading && shown.length === 0 ? (
        <div className="empty-note">{t('prices.loadingList')}</div>
      ) : shown.length === 0 ? (
        <div className="empty-note">{t('prices.empty')}</div>
      ) : (
        <div className="prices-table-wrap">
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
              {shown.map((e) => {
                const tr = trendPct(e.history)
                return (
                  <tr key={`${kind}-${e.id}`}>
                    <td className="price-name">
                      <img src={iconSrc(e.iconUrl)} alt="" loading="lazy" />
                      <span>
                        {e.name}
                        {e.baseType && <i className="price-base">{e.baseType}</i>}
                      </span>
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
        {shown.length > 0 && <span>{t('prices.footCount', { n: shown.length })}</span>}
        <span className="prices-source">
          {t('prices.source')}{fetchedLabel ? t('prices.updatedAt', { time: fetchedLabel }) : ''}
        </span>
      </div>
    </div>
  )
}
