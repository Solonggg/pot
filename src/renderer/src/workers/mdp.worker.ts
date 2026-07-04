/**
 * MDP 求解 Web Worker：solveMdp 状态爆炸时耗时数秒到数十秒，放独立线程避免冻结渲染主线程。
 * extractTopPlans 依赖 action 引用相等（plan.ts 里 a.action === action），必须与求解同线程执行，只回传纯数据 tops。
 * 不传 costOf：单位成本模式(unitCostOf)——目标是最小化期望操作次数，即「按成功概率优先」(几何重试期望次数 = 1/p)；
 * 价值估算的真实通货计价能力保留在 solveMdp(opts.costOf)，后续重启接线即恢复。
 * author: wangjie
 */
import {
  solveMdp, extractTopPlans,
  type CraftItemState, type CraftRoutePools, type MdpPlan, type TargetAffixSpec
} from '@shared/craft-solver'

export interface MdpWorkerRequest {
  state: CraftItemState
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
}

export type MdpWorkerResponse = { tops: MdpPlan[] } | { error: string }

self.onmessage = (ev: MessageEvent<MdpWorkerRequest>): void => {
  const { state, targets, pools } = ev.data
  try {
    // 同化预兆 0.5 起不限基底(poe2db:"add a Modifier of the same type as an existing Modifier",无戒指限制)
    const sol = solveMdp({ state, targets, pools }, { homogenisingOk: true })
    const tops = sol.solvable ? extractTopPlans(sol, 3) : []
    self.postMessage({ tops } satisfies MdpWorkerResponse)
  } catch (e) {
    self.postMessage({ error: String(e) } satisfies MdpWorkerResponse)
  }
}
