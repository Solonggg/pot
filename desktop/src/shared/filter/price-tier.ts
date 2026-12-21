/**
 * 过滤器分档组按实时物价（poe.ninja 缓存）动态重排（纯函数，无 I/O）。
 * - 通货 / 玩法通货 / 血脉宝石 / 符文 / 碎片 / 碑牌：按条目名匹配（含 Precursor Tablet 别名映射）。
 * - 传奇按底材（uniq-base）：同一底材有多个传奇时取最高价，避免低价暗金拉低昂贵底材档位。
 * - 默认保留用户手动调整过的条目（keepManual = true）；无价格条目的物品维持原档位不降级。
 * author: wangjie
 */
import { CURRENCY_HOTFIX_ALIASES, type PricesCache } from '../prices'
import {
  TIERS,
  type FilterPriceChange,
  type FilterRebalanceResult,
  type ItemFilterConfig,
  type Rule,
  type RuleOverride,
  type Tier
} from './model'
import { RULES } from './rules'

const PRECURSOR_TABLET_RE = /^(.+)\s+Precursor Tablet$/i
const RUNE_VARIANT_BASE_RE = /^Rune(?:forged|mastered)\s+/i

/** 行情名称标准化为 PoE2 1.0.0 过滤器 BaseType。 */
export function normalizeScoutItemName(name: string): string {
  const trimmed = name.trim()
  const m = PRECURSOR_TABLET_RE.exec(trimmed)
  if (m) return `${m[1]} Tablet`
  return trimmed
}

/** 按崇高石计价与当前神圣石汇率映射 S–E 价值档位。 */
export function tierForPrice(priceEx: number, divinePrice: number): Tier {
  const div = divinePrice > 0 ? divinePrice : 100
  if (priceEx >= div) return 'S'
  if (priceEx >= Math.max(20, div * 0.2)) return 'A'
  if (priceEx >= Math.max(5, div * 0.05)) return 'B'
  if (priceEx >= 1) return 'C'
  if (priceEx >= 0.2) return 'D'
  return 'E'
}

function buildPriceMaps(cache: PricesCache): {
  currency: Map<string, number>
  uniqueByBase: Map<string, number>
} {
  const currency = new Map<string, number>()
  const uniqueByBase = new Map<string, number>()
  for (const [key, entries] of Object.entries(cache.data ?? {})) {
    const isUnique = key.startsWith('unique|')
    for (const e of entries ?? []) {
      if (!Number.isFinite(e.currentPrice) || e.currentPrice <= 0) continue
      if (isUnique) {
        if (!e.baseType || RUNE_VARIANT_BASE_RE.test(e.baseType)) continue
        const base = normalizeScoutItemName(e.baseType)
        if (!base) continue
        const prev = uniqueByBase.get(base) ?? 0
        if (e.currentPrice > prev) uniqueByBase.set(base, e.currentPrice)
      } else {
        const name = normalizeScoutItemName(e.name)
        if (!name) continue
        const prev = currency.get(name) ?? 0
        if (e.currentPrice > prev) currency.set(name, e.currentPrice)
      }
    }
  }
  for (const a of CURRENCY_HOTFIX_ALIASES) {
    if (currency.has(a.en) && !currency.has(a.legacyEn)) currency.set(a.legacyEn, currency.get(a.en)!)
    else if (currency.has(a.legacyEn) && !currency.has(a.en)) currency.set(a.en, currency.get(a.legacyEn)!)
  }
  return { currency, uniqueByBase }
}

function resolveDivinePrice(cache: PricesCache): number {
  const league = cache.meta?.leagues?.find((l) => l.value === cache.league) ?? cache.meta?.leagues?.find((l) => l.isCurrent)
  if (league && Number.isFinite(league.divinePrice) && league.divinePrice > 0) return league.divinePrice
  for (const [key, entries] of Object.entries(cache.data ?? {})) {
    if (!key.startsWith('currency|')) continue
    const div = entries?.find((e) => e.name === 'Divine Orb')
    if (div && Number.isFinite(div.currentPrice) && div.currentPrice > 0) return div.currentPrice
  }
  return 100
}

function cleanOverride(ov: RuleOverride): RuleOverride | null {
  const out = Object.fromEntries(Object.entries(ov).filter(([, v]) => v !== undefined)) as RuleOverride
  return Object.keys(out).length ? out : null
}

/**
 * 基于 poe.ninja 缓存计算所有分档组规则的新分档，返回新配置与明细变更列表。
 * 不修改传入的 config 对象。
 */
export function rebalanceFilterByPrices(
  cache: PricesCache,
  config: ItemFilterConfig,
  options?: { keepManual?: boolean; rules?: Rule[] }
): FilterRebalanceResult {
  const keepManual = options?.keepManual ?? true
  const rules = options?.rules ?? RULES
  const divinePrice = resolveDivinePrice(cache)
  const { currency, uniqueByBase } = buildPriceMaps(cache)

  const nextRules: Record<string, RuleOverride> = { ...config.rules }
  const changes: FilterPriceChange[] = []
  let pricedCount = 0
  let skippedManual = 0

  for (const rule of rules) {
    if (!rule.groups) continue
    const prevOv = config.rules[rule.id]
    const prevItems = prevOv?.items ?? {}
    // 区分上次物价自动写入的键（autoItemKeys）与用户手改的键，避免连续点击重排时自动项被锁死
    const prevAutoKeys = new Set(prevOv?.autoItemKeys ?? [])
    const manualItems: Record<string, Tier | 'hide'> = {}
    for (const [k, v] of Object.entries(prevItems)) {
      if (!prevAutoKeys.has(k)) manualItems[k] = v
    }
    const nextItems: Record<string, Tier | 'hide'> = keepManual ? { ...manualItems } : {}
    const nextAutoKeys: string[] = []
    const priceMap = rule.id === 'uniq-base' ? uniqueByBase : currency

    for (const presetTier of TIERS) {
      for (const item of rule.groups[presetTier] ?? []) {
        const priceEx = priceMap.get(item)
        if (priceEx === undefined) continue
        if (keepManual && Object.prototype.hasOwnProperty.call(manualItems, item)) {
          skippedManual++
          continue
        }
        pricedCount++
        const nextTier = tierForPrice(priceEx, divinePrice)
        const prevTier = prevItems[item] ?? presetTier
        if (nextTier !== presetTier) {
          nextItems[item] = nextTier
          nextAutoKeys.push(item)
        } else {
          delete nextItems[item]
        }
        if (nextTier !== prevTier) {
          changes.push({ ruleId: rule.id, item, from: prevTier, to: nextTier, priceEx })
        }
      }
    }

    const nextOv = cleanOverride({
      ...prevOv,
      items: Object.keys(nextItems).length ? nextItems : undefined,
      autoItemKeys: nextAutoKeys.length ? nextAutoKeys : undefined
    })
    if (nextOv) nextRules[rule.id] = nextOv
    else delete nextRules[rule.id]
  }

  changes.sort((a, b) => b.priceEx - a.priceEx || a.item.localeCompare(b.item))

  return {
    ok: true,
    league: cache.league,
    syncedAt: cache.syncedAt,
    divinePrice,
    pricedCount,
    skippedManual,
    changes,
    nextConfig: { ...config, rules: nextRules }
  }
}
