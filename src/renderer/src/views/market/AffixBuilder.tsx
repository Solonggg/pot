/**
 * 词缀条件组：三语建议浮层 + 多词缀组（每组独立 AND/NOT/COUNT 逻辑）+ 数值范围
 * 对齐官方交易站右栏 Stat Filters：支持多个词缀组，组尾「+ 添加词缀」，底部「+ 添加词缀组」
 * author: wangjie
 */
import { useState } from 'react'
import { Select } from '../../components/Select'
import { groupLabel } from '../../modifier'
import { searchStats, type DisplayLang, type StatSuggestion, type StatRow } from '../../modifier/match'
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

/** 官方交易站一个词缀组：自身逻辑 + count 阈值 + 组内词缀行 */
export interface StatGroup {
  logic: StatLogic
  /** COUNT 逻辑的"至少命中"阈值（官方 count 须带 value.min，否则退化为无约束） */
  countMin: string
  rows: AffixRow[]
}

/** 新建一空行 */
export function emptyRow(): AffixRow {
  return { statId: null, type: null, text: '', en: '', min: '', max: '' }
}

/** 新建一空组（and + 一空行） */
export function emptyGroup(): StatGroup {
  return { logic: 'and', countMin: '1', rows: [emptyRow()] }
}

export function AffixBuilder({
  lang,
  statRows,
  groups,
  setGroups
}: {
  lang: DisplayLang
  statRows: StatRow[]
  groups: StatGroup[]
  setGroups(groups: StatGroup[]): void
}): JSX.Element {
  // 焦点定位到具体「组·行」；建议浮层同时按组行区分
  const [focus, setFocus] = useState<{ gi: number; ri: number }>({ gi: -1, ri: -1 })
  const [suggestions, setSuggestions] = useState<StatSuggestion[]>([])

  // 组级更新：patch 覆盖组字段
  const updateGroup = (gi: number, patch: Partial<StatGroup>): void =>
    setGroups(groups.map((g, j) => (j === gi ? { ...g, ...patch } : g)))
  // 行级更新：定位组内行覆盖
  const updateRow = (gi: number, ri: number, patch: Partial<AffixRow>): void =>
    setGroups(groups.map((g, j) => (j === gi ? { ...g, rows: g.rows.map((a, k) => (k === ri ? { ...a, ...patch } : a)) } : g)))

  // 按指定类型（该行 row.type）预过滤候选行后检索建议
  const sug = (text: string, tp: string | null): StatSuggestion[] => {
    const rows = tp ? statRows.filter((r) => r[1] === tp) : statRows
    return searchStats(rows, text, lang)
  }
  // 类型集合：从 statRows 提取 type 列并保持首现序（ModStatRow 形状 [id, type, en, tw, cn, tags]）
  const types = [...new Set(statRows.map((r) => r[1]))]
  // 类型 Select 的 options：首个「全部」（value '' ↔ null）+ 数据驱动类型集合
  const typeOptions = [
    { value: '', label: t('affix.typeAll', lang) },
    ...types.map((tp) => ({ value: tp, label: groupLabel(tp, lang) }))
  ]
  const isFocused = (gi: number, ri: number): boolean => focus.gi === gi && focus.ri === ri
  // 手动切换某行类型：value '' ↔ null；若该行处于焦点且有文本则按新类型即时重算建议（不清 statId）
  const pickType = (gi: number, ri: number, v: string): void => {
    const tp = v || null
    updateRow(gi, ri, { type: tp })
    if (isFocused(gi, ri)) {
      const text = groups[gi]?.rows[ri]?.text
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
      </div>
      <div className="affix-groups">
        {groups.map((group, gi) => (
          <div key={gi} className="affix-group">
            {/* 组头：逻辑 Select（and/not/count，count 带阈值）+ 删除组（组数>1 才显示） */}
            <div className="group-head">
              <Select
                ariaLabel={t('affix.groupLogicAria', lang)}
                style={{ width: 110 }}
                value={group.logic}
                onChange={(v) => updateGroup(gi, { logic: v as StatLogic })}
                options={[
                  { value: 'and', label: t('affix.logicAnd', lang) },
                  { value: 'not', label: t('affix.logicNot', lang) },
                  { value: 'count', label: t('affix.logicCount', lang) }
                ]}
              />
              {group.logic === 'count' && (
                <label className="affix-count-min">
                  {t('affix.countMin', lang)}
                  <input
                    className="input"
                    style={{ width: 56 }}
                    aria-label={t('affix.countMinAria', lang)}
                    inputMode="numeric"
                    value={group.countMin}
                    onChange={(e) => updateGroup(gi, { countMin: e.target.value.replace(/[^\d]/g, '') })}
                  />
                </label>
              )}
              {groups.length > 1 && (
                <button
                  className="icon-btn"
                  aria-label={t('affix.removeGroup', lang)}
                  onClick={() => setGroups(groups.filter((_, j) => j !== gi))}
                >
                  ×
                </button>
              )}
            </div>
            {group.rows.map((a, ri) => (
              <div key={ri} className="affix-row">
                {/* 行级类型：null=全部，非空时预过滤该行建议候选（value '' ↔ null） */}
                <Select
                  ariaLabel={t('affix.typeAria', lang)}
                  style={{ width: 96 }}
                  value={a.type ?? ''}
                  onChange={(v) => pickType(gi, ri, v)}
                  options={typeOptions}
                />
                <div className="affix-input-wrap">
                  <input
                    className="input"
                    placeholder={t('affix.placeholder', lang)}
                    value={a.text}
                    onFocus={() => {
                      setFocus({ gi, ri })
                      if (a.text) setSuggestions(sug(a.text, a.type))
                    }}
                    onBlur={() => window.setTimeout(() => setFocus({ gi: -1, ri: -1 }), 150)}
                    onChange={(e) => {
                      updateRow(gi, ri, { text: e.target.value, statId: null })
                      setSuggestions(e.target.value ? sug(e.target.value, a.type) : [])
                    }}
                  />
                  {isFocused(gi, ri) && suggestions.length > 0 && (
                    <div className="suggestions">
                      {suggestions.map((s) => (
                        <button
                          key={s.id}
                          className="suggestion"
                          onMouseDown={(e) => {
                            e.preventDefault()
                            updateRow(gi, ri, { statId: s.id, text: s.display, en: s.en, type: s.type })
                            setFocus({ gi: -1, ri: -1 })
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
                <input className="input" placeholder={t('market.min', lang)} value={a.min} onChange={(e) => updateRow(gi, ri, { min: e.target.value })} />
                <input className="input" placeholder={t('market.max', lang)} value={a.max} onChange={(e) => updateRow(gi, ri, { max: e.target.value })} />
                <button
                  className="icon-btn"
                  aria-label={t('affix.remove', lang)}
                  onClick={() => group.rows.length > 1 && updateGroup(gi, { rows: group.rows.filter((_, k) => k !== ri) })}
                >
                  ×
                </button>
              </div>
            ))}
            <button className="btn small ghost add-affix" onClick={() => updateGroup(gi, { rows: [...group.rows, emptyRow()] })}>
              {t('affix.add', lang)}
            </button>
          </div>
        ))}
        {/* 构建器底部：添加新词缀组（默认 and + 一空行） */}
        <button className="btn small ghost add-affix-group" onClick={() => setGroups([...groups, emptyGroup()])}>
          {t('affix.addGroup', lang)}
        </button>
      </div>
    </div>
  )
}
