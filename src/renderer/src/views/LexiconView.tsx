import { useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { lexicon, TAG_LABELS, dedupeStats, groupLabel, GROUP_ORDER, type DedupedStat } from '../lexicon'
import { normalizeForMatch } from '../lexicon/match'
import { buildOverrideMap, classifyRow, type RowState } from '../lexicon/overrides'
import { overrideKey, type LexiconOverride } from '@shared/lexicon'
import { CalibrationRow } from './lexicon/CalibrationRow'
import { useT } from '../i18n'

const PAGE = 50

type Tab = 'missing' | 'covered' | 'calibrated' | 'conflict'

/**
 * 归属组徽标显示名：lexicon.stats 行内的 rune 组 id 已被 loader 映射为 'augment'，
 * 但 augment 分组 label 缺三语；实际可读三语在 'rune' 分组（增幅）。故显示时把 augment→rune。
 */
function groupBadge(gid: string, lang: 'cn' | 'tw' | 'en'): string {
  return groupLabel(gid === 'augment' ? 'rune' : gid, lang)
}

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
  const [jumpInput, setJumpInput] = useState('') // 页码跳转输入（回车确认）
  const [typeFilter, setTypeFilter] = useState('')
  const [tagFilter, setTagFilter] = useState('')

  const map = useMemo(() => buildOverrideMap(overrides), [overrides])

  /** 按词缀本体去重的条目（约 3788 条；同 (去前缀 hash, text_en) 并为一条，含 translated 变体） */
  const entries = useMemo(() => dedupeStats(lexicon.stats), [])

  /** 真实统计（去重口径：每词缀一条，按代表行分类；禁硬编码） */
  const stat = useMemo(() => {
    let twCovered = 0
    for (const e of entries) if (e.row[3] !== null) twCovered++
    const total = entries.length
    const states = entries.map((e) => classifyRow(e.row, map))
    return {
      total,
      twCovered,
      pct: total ? ((twCovered / total) * 100).toFixed(1) : '0.0',
      missing: states.filter((s) => s === 'missing').length,
      covered: states.filter((s) => s === 'covered').length,
      calibrated: states.filter((s) => s === 'calibrated').length,
      conflict: states.filter((s) => s === 'conflict').length
    }
  }, [map, entries])

  /** 当前 tab + 过滤的全量去重条目（分页前）；typeFilter 语义为「包含该归属」 */
  const allRows = useMemo(() => {
    const q = filter ? normalizeForMatch(filter) : ''
    const out: { entry: DedupedStat; state: RowState }[] = []
    for (const entry of entries) {
      const row = entry.row
      const state = classifyRow(row, map)
      if (state !== tab) continue
      if (typeFilter && !entry.groups.includes(typeFilter)) continue
      if (tagFilter && !(row[5] ?? []).includes(tagFilter)) continue
      if (q && !normalizeForMatch(row[2]).includes(q) && !(row[3] && normalizeForMatch(row[3]).includes(q))) continue
      out.push({ entry, state })
    }
    return out
  }, [tab, filter, map, typeFilter, tagFilter, entries])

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
              ...GROUP_ORDER.map((gid) => ({ value: gid, label: groupBadge(gid, 'cn') })),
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
            <button className="btn small ghost" disabled={safePage === 0} onClick={() => setPage(0)}>{t('lexicon.firstPage')}</button>
            <button className="btn small ghost" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>{t('lexicon.prevPage')}</button>
            <span className="pager-info">{safePage + 1} / {pageCount}</span>
            <button className="btn small ghost" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>{t('lexicon.nextPage')}</button>
            <button className="btn small ghost" disabled={safePage >= pageCount - 1} onClick={() => setPage(pageCount - 1)}>{t('lexicon.lastPage')}</button>
            <input
              className="input pager-jump"
              type="text"
              inputMode="numeric"
              aria-label={t('lexicon.jumpAria')}
              placeholder={t('lexicon.jumpPlaceholder')}
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                const raw = jumpInput.trim()
                // 非法输入（空/非纯数字）忽略；合法则钳到 [1, 总页数]
                if (!/^\d+$/.test(raw)) return
                const target = Math.min(pageCount, Math.max(1, parseInt(raw, 10)))
                setPage(target - 1)
                setJumpInput('')
              }}
            />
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
              {rows.map(({ entry, state }) => (
                <CalibrationRow
                  key={entry.hash + entry.row[2]}
                  row={entry.row}
                  groups={entry.groups}
                  state={state}
                  override={map.get(overrideKey(entry.row[0], entry.row[2]))}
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
