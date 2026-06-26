/**
 * 做装方案求解器（纯函数，可测）：给物品 + 目标词缀，分析每个目标的获取途径，
 * 贪心分配确定性锚点（精华1 / 墓园1 / 镶嵌 / RNG），输出有序操作步骤、是否必成、成功概率、总消耗。
 *
 * PoE2 0.5 做装顺序铁律：镶嵌 → 精华(占 crafted 槽) → 墓园(占 desecrated 槽) → 崇高填充(占剩余词缀位)。
 * 槽位约束：前缀≤3 后缀≤3；crafted 槽1；墓园槽1；镶嵌不占词缀位。
 * RNG 剩余部分概率/消耗复用 craft-sim 蒙特卡洛子引擎。
 * author: wangjie
 */
import { simulate, type SimMod, type SimTarget } from '../craft-sim'

export type Gen = 'prefix' | 'suffix'

export interface SolMod { statId: string | null; family: string; gen: Gen; tier: number; ilvl: number; weight: number }
export interface SolEssence { statId: string | null; gen: Gen; essenceName: string; isPerfect: boolean; removes: boolean }
export interface SolSocket { statId: string | null; name: string }

export interface SolverTarget {
  statId: string
  gen: Gen
  label: string
}

export interface SolverInput {
  normal: SolMod[]
  desecrated: SolMod[]
  essence: SolEssence[]
  socket: SolSocket[]
  itemLevel: number
  targets: SolverTarget[]
  used?: { prefix: number; suffix: number }
  maxPrefix?: number
  maxSuffix?: number
}

export type Method = 'essence' | 'desecrate' | 'socket' | 'rng'

export interface TargetSources {
  target: SolverTarget
  essence: SolEssence[]
  desecrate: SolMod[]
  socket: SolSocket[]
  rng: { weight: number; tiers: SolMod[] } | null
  deterministic: boolean
}

export interface Assignment {
  target: SolverTarget
  method: Method
  detail: string
}

/** 一个有序操作步骤 */
export interface CraftStep {
  /** 步骤序号（1-based） */
  order: number
  /** 操作方法 */
  method: Method
  /** 目标描述（该步瞄准的词缀家庭名） */
  targetLabel: string
  /** 具体操作（通货名 / 精华名 / 镶嵌名） */
  action: string
  /** 操作说明（为什么这一步 / 风险提示 / 概率） */
  note: string
  /** 该步涉及的通货 key（格式 "ex:通货名" 如 "ex:Lesser Essence of the Body" 或 "cur:Exalted Orb"），UI 层翻译 */
  currencyKey: string
  /** 该步消耗数量 */
  quantity: number
  /** 是否确定性成功 */
  deterministic: boolean
}

export interface SolverPlan {
  sources: TargetSources[]
  assignments: Assignment[]
  /** 有序操作步骤（镶嵌→精华→墓园→崇高填充） */
  steps: CraftStep[]
  mustSucceed: boolean
  rngSuccessRate: number
  /** 各通货期望消耗（键为英文名，供物价匹配 + UI 翻译） */
  currency: Record<string, number>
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

function rngHardness(src: TargetSources): number {
  return src.rng ? src.rng.weight : -1
}

function genChar(g: Gen): string { return g === 'prefix' ? '前' : '后' }

/**
 * L2：贪心锚点分配 + 输出有序步骤（按 PoE2 做装顺序：镶嵌→精华→墓园→崇高填充）。
 */
export function solve(input: SolverInput, rng: () => number = Math.random): SolverPlan {
  const sources = labelSources(input)
  const maxPre = input.maxPrefix ?? 3
  const maxSuf = input.maxSuffix ?? 3
  const usedPre = input.used?.prefix ?? 0
  const usedSuf = input.used?.suffix ?? 0

  const assignments: Assignment[] = []
  const steps: CraftStep[] = []
  let stepOrder = 0
  const currency: Record<string, number> = {}
  const bump = (k: string, n = 1): void => { currency[k] = (currency[k] ?? 0) + n }

  const assigned = new Set<SolverTarget>()

  // ---- 步骤 1：镶嵌（不占词缀位，确定，可多目标） ----
  for (const s of sources) {
    if (assigned.has(s.target) || !s.socket.length) continue
    const sock = s.socket[0]
    stepOrder++
    assignments.push({ target: s.target, method: 'socket', detail: sock.name })
    steps.push({
      order: stepOrder, method: 'socket', targetLabel: s.target.label,
      action: sock.name, note: '符文/魂晶不可移除，确认后用',
      currencyKey: `ex:${sock.name}`, quantity: 1, deterministic: true
    })
    bump(sock.name)
    assigned.add(s.target)
  }

  // ---- 步骤 2：精华（crafted 槽 = 1） ----
  const essCands = sources
    .filter((s) => !assigned.has(s.target) && s.essence.length)
    .sort((a, b) => rngHardness(a) - rngHardness(b))
  if (essCands.length) {
    const s = essCands[0]
    const ess = s.essence.find((e) => e.isPerfect) ?? s.essence[0]
    stepOrder++
    assignments.push({ target: s.target, method: 'essence', detail: ess.essenceName })
    bump(ess.essenceName)
    assigned.add(s.target)

    let note = ess.isPerfect
      ? `${genChar(ess.gen)}缀 | 完美精华会移除一条随机${ess.gen === 'prefix' ? '后缀' : '前缀'}再保证目标，需先填满对侧或用定向预兆防止误删`
      : `${genChar(ess.gen)}缀 | 普通精华直接加保证词缀，确定性必成`
    steps.push({
      order: stepOrder, method: 'essence', targetLabel: s.target.label,
      action: ess.essenceName, note, currencyKey: `ex:${ess.essenceName}`, quantity: 1, deterministic: true
    })
  }

  // ---- 步骤 3：墓园（desecrated 槽 = 1，不占 crafted 槽，在精华之后） ----
  const desCands = sources
    .filter((s) => !assigned.has(s.target) && s.desecrate.length)
    .sort((a, b) => rngHardness(a) - rngHardness(b))
  if (desCands.length) {
    const s = desCands[0]
    stepOrder++
    assignments.push({ target: s.target, method: 'desecrate', detail: '亡骨三选一' })
    bump('Abyssal Bone')
    assigned.add(s.target)
    steps.push({
      order: stepOrder, method: 'desecrate', targetLabel: s.target.label,
      action: 'Abyssal Bone', note: `${genChar(s.target.gen)}缀 | 墓园三选一，命中率 ~33%（可用 Omen of Sinistral/Dextral Necromancy 定向前/后缀）`,
      currencyKey: 'ex:Abyssal Bone', quantity: 1, deterministic: false
    })
  }

  // ---- 步骤 4：崇高石填充（剩余空位，RNG） ----
  const rngTargets = sources.filter((s) => !assigned.has(s.target))
  const rngOnly = rngTargets.filter((s) => s.target.statId)

  // 检查槽位是否还够
  const tgtPre = assignments.filter((a) => a.method !== 'socket' && a.target.gen === 'prefix').length + rngTargets.filter((s) => s.target.gen === 'prefix').length
  const tgtSuf = assignments.filter((a) => a.method !== 'socket' && a.target.gen === 'suffix').length + rngTargets.filter((s) => s.target.gen === 'suffix').length
  const slotOverflow = usedPre + tgtPre > maxPre || usedSuf + tgtSuf > maxSuf

  // 算 RNG 部分
  let rngSuccessRate = 1
  if (rngOnly.length && !slotOverflow) {
    const anchoredFamilies = new Set(assignments.filter((a) => a.method !== 'rng').map((a) => sourceFamily(sources, a.target)))
    const toSim = (m: SolMod): SimMod => ({ family: m.family, tier: m.tier, ilvl: m.ilvl, weight: m.weight })
    const prefixPool = input.normal.filter((m) => m.gen === 'prefix' && !anchoredFamilies.has(m.family)).map(toSim)
    const suffixPool = input.normal.filter((m) => m.gen === 'suffix' && !anchoredFamilies.has(m.family)).map(toSim)
    const simTargets: SimTarget[] = rngOnly.map((s) => ({ gen: s.target.gen, family: rngFamily(s) }))
    const r = simulate({ prefixPool, suffixPool, itemLevel: input.itemLevel, targets: simTargets, method: 'exaltFill', iterations: 6000, maxRebase: 150 }, rng)
    rngSuccessRate = r.successRate
    for (const k in r.avgCurrency) bump(k, r.avgCurrency[k])
  }

  // 每个 RNG 目标一条步骤
  for (const s of rngTargets) {
    stepOrder++
    assignments.push({ target: s.target, method: 'rng', detail: s.rng ? `权重 ${s.rng.weight}` : '无可用途径' })
    const hasRng = !!s.rng
    const remaining = rngTargets.filter((x) => x.rng).length
    steps.push({
      order: stepOrder, method: 'rng', targetLabel: s.target.label,
      action: 'Exalted Orb',
      note: hasRng
        ? `${genChar(s.target.gen)}缀 | 崇高空位填充，权重 ${s.rng?.weight ?? '—'}；${remaining > 1 ? `共 ${remaining} 目标需崇高` : ''}可用 Omen 定向前/后缀`
        : '无可用途径：词缀池中无该词缀或 ilvl 不足',
      currencyKey: 'cur:Exalted Orb',
      quantity: hasRng ? rngOnly.length ? (rngSuccessRate > 0 ? 1 / rngSuccessRate : 0) : 1 : 0,
      deterministic: false
    })
  }

  const unreachable = rngTargets.some((s) => !s.rng && !s.essence.length && !s.desecrate.length && !s.socket.length)
  const mustSucceed = !slotOverflow && !unreachable && rngOnly.length === 0

  return { sources, assignments, steps, mustSucceed, rngSuccessRate, currency, slotOverflow }
}

function rngFamily(s: TargetSources): string {
  return s.rng?.tiers[0]?.family ?? s.target.statId
}
function sourceFamily(sources: TargetSources[], t: SolverTarget): string {
  const s = sources.find((x) => x.target === t)
  return s ? rngFamily(s) : t.statId
}
