/**
 * 查价器官方 trade2 查询构造与去钓鱼价格分布统计（纯函数、零网络/Electron 依赖）。
 * author: wangjie
 */
import type {
  ParsedPriceItem,
  PriceCheckConfig,
  PriceCheckEquipmentFilter,
  PriceCheckListing,
  PriceCheckModFilter,
  PriceCheckQueryInput
} from './types'

/** 根据解析出的物品与用户配置，生成查价面板初始筛选态。 */
export function buildInitialPriceCheckQuery(
  item: ParsedPriceItem,
  config: PriceCheckConfig,
  league: string
): PriceCheckQueryInput {
  const stats: PriceCheckModFilter[] = []
  for (const m of item.mods) {
    if (!m.matched || !m.statId) continue
    stats.push({
      uid: m.uid,
      statId: m.statId,
      enabled: m.defaultSelected,
      ...(m.defaultMin !== undefined ? { min: m.defaultMin } : {}),
      ...(m.defaultMax !== undefined ? { max: m.defaultMax } : {})
    })
  }
  for (const pm of item.pseudoMods) {
    if (!pm.matched || !pm.statId) continue
    stats.push({
      uid: pm.uid,
      statId: pm.statId,
      enabled: pm.defaultSelected,
      ...(pm.defaultMin !== undefined ? { min: pm.defaultMin } : {})
    })
  }

  const equipment: PriceCheckEquipmentFilter = {}
  const relax = Math.max(0.5, 1 - config.relaxPct / 100)
  if (item.rarity !== 'unique') {
    if (item.combat.dps && item.combat.dps >= 200) {
      equipment.dps = { enabled: item.combat.dps >= 350, min: Math.floor(item.combat.dps * relax) }
    }
    if (item.combat.pdps && item.combat.pdps >= 150) {
      equipment.pdps = { enabled: false, min: Math.floor(item.combat.pdps * relax) }
    }
    if (item.combat.edps && item.combat.edps >= 150) {
      equipment.edps = { enabled: false, min: Math.floor(item.combat.edps * relax) }
    }
    if (item.combat.armour && item.combat.armour >= 150) {
      equipment.ar = { enabled: false, min: Math.floor(item.combat.armour * relax) }
    }
    if (item.combat.evasion && item.combat.evasion >= 150) {
      equipment.ev = { enabled: false, min: Math.floor(item.combat.evasion * relax) }
    }
    if (item.combat.es && item.combat.es >= 80) {
      equipment.es = { enabled: false, min: Math.floor(item.combat.es * relax) }
    }
    if (item.combat.spirit && item.combat.spirit >= 30) {
      equipment.spirit = { enabled: item.combat.spirit >= 60, min: Math.floor(item.combat.spirit * relax) }
    }
  }
  if (item.runeSockets && item.runeSockets >= 2) {
    equipment.runeSockets = { enabled: item.rarity === 'unique' && item.runeSockets >= 2, min: item.runeSockets }
  }

  const isGem = item.rarity === 'gem' || (item.tradeCategory?.startsWith('gem.') ?? false)
  const isUncutGem = !!(item.baseTypeEn && /^Uncut\s+(?:Skill|Support|Spirit)\s+Gem$/i.test(item.baseTypeEn))

  return {
    league: league || 'Standard',
    status: config.defaultStatus,
    collapse: config.collapseByAccount,
    rarity: item.rarity,
    nameEn: item.nameEn,
    baseTypeEn: item.baseTypeEn,
    useBaseType: item.defaultUseBaseType,
    tradeCategory: item.tradeCategory,
    ...(item.defaultIlvlMin != null ? { ilvlMin: item.defaultIlvlMin } : {}),
    ...(isGem && item.quality != null && item.quality >= 15 ? { qualityMin: item.quality } : {}),
    ...((isGem || isUncutGem) && item.gemLevel != null && item.gemLevel > 1 ? { gemLevelMin: item.gemLevel } : {}),
    ...(isGem && item.gemSockets != null && item.gemSockets >= 4 ? { gemSocketsMin: item.gemSockets } : {}),
    ...(item.areaLevel != null && (item.tradeCategory === 'map.barya' || item.tradeCategory === 'map.ultimatum' || item.tradeCategory === 'map.logbook')
      ? { areaLevelMin: item.areaLevel }
      : {}),
    ...(item.waystoneTier != null ? { waystoneTierMin: item.waystoneTier } : {}),
    ...(item.unidentified ? { unidentified: true } : {}),
    ...(item.unidentified && item.unidentifiedTier != null ? { unidentifiedTierMin: item.unidentifiedTier } : {}),
    corrupted: item.defaultCorruptedFilter,
    sanctified: item.sanctified ? 'true' : 'any',
    twiceCorrupted: item.twiceCorrupted ? 'true' : 'any',
    fractured: item.fractured && item.rarity !== 'unique' ? 'true' : 'any',
    mutated: item.mutated ? 'true' : 'any',
    mirrored: item.mirrored ? 'true' : 'any',
    ...(Object.keys(equipment).length > 0 ? { equipment } : {}),
    stats
  }
}

/** 构造官方 `/api/trade2/search/poe2/{league}` POST JSON 请求体。 */
export function buildTrade2PriceCheckPayload(input: PriceCheckQueryInput): {
  query: Record<string, unknown>
  sort: { price: 'asc' }
} {
  const query: Record<string, unknown> = {
    status: { option: input.status || 'securable' }
  }

  if (input.rarity === 'unique' && input.nameEn) {
    query.name = input.nameEn
    if (input.useBaseType && input.baseTypeEn) {
      query.type = input.baseTypeEn
    }
  } else if (input.useBaseType && input.baseTypeEn) {
    query.type = input.baseTypeEn
  }

  const statFilters = input.stats
    .filter((s) => s.enabled && s.statId)
    .map((s) => {
      const value: Record<string, number> = {}
      if (typeof s.min === 'number' && Number.isFinite(s.min)) value.min = s.min
      if (typeof s.max === 'number' && Number.isFinite(s.max)) value.max = s.max
      return {
        id: s.statId,
        ...(Object.keys(value).length > 0 ? { value } : {})
      }
    })

  query.stats = [{ type: 'and', filters: statFilters }]

  const typeFilters: Record<string, unknown> = {}
  if (!query.type && !query.name && input.tradeCategory) {
    typeFilters.category = { option: input.tradeCategory }
  }
  if (input.rarity === 'unique') {
    typeFilters.rarity = { option: 'unique' }
  } else if (input.rarity === 'rare' || input.rarity === 'magic' || input.rarity === 'normal') {
    if (!input.useBaseType || input.tradeCategory?.startsWith('weapon.') || input.tradeCategory?.startsWith('armour.') || input.tradeCategory?.startsWith('accessory.') || input.tradeCategory === 'jewel') {
      typeFilters.rarity = { option: input.rarity === 'rare' ? 'rare' : 'nonunique' }
    }
  }
  if (typeof input.ilvlMin === 'number' && Number.isFinite(input.ilvlMin) && input.ilvlMin > 0) {
    typeFilters.ilvl = { min: input.ilvlMin }
  }
  if (typeof input.qualityMin === 'number' && Number.isFinite(input.qualityMin) && input.qualityMin > 0) {
    typeFilters.quality = { min: input.qualityMin }
  }

  const equipFilters: Record<string, unknown> = {}
  const eq = input.equipment
  if (eq) {
    if (eq.dps?.enabled && eq.dps.min != null) equipFilters.dps = { min: eq.dps.min }
    if (eq.pdps?.enabled && eq.pdps.min != null) equipFilters.pdps = { min: eq.pdps.min }
    if (eq.edps?.enabled && eq.edps.min != null) equipFilters.edps = { min: eq.edps.min }
    if (eq.crit?.enabled && eq.crit.min != null) equipFilters.crit = { min: eq.crit.min }
    if (eq.aps?.enabled && eq.aps.min != null) equipFilters.aps = { min: eq.aps.min }
    if (eq.ar?.enabled && eq.ar.min != null) equipFilters.ar = { min: eq.ar.min }
    if (eq.ev?.enabled && eq.ev.min != null) equipFilters.ev = { min: eq.ev.min }
    if (eq.es?.enabled && eq.es.min != null) equipFilters.es = { min: eq.es.min }
    if (eq.block?.enabled && eq.block.min != null) equipFilters.block = { min: eq.block.min }
    if (eq.spirit?.enabled && eq.spirit.min != null) equipFilters.spirit = { min: eq.spirit.min }
    if (eq.runeSockets?.enabled && eq.runeSockets.min != null) equipFilters.rune_sockets = { min: eq.runeSockets.min }
  }

  const mapFilters: Record<string, unknown> = {}
  if (typeof input.waystoneTierMin === 'number' && Number.isFinite(input.waystoneTierMin) && input.waystoneTierMin > 0) {
    mapFilters.map_tier = { min: input.waystoneTierMin }
  }
  if (typeof input.waystoneRevivesMin === 'number' && Number.isFinite(input.waystoneRevivesMin)) {
    mapFilters.map_revives = { min: input.waystoneRevivesMin }
  }

  const miscFilters: Record<string, unknown> = {}
  if (typeof input.gemLevelMin === 'number' && Number.isFinite(input.gemLevelMin) && input.gemLevelMin > 0) {
    miscFilters.gem_level = { min: input.gemLevelMin }
  }
  if (typeof input.gemSocketsMin === 'number' && Number.isFinite(input.gemSocketsMin) && input.gemSocketsMin > 0) {
    miscFilters.gem_sockets = { min: input.gemSocketsMin }
  }
  if (typeof input.areaLevelMin === 'number' && Number.isFinite(input.areaLevelMin) && input.areaLevelMin > 0) {
    miscFilters.area_level = { min: input.areaLevelMin }
  }
  if (input.unidentified) {
    miscFilters.identified = { option: 'false' }
    if (typeof input.unidentifiedTierMin === 'number' && Number.isFinite(input.unidentifiedTierMin)) {
      miscFilters.unidentified_tier = { min: input.unidentifiedTierMin }
    }
  }
  if (input.corrupted !== 'any') miscFilters.corrupted = { option: input.corrupted }
  if (input.sanctified !== 'any') miscFilters.sanctified = { option: input.sanctified }
  if (input.twiceCorrupted !== 'any') miscFilters.twice_corrupted = { option: input.twiceCorrupted }
  if (input.fractured !== 'any') miscFilters.fractured_item = { option: input.fractured }
  if (input.mutated !== 'any') miscFilters.mutated = { option: input.mutated }
  if (input.mirrored !== 'any') miscFilters.mirrored = { option: input.mirrored }

  const tradeFilters: Record<string, unknown> = {}
  if (input.collapse) tradeFilters.collapse = { option: 'true' }

  const filters: Record<string, unknown> = {}
  if (Object.keys(typeFilters).length > 0) filters.type_filters = { filters: typeFilters }
  if (Object.keys(equipFilters).length > 0) filters.equipment_filters = { filters: equipFilters }
  if (Object.keys(mapFilters).length > 0) filters.map_filters = { filters: mapFilters }
  if (Object.keys(miscFilters).length > 0) filters.misc_filters = { filters: miscFilters }
  if (Object.keys(tradeFilters).length > 0) filters.trade_filters = { filters: tradeFilters }

  if (Object.keys(filters).length > 0) query.filters = filters

  return {
    query,
    sort: { price: 'asc' }
  }
}

/** 构造带无状态 ID 的官方 PoE2 市集直达 URL。 */
export function buildPriceCheckWebUrl(
  league: string,
  payload: { query: Record<string, unknown>; sort?: Record<string, string> },
  encodeQueryId?: (queryObj: unknown) => string,
  searchId?: string | null
): string {
  const encLeague = encodeURIComponent(league || 'Standard')
  if (searchId) {
    return `https://www.pathofexile.com/trade2/search/poe2/${encLeague}/${encodeURIComponent(searchId)}`
  }
  if (encodeQueryId) {
    return `https://www.pathofexile.com/trade2/search/poe2/${encLeague}/${encodeURIComponent(encodeQueryId(payload.query))}`
  }
  return `https://www.pathofexile.com/trade2/search/poe2/${encLeague}?q=${encodeURIComponent(JSON.stringify(payload))}`
}

/** 将官方 trade2 挂单通货折算为崇高石（ex）与神圣石（div）。 */
export function convertTradeCurrencyToEx(
  amount: number,
  currency: string,
  divinePriceEx: number,
  chaosPriceEx: number
): number | null {
  if (!Number.isFinite(amount) || amount <= 0) return null
  const dp = divinePriceEx > 0 ? divinePriceEx : 250
  const cp = chaosPriceEx > 0 ? chaosPriceEx : 2.5
  const c = (currency || '').trim().toLowerCase()
  if (c === 'exalted' || c === 'ex' || c === 'exalted orb') return amount
  if (c === 'divine' || c === 'div' || c === 'divine orb') return amount * dp
  if (c === 'chaos' || c === 'c' || c === 'chaos orb') return amount * cp
  if (c === 'annul' || c === 'orb of annulment') return amount * cp * 2
  if (c === 'regal' || c === 'regal orb') return amount * 0.25
  if (c === 'alch' || c === 'alchemy' || c === 'orb of alchemy') return amount * 0.3
  if (c === 'vaal' || c === 'vaal orb') return amount * 0.5
  if (c === 'aug' || c === 'transmute') return amount * 0.05
  if (c === 'mirror' || c === 'mirror of kalandra') return amount * dp * 800
  return null
}

/** 格式化单笔通货报价简写（如 `12 div`、`45 ex`、`2 chaos`）。 */
export function formatTradeCurrencyShort(amount: number, currency: string): string {
  const numStr = Number.isInteger(amount) ? String(amount) : amount.toFixed(1).replace(/\.0$/, '')
  const c = (currency || '').toLowerCase()
  if (c === 'divine' || c === 'div') return `${numStr} div`
  if (c === 'exalted' || c === 'ex') return `${numStr} ex`
  if (c === 'chaos') return `${numStr} c`
  if (c === 'mirror') return `${numStr} mir`
  if (c === 'annul') return `${numStr} annul`
  if (c === 'vaal') return `${numStr} vaal`
  if (c === 'regal') return `${numStr} regal`
  if (c === 'alch') return `${numStr} alch`
  return `${numStr} ${currency}`
}

/**
 * 计算前 N 条挂单的去钓鱼分布（min / P25 / trimmed median / P75）：
 *   - 挂单 ≥ 5 条时自动剔除最低 1 条疑似压价钓鱼与最高 1 条离群高价再算中位价。
 */
export function computePriceDistribution(
  listings: readonly Pick<PriceCheckListing, 'priceEx'>[],
  divinePriceEx: number
): {
  medianEx: number | null
  medianDiv: number | null
  minEx: number | null
  minDiv: number | null
  p25Ex: number | null
  p75Ex: number | null
} {
  const vals = listings
    .map((l) => l.priceEx)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b)

  if (!vals.length) {
    return { medianEx: null, medianDiv: null, minEx: null, minDiv: null, p25Ex: null, p75Ex: null }
  }

  const dp = divinePriceEx > 0 ? divinePriceEx : 250
  const toDiv = (ex: number): number => {
    const raw = ex / dp
    return raw >= 10 ? Math.round(raw * 10) / 10 : Math.round(raw * 100) / 100
  }
  const quantile = (arr: number[], q: number): number => {
    const pos = (arr.length - 1) * q
    const lo = Math.floor(pos)
    const hi = Math.ceil(pos)
    const v = lo === hi ? arr[lo] : arr[lo] + (arr[hi] - arr[lo]) * (pos - lo)
    return Math.round(v * 10) / 10
  }

  const trimmed = vals.length >= 5 ? vals.slice(1, vals.length - 1) : vals
  const medianEx = quantile(trimmed, 0.5)
  const minEx = Math.round(vals[0] * 10) / 10
  const p25Ex = quantile(vals, 0.25)
  const p75Ex = quantile(vals, 0.75)

  return {
    medianEx,
    medianDiv: toDiv(medianEx),
    minEx,
    minDiv: toDiv(minEx),
    p25Ex,
    p75Ex
  }
}
