/**
 * 做装蒙特卡洛模拟引擎：权重概率模型与成本折算
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { simulate, estimateCost, CURRENCY, type SimMod, type SimInput } from '@shared/craft-sim'
import { getCraftJson } from '../../helpers/game-data'

let craft: { classes: Record<string, { prefix: unknown[][]; suffix: unknown[][] }> }
beforeAll(async () => {
  craft = (await getCraftJson()) as unknown as typeof craft
})

/** 构造一个 family 的多 tier 词缀 */
const fam = (family: string, weight: number, tiers = 1): SimMod[] =>
  Array.from({ length: tiers }, (_, i) => ({ family, tier: i + 1, ilvl: 1, weight }))

// 前缀池：目标 family "Life"（权重 1000）+ 9 个干扰 family（各 1000）
const prefixPool: SimMod[] = [fam('Life', 1000), ...Array.from({ length: 9 }, (_, i) => fam(`P${i}`, 1000))].flat()
const suffixPool: SimMod[] = Array.from({ length: 10 }, (_, i) => fam(`S${i}`, 1000)).flat()

describe('simulate', () => {
  it('单目标前缀：高成功率且统计到崇高石/点金消耗', () => {
    const input: SimInput = {
      prefixPool, suffixPool, itemLevel: 100,
      targets: [{ gen: 'prefix', family: 'Life' }],
      method: 'exaltFill', iterations: 4000
    }
    const r = simulate(input)
    // 10 前缀 family、3 前缀位，单目标命中应为高概率
    expect(r.successRate).toBeGreaterThan(0.6)
    expect(r.avgCurrency[CURRENCY.alchemy]).toBeGreaterThan(0)
  })

  it('权重越高的目标，期望消耗越低（概率模型正确）', () => {
    const base = { suffixPool, itemLevel: 100, method: 'exaltFill' as const, iterations: 4000 }
    // 目标 family 权重高 vs 低，其余干扰相同
    const heavy: SimMod[] = [fam('T', 5000), ...Array.from({ length: 9 }, (_, i) => fam(`X${i}`, 1000))].flat()
    const light: SimMod[] = [fam('T', 200), ...Array.from({ length: 9 }, (_, i) => fam(`X${i}`, 1000))].flat()
    const tgt = [{ gen: 'prefix' as const, family: 'T' }]
    const rHeavy = simulate({ ...base, prefixPool: heavy, targets: tgt })
    const rLight = simulate({ ...base, prefixPool: light, targets: tgt })
    // 有重铸机制时成功率都趋近 1，差异体现在消耗：高权重目标更快命中 → 点金重铸更少
    const orbs = (r: typeof rHeavy): number => (r.avgCurrency[CURRENCY.alchemy] ?? 0) + (r.avgCurrency[CURRENCY.exalted] ?? 0)
    expect(orbs(rHeavy)).toBeLessThan(orbs(rLight))
  })

  it('chaosSpam 点金计数正确：首轮起手即达标 → 恰好 1 个点金、0 混沌（不重复计点金）', () => {
    const input: SimInput = {
      prefixPool: [{ family: 'Life', tier: 1, ilvl: 1, weight: 100 }],
      suffixPool: [],
      itemLevel: 100,
      targets: [{ gen: 'prefix', family: 'Life' }],
      method: 'chaosSpam', iterations: 50
    }
    // 恒定 rng=0.4：起手点金生成的 4 词缀必含唯一的 Life → 首轮直接达标，无需混沌
    const r = simulate(input, () => 0.4)
    expect(r.successRate).toBe(1)
    expect(r.avgCurrency[CURRENCY.alchemy]).toBe(1)
    expect(r.avgCurrency[CURRENCY.chaos] ?? 0).toBe(0)
  })

  it('estimateCost：期望消耗 × 单价（崇高石计）求和，缺价上报', () => {
    const avg = { [CURRENCY.alchemy]: 2, [CURRENCY.exalted]: 5 }
    const { total, missing } = estimateCost(avg, { [CURRENCY.alchemy]: 0.1, [CURRENCY.exalted]: 1 })
    expect(total).toBeCloseTo(2 * 0.1 + 5 * 1)
    expect(missing).toEqual([])
    const r2 = estimateCost(avg, { [CURRENCY.exalted]: 1 })
    expect(r2.missing).toContain(CURRENCY.alchemy)
  })

  it('真实 craft.json：Bow 选一个后缀 family 目标，输出有限且合理', () => {
    const bow = (craft as { classes: Record<string, { prefix: unknown[][]; suffix: unknown[][] }> }).classes.Bow
    const toSim = (r: unknown[]): SimMod => ({ family: r[0] as string, tier: r[2] as number, ilvl: r[3] as number, weight: r[4] as number })
    const prefixPool = bow.prefix.map(toSim)
    const suffixPool = bow.suffix.map(toSim)
    const fam = suffixPool[0].family
    const r = simulate({ prefixPool, suffixPool, itemLevel: 82, targets: [{ gen: 'suffix', family: fam }], method: 'exaltFill', iterations: 3000 })
    expect(r.successRate).toBeGreaterThan(0)
    expect(r.successRate).toBeLessThanOrEqual(1)
    expect(r.avgCurrency[CURRENCY.alchemy]).toBeGreaterThan(0)
    expect(Number.isFinite(r.avgCurrency[CURRENCY.exalted] ?? 0)).toBe(true)
  })
})
