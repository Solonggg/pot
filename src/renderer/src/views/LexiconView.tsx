import { useMemo, useState } from 'react'
import * as OpenCC from 'opencc-js'
import { Select } from '../components/Select'
import { lexicon, groupLabel, tagLabel, TAG_LABELS } from '../lexicon'
import { normalizeForMatch, type StatRow } from '../lexicon/match'
import { buildOverrideMap, classifyRow, type RowState } from '../lexicon/overrides'
import { overrideKey, type LexiconOverride } from '@shared/lexicon'

const tw2cn = OpenCC.Converter({ from: 'tw', to: 'cn' })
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
          <span>内置词库版本</span>
          <strong>{lexicon.version}</strong>
        </div>
        <div className="coverage-cell">
          <span>ENGLISH</span>
          <strong className="good">{stat.total.toLocaleString()} 条</strong>
        </div>
        <div className="coverage-cell">
          <span>繁中覆盖率</span>
          <strong className="warn">{stat.pct}%</strong>
        </div>
        <div className="coverage-cell">
          <span>我的校准</span>
          <strong>{stat.calibrated + stat.conflict}</strong>
        </div>
        <div className="coverage-cell">
          <span>缺失繁中</span>
          <strong>{stat.missing.toLocaleString()}</strong>
        </div>
        <div className="coverage-bar">
          <i style={{ width: `${stat.pct}%` }} />
        </div>
      </div>

      <div>
        <div className="lexicon-tabs">
          <button className={tab === 'missing' ? 'active' : ''} onClick={() => { setTab('missing'); setPage(0) }}>
            缺失 {stat.missing.toLocaleString()}
          </button>
          <button className={tab === 'covered' ? 'active' : ''} onClick={() => { setTab('covered'); setPage(0) }}>
            已收录 {stat.covered.toLocaleString()}
          </button>
          <button className={tab === 'calibrated' ? 'active' : ''} onClick={() => { setTab('calibrated'); setPage(0) }}>
            已校准 {stat.calibrated}
          </button>
          <button className={tab === 'conflict' ? 'active' : ''} onClick={() => { setTab('conflict'); setPage(0) }}>
            冲突 {stat.conflict}
          </button>
          <Select
            className="lexicon-type-filter"
            ariaLabel="分类筛选"
            value={typeFilter}
            onChange={(v) => { setTypeFilter(v); setPage(0) }}
            options={[
              { value: '', label: '全部分类' },
              ...lexicon.statGroups.map((g) => ({ value: g.id, label: g.cn ?? g.en })),
            ]}
          />
          <Select
            className="lexicon-type-filter"
            ariaLabel="标签筛选"
            value={tagFilter}
            onChange={(v) => { setTagFilter(v); setPage(0) }}
            options={[
              { value: '', label: '全部标签' },
              ...Object.keys(TAG_LABELS).map((t) => ({ value: t, label: TAG_LABELS[t].cn })),
            ]}
          />
          <input
            className="input lexicon-filter"
            placeholder="按英文或繁中过滤"
            value={filter}
            onChange={(e) => { setFilter(e.target.value); setPage(0) }}
          />
        </div>
        <div className="lexicon-pager">
          <span className="lexicon-note">内置词库只读，你的校准不会被应用升级覆盖。共 {allRows.length.toLocaleString()} 条。</span>
          <span className="pager-controls">
            <button className="btn small ghost" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>上一页</button>
            <span className="pager-info">{safePage + 1} / {pageCount}</span>
            <button className="btn small ghost" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>下一页</button>
          </span>
        </div>
        <div className="lexicon-table">
          <table>
            <thead>
              <tr>
                <th style={{ width: '15%' }}>稳定词条 ID</th>
                <th style={{ width: '28%' }}>英文原文</th>
                <th style={{ width: '26%' }}>繁中校准</th>
                <th>简中预览</th>
                <th style={{ width: '13%' }}>状态</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ color: 'var(--muted)', textAlign: 'center', padding: 24 }}>
                    没有匹配的词条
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

function CalibrationRow({
  row,
  state,
  override,
  onSave,
  onRemove
}: {
  row: StatRow
  state: RowState
  override: LexiconOverride | undefined
  onSave(entry: LexiconOverride): void
  onRemove(statId: string, textEn: string): void
}): JSX.Element {
  const [tw, setTw] = useState(override?.tw ?? row[3] ?? '')
  const [edited, setEdited] = useState(false)
  const cnPreview = tw ? tw2cn(tw) : ''

  const save = (): void => {
    if (!tw.trim()) return
    onSave({
      statId: row[0],
      textEn: row[2],
      tw: tw.trim(),
      cn: tw2cn(tw.trim()),
      baseTw: row[3],
      baseVersion: lexicon.version,
      updatedAt: new Date().toISOString()
    })
    setEdited(false)
  }

  return (
    <tr>
      <td>
        <span className="stable-id">{row[0]}</span>
        <div className="cat-tags">
          <span className="type-tag">{groupLabel(row[1], 'cn')}</span>
          {(row[5] ?? []).filter((t) => t !== 'other').slice(0, 3).map((t) => (
            <span key={t} className="sem-tag">{tagLabel(t, 'cn')}</span>
          ))}
        </div>
      </td>
      <td>
        <span className="source-en">{row[2]}</span>
      </td>
      <td>
        <input
          className="input"
          placeholder="输入繁中译文"
          value={tw}
          onChange={(e) => {
            setTw(e.target.value)
            setEdited(true)
          }}
        />
        {state === 'conflict' && <div className="conflict-base">新版内置：{row[3]}</div>}
      </td>
      <td>
        <span className="preview-cn">{cnPreview}</span>
      </td>
      <td>
        <div className="row-actions">
          <button className="btn small" onClick={save} disabled={!tw.trim()}>
            保存
          </button>
          {override && (
            <button className="btn small ghost" title="恢复官方默认" onClick={() => onRemove(row[0], row[2])}>
              恢复
            </button>
          )}
        </div>
        <div className={`save-state ${state === 'conflict' ? 'conflict' : edited ? 'edited' : override ? 'saved' : ''}`}>
          {state === 'conflict' ? '与新版内置词库冲突' : edited ? '有未保存修改' : override ? '已保存到我的校准' : '未校准'}
        </div>
      </td>
    </tr>
  )
}
