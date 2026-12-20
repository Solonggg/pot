/**
 * 岛屿传言表：评级（可改）、传言、地图、备注（接在游戏内注释的地图名后）；按评级档与关键字过滤
 * （简中、繁中、英文、国服译名与备注都能搜），「恢复预设」还原评级。
 * author: wangjie
 */
import { useState } from 'react'
import type { AtlasMarksConfig, ExpeditionRumour, RumourGrade } from '@shared/atlas-marks'
import { islandTraitText, RUMOUR_GRADES, rumourGrade } from '@shared/atlas-marks'
import type { DisplayLang } from '../../modifier/match'
import { Select } from '../../components/Select'
import { useT } from '../../i18n'
import { pick } from './shared'

const GRADE_FILTERS = ['S', 'A', 'B', 'C', 'D'] as const

export function RumourPanel({
  rumours,
  config,
  lang,
  onChange
}: {
  rumours: ExpeditionRumour[]
  config: AtlasMarksConfig
  lang: DisplayLang
  onChange(next: AtlasMarksConfig): void
}): JSX.Element {
  const t = useT()
  const [grade, setGrade] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const rows = rumours.filter((r) => {
    if (grade && rumourGrade(r, config)[0] !== grade) return false
    if (!q) return true
    const note = config.rumour.notes[r.areaId] ?? ''
    const trait = islandTraitText(r.areaId, lang)
    return [r.rumour.cn, r.rumour.tw, r.rumour.en, r.map.cn, r.map.tw, r.map.en, r.alias, note, trait].some((s) =>
      s.toLowerCase().includes(q)
    )
  })
  const setRumourGrade = (r: ExpeditionRumour, g: RumourGrade): void => {
    const grades = { ...config.rumour.grades }
    if (g === r.grade) delete grades[r.areaId]
    else grades[r.areaId] = g
    onChange({ ...config, rumour: { ...config.rumour, grades } })
  }
  const setNote = (r: ExpeditionRumour, v: string): void => {
    const notes = { ...config.rumour.notes }
    if (v.trim()) notes[r.areaId] = v
    else delete notes[r.areaId]
    onChange({ ...config, rumour: { ...config.rumour, notes } })
  }

  return (
    <section className="regex-panel">
      <div className="atlas-panel-head">
        <div className="chip-list" role="group" aria-label={t('atlasMarks.rumour.gradeLabel')}>
          <button type="button" className="chip" aria-pressed={grade === null} onClick={() => setGrade(null)}>
            {t('atlasMarks.rumour.all')}
          </button>
          {GRADE_FILTERS.map((g) => (
            <button key={g} type="button" className="chip" aria-pressed={grade === g} onClick={() => setGrade(g)}>
              {g}
            </button>
          ))}
        </div>
        <div className="atlas-add">
          <input
            className="input"
            value={query}
            placeholder={t('atlasMarks.rumour.search')}
            aria-label={t('atlasMarks.rumour.search')}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            className="btn ghost small"
            onClick={() => onChange({ ...config, rumour: { ...config.rumour, grades: {} } })}
          >
            {t('atlasMarks.restorePresets')}
          </button>
        </div>
      </div>
      <table className="mark-table">
        <thead>
          <tr>
            <th>{t('atlasMarks.rumour.th.grade')}</th>
            <th>{t('atlasMarks.rumour.th.text')}</th>
            <th>{t('atlasMarks.rumour.th.map')}</th>
            <th>{t('atlasMarks.rumour.th.note')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const g = rumourGrade(r, config)
            const map = pick(r.map, lang)
            const trait = islandTraitText(r.areaId, lang)
            return (
              <tr key={r.areaId}>
                <td className="num">
                  <Select
                    value={g}
                    ariaLabel={t('atlasMarks.rumour.gradeLabel')}
                    options={RUMOUR_GRADES.map((x) => ({ value: x, label: x }))}
                    onChange={(v) => setRumourGrade(r, v as RumourGrade)}
                  />
                </td>
                <td>{pick(r.rumour, lang)}</td>
                <td className="map-name">
                  <span>{map}</span>
                  {trait && (
                    <span className={`atlas-tag${config.expedition?.rumourShowTraits ? ' preset' : ' muted'} exp-trait-tag`}>
                      {trait}
                    </span>
                  )}
                </td>
                <td className="rumour-note">
                  <input
                    className="input"
                    value={config.rumour.notes[r.areaId] ?? ''}
                    aria-label={t('atlasMarks.rumour.th.note')}
                    onChange={(e) => setNote(r, e.target.value)}
                  />
                </td>
              </tr>
            )
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={4} className="mark-empty">
                {t('atlasMarks.noMatch')}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="atlas-count">{t('atlasMarks.rumour.count', { n: rows.length })}</div>
    </section>
  )
}
