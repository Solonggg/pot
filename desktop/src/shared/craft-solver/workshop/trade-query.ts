/**
 * 官方 trade2 双向精准查价查询构造器 & 前 10 单中位价算法（纯函数、零网络 I/O）。
 *
 * 同时支撑：
 *   - 方案 1：生成精确的官方 `pathofexile.com/trade2/search/poe2/{league}?q=...` 一键直达链接；
 *   - 方案 2：生成 `/api/trade2/search/poe2/{league}` POST 请求体，并对拉回的挂单列表做去钓鱼异常值中位价估算。
 *
 * author: wangjie
 */
import type { StartKind } from './profit-radar'

export interface TradeStatFilterSpec {
  statId: string
  min?: number
  fractured?: boolean
}

export interface TradeQueryRequest {
  league: string
  baseCode: string
  armourCat?: string | null
  itemLevel: number
  kind: 'base' | 'finished'
  startKind?: StartKind
  stats: TradeStatFilterSpec[]
}

/** game.db baseCode → 官方 trade2 category.option 规范映射 */
const BASE_TO_TRADE_CATEGORY: Record<string, string> = {
  Bow: 'weapon.bow',
  Crossbow: 'weapon.crossbow',
  Wand: 'weapon.wand',
  Staff: 'weapon.staff',
  Warstaff: 'weapon.warstaff',
  Sceptre: 'weapon.sceptre',
  'One Hand Sword': 'weapon.onesword',
  'Two Hand Sword': 'weapon.twosword',
  'One Hand Axe': 'weapon.oneaxe',
  'Two Hand Axe': 'weapon.twoaxe',
  'One Hand Mace': 'weapon.onemace',
  'Two Hand Mace': 'weapon.twomace',
  Dagger: 'weapon.dagger',
  Claw: 'weapon.claw',
  Spear: 'weapon.spear',
  Flail: 'weapon.flail',
  Quiver: 'armour.quiver',
  Focus: 'armour.focus',
  Shield: 'armour.shield',
  Buckler: 'armour.buckler',
  Helmet: 'armour.helmet',
  'Body Armour': 'armour.chest',
  Gloves: 'armour.gloves',
  Boots: 'armour.boots',
  Amulet: 'accessory.amulet',
  Ring: 'accessory.ring',
  Belt: 'accessory.belt'
}

function toTradeStatId(statId: string, fractured?: boolean): string {
  const clean = statId.replace(/^(?:explicit|fractured|desecrated)\./, '')
  if (fractured) return `fractured.${clean}`
  if (statId.startsWith('explicit.') || statId.startsWith('fractured.') || statId.startsWith('desecrated.')) {
    return statId
  }
  return `explicit.${clean}`
}

/** 构造官方 `/api/trade2/search/poe2/{league}` 请求体。 */
export function buildTrade2SearchPayload(req: TradeQueryRequest): Record<string, unknown> {
  const category = BASE_TO_TRADE_CATEGORY[req.baseCode]
  const typeFilters: Record<string, unknown> = {
    ilvl: { min: req.itemLevel }
  }
  if (category) {
    typeFilters.category = { option: category }
  }
  if (req.kind === 'base') {
    if (req.startKind === 'white') typeFilters.rarity = { option: 'normal' }
    else if (req.startKind === 'blue') typeFilters.rarity = { option: 'magic' }
    else typeFilters.rarity = { option: 'nonunique' }
  } else {
    typeFilters.rarity = { option: 'rare' }
  }

  const statFilters = req.stats
    .filter((s) => s.statId && s.statId.includes('stat_'))
    .map((s) => ({
      id: toTradeStatId(s.statId, s.fractured),
      ...(typeof s.min === 'number' ? { value: { min: s.min } } : {})
    }))

  const miscFilters: Record<string, unknown> = {
    corrupted: { option: 'false' }
  }
  if (req.kind === 'base' && req.startKind === 'fracture') {
    miscFilters.fractured_item = { option: 'true' }
  }

  const equipmentFilters: Record<string, unknown> = {}
  if (req.armourCat === 'int') equipmentFilters.es = { min: 1 }
  else if (req.armourCat === 'str') equipmentFilters.ar = { min: 1 }
  else if (req.armourCat === 'dex') equipmentFilters.ev = { min: 1 }
  else if (req.armourCat === 'dex_int') {
    equipmentFilters.ev = { min: 1 }
    equipmentFilters.es = { min: 1 }
  }

  const filters: Record<string, unknown> = {
    type_filters: { filters: typeFilters },
    misc_filters: { filters: miscFilters }
  }
  if (Object.keys(equipmentFilters).length > 0) {
    filters.equipment_filters = { filters: equipmentFilters }
  }

  return {
    query: {
      status: { option: 'available' },
      stats: [{ type: 'and', filters: statFilters }],
      filters
    },
    sort: { price: 'asc' }
  }
}

/** 构造官方浏览器一键打开链接（方案 1，无需登录直接展示精确筛选结果）。 */
export function buildTrade2WebUrl(req: TradeQueryRequest): string {
  const payload = buildTrade2SearchPayload(req)
  const league = encodeURIComponent(req.league || 'Standard')
  const q = encodeURIComponent(JSON.stringify(payload.query))
  return `https://www.pathofexile.com/trade2/search/poe2/${league}?q=${q}`
}

export interface TradeListingSample {
  amount: number
  currency: string
  priceEx: number
}

/**
 * 计算前 10 单的去钓鱼中位价（ex）：
 *   - 将各挂单折算为 ex（支持 exalted / divine / chaos / annul）；
 *   - 挂单数 ≥ 5 时自动剔除最低 1 条疑似钓鱼价与最高 1 条极端挂单，再取中位数。
 */
export function computeTradeMedianEx(
  listings: readonly { amount: number; currency: string }[],
  divinePriceEx: number,
  chaosPriceEx = 2.5
): { medianEx: number | null; samples: TradeListingSample[]; count: number } {
  const dp = divinePriceEx > 0 ? divinePriceEx : 250
  const samples: TradeListingSample[] = []
  for (const item of listings) {
    if (!item || typeof item.amount !== 'number' || !Number.isFinite(item.amount) || item.amount <= 0) continue
    const cur = (item.currency ?? '').toLowerCase()
    let mult = 0
    if (cur === 'exalted' || cur === 'ex' || cur === 'exalted orb') mult = 1
    else if (cur === 'divine' || cur === 'div' || cur === 'divine orb') mult = dp
    else if (cur === 'chaos' || cur === 'c' || cur === 'chaos orb') mult = chaosPriceEx
    else if (cur === 'mirror' || cur === 'mirror of kalandra') mult = dp * 800
    else continue
    samples.push({ amount: item.amount, currency: cur, priceEx: item.amount * mult })
  }
  if (!samples.length) return { medianEx: null, samples: [], count: 0 }

  const sorted = [...samples].sort((a, b) => a.priceEx - b.priceEx)
  const trimmed = sorted.length >= 5 ? sorted.slice(1, sorted.length - 1) : sorted
  const mid = Math.floor(trimmed.length / 2)
  const medianEx =
    trimmed.length % 2 === 1
      ? trimmed[mid].priceEx
      : (trimmed[mid - 1].priceEx + trimmed[mid].priceEx) / 2

  return {
    medianEx: Math.round(medianEx * 10) / 10,
    samples: sorted.slice(0, 10),
    count: sorted.length
  }
}
