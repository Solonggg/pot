/**
 * mdp.worker 单位成本(期望操作次数)模式契约测试。
 * worker 已断开真实价格接线：Request 只带 { state, targets, pools }，solveMdp 不传 costOf。
 * 此时 V(s) = 期望操作次数、Top-N 按次数升序 = 按成功概率优先(几何重试期望次数 = 1/p)。
 * worker 模块本身含 self.onmessage 无法在 node 直接 import，这里按其 Request 形状复现同一求解调用。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { extractTopPlans } from '@shared/craft-solver/mdp/plan'
import type { CraftItemState, CraftRoutePools, SolMod, TargetAffixSpec } from '@shared/craft-solver'

// worker 的求解调用：仅 state/targets/pools，homogenisingOk:true，无 costOf(单位成本)
const workerSolve = (state: CraftItemState, targets: TargetAffixSpec[], pools: CraftRoutePools) =>
  solveMdp({ state, targets, pools }, { homogenisingOk: true })

const mod = (o: Partial<SolMod>): SolMod => ({ statId: 'a', family: 'A', gen: 'suffix', tier: 1, ilvl: 80, weight: 100, ...o })
const pools = (o: Partial<CraftRoutePools> = {}): CraftRoutePools => ({ normal: [], desecrated: [], essence: [], socket: [], ...o })
const blankRare = (o: Partial<CraftItemState> = {}): CraftItemState => ({
  baseCode: 'Ring', itemLevel: 82, rarity: 'rare', corrupted: false,
  prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false, ...o,
})
const T = (o: Partial<TargetAffixSpec>): TargetAffixSpec => ({
  targetId: 't', statId: 's', family: 'F', gen: 'suffix', label: 'x',
  tier: { mode: 'minimum', tier: 1 }, source: 'any', required: true, ...o,
})

describe('mdp.worker 单位成本模式(无 prices)', () => {
  it('无 prices/costOf 求解返回 Top-N，且 expectedTotal 为期望操作次数语义', () => {
    // 单后缀目标，命中族 A(权重100) vs 填充族 FILL(权重300) → 单次命中 1/4，期望次数有限小值
    const targets = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix' })]
    const p = pools({ normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 300 })] })
    const sol = workerSolve(blankRare(), targets, p)
    const tops = extractTopPlans(sol, 3)

    expect(sol.solvable).toBe(true)
    expect(tops.length).toBeGreaterThan(0)
    expect(tops.length).toBeLessThanOrEqual(3)
    // 期望操作次数：有限且 > 0；单目标 1/4 命中远小于 400
    expect(Number.isFinite(tops[0].expectedTotal)).toBe(true)
    expect(tops[0].expectedTotal).toBeGreaterThan(0)
    expect(tops[0].expectedTotal).toBeLessThan(30)
    // Top-N 按期望次数升序(成功概率优先)
    for (let i = 1; i < tops.length; i++) expect(tops[i].expectedTotal).toBeGreaterThanOrEqual(tops[i - 1].expectedTotal)
    // 每条方案都有起手步骤
    expect(tops.every((tp) => tp.steps.length > 0)).toBe(true)
  })

  it('闭式对拍:p=1/400 单目标 → 定向预知路线期望次数=1/p=400(几何语义)', () => {
    // 空 rare 单后缀目标，池内只有命中族 A(权重1) + 填充族 F(权重399)，无精髓/渎灵/镶嵌。
    // 单位成本下每次操作计 1，几何重试期望次数 = 1/p。
    // 「崇高石·预知」(定向发丝：前进分支归一、不满意打品质重摇)是纯几何单槽路线 → 期望次数恰为 1/p = 400，
    // 这就是设计闭式所指的 p=1/400→≈400。solveMdp 把它作为一条 startPlan 暴露(q=400.0)。
    const targets = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix' })]
    const p400 = pools({ normal: [mod({ statId: 'a', family: 'A', weight: 1 }), mod({ statId: 'f', family: 'F', weight: 399 })] })
    const sol = workerSolve(blankRare(), targets, p400)

    expect(sol.converged).toBe(true)
    expect(sol.solvable).toBe(true)
    // 纯几何单槽路线(lock/预知):期望次数 = 1/p = 400
    const foresight = sol.startPlans.find((p) => p.action.kind === 'exalt' && p.action.lock && !p.action.greater)
    expect(foresight).toBeTruthy()
    expect(foresight!.q).toBeCloseTo(400.0, 0)

    // 求解目标是最小化期望次数(成功概率优先)：整体最优会利用开放双槽并行+混沌重摇，比单槽几何 400 更省。
    // 期望次数语义校验：全局最优有限、> 0 且不超过纯几何 400(不会比单槽几何路线更差)。
    const v0 = sol.value.get(sol.startSig)!
    expect(Number.isFinite(v0)).toBe(true)
    expect(v0).toBeGreaterThan(0)
    expect(v0).toBeLessThanOrEqual(400.0 + 1e-6)
  })
})
