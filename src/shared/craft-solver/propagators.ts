import type { CraftAffixInstance, CraftItemState, CraftRouteInput, CraftRouteStep, TargetAffixSpec } from './types'
import { analyzeTargets, tierMatches } from './state'
import { evaluatePoolHit } from './pool'

interface CraftActionEdge {
  step: CraftRouteStep
  next: CraftItemState
}

function allExplicitAffixes(state: CraftItemState): CraftAffixInstance[] {
  return [...state.prefix, ...state.suffix]
}

function knownAffixes(state: CraftItemState): CraftAffixInstance[] {
  return allExplicitAffixes(state).filter((affix) => affix.source !== 'unknown')
}

function matchesTarget(affix: CraftAffixInstance, target: TargetAffixSpec): boolean {
  const sameIdentity = affix.gen === target.gen && (affix.statId === target.statId || affix.family === target.family)
  const sameSource = target.source === 'any' || affix.source === target.source
  return sameIdentity && sameSource && tierMatches(affix.tier, target.tier)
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

function addTargetAffix(state: CraftItemState, target: TargetAffixSpec, action: string, source?: CraftAffixInstance['source']): CraftItemState {
  const tier = target.tier.mode === 'any' ? 1 : target.tier.tier ?? null
  const affixSource = source ?? (target.source === 'any' ? 'normal' : target.source === 'socket' ? 'socket' : target.source)
  const affix: CraftAffixInstance = {
    instanceId: `${action}:${target.targetId}:${state.prefix.length}:${state.suffix.length}`,
    statId: target.statId,
    family: target.family,
    gen: target.gen,
    tier,
    ilvl: state.itemLevel,
    weight: null,
    source: affixSource,
    fractured: false,
    crafted: false,
    corrupted: false,
    label: target.label
  }
  if (affixSource === 'socket') {
    return { ...state, prefix: [...state.prefix], suffix: [...state.suffix], sockets: [...state.sockets, affix] }
  }
  return target.gen === 'prefix'
    ? { ...state, prefix: [...state.prefix, affix], suffix: [...state.suffix], sockets: [...state.sockets] }
    : { ...state, prefix: [...state.prefix], suffix: [...state.suffix, affix], sockets: [...state.sockets] }
}

function fractureAffix(state: CraftItemState, instanceId: string): CraftItemState {
  const mark = (affix: CraftAffixInstance): CraftAffixInstance =>
    affix.instanceId === instanceId ? { ...affix, fractured: true } : affix
  return {
    ...state,
    prefix: state.prefix.map(mark),
    suffix: state.suffix.map(mark),
    sockets: [...state.sockets]
  }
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

function chaosEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.rarity !== 'rare') return []
  const analysis = analyzeTargets(state, input.targets)
  if (!analysis.unwanted.length) return []
  const deletePool = allExplicitAffixes(state).filter((affix) => !affix.fractured)
  if (!deletePool.length) return []
  const deletableIds = new Set(deletePool.map((affix) => affix.instanceId))
  const edges: CraftActionEdge[] = []

  for (const affix of analysis.unwanted) {
    if (!deletableIds.has(affix.instanceId)) continue
    const afterDelete = removeAffix(state, affix.instanceId)
    for (const target of analyzeTargets(afterDelete, input.targets).missing) {
      if (target.source !== 'normal' && target.source !== 'any') continue
      if (!hasOpenSide(afterDelete, target.gen)) continue
      const hit = evaluatePoolHit(input.pools.normal, afterDelete, target)
      if (hit.chance <= 0) continue
      edges.push({
        step: {
          action: 'Chaos Orb',
          currencies: ['Chaos Orb'],
          chance: (1 / deletePool.length) * hit.chance,
          targetLabel: target.label,
          formula: `(1 / ${deletePool.length}) * (${hit.targetWeight} / ${hit.totalWeight})`,
          explanation: '先删除阻塞目标的坏词缀，再按权重新增目标词缀',
          warnings: hit.blockedReasons
        },
        next: addTargetAffix(afterDelete, target, 'chaos')
      })
    }
  }

  return edges
}

function fractureEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  const affixes = allExplicitAffixes(state)
  if (state.rarity !== 'rare' || affixes.length !== 4 || affixes.some((affix) => affix.fractured)) return []
  const analysis = analyzeTargets(state, input.targets)
  const edges: CraftActionEdge[] = []

  for (const target of analysis.satisfied) {
    const affix = knownAffixes(state).find((candidate) => matchesTarget(candidate, target))
    if (!affix) continue
    edges.push({
      step: {
        action: 'Fracturing Orb',
        currencies: ['Fracturing Orb'],
        chance: 1 / affixes.length,
        targetLabel: target.label,
        formula: `1 / ${affixes.length}`,
        explanation: '用分裂石锁定已达标的关键词缀，后续清理和混沌不会删除它',
        warnings: []
      },
      next: fractureAffix(state, affix.instanceId)
    })
  }

  return edges
}

function hasFracturedSatisfiedTarget(state: CraftItemState, targets: TargetAffixSpec[]): boolean {
  return knownAffixes(state).some((affix) => affix.fractured && targets.some((target) => matchesTarget(affix, target)))
}

function chaosRefillEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.rarity !== 'rare' || !hasFracturedSatisfiedTarget(state, input.targets)) return []
  const analysis = analyzeTargets(state, input.targets)
  if (!analysis.missing.length) return []
  const edges: CraftActionEdge[] = []

  for (const target of analysis.missing) {
    if (target.source !== 'normal' && target.source !== 'any') continue
    const hit = evaluatePoolHit(input.pools.normal, state, target)
    if (hit.chance <= 0) continue
    edges.push({
      step: {
        action: 'Chaos Orb',
        currencies: ['Chaos Orb'],
        chance: hit.chance,
        targetLabel: target.label,
        formula: `${hit.targetWeight} / ${hit.totalWeight}`,
        explanation: '保留破裂词缀，用混沌石反复替换非破裂词缀直到命中另一个目标',
        warnings: hit.blockedReasons
      },
      next: addTargetAffix(state, target, 'fractured-chaos')
    })
  }

  return edges
}

function essenceEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.craftedUsed) return []
  const analysis = analyzeTargets(state, input.targets)
  const edges: CraftActionEdge[] = []

  for (const target of analysis.missing) {
    if (target.source !== 'essence' && target.source !== 'any') continue
    const essence = input.pools.essence.find((candidate) =>
      candidate.statId === target.statId &&
      candidate.gen === target.gen &&
      ((state.rarity === 'magic' && !candidate.isPerfect) || (state.rarity === 'rare' && candidate.isPerfect))
    )
    if (!essence) continue

    if (!essence.isPerfect) {
      edges.push({
        step: {
          action: essence.essenceName,
          currencies: [essence.essenceName],
          chance: 1,
          targetLabel: target.label,
          formula: '1',
          explanation: '魔法物品使用精髓升级为稀有并保证目标词缀',
          warnings: []
        },
        next: { ...addTargetAffix(state, target, 'essence', 'essence'), rarity: 'rare', craftedUsed: true }
      })
      continue
    }

    const deletePool = allExplicitAffixes(state).filter((affix) => !affix.fractured)
    if (!deletePool.length) continue
    const unwantedIds = new Set(analysis.unwanted.map((affix) => affix.instanceId))
    for (const affix of deletePool.filter((candidate) => unwantedIds.has(candidate.instanceId))) {
      const afterDelete = removeAffix(state, affix.instanceId)
      edges.push({
        step: {
          action: essence.essenceName,
          currencies: [essence.essenceName],
          chance: 1 / deletePool.length,
          targetLabel: target.label,
          formula: `1 / ${deletePool.length}`,
          explanation: '稀有物品使用完美精髓，随机移除一条后保证目标词缀',
          warnings: ['Perfect Essence 会随机移除一条现有词缀；当前概率只计算安全删除 unwanted 的分支。']
        },
        next: { ...addTargetAffix(afterDelete, target, 'perfect-essence', 'essence'), craftedUsed: true }
      })
    }
  }

  return edges
}

function desecrationEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.rarity !== 'rare' || state.desecratedUsed) return []
  const analysis = analyzeTargets(state, input.targets)
  const edges: CraftActionEdge[] = []

  for (const target of analysis.missing) {
    if (target.source !== 'desecrated' && target.source !== 'any') continue
    if (!hasOpenSide(state, target.gen)) continue
    const hit = evaluatePoolHit(input.pools.desecrated, state, target)
    if (hit.chance <= 0) continue
    edges.push({
      step: {
        action: 'Abyssal Bone',
        currencies: ['Abyssal Bone'],
        chance: hit.chance,
        targetLabel: target.label,
        formula: `${hit.targetWeight} / ${hit.totalWeight}`,
        explanation: '使用遗骨从亵渎池中揭示目标词缀',
        warnings: ['亵渎概率基于当前 craft.json 词缀池近似，未完整模拟揭示和 Boss Omen。']
      },
      next: { ...addTargetAffix(state, target, 'desecrate', 'desecrated'), desecratedUsed: true }
    })
  }

  return edges
}

function socketEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  const analysis = analyzeTargets(state, input.targets)
  const edges: CraftActionEdge[] = []
  for (const target of analysis.missing) {
    if (target.source !== 'socket' && target.source !== 'any') continue
    const socket = input.pools.socket.find((candidate) => candidate.statId === target.statId)
    if (!socket) continue
    edges.push({
      step: {
        action: socket.name,
        currencies: [socket.name],
        chance: 1,
        targetLabel: target.label,
        formula: '1',
        explanation: '孔位或符文目标为确定性添加',
        warnings: []
      },
      next: addTargetAffix(state, target, 'socket', 'socket')
    })
  }
  return edges
}

export function propagateCraftActions(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  const analysis = analyzeTargets(state, input.targets)
  if (!analysis.canExpand) return []
  return [
    ...fractureEdges(state, input),
    ...annulEdges(state, input),
    ...chaosEdges(state, input),
    ...chaosRefillEdges(state, input),
    ...essenceEdges(state, input),
    ...desecrationEdges(state, input),
    ...socketEdges(state, input),
    ...exaltEdges(state, input)
  ]
}
