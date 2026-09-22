/**
 * MDP 求解 Web Worker：solveMdp 状态爆炸时耗时数秒到数十秒，放独立线程避免冻结渲染主线程。
 * extractTopPlans 依赖 action 引用相等（plan.ts 里 a.action === action），必须与求解同线程执行，只回传纯数据 tops。
 * 价格接线：Request 带 prices（通货英文名→崇高石计价）时构建 costOf（mdpCostItems × 单价，缺价的动作不参与求解），
 * 求解按崇高石期望成本最优、tops.expectedTotal 即期望成本；不带 prices 则退回单位成本模式（最小化期望操作次数）。
 * disabled（通货/预兆英文名清单）透传 solveMdp 剔除对应动作。缺价通货名随响应回传 missingPrices 供 UI 提示。
 * author: wangjie
 */
import {
  solveMdp, extractTopPlans, extractExplain, mdpCostItems,
  type CraftItemState, type CraftRoutePools, type MdpAction, type MdpExplain, type MdpPlan, type TargetAffixSpec
} from '@shared/craft-solver'

export interface MdpWorkerRequest {
  state: CraftItemState
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
  /** 通货英文名→崇高石计价；有则求解按真实成本最优，无则单位成本 */
  prices?: Record<string, number>
  /** 禁用的通货/预兆英文名清单 */
  disabled?: string[]
}

export type MdpWorkerResponse = { tops: MdpPlan[]; missingPrices: string[]; explain: MdpExplain | null } | { error: string }

self.onmessage = (ev: MessageEvent<MdpWorkerRequest>): void => {
  const { state, targets, pools, prices, disabled } = ev.data
  try {
    // 缺价通货收集；含缺价通货的动作返回 Infinity，不进入状态图
    const missing = new Set<string>()
    const costOf = prices
      ? (a: MdpAction): number => mdpCostItems(a, targets, pools, state.baseCode).reduce((s, it) => {
          const p = prices[it.currency]
          if (p == null) {
            missing.add(it.currency)
            return Infinity
          }
          return s + it.count * p
        }, 0)
      : undefined
    // 同化预兆 0.5 起不限基底(poe2db:"add a Modifier of the same type as an existing Modifier",无戒指限制)
    const sol = solveMdp({ state, targets, pools }, { homogenisingOk: true, costOf, disabled })
    const tops = sol.solvable ? extractTopPlans(sol, 3) : []
    // 过程详解(阶段聚合):action 引用不出线程,costItems 在此闭包内展开为纯数据
    const explain = extractExplain(sol, (a: MdpAction) => mdpCostItems(a, targets, pools, state.baseCode))
    self.postMessage({ tops, missingPrices: [...missing], explain } satisfies MdpWorkerResponse)
  } catch (e) {
    self.postMessage({ error: String(e) } satisfies MdpWorkerResponse)
  }
}
