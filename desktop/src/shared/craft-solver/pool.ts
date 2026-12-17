import type { Gen, SolMod } from './index'
import type { CraftItemState, TargetAffixSpec } from './types'
import { splitFamilies, tierMatches } from './state'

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
    if (affix.source !== 'unknown' && affix.family) {
      for (const f of splitFamilies(affix.family)) families.add(f)
    }
  }
  return families
}

export function eligibleMods(mods: SolMod[], state: CraftItemState, gen: Gen, requireTags?: Set<string>): SolMod[] {
  const occupied = occupiedFamilies(state)
  return mods.filter((mod) =>
    mod.gen === gen &&
    mod.ilvl <= state.itemLevel &&
    !splitFamilies(mod.family).some((f) => occupied.has(f)) &&
    // 同化预兆：缩池到「含指定 tag 之一」的词缀；无 tag 数据的词在缩池模式下被排除
    (!requireTags || (mod.tags ?? []).some((t) => requireTags.has(t)))
  )
}

export function targetWeightForTier(mods: SolMod[], target: TargetAffixSpec): { weight: number; matches: SolMod[] } {
  const matches = mods.filter((mod) =>
    mod.gen === target.gen &&
    mod.statId === target.statId &&
    tierMatches(mod.tier, target.tier)
  )
  return {
    matches,
    weight: matches.reduce((sum, mod) => sum + mod.weight, 0)
  }
}

/**
 * 亵渎「灵魂之井(Well of Souls)」揭示机制：每次亵渎揭示 `choices` 条候选词缀，玩家从中选 1。
 * 因此命中目标的概率不是单抽 p，而是「揭示 choices 条里至少出现一条目标」。
 * 池足够大时按独立近似：1-(1-p)^choices。choices 默认 3(PoE2 0.5，社区逆向，详见 design §2.6)。
 * 注：这是社区逆向的近似值(官方未公开揭示算法)，调用方应以「估算」呈现，不可当精确概率。
 */
export function revealHitChance(singleHit: number, choices = 3): number {
  if (singleHit <= 0) return 0
  if (singleHit >= 1) return 1
  return 1 - Math.pow(1 - singleHit, choices)
}

export function evaluatePoolHit(mods: SolMod[], state: CraftItemState, target: TargetAffixSpec, requireTags?: Set<string>): PoolHit {
  const blockedReasons: string[] = []
  const occupied = occupiedFamilies(state)
  if (splitFamilies(target.family).some((f) => occupied.has(f))) {
    blockedReasons.push(`${target.label} 的 family 已占用，无法通过新增直接命中`)
  }

  const pool = eligibleMods(mods, state, target.gen, requireTags)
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
