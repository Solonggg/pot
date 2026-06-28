import type { SolMod, SolverTarget } from './index'
import type { CraftState, MatrixInput, PlannedAffix } from './matrix-types'

function totalMods(state: CraftState): number {
  return state.prefix.length + state.suffix.length
}

function affixKey(a: PlannedAffix): string {
  return [
    a.gen,
    a.family ?? a.statId ?? a.id,
    a.tier ?? '',
    a.source,
    a.fractured ? 'f' : '',
    a.crafted ? 'c' : '',
    a.desecrated ? 'd' : '',
    a.target ? 't' : ''
  ].join(':')
}

function unknownAffix(gen: 'prefix' | 'suffix', index: number): PlannedAffix {
  return { id: `unknown-${gen}-${index}`, statId: null, family: null, gen, source: 'unknown' }
}

export function buildInitialState(input: MatrixInput): CraftState {
  const explicit = input.existingAffixes
  const prefix = explicit ? explicit.filter((a) => a.gen === 'prefix').map((a) => ({ ...a })) : []
  const suffix = explicit ? explicit.filter((a) => a.gen === 'suffix').map((a) => ({ ...a })) : []
  const usedPre = input.used?.prefix ?? 0
  const usedSuf = input.used?.suffix ?? 0

  for (let i = prefix.length; i < usedPre; i++) prefix.push(unknownAffix('prefix', i))
  for (let i = suffix.length; i < usedSuf; i++) suffix.push(unknownAffix('suffix', i))

  const usedTotal = prefix.length + suffix.length
  return {
    rarity: input.rarity ?? (usedTotal >= 3 ? 'rare' : usedTotal >= 1 ? 'magic' : 'normal'),
    prefix,
    suffix,
    sockets: explicit?.filter((a) => a.source === 'socket').map((a) => ({ ...a })) ?? [],
    craftedUsed: explicit?.some((a) => a.crafted || a.source === 'crafted' || a.source === 'essence') ?? false,
    desecratedUsed: explicit?.some((a) => a.desecrated || a.source === 'desecrated') ?? false,
    corrupted: false,
    quality: 0,
    maxPrefix: input.maxPrefix ?? 3,
    maxSuffix: input.maxSuffix ?? 3
  }
}

export function cloneState(state: CraftState): CraftState {
  return {
    ...state,
    prefix: state.prefix.map((a) => ({ ...a })),
    suffix: state.suffix.map((a) => ({ ...a })),
    sockets: state.sockets.map((a) => ({ ...a }))
  }
}

export function stateSignature(state: CraftState): string {
  const prefix = state.prefix.map(affixKey).sort().join(',')
  const suffix = state.suffix.map(affixKey).sort().join(',')
  const sockets = state.sockets.map(affixKey).sort().join(',')
  return [
    state.rarity,
    `P:${prefix}`,
    `S:${suffix}`,
    `O:${sockets}`,
    state.craftedUsed ? 'crafted' : 'craftfree',
    state.desecratedUsed ? 'desecrated' : 'desfree',
    state.corrupted ? 'corrupted' : 'clean'
  ].join('|')
}

export function targetFamily(input: MatrixInput, target: SolverTarget): string {
  const fromNormal = input.normal.find((m) => m.statId === target.statId && m.gen === target.gen)
  const fromDesecrated = input.desecrated.find((m) => m.statId === target.statId && m.gen === target.gen)
  return fromNormal?.family ?? fromDesecrated?.family ?? target.statId
}

export function isTargetAffix(affix: PlannedAffix, target: SolverTarget, input: MatrixInput): boolean {
  if (affix.gen !== target.gen) return false
  const family = targetFamily(input, target)
  const statOk = affix.statId === target.statId || (affix.family != null && affix.family === family)
  if (!statOk) return false
  return target.maxTier == null || affix.tier == null || affix.tier <= target.maxTier
}

export function hasTarget(state: CraftState, target: SolverTarget, input: MatrixInput): boolean {
  const list = target.gen === 'prefix' ? state.prefix : state.suffix
  return list.some((a) => isTargetAffix(a, target, input)) ||
    state.sockets.some((a) => a.statId === target.statId || a.family === targetFamily(input, target))
}

export function missingTargets(state: CraftState, input: MatrixInput): SolverTarget[] {
  return input.targets.filter((t) => !hasTarget(state, t, input))
}

export function isBadAffix(affix: PlannedAffix, input: MatrixInput): boolean {
  if (affix.source === 'unknown' || affix.source === 'filler') return true
  return !input.targets.some((t) => isTargetAffix(affix, t, input))
}

export function removableAffixes(state: CraftState): PlannedAffix[] {
  return [...state.prefix, ...state.suffix].filter((a) => !a.fractured)
}

export function usedFamilies(state: CraftState): Set<string> {
  const out = new Set<string>()
  for (const a of [...state.prefix, ...state.suffix]) {
    if (a.family) out.add(a.family)
  }
  return out
}

export function canAddGen(state: CraftState, gen: 'prefix' | 'suffix'): boolean {
  if (state.corrupted) return false
  if (state.rarity === 'magic') {
    return gen === 'prefix' ? state.prefix.length < 1 : state.suffix.length < 1
  }
  if (state.rarity === 'rare') {
    if (totalMods(state) >= 6) return false
    return gen === 'prefix' ? state.prefix.length < state.maxPrefix : state.suffix.length < state.maxSuffix
  }
  return state.rarity === 'normal' && totalMods(state) === 0
}

export function addPlannedAffix(state: CraftState, mod: SolMod, source: PlannedAffix['source']): CraftState {
  const next = cloneState(state)
  const affix: PlannedAffix = {
    id: `${source}-${mod.gen}-${mod.family}-${mod.tier}-${next.prefix.length + next.suffix.length}`,
    statId: mod.statId,
    family: mod.family,
    gen: mod.gen,
    tier: mod.tier,
    ilvl: mod.ilvl,
    weight: mod.weight,
    source,
    target: source === 'target' || source === 'essence' || source === 'desecrated'
  }
  if (mod.gen === 'prefix') next.prefix.push(affix)
  else next.suffix.push(affix)
  return next
}

export function removePlannedAffix(state: CraftState, affix: PlannedAffix): CraftState {
  const next = cloneState(state)
  const list = affix.gen === 'prefix' ? next.prefix : next.suffix
  const i = list.findIndex((a) => a.id === affix.id)
  if (i >= 0) list.splice(i, 1)
  return next
}

export function targetProximity(state: CraftState, input: MatrixInput): number {
  const missing = missingTargets(state, input).length * 2
  const bad = [...state.prefix, ...state.suffix].filter((a) => isBadAffix(a, input)).length
  const slotPressure = missingTargets(state, input).filter((t) => !canAddGen(state, t.gen)).length * 2
  const families = usedFamilies(state)
  const blocked = missingTargets(state, input).filter((t) => families.has(targetFamily(input, t))).length * 4
  return missing + bad + slotPressure + blocked + (state.corrupted && missing > 0 ? 100 : 0)
}
