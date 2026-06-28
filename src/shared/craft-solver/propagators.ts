import type { CraftAffixInstance, CraftItemState, CraftRouteInput, CraftRouteStep, TargetAffixSpec } from './types'
import { analyzeTargets } from './state'
import { evaluatePoolHit } from './pool'

interface CraftActionEdge {
  step: CraftRouteStep
  next: CraftItemState
}

function allExplicitAffixes(state: CraftItemState): CraftAffixInstance[] {
  return [...state.prefix, ...state.suffix]
}

function hasOpenSide(state: CraftItemState, gen: 'prefix' | 'suffix'): boolean {
  const sideCount = gen === 'prefix' ? state.prefix.length : state.suffix.length
  return state.rarity === 'rare' && sideCount < 3 && state.prefix.length + state.suffix.length < 6
}

function removeAffix(state: CraftItemState, instanceId: string): CraftItemState {
  return {
    ...state,
    prefix: state.prefix.filter((affix) => affix.instanceId !== instanceId),
    suffix: state.suffix.filter((affix) => affix.instanceId !== instanceId),
    sockets: [...state.sockets]
  }
}

function addTargetAffix(state: CraftItemState, target: TargetAffixSpec, action: string): CraftItemState {
  const tier = target.tier.mode === 'any' ? null : target.tier.tier ?? null
  const affix: CraftAffixInstance = {
    instanceId: `${action}:${target.targetId}:${state.prefix.length}:${state.suffix.length}`,
    statId: target.statId,
    family: target.family,
    gen: target.gen,
    tier,
    ilvl: state.itemLevel,
    weight: null,
    source: target.source === 'any' ? 'normal' : target.source === 'socket' ? 'socket' : target.source,
    fractured: false,
    crafted: false,
    corrupted: false,
    label: target.label
  }
  return target.gen === 'prefix'
    ? { ...state, prefix: [...state.prefix, affix], suffix: [...state.suffix], sockets: [...state.sockets] }
    : { ...state, prefix: [...state.prefix], suffix: [...state.suffix, affix], sockets: [...state.sockets] }
}

function exaltEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.rarity !== 'rare') return []
  const analysis = analyzeTargets(state, input.targets)
  const edges: CraftActionEdge[] = []

  for (const target of analysis.missing) {
    if (target.source !== 'normal' && target.source !== 'any') continue
    if (!hasOpenSide(state, target.gen)) continue

    const hit = evaluatePoolHit(input.pools.normal, state, target)
    if (hit.chance <= 0) continue

    edges.push({
      step: {
        action: 'Exalted Orb',
        currencies: ['Exalted Orb'],
        chance: hit.chance,
        targetLabel: target.label,
        formula: `${hit.targetWeight} / ${hit.totalWeight}`,
        explanation: `从可用${target.gen === 'prefix' ? '前缀' : '后缀'}池按权重新增目标词缀`,
        warnings: hit.blockedReasons
      },
      next: addTargetAffix(state, target, 'exalt')
    })
  }

  return edges
}

function annulEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  const analysis = analyzeTargets(state, input.targets)
  if (!analysis.unwanted.length) return []

  const deletePool = allExplicitAffixes(state).filter((affix) => !affix.fractured)
  if (!deletePool.length) return []
  const deletableIds = new Set(deletePool.map((affix) => affix.instanceId))
  const edges: CraftActionEdge[] = []

  for (const affix of analysis.unwanted) {
    if (!deletableIds.has(affix.instanceId)) continue
    edges.push({
      step: {
        action: 'Orb of Annulment',
        currencies: ['Orb of Annulment'],
        chance: 1 / deletePool.length,
        targetLabel: affix.label,
        formula: `1 / ${deletePool.length}`,
        explanation: '删除一个阻塞目标的坏词缀',
        warnings: []
      },
      next: removeAffix(state, affix.instanceId)
    })
  }

  return edges
}

export function propagateCraftActions(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  const analysis = analyzeTargets(state, input.targets)
  if (!analysis.canExpand) return []
  return [
    ...annulEdges(state, input),
    ...exaltEdges(state, input)
  ]
}
