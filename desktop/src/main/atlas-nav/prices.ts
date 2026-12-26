/**
 * 从 Pot 本地物价缓存（userData/prices-cache.json）构建英文物品名 → 神圣石（Divine）单价映射，
 * 供玩家藏身处 T0 / T1 估值分档联动使用。
 * author: wangjie
 */
import type { DivinePriceLookup } from '@shared/atlas-nav'
import { readCache as readPricesCache } from '../prices/sync'

/** 离线演示模式兜底估值（仅 demoMode 且本地物价缓存无条目时使用） */
export const DEMO_DIVINE_PRICES: DivinePriceLookup = {
  'mirror of kalandra': 920,
  mageblood: 185,
  headhunter: 78,
  "kalandra's touch": 95,
  astramentis: 64,
  'dream fragments': 55,
  temporalis: 240,
  'original sin': 160,
  ingenuity: 14,
  'divine orb': 1
}

/** 读取本地 poe.ninja / poe2scout 缓存，换算全量通货与暗金的 Divine 单价。 */
export function buildDivinePriceLookup(includeDemoFallback = false): DivinePriceLookup {
  const lookup: DivinePriceLookup = includeDemoFallback ? { ...DEMO_DIVINE_PRICES } : {}
  const cache = readPricesCache()
  if (!cache) return lookup

  // 1. 取得当前联盟 1 Divine = N Exalted
  let divineEx = cache.meta?.leagues?.find((l) => l.value === cache.league)?.divinePrice ?? 0
  if (!divineEx || divineEx <= 0) {
    for (const list of Object.values(cache.data ?? {})) {
      const div = list.find((e) => e.name.toLowerCase() === 'divine orb' && e.currentPrice > 0)
      if (div) {
        divineEx = div.currentPrice
        break
      }
    }
  }
  if (!divineEx || divineEx <= 0) return lookup

  for (const list of Object.values(cache.data ?? {})) {
    for (const entry of list) {
      if (!entry.name || !(entry.currentPrice > 0)) continue
      const key = entry.name.trim().toLowerCase()
      const divVal = entry.currentPrice / divineEx
      if (!Number.isFinite(divVal) || divVal <= 0) continue
      // 同名取较高估值（如部分暗金多版本）
      if (lookup[key] == null || divVal > lookup[key]) {
        lookup[key] = Math.round(divVal * 100) / 100
      }
    }
  }
  lookup['divine orb'] = 1
  return lookup
}
