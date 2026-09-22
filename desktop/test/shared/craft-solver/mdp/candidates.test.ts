/**
 * solveCandidates 候选打法单测：缺价通货不参与求解；逐级禁用主力通货(不含预兆)，
 * 每级期望成本不低于上一级；首个候选与直接求解的 V0 一致。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { solveCandidates } from '@shared/craft-solver/mdp/candidates'
import { mdpCostItems } from '@shared/craft-solver/mdp/cost'
import type { CraftItemState, CraftRoutePools, MdpAction, SolMod, TargetAffixSpec } from '@shared/craft-solver'

const blankNormal: CraftItemState = {
  baseCode: 'Ring', itemLevel: 82, rarity: 'normal', corrupted: false,
  prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false,
}
const T = (id: string, statId: string, gen: 'prefix' | 'suffix'): TargetAffixSpec => ({
  targetId: id, statId, family: statId.toUpperCase(), gen, label: 'x',
  tier: { mode: 'minimum', tier: 1 }, source: 'any', required: true,
})
const M = (statId: string, gen: 'prefix' | 'suffix', weight: number): SolMod => ({ statId, family: statId.toUpperCase(), gen, tier: 1, ilvl: 80, weight })

const targets = [T('t1', 'a', 'suffix'), T('t2', 'b', 'prefix')]
const pools: CraftRoutePools = {
  normal: [M('a', 'suffix', 20), M('f', 'suffix', 200), M('g', 'suffix', 200), M('h', 'suffix', 200),
    M('b', 'prefix', 20), M('x', 'prefix', 200), M('y', 'prefix', 200), M('z', 'prefix', 200)],
  desecrated: [], essence: [], socket: [],
}
const input = { state: blankNormal, targets, pools }
const itemsOf = (a: MdpAction) => mdpCostItems(a, targets, pools, 'Ring')

// 建图时枚举到的全部通货(含被同分布更便宜动作合并掉的)统一定价 1,再按需删掉某项制造缺价
const allCurrencies = (): string[] => {
  const set = new Set<string>()
  solveMdp(input, { costOf: (a) => { for (const it of itemsOf(a)) set.add(it.currency); return 1 }, homogenisingOk: true })
  return [...set]
}

describe('solveCandidates 候选打法', () => {
  it('首个候选即期望成本最低方案,后续候选逐级多禁用一种非预兆通货且成本不降', () => {
    const prices = Object.fromEntries(allCurrencies().map((c) => [c, 1]))
    const { candidates, missingPrices } = solveCandidates(input, { prices, homogenisingOk: true })
    const direct = solveMdp(input, { costOf: (a) => itemsOf(a).reduce((s, it) => s + it.count, 0), homogenisingOk: true })

    expect(missingPrices).toEqual([])
    expect(candidates.length).toBeGreaterThanOrEqual(2)
    expect(candidates[0].without).toEqual([])
    expect(candidates[0].expectedCost).toBeCloseTo(direct.value[direct.startId], 6)
    for (let i = 1; i < candidates.length; i++) {
      const c = candidates[i]
      expect(c.without.slice(0, -1)).toEqual(candidates[i - 1].without)
      expect(c.without.every((x) => !x.startsWith('Omen of '))).toBe(true)
      expect(c.explain.bill.some((b) => c.without.includes(b.currency))).toBe(false)
      expect(c.expectedCost).toBeGreaterThanOrEqual(candidates[i - 1].expectedCost * (1 - 1e-9))
    }
    for (const c of candidates) {
      expect(Math.abs(c.stats.cost.mean - c.expectedCost) / c.expectedCost).toBeLessThan(0.05)
      expect(c.stats.cost.p10).toBeLessThanOrEqual(c.stats.cost.p90)
    }
  })

  it('缺价通货不参与求解,名单随结果返回', () => {
    const all = allCurrencies()
    const full = solveCandidates(input, { prices: Object.fromEntries(all.map((c) => [c, 1])), homogenisingOk: true, max: 1 })
    const used = full.candidates[0].explain.bill[0].currency
    const prices = Object.fromEntries(all.filter((c) => c !== used).map((c) => [c, 1]))
    const { candidates, missingPrices } = solveCandidates(input, { prices, homogenisingOk: true, max: 1 })

    expect(missingPrices).toContain(used)
    expect(candidates).toHaveLength(1)
    expect(candidates[0].explain.bill.some((b) => b.currency === used)).toBe(false)
  })

  it('无价时按操作次数求解,首个候选成本即期望操作次数', () => {
    const { candidates, missingPrices } = solveCandidates(input, { homogenisingOk: true, max: 1 })
    const direct = solveMdp(input, { homogenisingOk: true })
    expect(missingPrices).toEqual([])
    expect(candidates[0].expectedCost).toBeCloseTo(direct.value[direct.startId], 6)
  })

  it('首个候选不可解时返回空列表', () => {
    const { candidates } = solveCandidates({ ...input, pools: { normal: [], desecrated: [], essence: [], socket: [] } })
    expect(candidates).toEqual([])
  })
})
