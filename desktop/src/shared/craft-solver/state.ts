import type { Gen } from './index'
import type {
  CraftAffixInstance,
  CraftItemState,
  TargetAffixSpec,
  TargetAnalysis,
  TargetTierConstraint
} from './types'

export function makeUnknownAffix(instanceId: string, gen: Gen): CraftAffixInstance {
  return {
    instanceId,
    statId: null,
    family: null,
    gen,
    tier: null,
    ilvl: null,
    weight: null,
    source: 'unknown',
    fractured: false,
    crafted: false,
    corrupted: false,
    label: '未知词缀'
  }
}

export function tierMatches(actualTier: number | null, target: TargetTierConstraint): boolean {
  if (target.mode === 'any') return actualTier != null
  if (actualTier == null || target.tier == null) return false
  if (target.mode === 'minimum') return actualTier <= target.tier
  return actualTier === target.tier
}

function sourceMatches(affix: CraftAffixInstance, target: TargetAffixSpec): boolean {
  return target.source === 'any' || affix.source === target.source
}

/**
 * 拆分复合词缀族（如 `MinionDamage+WeaponCasterDamagePrefix` → `['MinionDamage', 'WeaponCasterDamagePrefix']`），
 * 对齐 PoE2 实装互斥规则与 iOS `SimMod.families`：复合词缀占用其包含的全部基础 family。
 */
export function splitFamilies(family: string | null | undefined): string[] {
  if (!family) return []
  return family.includes('+') ? family.split('+').filter(Boolean) : [family]
}

/** 两条词缀族是否存在交集（含复合 `+` 拆分子族）。 */
export function familiesConflict(a: string | null | undefined, b: string | null | undefined): boolean {
  const fa = splitFamilies(a)
  const fb = splitFamilies(b)
  if (!fa.length || !fb.length) return false
  for (const x of fa) if (fb.includes(x)) return true
  return false
}

/**
 * 词缀是否匹配目标身份：双方都有 statId 时必须精确相等（避免同 family 不同属性如 火/冰/电/混沌技能等级
 * 或 护甲/闪避/能护 互相误判为命中）；仅当某一方缺少 statId（复合词/旧测试）时回退 family 匹配。
 */
export function modMatchesTarget(
  mod: { statId?: string | null; family?: string | null },
  target: { statId: string; family: string }
): boolean {
  if (mod.statId && target.statId) return mod.statId === target.statId
  return !!mod.family && mod.family === target.family
}

function sameTargetIdentity(affix: CraftAffixInstance, target: TargetAffixSpec): boolean {
  return affix.gen === target.gen && modMatchesTarget(affix, target)
}

export function targetSatisfiedBy(affix: CraftAffixInstance, target: TargetAffixSpec): boolean {
  return sameTargetIdentity(affix, target) && sourceMatches(affix, target) && tierMatches(affix.tier, target.tier)
}

export function analyzeTargets(state: CraftItemState, targets: TargetAffixSpec[]): TargetAnalysis {
  const allAffixes = [...state.prefix, ...state.suffix, ...state.sockets]
  const satisfied: TargetAffixSpec[] = []
  const missing: TargetAffixSpec[] = []
  const unwanted = new Map<string, CraftAffixInstance>()
  const blocked: TargetAnalysis['blocked'] = []

  for (const target of targets) {
    const hit = allAffixes.find((affix) => targetSatisfiedBy(affix, target))
    if (hit) {
      satisfied.push(target)
      continue
    }

    missing.push(target)
    const sameIdentity = allAffixes.filter((affix) => sameTargetIdentity(affix, target))
    for (const affix of sameIdentity) {
      if (affix.source === 'unknown') continue
      unwanted.set(affix.instanceId, affix)
      if (!tierMatches(affix.tier, target.tier)) {
        blocked.push({ target, reason: `${affix.label} 低于目标 T 级，需要清理或替换` })
        if (affix.fractured) blocked.push({ target, reason: `${affix.label} 是裂界词缀，无法通过删除动作清理` })
      } else if (!sourceMatches(affix, target)) {
        blocked.push({ target, reason: `${affix.label} 来源不满足目标要求` })
      }
    }
  }

  for (const affix of allAffixes) {
    if (affix.source === 'unknown') continue
    const belongsToAnyTarget = targets.some((target) => sameTargetIdentity(affix, target))
    if (!belongsToAnyTarget) unwanted.set(affix.instanceId, affix)
  }

  let proximity = missing.length * 2 + unwanted.size
  for (const b of blocked) {
    if (b.reason.includes('低于目标 T 级')) proximity += 4
  }
  if (state.corrupted && missing.length > 0) {
    proximity += 100
    blocked.push({ target: missing[0], reason: '物品已腐化，目标未达成，无法继续做装' })
  }

  return {
    satisfied,
    missing,
    unwanted: [...unwanted.values()],
    blocked,
    proximity,
    canExpand: !(state.corrupted && missing.length > 0)
  }
}

export function stateSignature(state: CraftItemState): string {
  const encode = (affix: CraftAffixInstance): string => [
    affix.gen,
    affix.statId ?? '-',
    affix.family ?? '-',
    affix.tier ?? '-',
    affix.source,
    affix.fractured ? 'F' : '',
    affix.crafted ? 'C' : '',
    affix.corrupted ? 'V' : ''
  ].join(':')

  const prefix = [...state.prefix].map(encode).sort().join(',')
  const suffix = [...state.suffix].map(encode).sort().join(',')
  const sockets = [...state.sockets].map(encode).sort().join(',')
  return [
    state.baseCode,
    state.itemLevel,
    state.rarity,
    state.corrupted ? 'corrupted' : 'clean',
    `P[${prefix}]`,
    `S[${suffix}]`,
    `K[${sockets}]`,
    state.craftedUsed ? 'crafted' : 'craft-free',
    state.desecratedUsed ? 'desecrated' : 'desecrate-free'
  ].join('|')
}
