import { useEffect, useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { modifier, TAG_LABELS, tagLabel, dedupeStats, groupLabel, GROUP_ORDER, type DedupedStat } from '../modifier'
import { normalizeForMatch } from '../modifier/match'
import { buildOverrideMap, classifyRow, type RowState } from '../modifier/overrides'
import { overrideKey, stripStatPrefix, type ModifierOverride } from '@shared/modifier'
import { CalibrationRow } from './modifier/CalibrationRow'
import { Pager } from '../components/Pager'
import { useAppStore } from '../store'
import { useT } from '../i18n'

const PAGE = 50

type Tab = 'missing' | 'covered' | 'calibrated' | 'conflict'

/**
 * 归属组徽标显示名：modifier.stats 行内的 rune 组 id 已被 loader 映射为 'augment'，
 * 但 augment 分组 label 缺三语；实际可读三语在 'rune' 分组（增幅）。故显示时把 augment→rune。
 */
function groupBadge(gid: string, lang: 'cn' | 'tw' | 'en'): string {
  return groupLabel(gid === 'augment' ? 'rune' : gid, lang)
}

/** 词库工作台：真实覆盖率统计 + 本地校准，界面规范见 doc/standards/ui-design.md */
export function ModifierWorkbenchView({
  overrides,
  onSave,
  onRemove
}: {
  overrides: ModifierOverride[]
  onSave(entry: ModifierOverride): void
  onRemove(statId: string, textEn: string): void
}): JSX.Element {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const modifierFocus = useAppStore((s) => s.modifierFocus)
  const clearModifierFocus = useAppStore((s) => s.clearModifierFocus)
  const [tab, setTab] = useState<Tab>('missing')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)
  const [typeFilter, setTypeFilter] = useState('')
  const [tagFilter, setTagFilter] = useState('')

  const map = useMemo(() => buildOverrideMap(overrides), [overrides])

  /** 按词缀本体去重的条目（约 3788 条；同 (去前缀 hash, text_en) 并为一条，含 translated 变体） */
  const entries = useMemo(() => dedupeStats(modifier.stats), [])

  // 结果卡「校准此词缀」跳转定位：按去前缀 hash 找首条去重条目，切对应页签+以英文原文过滤+回首页；
  // 找到与否都清除 focus（避免下次 mount 误定位）。
  useEffect(() => {
    if (!modifierFocus) return
    const hash = stripStatPrefix(modifierFocus)
    const entry = entries.find((e) => e.hash === hash)
    if (entry) {
      setTab(classifyRow(entry.row, map))
      setFilter(entry.row[2])
      setPage(0)
    }
    clearModifierFocus()
  }, [modifierFocus, entries, map, clearModifierFocus])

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
    <div className="modifier-layout">
      <div className="coverage-strip">
        <div className="coverage-cell">
          <span>{t('modifier.version')}</span>
          <strong>{modifier.version}</strong>
        </div>
        <div className="coverage-cell">
          <span>ENGLISH</span>
          <strong className="good">{t('modifier.count', { n: stat.total.toLocaleString() })}</strong>
        </div>
        <div className="coverage-cell">
          <span>{t('modifier.twCoverage')}</span>
          <strong className="warn">{stat.pct}%</strong>
        </div>
        <div className="coverage-cell">
          <span>{t('modifier.myCalib')}</span>
          <strong>{stat.calibrated + stat.conflict}</strong>
        </div>
        <div className="coverage-cell">
          <span>{t('modifier.missingTw')}</span>
          <strong>{stat.missing.toLocaleString()}</strong>
        </div>
        <div className="coverage-bar">
          <i style={{ width: `${stat.pct}%` }} />
        </div>
      </div>

      <div>
        <div className="tabs modifier-tabs">
          <button className={tab === 'missing' ? 'active' : ''} onClick={() => { setTab('missing'); setPage(0) }}>
            {t('modifier.tab.missing')} {stat.missing.toLocaleString()}
          </button>
          <button className={tab === 'covered' ? 'active' : ''} onClick={() => { setTab('covered'); setPage(0) }}>
            {t('modifier.tab.covered')} {stat.covered.toLocaleString()}
          </button>
          <button className={tab === 'calibrated' ? 'active' : ''} onClick={() => { setTab('calibrated'); setPage(0) }}>
            {t('modifier.tab.calibrated')} {stat.calibrated}
          </button>
          <button className={tab === 'conflict' ? 'active' : ''} onClick={() => { setTab('conflict'); setPage(0) }}>
            {t('modifier.tab.conflict')} {stat.conflict}
          </button>
          <Select
            className="modifier-type-filter"
            ariaLabel={t('modifier.typeFilterAria')}
            value={typeFilter}
            onChange={(v) => { setTypeFilter(v); setPage(0) }}
            options={[
              { value: '', label: t('modifier.allTypes') },
              ...GROUP_ORDER.map((gid) => ({ value: gid, label: groupBadge(gid, lang) })),
            ]}
          />
          <Select
            className="modifier-type-filter"
            ariaLabel={t('modifier.tagFilterAria')}
            value={tagFilter}
            onChange={(v) => { setTagFilter(v); setPage(0) }}
            options={[
              { value: '', label: t('modifier.allTags') },
              ...Object.keys(TAG_LABELS).map((t) => ({ value: t, label: tagLabel(t, lang) })),
            ]}
          />
          <input
            className="input modifier-filter"
            placeholder={t('modifier.filterPlaceholder')}
            value={filter}
            onChange={(e) => { setFilter(e.target.value); setPage(0) }}
          />
        </div>
        <div className="modifier-pager">
          <span className="modifier-note">{t('modifier.readonlyNote', { n: allRows.length.toLocaleString() })}</span>
          <Pager page={safePage} pageCount={pageCount} onPage={setPage} />
        </div>
        <div className="modifier-table">
          <table>
            <thead>
              <tr>
                <th style={{ width: '15%' }}>{t('modifier.th.id')}</th>
                <th style={{ width: '28%' }}>{t('modifier.th.en')}</th>
                <th style={{ width: '26%' }}>{t('modifier.th.tw')}</th>
                <th>{t('modifier.th.cn')}</th>
                <th style={{ width: '13%' }}>{t('modifier.th.state')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ color: 'var(--muted)', textAlign: 'center', padding: 24 }}>
                    {t('modifier.noMatch')}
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
