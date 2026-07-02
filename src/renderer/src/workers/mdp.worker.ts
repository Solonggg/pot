/**
 * MDP 求解 Web Worker：solveMdp 状态爆炸时耗时数秒到数十秒，放独立线程避免冻结渲染主线程。
 * extractTopPlans 依赖 action 引用相等（plan.ts 里 a.action === action），必须与求解同线程执行，
 * 只回传纯数据 tops；costOf 回调无法跨线程传递，改传 prices/code 在 Worker 内重建。
 * author: wangjie
 */
import {
  solveMdp, extractTopPlans, mdpCostItems,
  type CraftItemState, type CraftRoutePools, type MdpAction, type MdpPlan, type TargetAffixSpec
} from '@shared/craft-solver'

export interface MdpWorkerRequest {
  state: CraftItemState
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
  prices: Record<string, number>
  code: string
}

export type MdpWorkerResponse = { tops: MdpPlan[] } | { error: string }

self.onmessage = (ev: MessageEvent<MdpWorkerRequest>): void => {
  const { state, targets, pools, prices, code } = ev.data
  try {
    // 成本 = Σ(具体通货实时价 × 期望数量)：崇高变体/预兆/精髓名/骨头名分别计价(cost.ts)，缺价回退 1E；
    // 0 价(poe2scout 蜕变石等)钳到 0.01E 下限——零成本动作是求解数值隐患,也会让"无限刷 0 价通货"成为伪最优
    const costOf = (a: MdpAction): number => mdpCostItems(a, targets, pools, code).reduce((s, it) => s + Math.max(prices[it.currency] ?? 1, 0.01) * it.count, 0)
    // 同化预兆 0.5 起不限基底(poe2db:"add a Modifier of the same type as an existing Modifier",无戒指限制)
    const sol = solveMdp({ state, targets, pools }, { costOf, homogenisingOk: true })
    const tops = sol.solvable ? extractTopPlans(sol, 3) : []
    self.postMessage({ tops } satisfies MdpWorkerResponse)
  } catch (e) {
    self.postMessage({ error: String(e) } satisfies MdpWorkerResponse)
  }
}
