/**
 * 词缀标记表：列出预设与玩家添加的词缀；「高价值」开关、数值下限、删除自定义、添加词缀、恢复预设。
 * 碑牌页先列本玩法专属词缀，再列通用词缀（通用词缀在任一页开关都会同步到全部碑牌）。
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import type { AtlasMarkAffix, AtlasMarksConfig } from '@shared/atlas-marks'
import { hasValue } from '@shared/atlas-marks'
import type { DisplayLang } from '../../modifier/match'
import { useT } from '../../i18n'
import { ATLAS_TABS, currentMin, isEnabled, isListed, pick, rangeText, tabPool, type AtlasTab } from './shared'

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
  const [focus, setFocus] = useState(false)
  const pool = useMemo(() => tabPool(affixes, tab), [affixes, tab])
  const kind = ATLAS_TABS.find((x) => x.key === tab)?.kind ?? null
  const listed = pool.filter((a) => isListed(a, config))
  const own = tab === 'waystone' ? listed : listed.filter((a) => !a.kinds.includes('common'))
  const common = tab === 'waystone' ? [] : listed.filter((a) => a.kinds.includes('common'))

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return pool
      .filter((a) => !isListed(a, config))
      .filter((a) => [a.text.cn, a.text.tw, a.text.en, a.statId].some((s) => s.toLowerCase().includes(q)))
      .slice(0, 8)
  }, [pool, query, config])

  const toggle = (a: AtlasMarkAffix): void => {
    if (a.preset) {
      const off = config.presetOff.includes(a.key)
      onChange({ ...config, presetOff: off ? config.presetOff.filter((k) => k !== a.key) : [...config.presetOff, a.key] })
    } else {
      const c = config.custom[a.key]
      onChange({ ...config, custom: { ...config.custom, [a.key]: { ...c, off: !c.off } } })
    }
  }
  const setMin = (a: AtlasMarkAffix, raw: string): void => {
    const n = raw.trim() === '' ? null : Number(raw)
    if (n !== null && !Number.isFinite(n)) return
    if (a.preset) onChange({ ...config, presetMin: { ...config.presetMin, [a.key]: n } })
    else onChange({ ...config, custom: { ...config.custom, [a.key]: { ...config.custom[a.key], min: n } } })
  }
  const remove = (a: AtlasMarkAffix): void => {
    const custom = { ...config.custom }
    delete custom[a.key]
    onChange({ ...config, custom })
  }
  const add = (a: AtlasMarkAffix): void => {
    onChange({ ...config, custom: { ...config.custom, [a.key]: { min: null } } })
    setQuery('')
  }
  /** 恢复本页预设：重新启用本页预设、下限回到预设值。 */
  const restore = (): void => {
    const keys = new Set(pool.filter((a) => a.preset).map((a) => a.key))
    const presetMin = { ...config.presetMin }
    for (const k of keys) delete presetMin[k]
    onChange({ ...config, presetOff: config.presetOff.filter((k) => !keys.has(k)), presetMin })
  }

  const title = t(`atlasMarks.title.${tab}`)
  const row = (a: AtlasMarkAffix): JSX.Element => {
    const on = isEnabled(a, config)
    const min = currentMin(a, config)
    const unit = a.text.en.includes('#%') ? '%' : ''
    return (
      <tr key={a.key} className={on ? 'is-marked' : undefined}>
        <td className="affix">{pick(a.text, lang)}</td>
        <td className="num">{a.preset && <span className="atlas-tag preset">{t('atlasMarks.preset')}</span>}</td>
        <td className="num">
          {hasValue(a) ? (
            <label className="cond">
              ≥
              <input
                className="input"
                inputMode="numeric"
                value={min ?? ''}
                placeholder={t('atlasMarks.any')}
                aria-label={t('atlasMarks.min')}
                onChange={(e) => setMin(a, e.target.value)}
              />
              {unit}
              {rangeText(a) && <span className="range-hint">{t('atlasMarks.range', { range: rangeText(a) })}</span>}
            </label>
          ) : (
            <span className="dash">{t('atlasMarks.noValue')}</span>
          )}
        </td>
        <td className="num">
          <button type="button" className="chip" aria-pressed={on} onClick={() => toggle(a)}>
            {t('atlasMarks.high')}
          </button>
        </td>
        <td className="num">
          {!a.preset && (
            <button
              type="button"
              className="icon-btn row-del"
              aria-label={t('atlasMarks.remove')}
              title={t('atlasMarks.remove')}
              onClick={() => remove(a)}
            >
              ×
            </button>
          )}
        </td>
      </tr>
    )
  }

  const enabled = listed.filter((a) => isEnabled(a, config)).length
  return (
    <section className="regex-panel">
      <div className="atlas-panel-head">
        <h4>{title}</h4>
        <div className="atlas-add">
          <input
            className="input"
            value={query}
            placeholder={t('atlasMarks.addPlaceholder', { name: title })}
            aria-label={t('atlasMarks.addPlaceholder', { name: title })}
            onFocus={() => setFocus(true)}
            onBlur={() => window.setTimeout(() => setFocus(false), 150)}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && suggestions[0]) add(suggestions[0])
            }}
          />
          <button type="button" className="btn small" disabled={!suggestions[0]} onClick={() => suggestions[0] && add(suggestions[0])}>
            {t('atlasMarks.add')}
          </button>
          <button type="button" className="btn ghost small" onClick={restore}>
            {t('atlasMarks.restorePresets')}
          </button>
          {focus && query.trim() !== '' && (
            <div className="suggestions">
              {suggestions.length === 0 ? (
                <div className="mark-empty">{t('atlasMarks.noMatch')}</div>
              ) : (
                suggestions.map((a) => (
                  <button
                    key={a.key}
                    type="button"
                    className="suggestion"
                    onMouseDown={(e) => {
                      e.preventDefault()
                      add(a)
                    }}
                  >
                    <span className="suggestion-main">{pick(a.text, lang)}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>
      <table className="mark-table">
        <thead>
          <tr>
            <th>{t('atlasMarks.th.affix')}</th>
            <th>{t('atlasMarks.th.source')}</th>
            <th>{t('atlasMarks.th.cond')}</th>
            <th>{t('atlasMarks.th.mark')}</th>
            <th>
              <span className="sr-only">{t('atlasMarks.th.actions')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {tab !== 'waystone' && own.length > 0 && (
            <tr className="group-row">
              <td colSpan={5}>{t('atlasMarks.group.own', { kind: t(`atlasMarks.tab.${kind ?? tab}`) })}</td>
            </tr>
          )}
          {own.map(row)}
          {common.length > 0 && (
            <tr className="group-row">
              <td colSpan={5}>{t('atlasMarks.group.common')}</td>
            </tr>
          )}
          {common.map(row)}
        </tbody>
      </table>
      <div className="atlas-count">
        {t('atlasMarks.count', { n: listed.length, p: listed.filter((a) => a.preset).length, e: enabled })}
      </div>
    </section>
  )
}
