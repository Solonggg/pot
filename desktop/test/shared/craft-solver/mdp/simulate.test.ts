/**
 * simulatePolicy 抽样模拟单测：均值与精确期望 V0 对拍，分位数有序，固定种子结果不变。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { simulatePolicy } from '@shared/craft-solver/mdp/simulate'
import type { CraftItemState, CraftRoutePools, SolMod, TargetAffixSpec } from '@shared/craft-solver'

const pools = (o: Partial<CraftRoutePools> = {}): CraftRoutePools => ({ normal: [], desecrated: [], essence: [], socket: [], ...o })
const blankNormal: CraftItemState = {
  baseCode: 'Ring', itemLevel: 82, rarity: 'normal', corrupted: false,
  prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false,
}
const T = (id: string, statId: string, gen: 'prefix' | 'suffix'): TargetAffixSpec => ({
  targetId: id, statId, family: statId.toUpperCase(), gen, label: 'x',
  tier: { mode: 'minimum', tier: 1 }, source: 'any', required: true,
})
const M = (statId: string, gen: 'prefix' | 'suffix', weight: number): SolMod => ({ statId, family: statId.toUpperCase(), gen, tier: 1, ilvl: 80, weight })

// 前后缀各一个目标,每侧命中 20/620;禁用发丝(预知按期望轮数计,会抹平分布),保留真实随机重试
const targets = [T('t1', 'a', 'suffix'), T('t2', 'b', 'prefix')]
const pool = pools({
  normal: [M('a', 'suffix', 20), M('f', 'suffix', 200), M('g', 'suffix', 200), M('h', 'suffix', 200),
    M('b', 'prefix', 20), M('x', 'prefix', 200), M('y', 'prefix', 200), M('z', 'prefix', 200)],
})
const solve = () => solveMdp({ state: blankNormal, targets, pools: pool }, { disabled: ["Hinekora's Lock"] })

describe('simulatePolicy 抽样模拟', () => {
  it('操作次数模式:抽样均值与精确期望 V0 相差 <5%,分位数有序', () => {
    const sol = solve()
    const st = simulatePolicy(sol)!
    const v0 = sol.value[sol.startId]
    expect(st.runs).toBe(4000)
    expect(Math.abs(st.ops.mean - v0) / v0).toBeLessThan(0.05)
    expect(st.ops.p10).toBeLessThan(st.ops.p50)
    expect(st.ops.p50).toBeLessThan(st.ops.p90)
    // 未传 costOf 时成本沿用求解成本(此处即操作次数)
    expect(st.cost).toEqual(st.ops)
  })

  it('自带 costOf:成本按传入口径累计,操作次数不变', () => {
    const sol = solve()
    const base = simulatePolicy(sol)!
    const tenfold = simulatePolicy(sol, { costOf: () => 10 })!
    expect(tenfold.ops).toEqual(base.ops)
    // 无预知动作,每步操作次数为 1:成本 = 步数 × 10
    expect(tenfold.cost.p50).toBe(base.ops.p50 * 10)
    expect(tenfold.cost.p90).toBe(base.ops.p90 * 10)
  })

  it('固定种子结果不变,换种子结果不同', () => {
    const sol = solve()
    expect(simulatePolicy(sol, { seed: 7 })).toEqual(simulatePolicy(sol, { seed: 7 }))
    expect(simulatePolicy(sol, { seed: 7 })!.ops.mean).not.toBe(simulatePolicy(sol, { seed: 8 })!.ops.mean)
  })

  it('不可解返回 null', () => {
    const sol = solveMdp({ state: blankNormal, targets, pools: pools() })
    expect(sol.solvable).toBe(false)
    expect(simulatePolicy(sol)).toBeNull()
  })
})
