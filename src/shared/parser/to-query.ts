/**
 * ParsedItem → 官方搜索条件（implementation-plan §2.6 "转入主窗口/Overlay 查价"）
 * 词缀模板与官方 trade stats 文本同构（# 占位），按 scope 前缀精确匹配
 * author: wangjie
 */
import type { ParsedItem, ParsedMod } from './index'

/** 词库行：[id, type, text_en, text_tw, text_cn]（与 renderer lexicon 同构） */
export type LexStatRow = [string, string, string, string | null, string | null]

const SCOPE_TO_TYPE: Record<ParsedMod['scope'], string> = {
  implicit: 'implicit',
  explicit: 'explicit',
  rune: 'rune',
  enchant: 'enchant',
  fractured: 'fractured',
  desecrated: 'desecrated'
}

/** 单条词缀匹配 stat id；带 +# / # 容差 */
export function matchModToStat(mod: ParsedMod, rows: LexStatRow[]): string | null {
  const type = SCOPE_TO_TYPE[mod.scope]
  const candidates = [mod.template, mod.template.replace(/^\+#/, '#'), '+' + mod.template]
  for (const row of rows) {
    if (row[1] !== type) continue
    if (candidates.includes(row[2])) return row[0]
  }
  return null
}

export interface ItemQueryResult {
  payload: {
    query: Record<string, unknown>
    sort: Record<string, string>
  }
  /** 命中词缀数 / 总词缀数（UI 展示匹配度） */
  matched: number
  total: number
  /** 未匹配的词缀原文（UI 提示） */
  unmatched: string[]
}

/** 构造默认查价 payload：基底 + 稀有度 + 已命中词缀（数值取 min=实际值的 80%，查同档及更优） */
export function buildItemQuery(item: ParsedItem, rows: LexStatRow[]): ItemQueryResult {
  const filters: Record<string, unknown>[] = []
  const unmatched: string[] = []
  for (const mod of item.mods) {
    const statId = matchModToStat(mod, rows)
    if (!statId) {
      unmatched.push(mod.raw)
      continue
    }
    // 多数值词缀（Adds # to #）取均值；min 放宽到 80% 容纳同档浮动
    const v = mod.values.length ? mod.values.reduce((a, b) => a + b, 0) / mod.values.length : null
    filters.push({ id: statId, value: v != null ? { min: Math.floor(v * 0.8 * 100) / 100 } : {}, disabled: false })
  }

  const typeFilters: Record<string, unknown> = {}
  if (item.rarity === 'Unique' && item.name && item.baseType) {
    // 传奇按名称+基底精确查
    typeFilters['rarity'] = { option: 'unique' }
  } else if (['Normal', 'Magic', 'Rare'].includes(item.rarity)) {
    typeFilters['rarity'] = { option: 'nonunique' }
  }

  const query: Record<string, unknown> = {
    status: { option: 'online' },
    stats: [{ type: 'and', filters }],
    filters: { type_filters: { filters: typeFilters } }
  }
  if (item.rarity === 'Unique' && item.name) {
    query['name'] = item.name
    query['type'] = item.baseType
  } else if (item.baseType) {
    query['type'] = item.baseType
  }

  return {
    payload: { query, sort: { price: 'asc' } },
    matched: filters.length,
    total: item.mods.length,
    unmatched
  }
}

/** 收藏/搜索结果的 TradeItem 快照 → 轻量 ParsedItem（mods 文本模板化） */
export function tradeItemToParsed(item: {
  name: string
  baseType: string
  rarity: string
  ilvl: number
  implicitMods: string[]
  explicitMods: string[]
  runeMods: string[]
}): ParsedItem {
  const toMods = (lines: string[], scope: ParsedMod['scope']): ParsedMod[] =>
    lines.map((raw) => {
      const values: number[] = []
      const template = raw.replace(/-?\d+(?:\.\d+)?/g, (n) => {
        values.push(Number(n))
        return '#'
      })
      return { template, values, scope, raw }
    })
  const rarity = item.rarity.charAt(0).toUpperCase() + item.rarity.slice(1)
  return {
    itemClass: null,
    rarity,
    name: item.name !== item.baseType ? item.name : null,
    baseType: item.baseType,
    itemLevel: item.ilvl || null,
    properties: [],
    requires: null,
    mods: [...toMods(item.implicitMods, 'implicit'), ...toMods(item.runeMods, 'rune'), ...toMods(item.explicitMods, 'explicit')],
    unknown: []
  }
}
