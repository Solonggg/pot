/**
 * 词缀列表：展示该页全部可标记词缀。高价值（已标记）一块在前，带数值条件；其余词缀一块在后；两块都按前缀 / 后缀分组。
 * 碑牌页先列本玩法专属词缀，通用词缀在后并带「通用」标签（通用词缀在任一页开关都会同步到全部碑牌）。
 * 点「高价值」在两块之间移动；搜索框同时过滤两块。
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import type { AtlasMarkAffix, AtlasMarksConfig } from '@shared/atlas-marks'
import { hasValue } from '@shared/atlas-marks'
import type { DisplayLang } from '../../modifier/match'
import { useT } from '../../i18n'
import { affixText, currentMin, isEnabled, tabPool, type AtlasTab } from './shared'

export function AffixMarksPanel({
  tab,
  affixes,
  config,
  lang,
  onChange
}: {
  tab: AtlasTab
  affixes: AtlasMarkAffix[]
  config: AtlasMarksConfig
  lang: DisplayLang
  onChange(next: AtlasMarksConfig): void
}): JSX.Element {
  const t = useT()
  const [query, setQuery] = useState('')
  const isTablet = tab !== 'waystone'
  const pool = useMemo(() => {
    const list = tabPool(affixes, tab)
    // 碑牌页：本玩法专属在前，通用在后
    return isTablet ? [...list].sort((a, b) => +a.kinds.includes('common') - +b.kinds.includes('common') || a.sort - b.sort) : list
  }, [affixes, tab, isTablet])
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return pool
    return pool.filter((a) => [a.text.cn, a.text.tw, a.text.en, a.statId].some((s) => s.toLowerCase().includes(q)))
  }, [pool, query])
  const high = shown.filter((a) => isEnabled(a, config))
  const rest = shown.filter((a) => !isEnabled(a, config))

  /** 「高价值」开关：预设按关闭名单切换；非预设标记时加入自定义，取消时移除。 */
  const toggle = (a: AtlasMarkAffix): void => {
    if (a.preset) {
      const off = config.presetOff.includes(a.key)
      onChange({ ...config, presetOff: off ? config.presetOff.filter((k) => k !== a.key) : [...config.presetOff, a.key] })
    } else if (isEnabled(a, config)) {
      const custom = { ...config.custom }
      delete custom[a.key]
      onChange({ ...config, custom })
    } else {
      onChange({ ...config, custom: { ...config.custom, [a.key]: { min: null } } })
    }
  }
  const [minDrafts, setMinDrafts] = useState<Record<string, string>>({})
  const setMin = (a: AtlasMarkAffix, raw: string): void => {
    // 保留中间输入态（如 "-"、"1."、"-10."），避免无法输入负数与小数；合法有限数再同步保存
    setMinDrafts((d) => ({ ...d, [a.key]: raw }))
    const trimmed = raw.trim()
    if (trimmed === '') {
      if (a.preset) onChange({ ...config, presetMin: { ...config.presetMin, [a.key]: null } })
      else onChange({ ...config, custom: { ...config.custom, [a.key]: { ...config.custom[a.key], min: null } } })
      return
    }
    if (trimmed === '-' || trimmed === '.' || trimmed === '-.' || trimmed.endsWith('.')) return
    const n = Number(trimmed)
    if (!Number.isFinite(n)) return
    if (a.preset) onChange({ ...config, presetMin: { ...config.presetMin, [a.key]: n } })
    else onChange({ ...config, custom: { ...config.custom, [a.key]: { ...config.custom[a.key], min: n } } })
  }
  const clearMinDraft = (key: string): void => {
    setMinDrafts((d) => {
      if (!(key in d)) return d
      const next = { ...d }
      delete next[key]
      return next
    })
  }
  /** 恢复本页预设：重新启用本页预设、下限回到预设值。 */
  const restore = (): void => {
    const keys = new Set(pool.filter((a) => a.preset).map((a) => a.key))
    const presetMin = { ...config.presetMin }
    for (const k of keys) delete presetMin[k]
    onChange({ ...config, presetOff: config.presetOff.filter((k) => !keys.has(k)), presetMin })
  }

  const name = (a: AtlasMarkAffix): JSX.Element => (
    <td className="affix">
      {affixText(a, lang)}
      {isTablet && a.kinds.includes('common') && <span className="atlas-tag muted">{t('atlasMarks.commonTag')}</span>}
    </td>
  )
  const chip = (a: AtlasMarkAffix, on: boolean): JSX.Element => (
    <td className="num">
      <button type="button" className="chip" aria-pressed={on} onClick={() => toggle(a)}>
        {t('atlasMarks.high')}
      </button>
    </td>
  )
  const highRow = (a: AtlasMarkAffix): JSX.Element => {
    const min = currentMin(a, config)
    return (
      <tr key={a.key} className="is-marked">
        {name(a)}
        <td className="num">{a.preset && <span className="atlas-tag preset">{t('atlasMarks.preset')}</span>}</td>
        <td className="num">
          {hasValue(a) ? (
            <label className="cond">
              ≥
              <input
                className="input"
                inputMode="decimal"
                value={a.key in minDrafts ? minDrafts[a.key] : (min ?? '')}
                placeholder={t('atlasMarks.any')}
                aria-label={t('atlasMarks.min')}
                onChange={(e) => setMin(a, e.target.value)}
                onBlur={() => clearMinDraft(a.key)}
              />
              {a.text.en.includes('#%') ? '%' : ''}
            </label>
          ) : (
            <span className="dash">{t('atlasMarks.noValue')}</span>
          )}
        </td>
        {chip(a, true)}
      </tr>
    )
  }
  const restRow = (a: AtlasMarkAffix): JSX.Element => (
    <tr key={a.key}>
      {name(a)}
      {chip(a, false)}
    </tr>
  )
  const groups = (list: AtlasMarkAffix[], render: (a: AtlasMarkAffix) => JSX.Element, cols: number): JSX.Element[] =>
    (['prefix', 'suffix'] as const).flatMap((gen) => {
      const g = list.filter((a) => a.gen === gen)
      if (!g.length) return []
      return [
        <tr key={`group-${gen}`} className="group-row">
          <td colSpan={cols}>{t(`atlasMarks.group.${gen}`, { n: g.length })}</td>
        </tr>,
        ...g.map(render)
      ]
    })

  return (
    <>
      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasMarks.highTitle', { name: t(`atlasMarks.title.${tab}`), n: high.length })}</h4>
          <div className="atlas-add">
            <input
              className="input"
              value={query}
              placeholder={t('atlasMarks.search')}
              aria-label={t('atlasMarks.search')}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="button" className="btn ghost small" onClick={restore}>
              {t('atlasMarks.restorePresets')}
            </button>
          </div>
        </div>
        {high.length > 0 ? (
          <table className="mark-table">
            <thead>
              <tr>
                <th>{t('atlasMarks.th.affix')}</th>
                <th>{t('atlasMarks.th.source')}</th>
                <th>{t('atlasMarks.th.cond')}</th>
                <th>{t('atlasMarks.th.mark')}</th>
              </tr>
            </thead>
            <tbody>{groups(high, highRow, 4)}</tbody>
          </table>
        ) : (
          <div className="mark-empty">{t('atlasMarks.noMatch')}</div>
        )}
      </section>
      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasMarks.restTitle', { n: rest.length })}</h4>
        </div>
        {rest.length > 0 ? (
          <table className="mark-table">
            <thead>
              <tr>
                <th>{t('atlasMarks.th.affix')}</th>
                <th>{t('atlasMarks.th.mark')}</th>
              </tr>
            </thead>
            <tbody>{groups(rest, restRow, 2)}</tbody>
          </table>
        ) : (
          <div className="mark-empty">{t('atlasMarks.noMatch')}</div>
        )}
      </section>
    </>
  )
}
