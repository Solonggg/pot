import { useEffect, useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { iconSrc } from '../lib/icon'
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
function parseErr(err: unknown): string {
  const msg = (err as Error)?.message ?? ''
  const idx = msg.indexOf('PRICES_ERR:')
  if (idx >= 0) {
    try {
      return (JSON.parse(msg.slice(idx + 'PRICES_ERR:'.length)) as { message?: string }).message ?? msg
    } catch {
      /* 落到原始 msg */
    }
  }
  return msg || '加载失败'
}

/** 实时物价：poe2scout 通货 / 暗金行情，当前价 + 7 天趋势 */
export function PricesView(): JSX.Element {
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
    window.pocket.prices
      .meta()
      .then((m: Meta) => {
        setMeta(m)
        const cur = m.leagues.find((l) => l.isCurrent) ?? m.leagues[0]
        setLeague(cur?.value ?? '')
        setCategory(m.currency[0]?.apiId ?? '')
      })
      .catch((e) => setError(parseErr(e)))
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
    window.pocket.prices
      .list(league, kind, category)
      .then((snap) => {
        setEntries(snap.entries)
        setFetchedAt(snap.fetchedAt)
      })
      .catch((e) => {
        setError(parseErr(e))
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
        <div className="kind-switch" role="tablist" aria-label="行情类型">
          <button role="tab" aria-selected={kind === 'currency'} className={kind === 'currency' ? 'active' : ''} onClick={() => setKind('currency')}>
            通货
          </button>
          <button role="tab" aria-selected={kind === 'unique'} className={kind === 'unique' ? 'active' : ''} onClick={() => setKind('unique')}>
            暗金物品
          </button>
        </div>
        <Select
          className="prices-select"
          ariaLabel="分类"
          value={category}
          onChange={setCategory}
          options={categories.map((c) => ({ value: c.apiId, label: c.label }))}
        />
        <Select
          className="prices-select"
          ariaLabel="联盟"
          value={league}
          onChange={setLeague}
          options={(meta?.leagues ?? []).map((l) => ({ value: l.value, label: l.isCurrent ? `${l.value}（当前）` : l.value }))}
        />
        <input
          className="prices-search"
          placeholder="搜索名称…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="prices-toolbar-grow" />
        <button className="btn ghost" disabled={loading} onClick={() => setNonce((n) => n + 1)}>
          {loading ? '加载中…' : '刷新'}
        </button>
      </div>

      {error ? (
        <div className="empty-note">{error}</div>
      ) : loading && shown.length === 0 ? (
        <div className="empty-note">加载行情中…</div>
      ) : shown.length === 0 ? (
        <div className="empty-note">该分类暂无行情数据。</div>
      ) : (
        <div className="prices-table-wrap">
          <table className="prices-table">
            <thead>
              <tr>
                <th>名称</th>
                <th className="num">当前价</th>
                <th className="num">7 天</th>
                <th className="num">24h 成交</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => {
                const t = trendPct(e.history)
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
                      {t == null ? (
                        <span className="trend flat">—</span>
                      ) : (
                        <span className={`trend ${t > 0.5 ? 'up' : t < -0.5 ? 'down' : 'flat'}`}>
                          {t > 0 ? '+' : ''}
                          {t.toFixed(1)}%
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
        {shown.length > 0 && <span>{shown.length} 项 · 价格以崇高石（ex）计，大额折算神圣石（div）</span>}
        <span className="prices-source">
          数据来源 poe2scout{fetchedLabel ? ` · 更新于 ${fetchedLabel}` : ''}
        </span>
      </div>
    </div>
  )
}
