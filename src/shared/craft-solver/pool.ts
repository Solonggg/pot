import type { Gen, SolMod } from './index'
import type { CraftItemState, TargetAffixSpec } from './types'
import { tierMatches } from './state'

export interface PoolHit {
  totalWeight: number
  targetWeight: number
  chance: number
  matchingMods: SolMod[]
  blockedReasons: string[]
}

export function occupiedFamilies(state: CraftItemState): Set<string> {
  const families = new Set<string>()
  for (const affix of [...state.prefix, ...state.suffix]) {
    if (affix.source !== 'unknown' && affix.family) families.add(affix.family)
  }
  return families
}

export function eligibleMods(mods: SolMod[], state: CraftItemState, gen: Gen): SolMod[] {
  const occupied = occupiedFamilies(state)
  return mods.filter((mod) =>
    mod.gen === gen &&
    mod.ilvl <= state.itemLevel &&
    !occupied.has(mod.family)
  )
}

export function targetWeightForTier(mods: SolMod[], target: TargetAffixSpec): { weight: number; matches: SolMod[] } {
  const matches = mods.filter((mod) =>
    mod.gen === target.gen &&
    (mod.statId === target.statId || mod.family === target.family) &&
    tierMatches(mod.tier, target.tier)
  )
  return {
    matches,
    weight: matches.reduce((sum, mod) => sum + mod.weight, 0)
  }
}

export function evaluatePoolHit(mods: SolMod[], state: CraftItemState, target: TargetAffixSpec): PoolHit {
  const blockedReasons: string[] = []
  const occupied = occupiedFamilies(state)
  if (occupied.has(target.family)) {
    blockedReasons.push(`${target.label} 的 family 已占用，无法通过新增直接命中`)
  }

  const pool = eligibleMods(mods, state, target.gen)
  const totalWeight = pool.reduce((sum, mod) => sum + mod.weight, 0)
  const { weight: targetWeight, matches } = targetWeightForTier(pool, target)

  return {
    totalWeight,
    targetWeight,
    chance: totalWeight > 0 ? targetWeight / totalWeight : 0,
    matchingMods: matches,
    blockedReasons
  }
}
