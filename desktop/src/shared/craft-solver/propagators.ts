/**
 * ⚠️ 非生产路径：旧枚举栈的通货转移边构造，仅存量测试引用、作机制对拍参考保留（详见 search.ts 头注）。
 * 已知与 MDP 栈分叉：chaosEdges 未引入 CHAOS_FLOORS 高阶混沌变体（MDP 侧已修，本栈不再回填）。
 */
import type { CraftAffixInstance, CraftItemState, CraftRouteInput, CraftRouteStep, TargetAffixSpec } from './types'
import { analyzeTargets, makeUnknownAffix, tierMatches } from './state'
import { evaluatePoolHit, revealHitChance } from './pool'
import { OMEN_CRYSTAL, OMEN_EXALT, OMEN_HAND, OMEN_HOMOGENISING } from './omens'
import { EXALT_FLOORS, bonesForBase } from './catalog'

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

function sideCap(state: CraftItemState): number {
  return state.rarity === 'magic' ? 1 : state.rarity === 'rare' ? 3 : 0
}

function openSideR(state: CraftItemState, gen: 'prefix' | 'suffix'): boolean {
  const sideCount = gen === 'prefix' ? state.prefix.length : state.suffix.length
  return sideCount < sideCap(state) && state.prefix.length + state.suffix.length < 6
}

function removeAffix(state: CraftItemState, instanceId: string): CraftItemState {
  return {
    ...state,
    prefix: state.prefix.filter((affix) => affix.instanceId !== instanceId),
    suffix: state.suffix.filter((affix) => affix.instanceId !== instanceId),
    sockets: [...state.sockets]
  }
}

function addTargetAffix(state: CraftItemState, target: TargetAffixSpec, action: string, source?: CraftAffixInstance['source'], explicitTier?: number): CraftItemState {
  const tier = explicitTier ?? (target.tier.mode === 'any' ? 1 : target.tier.tier ?? null)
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
        currencies: ['Exalted Orb', OMEN_EXALT[target.gen]],
        chance: hit.chance,
        targetLabel: target.label,
        formula: `${hit.targetWeight} / ${hit.totalWeight}`,
        explanation: `崇高石配${OMEN_HAND[target.gen]}手定向预兆，只在${target.gen === 'prefix' ? '前缀' : '后缀'}侧按权重新增目标`,
        warnings: hit.blockedReasons,
        gen: target.gen
      },
      next: addTargetAffix(state, target, 'exalt')
    })
  }

  return edges
}

function annulEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  const analysis = analyzeTargets(state, input.targets)
  const deletePool = allExplicitAffixes(state).filter((affix) => !affix.fractured)
  if (!deletePool.length) return []
  const deletableIds = new Set(deletePool.map((affix) => affix.instanceId))
  const edges: CraftActionEdge[] = []

  // 1) 删除阻塞目标的坏词缀
  for (const affix of analysis.unwanted) {
    if (!deletableIds.has(affix.instanceId)) continue
    edges.push({
      step: {
        action: 'Orb of Annulment', currencies: ['Orb of Annulment'], chance: 1 / deletePool.length,
        targetLabel: affix.label, formula: `1 / ${deletePool.length}`,
        explanation: '删除一个阻塞目标的坏词缀', warnings: []
      },
      next: removeAffix(state, affix.instanceId)
    })
  }

  // 2) 删除占住缺失目标所在侧的未知填充词（点金/起手留下的随机词），腾出位置
  for (const gen of ['prefix', 'suffix'] as const) {
    const needSide = analysis.missing.some((t) => (t.source === 'normal' || t.source === 'any') && t.gen === gen)
    if (!needSide || openSideR(state, gen)) continue
    const filler = (gen === 'prefix' ? state.prefix : state.suffix).find((a) => a.source === 'unknown' && !a.fractured)
    if (!filler) continue
    edges.push({
      step: {
        action: 'Orb of Annulment', currencies: ['Orb of Annulment'], chance: 1 / deletePool.length,
        targetLabel: '—', formula: `1 / ${deletePool.length}`,
        explanation: '删除占住目标侧的随机填充词，为新增目标腾出空位', warnings: []
      },
      next: removeAffix(state, filler.instanceId)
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
  // 分裂石需 ≥4 条词缀；亵渎词缀不可被分裂 → 不计入分裂候选池（这正是「亵渎垫词把 1/4 变 1/3」的关键）
  const fracturable = affixes.filter((affix) => !affix.fractured && affix.source !== 'desecrated')
  if (state.rarity !== 'rare' || affixes.length < 4 || affixes.some((affix) => affix.fractured) || !fracturable.length) return []
  const analysis = analyzeTargets(state, input.targets)
  const edges: CraftActionEdge[] = []
  const hasDesec = affixes.some((affix) => affix.source === 'desecrated')

  for (const target of analysis.satisfied) {
    const affix = fracturable.find((candidate) => matchesTarget(candidate, target))
    if (!affix) continue
    edges.push({
      step: {
        action: 'Fracturing Orb',
        currencies: ['Fracturing Orb'],
        chance: 1 / fracturable.length,
        targetLabel: target.label,
        formula: `1 / ${fracturable.length}`,
        explanation: hasDesec
          ? '分裂石锁定关键词缀；亵渎词缀不可被分裂，已把它排除在外，命中率从 1/4 提升到 1/' + fracturable.length
          : '用分裂石锁定已达标的关键词缀，后续清理和混沌不会删除它',
        warnings: []
      },
      next: fractureAffix(state, affix.instanceId)
    })
  }

  return edges
}

// 亵渎垫词技巧：3 条可分裂词缀时，先用亵渎补一条不可分裂的亵渎词缀（凑满 4），把分裂候选保持在 3 → 分裂命中率 1/3
function desecrateDecoyEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.rarity !== 'rare' || state.desecratedUsed) return []
  const affixes = allExplicitAffixes(state)
  const fracturable = affixes.filter((a) => !a.fractured && a.source !== 'desecrated')
  if (fracturable.length !== 3 || affixes.length !== 3) return []
  const analysis = analyzeTargets(state, input.targets)
  // 需要：有可锁定的已达标目标 + 还有缺失目标（值得分裂）+ 有空位
  if (!analysis.satisfied.some((t) => fracturable.find((a) => matchesTarget(a, t)))) return []
  if (!analysis.missing.length) return []
  const occupied = new Set(affixes.filter((a) => a.source !== 'unknown' && a.family).map((a) => a.family))
  const targetFamilies = new Set(input.targets.map((t) => t.family))
  const edges: CraftActionEdge[] = []
  const sides: ('prefix' | 'suffix')[] = ['prefix', 'suffix']
  // 垫词只需一颗基础遗骨（Preserved 档，无 floor），按物品类目取具体骨名
  const boneName = bonesForBase(state.baseCode)[0]?.name ?? 'Preserved Jawbone'
  for (const gen of sides) {
    if (!hasOpenSide(state, gen)) continue
    const decoy = input.pools.desecrated.find((m) => m.gen === gen && m.ilvl <= state.itemLevel && !occupied.has(m.family) && !targetFamilies.has(m.family))
    if (!decoy) continue
    const affix: CraftAffixInstance = {
      instanceId: `decoy:${decoy.family}`, statId: decoy.statId, family: decoy.family, gen, tier: decoy.tier,
      ilvl: decoy.ilvl, weight: decoy.weight, source: 'desecrated', fractured: false, crafted: false, corrupted: false, label: decoy.family
    }
    const next: CraftItemState = {
      ...state, desecratedUsed: true,
      prefix: gen === 'prefix' ? [...state.prefix, affix] : [...state.prefix],
      suffix: gen === 'suffix' ? [...state.suffix, affix] : [...state.suffix],
      sockets: [...state.sockets]
    }
    edges.push({
      step: {
        action: boneName, currencies: [boneName], chance: 1, targetLabel: '—', formula: '1',
        explanation: '亵渎补一条「不可分裂」的垫词凑满 4 条，下一步分裂石命中率从 1/4 提升到 1/3',
        warnings: ['垫词技巧：亵渎词缀不会被分裂石锁定，用作占位提升分裂成功率。']
      },
      next
    })
    break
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
  // 混沌石机制：移除一条随机「非裂界」词缀并新增一条（词缀总数守恒）；裂界目标受保护不会被移除。
  const deletePool = allExplicitAffixes(state).filter((affix) => !affix.fractured)
  if (!deletePool.length) return []
  const unwantedIds = new Set(analysis.unwanted.map((affix) => affix.instanceId))
  // 可被牺牲的填充词：非裂界，且为未知填充或 unwanted（绝不牺牲已达标的目标词）
  const spares = deletePool.filter((affix) => affix.source === 'unknown' || unwantedIds.has(affix.instanceId))
  const edges: CraftActionEdge[] = []

  for (const target of analysis.missing) {
    if (target.source !== 'normal' && target.source !== 'any') continue
    // 在目标所在侧找一条可牺牲的填充词；移除它腾出空位后再新增目标 → 词缀总数守恒、状态合法
    const victim = spares.find((affix) => affix.gen === target.gen)
    if (!victim) continue
    const base = removeAffix(state, victim.instanceId)
    const hit = evaluatePoolHit(input.pools.normal, base, target)
    if (hit.chance <= 0) continue
    edges.push({
      step: {
        action: 'Chaos Orb',
        currencies: ['Chaos Orb'],
        // 与 chaosEdges 口径一致：混沌随机删中这条填充词(1/deletePool) × 新增命中目标(hit)
        chance: (1 / deletePool.length) * hit.chance,
        targetLabel: target.label,
        formula: `(1 / ${deletePool.length}) * (${hit.targetWeight} / ${hit.totalWeight})`,
        explanation: '保留裂界词缀，用混沌石移除一条非裂界填充词并按权重新增目标',
        warnings: hit.blockedReasons
      },
      next: addTargetAffix(base, target, 'fractured-chaos')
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
      (candidate.statId === target.statId || (candidate.family != null && candidate.family === target.family)) &&
      candidate.gen === target.gen &&
      ((state.rarity === 'magic' && !candidate.isPerfect) || (state.rarity === 'rare' && candidate.isPerfect))
    )
    if (!essence) continue

    if (!essence.isPerfect) {
      // 普通/初级精髓只保证该词缀「出现」，不保证 T 阶（只有完美精髓给顶阶）；
      // 因此仅在目标不限定 T 阶时才作为有效保证路线。
      if (target.tier.mode !== 'any') continue
      edges.push({
        step: {
          action: essence.essenceName,
          currencies: [essence.essenceName],
          chance: 1,
          targetLabel: target.label,
          formula: '1',
          explanation: '魔法物品使用精髓升级为稀有并保证目标词缀（T 阶不保证）',
          warnings: []
        },
        next: { ...addTargetAffix(state, target, 'essence', 'essence'), rarity: 'rare', craftedUsed: true }
      })
      continue
    }

  }

  return edges
}

function perfectEssenceEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.rarity !== 'rare' || state.craftedUsed) return []
  const analysis = analyzeTargets(state, input.targets)
  const edges: CraftActionEdge[] = []
  const total = state.prefix.length + state.suffix.length
  const unwantedIds = new Set(analysis.unwanted.map((a) => a.instanceId))
  const removable = [...state.prefix, ...state.suffix].filter((a) => !a.fractured && (unwantedIds.has(a.instanceId) || a.source === 'unknown'))

  for (const target of analysis.missing) {
    if (target.source !== 'essence' && target.source !== 'any') continue
    const essence = input.pools.essence.find((e) => e.isPerfect && (e.statId === target.statId || (e.family != null && e.family === target.family)) && e.gen === target.gen)
    if (!essence) continue
    const elig = input.pools.normal.filter((m) => (m.statId === target.statId || m.family === target.family) && m.gen === target.gen && m.ilvl <= state.itemLevel)
    if (!elig.length) continue
    const topTier = Math.min(...elig.map((m) => m.tier))
    if (!tierMatches(topTier, target.tier)) continue
    // 完美精髓需移除一条：优先删坏词/填充词；都没有则需有空位垫填充词
    const hasFiller = total < 6
    if (!removable.length && !hasFiller) continue
    const warnings: string[] = []
    let base = state
    if (removable.length) base = removeAffix(state, removable[0].instanceId)
    else warnings.push('完美精髓会移除一条词缀：当前无可删坏词，需先垫一条对侧填充词并用结晶预兆保护目标侧。')
    edges.push({
      step: {
        action: essence.essenceName,
        currencies: [essence.essenceName, OMEN_CRYSTAL[target.gen]],
        chance: 1,
        targetLabel: target.label,
        formula: '1',
        explanation: '完美精髓保证目标顶阶词缀（配结晶预兆定向删除侧，保护已成型词缀）',
        warnings
      },
      next: { ...addTargetAffix(base, target, 'perfect-essence', 'essence', topTier), craftedUsed: true }
    })
  }
  return edges
}

function desecrationEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.rarity !== 'rare' || state.desecratedUsed) return []
  const analysis = analyzeTargets(state, input.targets)
  const edges: CraftActionEdge[] = []
  // 按物品类目取可用遗骨档（Preserved floor=0 打头，Ancient floor=40 其后；珠宝/地图石仅 Preserved）
  const bones = bonesForBase(state.baseCode)

  for (const target of analysis.missing) {
    if (target.source !== 'desecrated' && target.source !== 'any') continue
    if (!hasOpenSide(state, target.gen)) continue
    // 逐档评估：Ancient 档保底 mod level≥40，把揭示池缩到 ilvl≥floor（剔除低阶普通词，提高高阶命中）
    let baseChance = 0
    for (const bone of bones) {
      // 亵渎揭示池 = normal + 专属(Well of Souls 揭示含 normal 词，非只专属)，按档位 floor 缩池
      const revealPool = [...input.pools.normal, ...input.pools.desecrated].filter((m) => m.ilvl >= bone.floor)
      const hit = evaluatePoolHit(revealPool, state, target)
      if (hit.chance <= 0) continue
      // Ancient 档若不改变命中（该侧无低于 floor 的竞争词）→ 与 Preserved 等价，跳过避免重复候选
      if (bone.floor > 0 && hit.chance <= baseChance + 1e-12) continue
      if (bone.floor === 0) baseChance = hit.chance
      // 灵魂之井每次揭示 3 条候选玩家选 1 → 命中率 ≈ 1-(1-单抽)³，而非单抽（design §2.6）
      const reveal = revealHitChance(hit.chance)
      edges.push({
        step: {
          action: bone.name,
          currencies: [bone.name],
          chance: reveal,
          targetLabel: target.label,
          formula: `揭示3选1 ≈ 1-(1-${hit.targetWeight}/${hit.totalWeight})³`,
          explanation: bone.floor > 0
            ? `古老遗骨保底词缀等级≥${bone.floor}，缩掉低阶词后在灵魂之井揭示3条候选玩家选1（命中率为社区逆向估算）`
            : '遗骨亵渎在灵魂之井揭示3条候选玩家选1（命中率为社区逆向估算）',
          warnings: ['亵渎权重为社区逆向估算，官方未公开；揭示算法按3选1近似，未建模 Boss 预兆。']
        },
        next: { ...addTargetAffix(state, target, 'desecrate', 'desecrated'), desecratedUsed: true }
      })
    }
  }

  return edges
}

function socketEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  const analysis = analyzeTargets(state, input.targets)
  const edges: CraftActionEdge[] = []
  for (const target of analysis.missing) {
    if (target.source !== 'socket') continue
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

function transmuteEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.rarity !== 'normal') return []
  const analysis = analyzeTargets(state, input.targets)
  const edges: CraftActionEdge[] = []
  for (const target of analysis.missing) {
    if (target.source !== 'normal' && target.source !== 'any') continue
    const hit = evaluatePoolHit(input.pools.normal, state, target)
    if (hit.chance <= 0) continue
    edges.push({
      step: {
        action: 'Orb of Transmutation', currencies: ['Orb of Transmutation'], chance: hit.chance,
        targetLabel: target.label, formula: `${hit.targetWeight} / ${hit.totalWeight}`,
        explanation: '普通→魔法，尝试直接命中目标词缀', warnings: hit.blockedReasons
      },
      next: { ...addTargetAffix(state, target, 'transmute'), rarity: 'magic' }
    })
  }
  return edges
}

function regalEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.rarity !== 'magic') return []
  const analysis = analyzeTargets(state, input.targets)
  const edges: CraftActionEdge[] = []
  for (const target of analysis.missing) {
    if (target.source !== 'normal' && target.source !== 'any') continue
    if (!openSideR({ ...state, rarity: 'rare' }, target.gen)) continue
    const hit = evaluatePoolHit(input.pools.normal, state, target)
    if (hit.chance <= 0) continue
    edges.push({
      step: {
        action: 'Regal Orb', currencies: ['Regal Orb'], chance: hit.chance,
        targetLabel: target.label, formula: `${hit.targetWeight} / ${hit.totalWeight}`,
        explanation: '魔法→稀有，尝试命中目标词缀', warnings: hit.blockedReasons
      },
      next: { ...addTargetAffix(state, target, 'regal'), rarity: 'rare' }
    })
  }
  return edges
}

function augmentEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.rarity !== 'magic') return []
  const analysis = analyzeTargets(state, input.targets)
  const edges: CraftActionEdge[] = []
  for (const target of analysis.missing) {
    if (target.source !== 'normal' && target.source !== 'any') continue
    if (!openSideR(state, target.gen)) continue
    const hit = evaluatePoolHit(input.pools.normal, state, target)
    if (hit.chance <= 0) continue
    edges.push({
      step: {
        action: 'Orb of Augmentation', currencies: ['Orb of Augmentation'], chance: hit.chance,
        targetLabel: target.label, formula: `${hit.targetWeight} / ${hit.totalWeight}`,
        explanation: '魔法装补满空位，尝试命中目标词缀', warnings: hit.blockedReasons
      },
      next: addTargetAffix(state, target, 'augment')
    })
  }
  return edges
}

function alchemyEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.rarity !== 'normal') return []
  const analysis = analyzeTargets(state, input.targets)
  if (!analysis.missing.some((t) => t.source === 'normal' || t.source === 'any' || t.source === 'essence' || t.source === 'desecrated')) return []
  const next: CraftItemState = {
    ...state,
    rarity: 'rare',
    prefix: [makeUnknownAffix('alch-p0', 'prefix'), makeUnknownAffix('alch-p1', 'prefix')],
    suffix: [makeUnknownAffix('alch-s0', 'suffix'), makeUnknownAffix('alch-s1', 'suffix')],
    sockets: [...state.sockets]
  }
  return [{
    step: {
      action: 'Orb of Alchemy', currencies: ['Orb of Alchemy'], chance: 1, targetLabel: '—',
      formula: '1', explanation: '点金石把普通直接变稀有（4 条随机词缀），作为精髓/清理流程的起手',
      warnings: ['点金的 4 条词缀为随机填充，后续用完美精髓保证目标、无效/混沌清理多余词缀。']
    },
    next
  }]
}

// 高阶/完美崇高石：只在 ≥mod 等级下限的高阶池中新增 → 命中高 T 概率更高（EXALT_FLOORS 来自 catalog）
function exaltFloorEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.rarity !== 'rare') return []
  const analysis = analyzeTargets(state, input.targets)
  const edges: CraftActionEdge[] = []
  for (const variant of EXALT_FLOORS) {
    const floored = input.pools.normal.filter((m) => m.ilvl >= variant.floor)
    for (const target of analysis.missing) {
      if (target.source !== 'normal' && target.source !== 'any') continue
      if (!hasOpenSide(state, target.gen)) continue
      const hit = evaluatePoolHit(floored, state, target)
      if (hit.chance <= 0 || hit.chance >= 1) continue
      edges.push({
        step: {
          action: variant.name, currencies: [variant.name, OMEN_EXALT[target.gen]], chance: hit.chance,
          targetLabel: target.label, formula: `${hit.targetWeight} / ${hit.totalWeight}`,
          explanation: `${variant.name === 'Perfect Exalted Orb' ? '完美' : '高阶'}崇高石只在高阶词缀池新增（mod 等级≥${variant.floor}），命中高 T 概率更高`,
          warnings: hit.blockedReasons, gen: target.gen
        },
        next: addTargetAffix(state, target, 'exalt')
      })
    }
  }
  return edges
}

// 盛大崇高预兆：一次崇高石额外多加一条词缀（同时命中两个目标）
function greaterExaltationEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.rarity !== 'rare') return []
  const analysis = analyzeTargets(state, input.targets)
  const missing = analysis.missing.filter((t) => t.source === 'normal' || t.source === 'any')
  if (missing.length < 2) return []
  const edges: CraftActionEdge[] = []
  for (let i = 0; i < missing.length; i++) {
    for (let j = i + 1; j < missing.length; j++) {
      const a = missing[i]; const b = missing[j]
      if (!hasOpenSide(state, a.gen)) continue
      const hitA = evaluatePoolHit(input.pools.normal, state, a)
      if (hitA.chance <= 0) continue
      const afterA = addTargetAffix(state, a, 'exalt')
      if (!hasOpenSide(afterA, b.gen)) continue
      const hitB = evaluatePoolHit(input.pools.normal, afterA, b)
      if (hitB.chance <= 0) continue
      edges.push({
        step: {
          action: 'Exalted Orb', currencies: ['Exalted Orb', 'Omen of Greater Exaltation'], chance: hitA.chance * hitB.chance,
          targetLabel: `${a.label} + ${b.label}`, formula: `(${hitA.targetWeight} / ${hitA.totalWeight}) * (${hitB.targetWeight} / ${hitB.totalWeight})`,
          explanation: '崇高石配盛大崇高预兆一次新增两条词缀，同时命中两个目标',
          warnings: [...hitA.blockedReasons, ...hitB.blockedReasons]
        },
        next: addTargetAffix(afterA, b, 'exalt')
      })
    }
  }
  return edges
}

// 同化崇高：只新增与现有词缀「同 tag」的词，缩池提高命中(design §2.7；需 SolMod.tags，来自 craft-tags.json)
function homogenisingExaltationEdges(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  if (state.rarity !== 'rare') return []
  const analysis = analyzeTargets(state, input.targets)
  const famTags = new Map<string, Set<string>>()
  for (const m of input.pools.normal) if (m.tags?.length) famTags.set(m.family, new Set(m.tags))
  if (!famTags.size) return [] // 无 tag 数据 → 不产生同化边
  const edges: CraftActionEdge[] = []
  for (const target of analysis.missing) {
    if (target.source !== 'normal' && target.source !== 'any') continue
    if (!hasOpenSide(state, target.gen)) continue
    // 同侧已成型词缀的 tag 并集（同化锚点）
    const side = target.gen === 'prefix' ? state.prefix : state.suffix
    const anchorTags = new Set<string>()
    for (const a of side) {
      if (a.source === 'unknown' || !a.family) continue
      const ts = famTags.get(a.family)
      if (ts) for (const t of ts) anchorTags.add(t)
    }
    if (!anchorTags.size) continue
    // 目标须与锚点共享 tag，否则同化预兆加不出它
    const tgtTags = famTags.get(target.family)
    if (!tgtTags || ![...tgtTags].some((t) => anchorTags.has(t))) continue
    const hit = evaluatePoolHit(input.pools.normal, state, target, anchorTags)
    if (hit.chance <= 0) continue
    edges.push({
      step: {
        action: 'Exalted Orb', currencies: ['Exalted Orb', OMEN_HOMOGENISING], chance: hit.chance,
        targetLabel: target.label, formula: `${hit.targetWeight} / ${hit.totalWeight}（同 tag 缩池）`,
        explanation: '崇高石配同化预兆，只新增与现有词缀同 tag 的词，缩小词池、命中更高',
        warnings: hit.blockedReasons, gen: target.gen
      },
      next: addTargetAffix(state, target, 'exalt')
    })
  }
  return edges
}

export function propagateCraftActions(state: CraftItemState, input: CraftRouteInput): CraftActionEdge[] {
  const analysis = analyzeTargets(state, input.targets)
  if (!analysis.canExpand) return []
  return [
    ...desecrateDecoyEdges(state, input),
    ...fractureEdges(state, input),
    ...annulEdges(state, input),
    ...chaosEdges(state, input),
    ...chaosRefillEdges(state, input),
    ...essenceEdges(state, input),
    ...perfectEssenceEdges(state, input),
    ...desecrationEdges(state, input),
    ...socketEdges(state, input),
    ...alchemyEdges(state, input),
    ...transmuteEdges(state, input),
    ...regalEdges(state, input),
    ...augmentEdges(state, input),
    ...exaltEdges(state, input),
    ...exaltFloorEdges(state, input),
    ...greaterExaltationEdges(state, input),
    ...homogenisingExaltationEdges(state, input)
  ]
}
