import { useEffect, useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { lexicon, itemRows, pick, groupLabel, type FilterDef } from '../lexicon'
import { searchItems, translateNameInput, translateTypeInput, type ItemSuggestion } from '../lexicon/items'
import { searchStats, type DisplayLang, type StatSuggestion, type StatRow } from '../lexicon/match'
import type { SearchPayload } from '@shared/trade'

/** 筛选分区显示名（官方真实 7 个 group id → 中文，与 lexicon.db filters_meta 对照） */
const GROUP_TITLES: Record<string, string> = {
  type_filters: '物品类别与稀有度',
  equipment_filters: '装备属性',
  req_filters: '等级与属性需求',
  map_filters: '换界石与地图',
  misc_filters: '杂项',
  trade_filters: '交易筛选',
  status_filters: '卖家状态'
}


interface AffixRow {
  statId: string | null
  text: string
  en: string
  min: string
  max: string
}

interface FilterState {
  [filterId: string]: { option?: string; min?: string; max?: string }
}

export function MarketView({
  lang,
  statRows,
  onSearch,
  searching,
  prefill
}: {
  lang: DisplayLang
  /** 校准叠加后的词库行（App 提供） */
  statRows: StatRow[]
  onSearch(payload: SearchPayload, summary: string): void
  searching: boolean
  /** 历史/收藏一键回填（nonce 区分多次触发） */
  prefill: { payload: SearchPayload; nonce: number } | null
}): JSX.Element {
  const [filterState, setFilterState] = useState<FilterState>({})
  const [affixes, setAffixes] = useState<AffixRow[]>([{ statId: null, text: '', en: '', min: '', max: '' }])
  const [logic, setLogic] = useState<'and' | 'count'>('and')
  const [itemName, setItemName] = useState('')
  const [baseType, setBaseType] = useState('')

  // 回填：payload 反解析为表单状态
  useEffect(() => {
    if (!prefill) return
    const q = prefill.payload.query as Record<string, unknown>
    setItemName(typeof q['name'] === 'string' ? (q['name'] as string) : '')
    setBaseType(typeof q['type'] === 'string' ? (q['type'] as string) : '')
    const fs: FilterState = {}
    const st = (q['status'] as { option?: string } | undefined)?.option
    if (st) fs['status'] = { option: st }
    const groups = (q['filters'] ?? {}) as Record<string, { filters?: Record<string, { option?: string; min?: number; max?: number }> }>
    for (const g of Object.values(groups)) {
      for (const [fid, v] of Object.entries(g.filters ?? {})) {
        if (v.option != null) fs[fid] = { option: String(v.option) }
        else fs[fid] = { min: v.min != null ? String(v.min) : '', max: v.max != null ? String(v.max) : '' }
      }
    }
    setFilterState(fs)
    const stats = (q['stats'] ?? []) as { type?: string; filters?: { id: string; value?: { min?: number; max?: number } }[] }[]
    const rows: AffixRow[] = []
    for (const f of stats[0]?.filters ?? []) {
      const row = statRows.find((r) => r[0] === f.id)
      if (!row) continue
      const display = (lang === 'cn' && row[4]) || (lang === 'tw' && row[3]) || row[2]
      rows.push({ statId: f.id, text: display as string, en: row[2], min: f.value?.min != null ? String(f.value.min) : '', max: f.value?.max != null ? String(f.value.max) : '' })
    }
    setAffixes(rows.length ? rows : [{ statId: null, text: '', en: '', min: '', max: '' }])
    setLogic(stats[0]?.type === 'count' ? 'count' : 'and')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill?.nonce])

  const groups = useMemo(() => {
    const map = new Map<string, FilterDef[]>()
    for (const f of lexicon.filters) {
      if (!map.has(f.group)) map.set(f.group, [])
      map.get(f.group)!.push(f)
    }
    return [...map.entries()]
  }, [])

  const setField = (id: string, patch: Partial<FilterState[string]>): void =>
    setFilterState((s) => ({ ...s, [id]: { ...s[id], ...patch } }))

  /** 已选条件摘要 chips */
  const chips = useMemo(() => {
    const out: { key: string; label: string }[] = []
    for (const [fid, v] of Object.entries(filterState)) {
      const def = lexicon.filters.find((f) => f.id === fid)
      if (!def) continue
      const title = pick(lang, def.en, def.tw, def.cn)
      if (v.option) {
        const opt = def.options?.find((o) => o.id === v.option)
        if (opt) out.push({ key: fid, label: `${title}：${pick(lang, opt.en, opt.tw, opt.cn)}` })
      } else if (v.min || v.max) {
        out.push({ key: fid, label: `${title} ${v.min || '0'}–${v.max || '∞'}` })
      }
    }
    return out
  }, [filterState, lang])

  const buildPayload = (): SearchPayload => {
    const groupFilters: Record<string, { filters: Record<string, unknown> }> = {}
    for (const [fid, v] of Object.entries(filterState)) {
      const def = lexicon.filters.find((f) => f.id === fid)
      if (!def) continue
      // 官方契约：status 是 query.status 顶层字段，不属于 filters 组（发进去会 400 Unknown filter group）
      if (def.group === 'status_filters') continue
      let value: unknown = null
      if (v.option) value = { option: v.option }
      else if (v.min || v.max) {
        const range: Record<string, number> = {}
        if (v.min) range['min'] = Number(v.min)
        if (v.max) range['max'] = Number(v.max)
        value = range
      }
      if (value == null) continue
      if (!groupFilters[def.group]) groupFilters[def.group] = { filters: {} }
      groupFilters[def.group].filters[fid] = value
    }
    const statFilters = affixes
      .filter((a) => a.statId)
      .map((a) => {
        const value: Record<string, number> = {}
        if (a.min) value['min'] = Number(a.min)
        if (a.max) value['max'] = Number(a.max)
        return { id: a.statId!, value, disabled: false }
      })
    const query: Record<string, unknown> = {
      status: { option: filterState['status']?.option || 'online' },
      stats: [{ type: logic === 'and' ? 'and' : 'count', filters: statFilters }],
      filters: groupFilters
    }
    // 官方接口只认英文名：中文输入先经词库精确转换，未命中保留原文（由 App 入口校验给出明确提示）
    if (itemName.trim()) query['name'] = translateNameInput(itemRows, itemName) ?? itemName.trim()
    if (baseType.trim()) query['type'] = translateTypeInput(itemRows, baseType) ?? baseType.trim()
    return { query, sort: { price: 'asc' } }
  }

  /** 人读摘要（搜索历史展示用） */
  const buildSummary = (): string => {
    const parts: string[] = []
    if (itemName.trim()) parts.push(itemName.trim())
    if (baseType.trim()) parts.push(baseType.trim())
    parts.push(...chips.map((c) => c.label))
    for (const a of affixes) if (a.statId) parts.push(a.text + (a.min ? ` ≥ ${a.min}` : ''))
    return parts.join('，') || '无条件搜索'
  }

  return (
    <div className="market-grid">
      <div className="filter-workspace">
        <div className="filter-ribbon">
          <strong>条件构建器</strong>
          <span>{chips.length + affixes.filter((a) => a.statId).length} 项已启用</span>
        </div>
        <div className="filters">
          <div className="base-row">
            <div className="field-row">
              <label>物品名称</label>
              <ItemInput
                field="name"
                lang={lang}
                placeholder="传奇物品名，支持中文（如：猎首）"
                value={itemName}
                onChange={setItemName}
              />
            </div>
            <div className="field-row">
              <label>基底类型</label>
              <ItemInput
                field="type"
                lang={lang}
                placeholder="基底/宝石，支持中文（如：复合弓）"
                value={baseType}
                onChange={setBaseType}
              />
            </div>
          </div>
          {groups.map(([gid, defs]) => (
            <details key={gid} className="filter-section" open>
              <summary>{GROUP_TITLES[gid] ?? gid}</summary>
              <div className="filter-body">
                {defs.map((def) => (
                  <div key={def.id} className="field-row">
                    <label>{pick(lang, def.en, def.tw, def.cn)}</label>
                    {def.options ? (
                      <Select
                        className="select"
                        value={filterState[def.id]?.option ?? ''}
                        onChange={(v) => setField(def.id, { option: v || undefined })}
                        options={[
                          { value: '', label: '任意' },
                          ...def.options.map((o) => ({ value: o.id, label: pick(lang, o.en, o.tw, o.cn) })),
                        ]}
                      />
                    ) : (
                      <div className="range-row">
                        <input
                          className="input"
                          placeholder="最小"
                          value={filterState[def.id]?.min ?? ''}
                          onChange={(e) => setField(def.id, { min: e.target.value })}
                        />
                        <span>—</span>
                        <input
                          className="input"
                          placeholder="最大"
                          value={filterState[def.id]?.max ?? ''}
                          onChange={(e) => setField(def.id, { max: e.target.value })}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </details>
          ))}
          <AffixBuilder lang={lang} statRows={statRows} affixes={affixes} setAffixes={setAffixes} logic={logic} setLogic={setLogic} />
        </div>
      </div>

      <aside className="search-summary ornate">
        <span className="corner" />
        <div className="summary-head">
          <strong>搜索摘要</strong>
        </div>
        <div className="summary-body">
          <div className="summary-block">
            <span className="summary-label">已选条件</span>
            <div className="chip-list">
              {chips.length === 0 && <span className="summary-value">尚未选择筛选条件</span>}
              {chips.map((c) => (
                <span key={c.key} className="chip">
                  {c.label}
                  <button
                    onClick={() =>
                      setFilterState((s) => {
                        const next = { ...s }
                        delete next[c.key]
                        return next
                      })
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
          <div className="summary-block">
            <span className="summary-label">词缀逻辑</span>
            <span className="summary-value">
              {affixes.filter((a) => a.statId).length
                ? `${logic.toUpperCase()}：${affixes
                    .filter((a) => a.statId)
                    .map((a) => a.text + (a.min ? ` ≥ ${a.min}` : ''))
                    .join('，')}`
                : '尚未添加词缀'}
            </span>
          </div>
        </div>
        <div className="summary-actions">
          <button
            className="btn ghost"
            onClick={() => {
              setFilterState({})
              setAffixes([{ statId: null, text: '', en: '', min: '', max: '' }])
              setItemName('')
              setBaseType('')
            }}
          >
            重置
          </button>
          <button className="btn primary" disabled={searching} onClick={() => onSearch(buildPayload(), buildSummary())}>
            {searching ? '搜索中…' : '搜索市场'}
          </button>
          <div className="summary-hint">
            快捷键 <span className="kbd">Ctrl</span> + <span className="kbd">Enter</span>
          </div>
        </div>
      </aside>
    </div>
  )
}

function AffixBuilder({
  lang,
  statRows,
  affixes,
  setAffixes,
  logic,
  setLogic
}: {
  lang: DisplayLang
  statRows: StatRow[]
  affixes: AffixRow[]
  setAffixes(rows: AffixRow[]): void
  logic: 'and' | 'count'
  setLogic(l: 'and' | 'count'): void
}): JSX.Element {
  const [focusIdx, setFocusIdx] = useState(-1)
  const [suggestions, setSuggestions] = useState<StatSuggestion[]>([])

  const update = (i: number, patch: Partial<AffixRow>): void =>
    setAffixes(affixes.map((a, j) => (j === i ? { ...a, ...patch } : a)))

  return (
    <div className="affix-builder">
      <div className="affix-head">
        <div>
          <strong>词缀条件组</strong>
          <span>支持简中 / 繁中 / English 检索</span>
        </div>
        <Select
          ariaLabel="条件逻辑"
          style={{ width: 96 }}
          value={logic}
          onChange={(v) => setLogic(v as 'and' | 'count')}
          options={[
            { value: 'and', label: 'AND' },
            { value: 'count', label: 'COUNT' },
          ]}
        />
      </div>
      <div className="affix-groups">
        <div className="affix-group">
          {affixes.map((a, i) => (
            <div key={i} className="affix-row">
              <div className="affix-input-wrap">
                <input
                  className="input"
                  placeholder="输入词缀，如：增加物理伤害 / increased physical damage"
                  value={a.text}
                  onFocus={() => {
                    setFocusIdx(i)
                    if (a.text) setSuggestions(searchStats(statRows, a.text, lang))
                  }}
                  onBlur={() => window.setTimeout(() => setFocusIdx(-1), 150)}
                  onChange={(e) => {
                    update(i, { text: e.target.value, statId: null })
                    setSuggestions(e.target.value ? searchStats(statRows, e.target.value, lang) : [])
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
                          update(i, { statId: s.id, text: s.display, en: s.en })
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
              <input className="input" placeholder="最小值" value={a.min} onChange={(e) => update(i, { min: e.target.value })} />
              <input className="input" placeholder="最大值" value={a.max} onChange={(e) => update(i, { max: e.target.value })} />
              <button
                className="icon-btn"
                aria-label="删除词缀"
                onClick={() => affixes.length > 1 && setAffixes(affixes.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </div>
          ))}
          <button
            className="btn small ghost add-affix"
            onClick={() => setAffixes([...affixes, { statId: null, text: '', en: '', min: '', max: '' }])}
          >
            + 添加词缀
          </button>
        </div>
      </div>
    </div>
  )
}

/** 物品名/基底输入：三语建议浮层（与词缀输入同模式），选中即填入官方英文名 */
function ItemInput({
  field,
  lang,
  placeholder,
  value,
  onChange
}: {
  field: 'name' | 'type'
  lang: DisplayLang
  placeholder: string
  value: string
  onChange(v: string): void
}): JSX.Element {
  const [focused, setFocused] = useState(false)
  const [suggestions, setSuggestions] = useState<ItemSuggestion[]>([])

  const refresh = (text: string): void =>
    setSuggestions(text ? searchItems(itemRows, text, lang).filter((s) => s.field === field) : [])

  return (
    <div className="affix-input-wrap">
      <input
        className="input"
        placeholder={placeholder}
        value={value}
        onFocus={() => {
          setFocused(true)
          refresh(value)
        }}
        onBlur={() => window.setTimeout(() => setFocused(false), 150)}
        onChange={(e) => {
          onChange(e.target.value)
          refresh(e.target.value)
        }}
      />
      {focused && suggestions.length > 0 && (
        <div className="suggestions">
          {suggestions.map((s) => (
            <button
              key={s.en}
              className="suggestion"
              onMouseDown={(e) => {
                e.preventDefault()
                // 输入框保留当前语言显示文本；发送时 buildPayload 静默转英文
                onChange(s.display)
                setFocused(false)
              }}
            >
              <span className="suggestion-main">
                {s.display}
                {s.base && <span className="en-fallback">{s.base}</span>}
              </span>
              <span className="suggestion-en">{s.en}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
