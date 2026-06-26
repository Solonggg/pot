/**
 * 做装方案求解器（纯函数，可测）：给物品 + 目标词缀，分析每个目标的获取途径，
 * 贪心分配确定性锚点（精华1 / 墓园1 / 镶嵌 / RNG），输出 是否必成 / 成功概率 / 总消耗 / 必成前置。
 *
 * PoE2 0.5 槽位约束：前缀≤3 后缀≤3；crafted 槽1（精华占）；墓园槽1；镶嵌不占词缀位。
 * RNG 剩余部分概率/消耗复用 craft-sim 蒙特卡洛子引擎。
 * author: wangjie
 */
import { simulate, type SimMod, type SimTarget } from '../craft-sim'

export type Gen = 'prefix' | 'suffix'

export interface SolMod { statId: string | null; family: string; gen: Gen; tier: number; ilvl: number; weight: number }
export interface SolEssence { statId: string | null; gen: Gen; essenceName: string; isPerfect: boolean; removes: boolean }
export interface SolSocket { statId: string | null; name: string }

export interface SolverTarget {
  /** 目标词缀的 lexicon stat id（跨池匹配键） */
  statId: string
  gen: Gen
  /** 展示名（UI 用） */
  label: string
}

export interface SolverInput {
  normal: SolMod[]
  desecrated: SolMod[]
  essence: SolEssence[]
  socket: SolSocket[]
  itemLevel: number
  targets: SolverTarget[]
  /** 已占用的前/后缀位数（来自物品现状） */
  used?: { prefix: number; suffix: number }
  maxPrefix?: number
  maxSuffix?: number
}

export type Method = 'essence' | 'desecrate' | 'socket' | 'rng'

/** 单个目标的可用途径标注（L1） */
export interface TargetSources {
  target: SolverTarget
  essence: SolEssence[]
  desecrate: SolMod[]
  socket: SolSocket[]
  rng: { weight: number; tiers: SolMod[] } | null
  /** 是否存在任一确定性途径（精华/镶嵌） */
  deterministic: boolean
}

/** 求解出的某目标的分配方法 */
export interface Assignment {
  target: SolverTarget
  method: Method
  detail: string
}

export interface SolverPlan {
  sources: TargetSources[]
  assignments: Assignment[]
  /** 全部目标是否可确定性达成（无 RNG 残留且槽位满足） */
  mustSucceed: boolean
  /** RNG 残留部分达成概率（mustSucceed 时为 1） */
  rngSuccessRate: number
  /** 各通货期望消耗（键为通货英文名 / 精华名 / 亡骨名） */
  currency: Record<string, number>
  /** 必成前置 / 操作提示（结构化步骤） */
  prerequisites: string[]
  /** 槽位是否溢出（目标数超过可用位） */
  slotOverflow: boolean
}

/** L1：标注每个目标的可用途径 */
export function labelSources(input: SolverInput): TargetSources[] {
  return input.targets.map((t) => {
    const essence = input.essence.filter((e) => e.statId === t.statId)
    const desecrate = input.desecrated.filter((m) => m.statId === t.statId && m.ilvl <= input.itemLevel)
    const socket = input.socket.filter((s) => s.statId === t.statId)
    const rngTiers = input.normal.filter((m) => m.statId === t.statId && m.ilvl <= input.itemLevel)
    const rng = rngTiers.length ? { weight: Math.max(...rngTiers.map((m) => m.weight)), tiers: rngTiers } : null
    return { target: t, essence, desecrate, socket, rng, deterministic: essence.length > 0 || socket.length > 0 }
  })
}

/** family 在 normal 池中的总权重（按 gen），用于 RNG 概率排序 */
function rngHardness(src: TargetSources): number {
  // 没有 RNG 途径 → 最难（排前面优先锚定）；否则权重越低越难
  return src.rng ? src.rng.weight : -1
}

/**
 * L2：贪心分配锚点 + 必成/概率/成本/前置。
 * 策略：镶嵌目标→镶嵌；精华槽(1)与墓园槽(1)各留给"最难 RNG"的目标；其余 RNG 崇高填充。
 */
export function solve(input: SolverInput, rng: () => number = Math.random): SolverPlan {
  const sources = labelSources(input)
  const maxPre = input.maxPrefix ?? 3
  const maxSuf = input.maxSuffix ?? 3
  const usedPre = input.used?.prefix ?? 0
  const usedSuf = input.used?.suffix ?? 0

  const assignments: Assignment[] = []
  const prerequisites: string[] = []
  const currency: Record<string, number> = {}
  const bump = (k: string, n = 1): void => { currency[k] = (currency[k] ?? 0) + n }

  const assigned = new Set<SolverTarget>()

  // 1) 镶嵌目标（不占词缀位，确定）
  for (const s of sources) {
    if (assigned.has(s.target)) continue
    if (s.socket.length) {
      assignments.push({ target: s.target, method: 'socket', detail: s.socket[0].name })
      bump(s.socket[0].name)
      assigned.add(s.target)
    }
  }

  // 2) 精华槽（1 个）：留给"最难 RNG 且有精华"的目标
  const essCandidates = sources
    .filter((s) => !assigned.has(s.target) && s.essence.length)
    .sort((a, b) => rngHardness(a) - rngHardness(b))
  if (essCandidates.length) {
    const s = essCandidates[0]
    const ess = s.essence.find((e) => e.isPerfect) ?? s.essence[0]
    assignments.push({ target: s.target, method: 'essence', detail: ess.essenceName })
    bump(ess.essenceName)
    assigned.add(s.target)
    if (ess.isPerfect && ess.removes) {
      prerequisites.push(`完美精华「${ess.essenceName}」会移除一条随机${ess.gen === 'prefix' ? '前缀' : '后缀'}，需先填满另一侧或用对应定向预兆，避免误删目标`)
    }
  }

  // 3) 墓园槽（1 个）：留给剩余"最难 RNG 且有墓园"的目标
  const desCandidates = sources
    .filter((s) => !assigned.has(s.target) && s.desecrate.length)
    .sort((a, b) => rngHardness(a) - rngHardness(b))
  if (desCandidates.length) {
    const s = desCandidates[0]
    assignments.push({ target: s.target, method: 'desecrate', detail: '墓园三选一' })
    bump('Abyssal Bone')
    assigned.add(s.target)
    prerequisites.push(`墓园词缀在「灵魂之井」三选一揭示，用 Omen of Sinistral/Dextral Necromancy 定向${s.target.gen === 'prefix' ? '前缀' : '后缀'}提升命中`)
  }

  // 4) 其余目标 → RNG（崇高填充）
  const rngTargets = sources.filter((s) => !assigned.has(s.target))
  for (const s of rngTargets) assignments.push({ target: s.target, method: 'rng', detail: s.rng ? `权重 ${s.rng.weight}` : '无可用途径' })

  // 槽位校验：目标占的前/后缀位（镶嵌不占）
  const tgtPre = assignments.filter((a) => a.method !== 'socket' && a.target.gen === 'prefix').length
  const tgtSuf = assignments.filter((a) => a.method !== 'socket' && a.target.gen === 'suffix').length
  const slotOverflow = usedPre + tgtPre > maxPre || usedSuf + tgtSuf > maxSuf

  // RNG 部分概率与消耗
  let rngSuccessRate = 1
  const rngOnly = rngTargets.filter((s) => s.target.statId)
  if (rngOnly.length) {
    const anchoredFamilies = new Set(assignments.filter((a) => a.method !== 'rng').map((a) => sourceFamily(sources, a.target)))
    const toSim = (m: SolMod): SimMod => ({ family: m.family, tier: m.tier, ilvl: m.ilvl, weight: m.weight })
    const prefixPool = input.normal.filter((m) => m.gen === 'prefix' && !anchoredFamilies.has(m.family)).map(toSim)
    const suffixPool = input.normal.filter((m) => m.gen === 'suffix' && !anchoredFamilies.has(m.family)).map(toSim)
    const simTargets: SimTarget[] = rngOnly.map((s) => ({ gen: s.target.gen, family: rngFamily(s) }))
    const r = simulate({ prefixPool, suffixPool, itemLevel: input.itemLevel, targets: simTargets, method: 'exaltFill', iterations: 6000, maxRebase: 150 }, rng)
    rngSuccessRate = r.successRate
    for (const k in r.avgCurrency) bump(k, r.avgCurrency[k])
    prerequisites.push(`剩余 ${rngOnly.length} 个目标需崇高石填充，按权重命中；可用 Omen of Sinistral/Dextral Exaltation 定向前/后缀`)
  }

  const unreachable = rngTargets.some((s) => !s.rng && !s.essence.length && !s.desecrate.length && !s.socket.length)
  const mustSucceed = !slotOverflow && !unreachable && rngOnly.length === 0

  return { sources, assignments, mustSucceed, rngSuccessRate, currency, prerequisites, slotOverflow }
}

/** 目标在 normal 池里的 family（RNG 模拟用） */
function rngFamily(s: TargetSources): string {
  return s.rng?.tiers[0]?.family ?? s.target.statId
}
function sourceFamily(sources: TargetSources[], t: SolverTarget): string {
  const s = sources.find((x) => x.target === t)
  return s ? rngFamily(s) : t.statId
}
