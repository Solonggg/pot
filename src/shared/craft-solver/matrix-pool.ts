import type { SolMod, SolverTarget } from './index'
import { canAddGen, targetFamily, usedFamilies } from './matrix-state'
import type { CraftState, MatrixInput } from './matrix-types'

export function eligibleMods(state: CraftState, input: MatrixInput, gen: 'prefix' | 'suffix'): SolMod[] {
  if (!canAddGen(state, gen)) return []
  const families = usedFamilies(state)
  return input.normal.filter((m) =>
    m.gen === gen &&
    m.ilvl <= input.itemLevel &&
    m.weight > 0 &&
    !families.has(m.family)
  )
}

export function totalWeight(pool: SolMod[]): number {
  return pool.reduce((sum, m) => sum + Math.max(0, m.weight), 0)
}

export function targetWeight(pool: SolMod[], input: MatrixInput, target: SolverTarget): number {
  const family = targetFamily(input, target)
  return pool
    .filter((m) => m.gen === target.gen && (m.statId === target.statId || m.family === family) && (target.maxTier == null || m.tier <= target.maxTier))
    .reduce((sum, m) => sum + Math.max(0, m.weight), 0)
}

export function hitChance(pool: SolMod[], target: SolverTarget, input?: MatrixInput): number {
  const total = totalWeight(pool)
  if (total <= 0) return 0
  const family = input ? targetFamily(input, target) : target.statId
  const hit = pool
    .filter((m) => m.gen === target.gen && (m.statId === target.statId || m.family === family) && (target.maxTier == null || m.tier <= target.maxTier))
    .reduce((sum, m) => sum + Math.max(0, m.weight), 0)
  return hit / total
}

export function bestTargetMod(pool: SolMod[], input: MatrixInput, target: SolverTarget): SolMod | null {
  const family = targetFamily(input, target)
  const matches = pool
    .filter((m) => m.gen === target.gen && (m.statId === target.statId || m.family === family) && (target.maxTier == null || m.tier <= target.maxTier))
    .sort((a, b) => a.tier - b.tier || b.weight - a.weight)
  return matches[0] ?? null
}
