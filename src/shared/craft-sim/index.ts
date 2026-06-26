/**
 * 做装蒙特卡洛模拟引擎（纯函数，零依赖，可测）
 * 模型：PoE2 加词缀 = 从可用池（ilvl 满足、family 未占用）按 spawn weight 加权抽一条；
 * 前/后缀各上限 3。给定目标词缀，模拟做装流程到成功，统计各通货消耗 → 实时物价折算崇高石成本。
 * 通货机制基于当前版本主流认知，集中在此便于随版本维护。
 * author: wangjie
 */

/** 抽样用的精简词缀（来自 craft.json 的 tier 级条目） */
export interface SimMod {
  family: string
  /** 1 = 最高阶（T1）；越小越好 */
  tier: number
  ilvl: number
  weight: number
}

/** 一个目标词缀：指定前/后缀 + family，可选最低可接受 tier（命中需 tier ≤ maxTier） */
export interface SimTarget {
  gen: 'prefix' | 'suffix'
  family: string
  /** 可接受的最差 tier（如 2 表示要 T1~T2）；不限则 undefined */
  maxTier?: number
}

export interface SimInput {
  prefixPool: SimMod[]
  suffixPool: SimMod[]
  /** 物品等级：决定哪些 tier 可被抽到 */
  itemLevel: number
  targets: SimTarget[]
  /** 做装方法 */
  method: 'exaltFill' | 'chaosSpam'
  /** 模拟次数（越大越稳，默认 20000） */
  iterations?: number
  /** 单次做装的重铸上限（防极低概率目标卡死） */
  maxRebase?: number
}

/** 通货消耗计数（键为通货英文名，与物价页对齐） */
export type CurrencyUse = Record<string, number>

export interface SimResult {
  /** 达成目标的占比（0~1） */
  successRate: number
  /** 每次成功平均各通货消耗 */
  avgCurrency: CurrencyUse
  /** 成功样本里"总崇高石成本"的中位数 / 90 分位（需传入价格才有意义，否则按数量） */
  iterations: number
}

/** 通货英文名（与 poe2scout 物价名对齐） */
export const CURRENCY = {
  alchemy: 'Orb of Alchemy',
  exalted: 'Exalted Orb',
  chaos: 'Chaos Orb',
  regal: 'Regal Orb',
  annul: 'Orb of Annulment'
} as const

interface ItemState {
  prefix: SimMod[]
  suffix: SimMod[]
  usedFam: Set<string>
}

/** 按 weight 加权抽一条；空数组返回 null */
function weightedPick(pool: SimMod[], rng: () => number): SimMod | null {
  let total = 0
  for (const m of pool) total += m.weight
  if (total <= 0) return null
  let r = rng() * total
  for (const m of pool) {
    r -= m.weight
    if (r <= 0) return m
  }
  return pool[pool.length - 1]
}

/** 可加入的词缀池：ilvl 满足且 family 未占用 */
function avail(pool: SimMod[], item: ItemState, itemLevel: number): SimMod[] {
  return pool.filter((m) => m.ilvl <= itemLevel && !item.usedFam.has(m.family))
}

/** 加一条词缀：按剩余空间选前/后缀，按权重抽；返回是否成功加入 */
function addOne(item: ItemState, input: SimInput, rng: () => number, forceGen?: 'prefix' | 'suffix'): boolean {
  const canPre = item.prefix.length < 3
  const canSuf = item.suffix.length < 3
  let gen = forceGen
  if (!gen) gen = canPre && canSuf ? (rng() < 0.5 ? 'prefix' : 'suffix') : canPre ? 'prefix' : canSuf ? 'suffix' : null as never
  if (!gen) return false
  if (gen === 'prefix' && !canPre) return false
  if (gen === 'suffix' && !canSuf) return false
  const m = weightedPick(avail(gen === 'prefix' ? input.prefixPool : input.suffixPool, item, input.itemLevel), rng)
  if (!m) return false
  item[gen].push(m)
  item.usedFam.add(m.family)
  return true
}

/** 物品是否满足全部目标 */
function meetsTargets(item: ItemState, targets: SimTarget[]): boolean {
  return targets.every((t) => {
    const list = t.gen === 'prefix' ? item.prefix : item.suffix
    return list.some((m) => m.family === t.family && (t.maxTier == null || m.tier <= t.maxTier))
  })
}

function freshItem(): ItemState {
  return { prefix: [], suffix: [], usedFam: new Set() }
}

/** 单次做装模拟，返回该次消耗（达成或触顶） */
function simulateOnce(input: SimInput, rng: () => number): { success: boolean; use: CurrencyUse } {
  const use: CurrencyUse = {}
  const bump = (k: string, n = 1): void => { use[k] = (use[k] ?? 0) + n }
  const maxRebase = input.maxRebase ?? 200

  for (let attempt = 0; attempt < maxRebase; attempt++) {
    if (input.method === 'chaosSpam') {
      // 混沌洗练：起手点金成 rare（4 词缀），之后混沌石「移除1随机+加1随机」直到达成
      if (attempt === 0) { bump(CURRENCY.alchemy); /* fresh below */ }
      let item = freshItem()
      for (let i = 0; i < 4; i++) addOne(item, input, rng)
      let spins = 0
      while (!meetsTargets(item, input.targets) && spins < 400) {
        bump(CURRENCY.chaos)
        spins++
        // 移除一条随机词缀
        const all = [...item.prefix.map((m) => ['prefix', m] as const), ...item.suffix.map((m) => ['suffix', m] as const)]
        if (all.length) {
          const [g, m] = all[Math.floor(rng() * all.length)]
          const arr = g === 'prefix' ? item.prefix : item.suffix
          arr.splice(arr.indexOf(m), 1)
          item.usedFam.delete(m.family)
        }
        addOne(item, input, rng)
      }
      if (meetsTargets(item, input.targets)) return { success: true, use }
      // 未成→重新点金重铸
      bump(CURRENCY.alchemy)
      continue
    }

    // exaltFill：点金成 rare（4 词缀）+ 崇高石填到满或达成
    bump(CURRENCY.alchemy)
    const item = freshItem()
    for (let i = 0; i < 4; i++) addOne(item, input, rng)
    while (!meetsTargets(item, input.targets) && item.prefix.length + item.suffix.length < 6) {
      if (!addOne(item, input, rng)) break
      bump(CURRENCY.exalted)
    }
    if (meetsTargets(item, input.targets)) return { success: true, use }
  }
  return { success: false, use }
}

/** 蒙特卡洛聚合：成功率 + 每次成功平均各通货消耗 */
export function simulate(input: SimInput, rng: () => number = Math.random): SimResult {
  const iterations = input.iterations ?? 20000
  let success = 0
  const sum: CurrencyUse = {}
  for (let i = 0; i < iterations; i++) {
    const { success: ok, use } = simulateOnce(input, rng)
    if (!ok) continue
    success++
    for (const k in use) sum[k] = (sum[k] ?? 0) + use[k]
  }
  const avgCurrency: CurrencyUse = {}
  if (success > 0) for (const k in sum) avgCurrency[k] = sum[k] / success
  return { successRate: success / iterations, avgCurrency, iterations }
}

/** 期望各通货消耗 × 单价（崇高石计）→ 总成本；缺价的通货按 0 计并返回缺失名单 */
export function estimateCost(avg: CurrencyUse, priceExalted: Record<string, number>): { total: number; missing: string[] } {
  let total = 0
  const missing: string[] = []
  for (const k in avg) {
    const p = priceExalted[k]
    if (p == null) { missing.push(k); continue }
    total += avg[k] * p
  }
  return { total, missing }
}
