/**
 * 全枚举状态图 MDP —— 候选打法:先求期望成本最低的方案,再逐级禁用上一个方案里花费最多的通货重解
 * (换一种主力通货),每个候选都是各自限制下的最优解。每个候选附抽样得到的成本与操作次数分布,
 * 供界面按"省钱 / 省事 / 稳"排序。有价时缺价通货不参与求解,名单随结果返回。
 * author: wangjie
 */
import { solveMdp } from './solve'
import { extractExplain, type MdpExplain } from './explain'
import { simulatePolicy, type MdpSimStats } from './simulate'
import { mdpCostItems } from './cost'
import type { MdpAction } from './actions'
import type { CraftRouteInput } from '../types'

export interface MdpCandidate {
  /** 在用户禁用之外额外禁用的通货英文名(按禁用先后),首个候选为空 */
  without: string[]
  /** 期望成本(有价=崇高石,无价=操作次数),与 explain.expectedTotal 同口径 */
  expectedCost: number
  stats: MdpSimStats
  explain: MdpExplain
}

/** 两份账单的通货与期望数量一致(相对误差 1e-6)即视为同一打法 */
const sameBill = (a: MdpExplain, b: MdpExplain): boolean =>
  a.bill.length === b.bill.length &&
  a.bill.every((x) => {
    const y = b.bill.find((z) => z.currency === x.currency)
    return !!y && Math.abs(x.count - y.count) <= 1e-6 * Math.max(1, x.count)
  })

/**
 * 依次求出最多 max 个候选,每出一个回调一次(界面可先展示最低成本方案)。
 * 首个候选不可解时返回空列表;后续某级不可解或与已有候选相同即停止。
 */
export function solveCandidates(
  input: CraftRouteInput,
  opts: { prices?: Record<string, number>; disabled?: string[]; homogenisingOk?: boolean; max?: number; onCandidate?: (c: MdpCandidate) => void } = {},
): { candidates: MdpCandidate[]; missingPrices: string[] } {
  const { prices, homogenisingOk } = opts
  const itemsOf = (a: MdpAction) => mdpCostItems(a, input.targets, input.pools, input.state.baseCode)
  const missing = new Set<string>()
  // 有价:通货价求和,缺价返回 Infinity 使动作不入图;无价:按操作次数求解
  const costOf = prices
    ? (a: MdpAction): number => itemsOf(a).reduce((s, it) => {
        const p = prices[it.currency]
        if (p == null) {
          missing.add(it.currency)
          return Infinity
        }
        return s + it.count * p
      }, 0)
    : undefined
  const candidates: MdpCandidate[] = []
  /** 求解一次;不可解或与已有候选相同返回 null */
  const attempt = (without: string[]): MdpCandidate | null => {
    const sol = solveMdp(input, { costOf, disabled: [...(opts.disabled ?? []), ...without], homogenisingOk })
    const explain = extractExplain(sol, itemsOf)
    const stats = simulatePolicy(sol)
    if (!explain || !stats || candidates.some((c) => sameBill(c.explain, explain))) return null
    const c: MdpCandidate = { without, expectedCost: explain.expectedTotal, stats, explain }
    candidates.push(c)
    opts.onCandidate?.(c)
    return c
  }
  // 禁用后无解的通货不可替代,记下不再重试
  const required = new Set<string>()
  /** 可换掉的主力通货:账单里除预兆外的通货,按期望花费降序(预兆只修饰通货,换掉它不算换打法) */
  const mains = (c: MdpCandidate): string[] =>
    c.explain.bill
      .filter((it) => !it.currency.startsWith('Omen of ') && !c.without.includes(it.currency) && !required.has(it.currency))
      .map((it) => ({ currency: it.currency, cost: it.count * (prices?.[it.currency] ?? 1) }))
      .sort((a, b) => b.cost - a.cost)
      .map((x) => x.currency)

  let last = attempt([])
  if (!last) return { candidates, missingPrices: [...missing] }
  let queue = mains(last)
  // 最多跳过 2 个不可替代的通货,限制总求解次数
  while (candidates.length < (opts.max ?? 3) && queue.length && required.size < 2) {
    const cur = queue.shift()!
    const next = attempt([...last.without, cur])
    if (!next) { required.add(cur); continue }
    last = next
    queue = mains(next)
  }
  return { candidates, missingPrices: [...missing] }
}
