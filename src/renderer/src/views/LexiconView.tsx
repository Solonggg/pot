import { useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { lexicon, TAG_LABELS } from '../lexicon'
import { normalizeForMatch, type StatRow } from '../lexicon/match'
import { buildOverrideMap, classifyRow, type RowState } from '../lexicon/overrides'
import { overrideKey, type LexiconOverride } from '@shared/lexicon'
import { CalibrationRow } from './lexicon/CalibrationRow'
import { useT } from '../i18n'

const PAGE = 50

type Tab = 'missing' | 'covered' | 'calibrated' | 'conflict'

/** 词库工作台：真实覆盖率统计 + 本地校准（design-spec 词库视图） */
export function LexiconView({
  overrides,
  onSave,
  onRemove
}: {
  overrides: LexiconOverride[]
  onSave(entry: LexiconOverride): void
  onRemove(statId: string, textEn: string): void
}): JSX.Element {
  const t = useT()
  const [tab, setTab] = useState<Tab>('missing')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)
  const [typeFilter, setTypeFilter] = useState('')
  const [tagFilter, setTagFilter] = useState('')

  const map = useMemo(() => buildOverrideMap(overrides), [overrides])

  /** 真实统计（来自词库数据，禁硬编码） */
  const stat = useMemo(() => {
    let twCovered = 0
    for (const r of lexicon.stats) if (r[3] !== null) twCovered++
    const total = lexicon.stats.length
    const states = lexicon.stats.map((r) => classifyRow(r, map))
    return {
      total,
      twCovered,
      pct: ((twCovered / total) * 100).toFixed(1),
      missing: states.filter((s) => s === 'missing').length,
      covered: states.filter((s) => s === 'covered').length,
      calibrated: states.filter((s) => s === 'calibrated').length,
      conflict: states.filter((s) => s === 'conflict').length
    }
  }, [map])

  /** 当前 tab + 过滤的全量行（分页前） */
  const allRows = useMemo(() => {
    const q = filter ? normalizeForMatch(filter) : ''
    const out: { row: StatRow; state: RowState }[] = []
    for (const row of lexicon.stats) {
      const state = classifyRow(row, map)
      if (state !== tab) continue
      if (typeFilter && row[1] !== typeFilter) continue
      if (tagFilter && !(row[5] ?? []).includes(tagFilter)) continue
      if (q && !normalizeForMatch(row[2]).includes(q) && !(row[3] && normalizeForMatch(row[3]).includes(q))) continue
      out.push({ row, state })
    }
    return out
  }, [tab, filter, map, typeFilter, tagFilter])

  const pageCount = Math.max(1, Math.ceil(allRows.length / PAGE))
  const safePage = Math.min(page, pageCount - 1)
  const rows = allRows.slice(safePage * PAGE, safePage * PAGE + PAGE)

  return (
    <div className="lexicon-layout">
      <div className="coverage-strip">
        <div className="coverage-cell">
          <span>{t('lexicon.version')}</span>
          <strong>{lexicon.version}</strong>
        </div>
        <div className="coverage-cell">
          <span>ENGLISH</span>
          <strong className="good">{t('lexicon.count', { n: stat.total.toLocaleString() })}</strong>
        </div>
        <div className="coverage-cell">
          <span>{t('lexicon.twCoverage')}</span>
          <strong className="warn">{stat.pct}%</strong>
        </div>
        <div className="coverage-cell">
          <span>{t('lexicon.myCalib')}</span>
          <strong>{stat.calibrated + stat.conflict}</strong>
        </div>
        <div className="coverage-cell">
          <span>{t('lexicon.missingTw')}</span>
          <strong>{stat.missing.toLocaleString()}</strong>
        </div>
        <div className="coverage-bar">
          <i style={{ width: `${stat.pct}%` }} />
        </div>
      </div>

      <div>
        <div className="lexicon-tabs">
          <button className={tab === 'missing' ? 'active' : ''} onClick={() => { setTab('missing'); setPage(0) }}>
            {t('lexicon.tab.missing')} {stat.missing.toLocaleString()}
          </button>
          <button className={tab === 'covered' ? 'active' : ''} onClick={() => { setTab('covered'); setPage(0) }}>
            {t('lexicon.tab.covered')} {stat.covered.toLocaleString()}
          </button>
          <button className={tab === 'calibrated' ? 'active' : ''} onClick={() => { setTab('calibrated'); setPage(0) }}>
            {t('lexicon.tab.calibrated')} {stat.calibrated}
          </button>
          <button className={tab === 'conflict' ? 'active' : ''} onClick={() => { setTab('conflict'); setPage(0) }}>
            {t('lexicon.tab.conflict')} {stat.conflict}
          </button>
          <Select
            className="lexicon-type-filter"
            ariaLabel={t('lexicon.typeFilterAria')}
            value={typeFilter}
            onChange={(v) => { setTypeFilter(v); setPage(0) }}
            options={[
              { value: '', label: t('lexicon.allTypes') },
              ...lexicon.statGroups.map((g) => ({ value: g.id, label: g.cn ?? g.en })),
            ]}
          />
          <Select
            className="lexicon-type-filter"
            ariaLabel={t('lexicon.tagFilterAria')}
            value={tagFilter}
            onChange={(v) => { setTagFilter(v); setPage(0) }}
            options={[
              { value: '', label: t('lexicon.allTags') },
              ...Object.keys(TAG_LABELS).map((t) => ({ value: t, label: TAG_LABELS[t].cn })),
            ]}
          />
          <input
            className="input lexicon-filter"
            placeholder={t('lexicon.filterPlaceholder')}
            value={filter}
            onChange={(e) => { setFilter(e.target.value); setPage(0) }}
          />
        </div>
        <div className="lexicon-pager">
          <span className="lexicon-note">{t('lexicon.readonlyNote', { n: allRows.length.toLocaleString() })}</span>
          <span className="pager-controls">
            <button className="btn small ghost" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>{t('lexicon.prevPage')}</button>
            <span className="pager-info">{safePage + 1} / {pageCount}</span>
            <button className="btn small ghost" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>{t('lexicon.nextPage')}</button>
          </span>
        </div>
        <div className="lexicon-table">
          <table>
            <thead>
              <tr>
                <th style={{ width: '15%' }}>{t('lexicon.th.id')}</th>
                <th style={{ width: '28%' }}>{t('lexicon.th.en')}</th>
                <th style={{ width: '26%' }}>{t('lexicon.th.tw')}</th>
                <th>{t('lexicon.th.cn')}</th>
                <th style={{ width: '13%' }}>{t('lexicon.th.state')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ color: 'var(--muted)', textAlign: 'center', padding: 24 }}>
                    {t('lexicon.noMatch')}
                  </td>
                </tr>
              )}
              {rows.map(({ row, state }) => (
                <CalibrationRow
                  key={row[0] + row[2]}
                  row={row}
                  state={state}
                  override={map.get(overrideKey(row[0], row[2]))}
                  onSave={onSave}
                  onRemove={onRemove}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
