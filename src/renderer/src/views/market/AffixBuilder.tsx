/**
 * 词缀条件组：三语建议浮层 + AND/COUNT 逻辑 + 数值范围
 * author: wangjie
 */
import { useState } from 'react'
import { Select } from '../../components/Select'
import { groupLabel } from '../../lexicon'
import { searchStats, type DisplayLang, type StatSuggestion, type StatRow } from '../../lexicon/match'
import { t } from '../../i18n'

export interface AffixRow {
  statId: string | null
  /** 该行独立词缀类型（null=全部，不过滤）；对应 statRow 的 type 列（r[1]） */
  type: string | null
  text: string
  en: string
  min: string
  max: string
}

/** 官方 stat group 逻辑：and 全中 / not 全不中 / count 至少命中 N 条（weight 需登录，本应用不支持） */
export type StatLogic = 'and' | 'not' | 'count'

export function AffixBuilder({
  lang,
  statRows,
  affixes,
  setAffixes,
  logic,
  setLogic,
  countMin,
  setCountMin
}: {
  lang: DisplayLang
  statRows: StatRow[]
  affixes: AffixRow[]
  setAffixes(rows: AffixRow[]): void
  logic: StatLogic
  setLogic(l: StatLogic): void
  countMin: string
  setCountMin(v: string): void
}): JSX.Element {
  const [focusIdx, setFocusIdx] = useState(-1)
  const [suggestions, setSuggestions] = useState<StatSuggestion[]>([])

  const update = (i: number, patch: Partial<AffixRow>): void =>
    setAffixes(affixes.map((a, j) => (j === i ? { ...a, ...patch } : a)))

  // 按指定类型（该行 row.type）预过滤候选行后检索建议（onFocus / onChange / 切类型重算均走此函数）
  const sug = (text: string, tp: string | null): StatSuggestion[] => {
    const rows = tp ? statRows.filter((r) => r[1] === tp) : statRows
    return searchStats(rows, text, lang)
  }
  // 类型集合：从 statRows 提取 type 列并保持首现序（LexStatRow 形状 [id, type, en, tw, cn, tags]）
  const types = [...new Set(statRows.map((r) => r[1]))]
  // 类型 Select 的 options：首个「全部」（value '' ↔ null）+ 数据驱动类型集合
  const typeOptions = [
    { value: '', label: t('affix.typeAll', lang) },
    ...types.map((tp) => ({ value: tp, label: groupLabel(tp, lang) }))
  ]
  // 手动切换某行类型：value '' ↔ null；若该行有文本则按新类型即时重算建议（不清 statId）
  const pickType = (i: number, v: string): void => {
    const tp = v || null
    update(i, { type: tp })
    if (focusIdx === i) {
      const text = affixes[i]?.text
      setSuggestions(text ? sug(text, tp) : [])
    }
  }

  return (
    <div className="affix-builder">
      <div className="affix-head">
        <div>
          <strong>{t('affix.title', lang)}</strong>
          <span>{t('affix.subtitle', lang)}</span>
        </div>
        <div className="affix-logic">
          <Select
            ariaLabel={t('affix.logicAria', lang)}
            style={{ width: 110 }}
            value={logic}
            onChange={(v) => setLogic(v as StatLogic)}
            options={[
              { value: 'and', label: t('affix.logicAnd', lang) },
              { value: 'not', label: t('affix.logicNot', lang) },
              { value: 'count', label: t('affix.logicCount', lang) },
            ]}
          />
          {logic === 'count' && (
            <label className="affix-count-min">
              {t('affix.countMin', lang)}
              <input
                className="input"
                style={{ width: 56 }}
                aria-label={t('affix.countMinAria', lang)}
                inputMode="numeric"
                value={countMin}
                onChange={(e) => setCountMin(e.target.value.replace(/[^\d]/g, ''))}
              />
            </label>
          )}
        </div>
      </div>
      <div className="affix-groups">
        <div className="affix-group">
          {affixes.map((a, i) => (
            <div key={i} className="affix-row">
              {/* 行级类型：null=全部，非空时预过滤该行建议候选（value '' ↔ null） */}
              <Select
                ariaLabel={t('affix.typeAria', lang)}
                style={{ width: 96 }}
                value={a.type ?? ''}
                onChange={(v) => pickType(i, v)}
                options={typeOptions}
              />
              <div className="affix-input-wrap">
                <input
                  className="input"
                  placeholder={t('affix.placeholder', lang)}
                  value={a.text}
                  onFocus={() => {
                    setFocusIdx(i)
                    if (a.text) setSuggestions(sug(a.text, a.type))
                  }}
                  onBlur={() => window.setTimeout(() => setFocusIdx(-1), 150)}
                  onChange={(e) => {
                    update(i, { text: e.target.value, statId: null })
                    setSuggestions(e.target.value ? sug(e.target.value, a.type) : [])
                  }}
                />
                {focusIdx === i && suggestions.length > 0 && (
                  <div className="suggestions">
                    {suggestions.map((s) => (
                      <button
                        key={s.id}
                        className="suggestion"
                        onMouseDown={(e) => {
                          e.preventDefault()
                          update(i, { statId: s.id, text: s.display, en: s.en, type: s.type })
                          setFocusIdx(-1)
                        }}
                      >
                        <span className="suggestion-main">
                          <span className="type-tag">{groupLabel(s.type, lang)}</span>
                          {s.display}
                          {s.fallback && <span className="en-fallback">EN</span>}
                        </span>
                        <span className="suggestion-en">{s.en}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <input className="input" placeholder={t('market.min', lang)} value={a.min} onChange={(e) => update(i, { min: e.target.value })} />
              <input className="input" placeholder={t('market.max', lang)} value={a.max} onChange={(e) => update(i, { max: e.target.value })} />
              <button
                className="icon-btn"
                aria-label={t('affix.remove', lang)}
                onClick={() => affixes.length > 1 && setAffixes(affixes.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </div>
          ))}
          <button
            className="btn small ghost add-affix"
            onClick={() => setAffixes([...affixes, { statId: null, type: null, text: '', en: '', min: '', max: '' }])}
          >
            {t('affix.add', lang)}
          </button>
        </div>
      </div>
    </div>
  )
}
