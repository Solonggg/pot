import type { SolEssence, SolMod, SolverTarget } from './index'
import { bestTargetMod, eligibleMods, hitChance, totalWeight } from './matrix-pool'
import {
  addPlannedAffix,
  canAddGen,
  cloneState,
  isBadAffix,
  missingTargets,
  removableAffixes,
  removePlannedAffix,
  targetFamily
} from './matrix-state'
import type { CraftEdge, CraftState, MatrixInput, PlannedAffix } from './matrix-types'

function bump(name: string, n = 1): Record<string, number> {
  return { [name]: n }
}

function edge(
  action: string,
  method: CraftEdge['method'],
  target: SolverTarget,
  chance: number,
  next: CraftState,
  noteKey: string,
  extra: Partial<CraftEdge> = {}
): CraftEdge {
  return {
    action,
    method,
    targetLabel: target.label,
    chance,
    currency: bump(action),
    next,
    deterministic: chance >= 1,
    noteKey,
    gen: target.gen,
    warnings: [],
    reasons: [],
    ...extra
  }
}

function targetMod(input: MatrixInput, target: SolverTarget, source: SolMod[] = input.normal): SolMod {
  const found = source.find((m) =>
    m.statId === target.statId &&
    m.gen === target.gen &&
    (target.maxTier == null || m.tier <= target.maxTier)
  )
  return found ?? {
    statId: target.statId,
    family: targetFamily(input, target),
    gen: target.gen,
    tier: target.maxTier ?? 1,
    ilvl: 1,
    weight: 1
  }
}

function addTarget(state: CraftState, input: MatrixInput, target: SolverTarget, source: PlannedAffix['source'], pool?: SolMod[]): CraftState {
  return addPlannedAffix(state, targetMod(input, target, pool), source)
}

function propagateWeightedAdd(state: CraftState, input: MatrixInput, action: string, nextRarity?: CraftState['rarity']): CraftEdge[] {
  const out: CraftEdge[] = []
  for (const target of missingTargets(state, input)) {
    const pool = eligibleMods(state, input, target.gen)
    const mod = bestTargetMod(pool, input, target)
    if (!mod) continue
    const chance = hitChance(pool, target, input)
    if (chance <= 0) continue
    const next = addPlannedAffix(state, mod, 'target')
    if (nextRarity) next.rarity = nextRarity
    const method = action === 'Orb of Transmutation' ? 'prep' : 'rng'
    out.push(edge(action, method, target, chance, next, 'craftsim.note.rng', { weight: totalWeight(pool), deterministic: false }))
  }
  return out
}

function propagateTransmutation(state: CraftState, input: MatrixInput): CraftEdge[] {
  if (state.rarity !== 'normal' || state.prefix.length + state.suffix.length > 0) return []
  return propagateWeightedAdd(state, input, 'Orb of Transmutation', 'magic')
}

function propagateAugmentation(state: CraftState, input: MatrixInput): CraftEdge[] {
  if (state.rarity !== 'magic' || state.prefix.length + state.suffix.length >= 2) return []
  return propagateWeightedAdd(state, input, 'Orb of Augmentation')
}

function propagateRegal(state: CraftState, input: MatrixInput): CraftEdge[] {
  if (state.rarity !== 'magic') return []
  return propagateWeightedAdd(state, input, 'Regal Orb', 'rare')
}

function propagateExalted(state: CraftState, input: MatrixInput): CraftEdge[] {
  if (state.rarity !== 'rare') return []
  return propagateWeightedAdd(state, input, 'Exalted Orb')
}

function essenceForTarget(input: MatrixInput, target: SolverTarget, perfect: boolean): SolEssence | null {
  return input.essence.find((e) => e.statId === target.statId && e.gen === target.gen && e.isPerfect === perfect) ?? null
}

function propagateNormalEssence(state: CraftState, input: MatrixInput): CraftEdge[] {
  if (state.rarity !== 'magic' || state.craftedUsed) return []
  const out: CraftEdge[] = []
  for (const target of missingTargets(state, input)) {
    const essence = essenceForTarget(input, target, false)
    if (!essence) continue
    const sideCount = target.gen === 'prefix' ? state.prefix.length : state.suffix.length
    const sideMax = target.gen === 'prefix' ? state.maxPrefix : state.maxSuffix
    if (sideCount >= sideMax) continue
    const next = addTarget(state, input, target, 'essence')
    next.rarity = 'rare'
    next.craftedUsed = true
    out.push(edge(essence.essenceName, 'essence', target, 1, next, 'craftsim.note.essMagic', {
      deterministic: true,
      currency: bump(essence.essenceName)
    }))
  }
  return out
}

function propagatePerfectEssence(state: CraftState, input: MatrixInput): CraftEdge[] {
  if (state.rarity !== 'rare' || state.craftedUsed) return []
  const removable = removableAffixes(state)
  if (!removable.length) return []
  const out: CraftEdge[] = []
  for (const target of missingTargets(state, input)) {
    const essence = essenceForTarget(input, target, true)
    if (!essence) continue
    const safe = removable.filter((a) => isBadAffix(a, input))
    if (!safe.length) continue
    let chance = safe.length / removable.length
    if (removable.some((a) => a.source === 'unknown')) chance = Math.min(chance, Math.max(1 / removable.length, (removable.length - 1) / removable.length))
    const room = target.gen === 'prefix' ? state.prefix.length < state.maxPrefix : state.suffix.length < state.maxSuffix
    if (!room && safe.every((a) => a.gen !== target.gen)) chance = 0
    if (chance <= 0) continue
    let next = removePlannedAffix(state, safe[0])
    next = addTarget(next, input, target, 'essence')
    next.craftedUsed = true
    out.push(edge(essence.essenceName, 'essence', target, chance, next, 'craftsim.note.essPerfect', {
      deterministic: false,
      currency: bump(essence.essenceName, 1 / chance),
      warnings: ['Perfect Essence 会随机移除一条可移除词缀。']
    }))
  }
  return out
}

function propagateAnnulment(state: CraftState, input: MatrixInput): CraftEdge[] {
  const removable = removableAffixes(state)
  const bad = removable.filter((a) => isBadAffix(a, input))
  if (!removable.length || !bad.length) return []
  const chance = bad.length / removable.length
  const target = missingTargets(state, input)[0] ?? input.targets[0]
  return [edge('Orb of Annulment', 'rng', target, chance, removePlannedAffix(state, bad[0]), 'craftsim.note.rng', {
    deterministic: false,
    currency: bump('Orb of Annulment', 1 / chance)
  })]
}

function propagateChaos(state: CraftState, input: MatrixInput): CraftEdge[] {
  if (state.rarity !== 'rare') return []
  const out: CraftEdge[] = []
  const removable = removableAffixes(state)
  const bad = removable.filter((a) => isBadAffix(a, input))
  if (!removable.length || !bad.length) return out
  for (const target of missingTargets(state, input)) {
    for (const badAffix of bad) {
      const afterRemove = removePlannedAffix(state, badAffix)
      if (!canAddGen(afterRemove, target.gen)) continue
      const pool = eligibleMods(afterRemove, input, target.gen)
      const mod = bestTargetMod(pool, input, target)
      if (!mod) continue
      const addChance = hitChance(pool, target, input)
      const removeChance = 1 / removable.length
      const chance = removeChance * addChance
      if (chance <= 0) continue
      const next = addPlannedAffix(afterRemove, mod, 'target')
      out.push(edge('Chaos Orb', 'rng', target, chance, next, 'craftsim.note.rng', {
        deterministic: false,
        currency: bump('Chaos Orb', 1 / chance),
        weight: totalWeight(pool)
      }))
    }
  }
  return out
}

function propagateDesecration(state: CraftState, input: MatrixInput): CraftEdge[] {
  if (state.rarity !== 'rare' || state.desecratedUsed) return []
  const out: CraftEdge[] = []
  for (const target of missingTargets(state, input)) {
    const pool = input.desecrated.filter((m) =>
      m.gen === target.gen &&
      m.ilvl <= input.itemLevel &&
      (m.statId === target.statId || m.family === targetFamily(input, target)) &&
      (target.maxTier == null || m.tier <= target.maxTier)
    )
    if (!pool.length) continue
    const chance = pool.reduce((sum, m) => sum + Math.max(0, m.weight || 1), 0) / Math.max(3, pool.length)
    const boundedChance = Math.max(0, Math.min(0.999999, chance))
    const next = addPlannedAffix(state, pool[0], 'desecrated')
    next.desecratedUsed = true
    out.push(edge('Abyssal Bone', 'desecrate', target, boundedChance, next, 'craftsim.note.desecrate', {
      deterministic: false,
      currency: bump('Abyssal Bone', boundedChance > 0 ? 1 / boundedChance : 1),
      warnings: ['亵渎按三选一或等权近似估算，不是必成。']
    }))
  }
  return out
}

function propagateSocket(state: CraftState, input: MatrixInput): CraftEdge[] {
  const out: CraftEdge[] = []
  for (const target of missingTargets(state, input)) {
    const sock = input.socket.find((s) => s.statId === target.statId)
    if (!sock) continue
    const next = cloneState(state)
    next.sockets.push({ id: `socket-${sock.name}`, statId: sock.statId, family: sock.statId, gen: target.gen, source: 'socket', target: true })
    out.push(edge(sock.name, 'socket', target, 1, next, 'craftsim.note.socket', { currency: bump(sock.name), deterministic: true }))
  }
  return out
}

export function propagateAll(state: CraftState, input: MatrixInput): CraftEdge[] {
  if (state.corrupted) return []
  return [
    ...propagateSocket(state, input),
    ...propagateNormalEssence(state, input),
    ...propagatePerfectEssence(state, input),
    ...propagateDesecration(state, input),
    ...propagateTransmutation(state, input),
    ...propagateAugmentation(state, input),
    ...propagateRegal(state, input),
    ...propagateExalted(state, input),
    ...propagateChaos(state, input),
    ...propagateAnnulment(state, input)
  ]
}
