import { useEffect, useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { modifier, itemRows, pick, type FilterDef } from '../modifier'
import { translateNameInput, translateTypeInput } from '../modifier/items'
import type { DisplayLang, StatRow } from '../modifier/match'
import type { SearchPayload, SearchResult, TradeError, TradeItem } from '@shared/trade'
import { ItemInput } from './market/ItemInput'
import { AffixBuilder, emptyGroup, emptyRow, type AffixRow, type StatGroup, type StatLogic } from './market/AffixBuilder'
import { ResultsView } from './ResultsView'
import { t } from '../i18n'

/** 筛选分区显示名已移至 i18n：market.group.<gid>（与 game.db filter 表对照） */

/**
 * 左栏属性分区纵向堆叠顺序（对齐官方交易站左栏组序）：
 * type_filters(物品类别与稀有度) → equipment_filters(装备属性) → req_filters(等级与属性需求)
 * → map_filters(换界石与地图) → misc_filters(杂项) → trade_filters(交易筛选)
 */
const GROUP_ORDER = ['type_filters', 'equipment_filters', 'req_filters', 'map_filters', 'misc_filters', 'trade_filters']

/** 默认展开的分区（type/equipment/req/trade），map/misc 默认折叠 */
const DEFAULT_OPEN = ['type_filters', 'equipment_filters', 'req_filters', 'trade_filters']

/** 选项型过滤器改 chip 单选的阈值：真实选项 ≤6 用 chip 标签组（省空间、所见即所得），
    更多选项（category 64 / indexed 10 / price 12）保留下拉 */
const CHIP_OPTION_MAX = 6

/** chip 组候选：剔除「任意」语义选项——空 id（Select 场景由统一「任意」项承担）与显式 any
    （chip 场景不选即任意，与 any 等价）。 */
function chipOptions(def: FilterDef): { id: string; en: string; tw: string | null; cn: string | null }[] {
  return (def.options ?? []).filter((o) => o.id !== '' && o.id !== 'any')
}

interface FilterState {
  [filterId: string]: { option?: string; min?: string; max?: string }
}

/** 内联结果区缺省值（独立渲染时不需要结果交互，如单测） */
const EMPTY_FAVORED: Set<string> = new Set()
const noop = (): void => {}

export function MarketView({
  lang,
  statRows,
  onSearch,
  searching,
  prefill,
  result = null,
  tradeError = null,
  favoredIds = EMPTY_FAVORED,
  loadingMore = false,
  onLoadMore = noop,
  onToggleFavorite = noop,
  onBuy = noop
}: {
  lang: DisplayLang
  /** 校准叠加后的词库行（App 提供） */
  statRows: StatRow[]
  onSearch(payload: SearchPayload, summary: string): void
  searching: boolean
  /** 历史/收藏一键回填（nonce 区分多次触发） */
  prefill: { payload: SearchPayload; nonce: number } | null
  /** 内联结果区（可选）：搜索后不跳转，结果就地展示在条件下方 */
  result?: SearchResult | null
  tradeError?: TradeError | null
  favoredIds?: Set<string>
  loadingMore?: boolean
  onLoadMore?(): void
  onToggleFavorite?(item: TradeItem): void
  onBuy?(item: TradeItem): void
}): JSX.Element {
  // 卖家状态默认「即刻购买」(securable)，顶层 query.status 常驻字段
  const [filterState, setFilterState] = useState<FilterState>({ status: { option: 'securable' } })
  // 词缀条件组：多组构建器，初始一组（and + 一空行）
  const [groups, setGroups] = useState<StatGroup[]>([emptyGroup()])
  const [itemName, setItemName] = useState('')
  const [baseType, setBaseType] = useState('')
  // 隐藏筛选开关（对齐官方 Hide Filters）：收起时仅藏两大栏，顶行物品名等保留
  const [filtersOpen, setFiltersOpen] = useState(true)
  // 整体折叠（本项目自研）：点「搜索」后把整个查询条件区收为一根摘要条（省纵向空间给结果），点「展开」恢复
  const [collapsed, setCollapsed] = useState(false)
  // 中英标点差异（摘要/已选条件拼接用）
  const colon = lang === 'en' ? ': ' : '：'
  const sep = lang === 'en' ? ', ' : '，'

  // 回填：payload 反解析为表单状态
  useEffect(() => {
    if (!prefill) return
    const q = prefill.payload.query as Record<string, unknown>
    setItemName(typeof q['name'] === 'string' ? (q['name'] as string) : '')
    setBaseType(typeof q['type'] === 'string' ? (q['type'] as string) : '')
    const fs: FilterState = {}
    const st = (q['status'] as { option?: string } | undefined)?.option
    if (st) fs['status'] = { option: st }
    const filterGroups = (q['filters'] ?? {}) as Record<string, { filters?: Record<string, { option?: string; min?: number; max?: number }> }>
    for (const g of Object.values(filterGroups)) {
      for (const [fid, v] of Object.entries(g.filters ?? {})) {
        if (v.option != null) fs[fid] = { option: String(v.option) }
        else fs[fid] = { min: v.min != null ? String(v.min) : '', max: v.max != null ? String(v.max) : '' }
      }
    }
    setFilterState(fs)
    // stats 数组逐组还原（全量，不再只取 stats[0]）
    const stats = (q['stats'] ?? []) as { type?: string; value?: { min?: number }; filters?: { id: string; value?: { min?: number; max?: number } }[] }[]
    const restored: StatGroup[] = []
    for (const s of stats) {
      const rows: AffixRow[] = []
      for (const f of s.filters ?? []) {
        const row = statRows.find((r) => r[0] === f.id)
        if (!row) continue
        const display = (lang === 'cn' && row[4]) || (lang === 'tw' && row[3]) || row[2]
        rows.push({ statId: f.id, type: row[1] as string, text: display as string, en: row[2], min: f.value?.min != null ? String(f.value.min) : '', max: f.value?.max != null ? String(f.value.max) : '' })
      }
      const logic: StatLogic = s.type === 'count' ? 'count' : s.type === 'not' ? 'not' : 'and'
      restored.push({ logic, countMin: logic === 'count' && s.value?.min != null ? String(s.value.min) : '1', rows: rows.length ? rows : [emptyRow()] })
    }
    setGroups(restored.length ? restored : [emptyGroup()])
    // 历史/收藏一键回填后展开条件区，便于查看与二次编辑
    setCollapsed(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill?.nonce])

  const filterGroups = useMemo(() => {
    const map = new Map<string, FilterDef[]>()
    for (const f of modifier.filters) {
      if (!map.has(f.group)) map.set(f.group, [])
      map.get(f.group)!.push(f)
    }
    return map
  }, [])

  /** 卖家状态下拉定义（提到顶部常驻，不再随其它分区折叠） */
  const statusDef = useMemo(() => modifier.filters.find((f) => f.group === 'status_filters'), [])

  const setField = (id: string, patch: Partial<FilterState[string]>): void =>
    setFilterState((s) => ({ ...s, [id]: { ...s[id], ...patch } }))

  /** 属性需求「0」快捷的适用字段（力/敏/智，不含等级）。实测官方 API：单/双属性 max=0 可正常命中
     （缺失的单项按 0 处理），但三属性同时 0 是死查询（完全无属性需求的物品不被 req 过滤器命中，
     全联盟 0 条）——故做成逐属性 toggle，玩家按流派自由组合（如堆智流 力0+敏0）。 */
  const ATTR_REQ_IDS = new Set(['str', 'dex', 'int'])

  /** 已选条件摘要 chips */
  const chips = useMemo(() => {
    const out: { key: string; label: string }[] = []
    for (const [fid, v] of Object.entries(filterState)) {
      const def = modifier.filters.find((f) => f.id === fid)
      if (!def) continue
      // 卖家状态在顶部下拉常驻可见，不计入已选条件摘要
      if (def.group === 'status_filters') continue
      const title = pick(lang, def.en, def.tw, def.cn)
      if (v.option) {
        const opt = def.options?.find((o) => o.id === v.option)
        if (opt) out.push({ key: fid, label: `${title}${colon}${pick(lang, opt.en, opt.tw, opt.cn)}` })
      } else if (v.min || v.max) {
        out.push({ key: fid, label: `${title} ${v.min || '0'}–${v.max || '∞'}` })
      }
    }
    return out
  }, [filterState, lang, colon])

  const buildPayload = (): SearchPayload => {
    const groupFilters: Record<string, { filters: Record<string, unknown> }> = {}
    for (const [fid, v] of Object.entries(filterState)) {
      const def = modifier.filters.find((f) => f.id === fid)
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
    // 每个词缀组独立下发；全空行的组不下发。官方 stat group：and 全中 / not 全不中 / count 至少命中 value.min 条
    const statGroups = groups
      .map((g) => {
        const filters = g.rows
          .filter((a) => a.statId)
          .map((a) => {
            const value: Record<string, number> = {}
            if (a.min) value['min'] = Number(a.min)
            if (a.max) value['max'] = Number(a.max)
            return { id: a.statId!, value, disabled: false }
          })
        const out: Record<string, unknown> = { type: g.logic, filters }
        if (g.logic === 'count') out['value'] = { min: Number(g.countMin) || 1 }
        return { out, hasFilters: filters.length > 0 }
      })
      .filter((g) => g.hasFilters)
      .map((g) => g.out)
    // 官方契约允许空 filters：至少保证 stats 数组有一个空 and 组
    const stats = statGroups.length ? statGroups : [{ type: 'and', filters: [] }]
    const query: Record<string, unknown> = {
      status: { option: filterState['status']?.option || 'securable' },
      stats,
      filters: groupFilters
    }
    // 官方接口只认英文名：中文输入先经词库精确转换，未命中保留原文（由 App 入口校验给出明确提示）
    if (itemName.trim()) query['name'] = translateNameInput(itemRows, itemName) ?? itemName.trim()
    if (baseType.trim()) query['type'] = translateTypeInput(itemRows, baseType) ?? baseType.trim()
    return { query, sort: { price: 'asc' } }
  }

  /** 一组词缀的人读片段（逻辑前缀 + 词缀名与 min 拼接） */
  const groupSummary = (g: StatGroup): string => {
    const named = g.rows.filter((a) => a.statId)
    if (!named.length) return ''
    const prefix = g.logic === 'not' ? t('market.summaryExclude', lang) : g.logic === 'count' ? t('market.summaryCount', lang, { n: Number(g.countMin) || 1 }) : ''
    return named.map((a) => prefix + a.text + (a.min ? ` ≥ ${a.min}` : '')).join(sep)
  }

  /** 人读摘要（搜索历史展示用）：逐组拼接，多组以「;」分隔 */
  const buildSummary = (): string => {
    const parts: string[] = []
    if (itemName.trim()) parts.push(itemName.trim())
    if (baseType.trim()) parts.push(baseType.trim())
    parts.push(...chips.map((c) => c.label))
    const groupParts = groups.map(groupSummary).filter(Boolean)
    if (groupParts.length) parts.push(groupParts.join('; '))
    return parts.join(sep) || t('market.noCondition', lang)
  }

  const namedAffixCount = groups.reduce((n, g) => n + g.rows.filter((a) => a.statId).length, 0)
  const enabledCount = chips.length + namedAffixCount
  // 顶部 chip：逐组拼接，组间用「;」并标注逻辑前缀（复用 groupSummary）
  const affixSummary = namedAffixCount
    ? groups.map(groupSummary).filter(Boolean).join('; ')
    : ''
  const resetAll = (): void => {
    setFilterState({ status: { option: 'securable' } })
    setGroups([emptyGroup()])
    setItemName('')
    setBaseType('')
  }
  // 搜索：下发查询后整体折叠条件区为摘要条（结果就地展示于下方）；再次搜索前先「展开」编辑
  const doSearch = (): void => {
    onSearch(buildPayload(), buildSummary())
    setCollapsed(true)
  }

  return (
    <div className="market-page">
      {/* 顶部操作条：搜索摘要 + 操作，独占一行常驻，避免与条件区争抢纵向空间 */}
      <div className="search-bar ornate">
        <span className="corner" />
        <div className="search-bar-info">
          <div className="search-bar-head">
            <strong>{t('market.searchConditions', lang)}</strong>
            <span className="enabled-count">{t('market.enabledCount', lang, { n: enabledCount })}</span>
          </div>
          <div className="chip-list">
            {/* 折叠态额外把物品名/基底并入摘要（展开态它们已在下方输入框显式可见） */}
            {collapsed && itemName.trim() && <span className="chip readonly">{itemName.trim()}</span>}
            {collapsed && baseType.trim() && <span className="chip readonly">{baseType.trim()}</span>}
            {enabledCount === 0 && !itemName.trim() && !baseType.trim() && (
              <span className="summary-value faint">{t('market.emptyHint', lang)}</span>
            )}
            {chips.map((c) => (
              <span key={c.key} className="chip">
                {c.label}
                <button
                  aria-label={t('market.removeCondition', lang)}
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
            {affixSummary && <span className="chip readonly">{affixSummary}</span>}
          </div>
        </div>
        <div className="search-bar-actions">
          {collapsed ? (
            // 折叠态：仅一枚「展开」按钮，条件区已收为上方摘要
            <button className="btn primary" onClick={() => setCollapsed(false)}>
              {t('market.expandConditions', lang)}
            </button>
          ) : (
            <>
              <span className="search-bar-hint">
                <span className="kbd">Ctrl</span> + <span className="kbd">Enter</span>
              </span>
              {/* 隐藏筛选开关（对齐官方 Hide Filters），置于重置按钮左侧 */}
              <button className="btn ghost" onClick={() => setFiltersOpen((o) => !o)}>
                {filtersOpen ? t('market.hideFilters', lang) : t('market.showFilters', lang)}
              </button>
              <button className="btn ghost" onClick={resetAll}>
                {t('market.reset', lang)}
              </button>
              <button className="btn primary" disabled={searching} onClick={doSearch}>
                {searching ? t('market.searching', lang) : t('market.search', lang)}
              </button>
            </>
          )}
        </div>
      </div>

      {/* 条件区：顶行（物品名/基底/卖家状态）常驻；其下两大栏（左属性分区堆叠 / 右词缀多组），收起时仅藏两大栏。
          折叠态（点搜后）整块隐藏，仅留上方摘要条 */}
      {!collapsed && (
      <div className="filters-pane">
        <div className="filters">
          <div className="base-row">
            <div className="field-row">
              <label>{t('market.itemName', lang)}</label>
              <ItemInput
                field="name"
                lang={lang}
                placeholder={t('market.itemNamePlaceholder', lang)}
                value={itemName}
                onChange={setItemName}
              />
            </div>
            <div className="field-row">
              <label>{t('market.itemType', lang)}</label>
              <ItemInput
                field="type"
                lang={lang}
                placeholder={t('market.itemTypePlaceholder', lang)}
                value={baseType}
                onChange={setBaseType}
              />
            </div>
            <div className="field-row">
              <label>{t('market.sellerStatus', lang)}</label>
              <Select
                className="select"
                value={filterState['status']?.option ?? 'securable'}
                onChange={(v) => setField('status', { option: v })}
                options={(statusDef?.options ?? []).map((o) => ({ value: o.id, label: pick(lang, o.en, o.tw, o.cn) }))}
              />
            </div>
          </div>
          {filtersOpen && (
            <div className="filters-two-col">
              {/* 左栏：六个属性分区纵向堆叠（官方组序） */}
              <div className="filters-left">
                {GROUP_ORDER.map((gid) => {
                  const defs = filterGroups.get(gid)
                  if (!defs) return null
                  return (
                    <details key={gid} className="filter-section" open={DEFAULT_OPEN.includes(gid)}>
                      <summary>{t(`market.group.${gid}`, lang)}</summary>
                      <div className="filter-body">
                        {defs.map((def) => {
                          // req_filters 分区所有 range-row 统一 has-zero 四列栅格（含等级行），使右缘对齐
                          const inReq = gid === 'req_filters'
                          // 仅力/敏/智渲染「0」快捷按钮；等级行渲染空占位补齐第四列
                          const showZero = inReq && ATTR_REQ_IDS.has(def.id)
                          const chips = def.options ? chipOptions(def) : []
                          const asChips = def.options != null && chips.length > 0 && chips.length <= CHIP_OPTION_MAX
                          // 独占整行：保留下拉的选项型（选项多）+ chip 数超过 3 的 chip 组（如稀有度）
                          const full = def.options != null && (!asChips || chips.length > 3)
                          return (
                            <div key={def.id} className={`field-row${full ? ' full' : ''}`}>
                              <label>{pick(lang, def.en, def.tw, def.cn)}</label>
                              {asChips ? (
                                <div
                                  className="chip-list filter-chips"
                                  role="radiogroup"
                                  aria-label={pick(lang, def.en, def.tw, def.cn)}
                                >
                                  {chips.map((o) => {
                                    const on = filterState[def.id]?.option === o.id
                                    return (
                                      <button
                                        key={o.id}
                                        type="button"
                                        className="chip"
                                        role="radio"
                                        aria-checked={on}
                                        aria-pressed={on}
                                        // 再点已选 chip 取消选择 = 任意（不下发该过滤器）
                                        onClick={() => setField(def.id, { option: on ? undefined : o.id })}
                                      >
                                        {pick(lang, o.en, o.tw, o.cn)}
                                      </button>
                                    )
                                  })}
                                </div>
                              ) : def.options ? (
                                <Select
                                  className="select"
                                  value={filterState[def.id]?.option ?? ''}
                                  onChange={(v) => setField(def.id, { option: v || undefined })}
                                  options={[
                                    { value: '', label: t('market.any', lang) },
                                    // 官方选项里的空 id 原生「任何」与我们统一合成的「任意」重复（两者 value 均空串），过滤掉空 id 保留统一项
                                    ...def.options
                                      .filter((o) => o.id !== '')
                                      .map((o) => ({ value: o.id, label: pick(lang, o.en, o.tw, o.cn) }))
                                  ]}
                                />
                              ) : (
                                <div className={`range-row${inReq ? ' has-zero' : ''}`}>
                                  <input
                                    className="input"
                                    placeholder={t('market.min', lang)}
                                    value={filterState[def.id]?.min ?? ''}
                                    onChange={(e) => setField(def.id, { min: e.target.value })}
                                  />
                                  <span>—</span>
                                  <input
                                    className="input"
                                    placeholder={t('market.max', lang)}
                                    value={filterState[def.id]?.max ?? ''}
                                    onChange={(e) => setField(def.id, { max: e.target.value })}
                                  />
                                  {showZero ? (
                                    <button
                                      type="button"
                                      className={`quick-zero${filterState[def.id]?.max === '0' ? ' active' : ''}`}
                                      title={t('market.quickZeroTip', lang)}
                                      onClick={() => setField(def.id, { max: filterState[def.id]?.max === '0' ? '' : '0' })}
                                    >
                                      0
                                    </button>
                                  ) : inReq ? (
                                    // 等级行占位：补齐第四列，使输入框右缘与力/敏/智行对齐
                                    <span aria-hidden="true" />
                                  ) : null}
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </details>
                  )
                })}
              </div>
              {/* 右栏：词缀条件多组构建器 */}
              <div className="filters-right">
                <AffixBuilder lang={lang} statRows={statRows} groups={groups} setGroups={setGroups} />
              </div>
            </div>
          )}
        </div>
      </div>
      )}

      {/* 结果区：搜索后就地展示，无需跳转；修改条件随时可见 */}
      <div className="market-results">
        <ResultsView
          lang={lang}
          result={result}
          error={tradeError}
          favoredIds={favoredIds}
          loadingMore={loadingMore}
          onLoadMore={onLoadMore}
          onToggleFavorite={onToggleFavorite}
          onBuy={onBuy}
        />
      </div>
    </div>
  )
}
