/**
 * 吸收马尔可夫链期望（误删惩罚的数学内核，design §6.4）。
 * 状态 = 链上「已完成到第几步」，吸收态 = 全部完成。
 * - 无退化链 → 每步期望执行次数 = 1/p（与旧 Σ1/p happy-path 完全一致，保证向后兼容）。
 * - 有退化边（随机删除误删已成型词 → 退回更早步）→ 期望执行次数升高，反映真实成本。
 */
import { describe, expect, it } from 'vitest'
import { expectedVisits } from '@shared/craft-solver'
import type { MarkovStep } from '@shared/craft-solver'

const step = (successProb: number, extra?: Partial<MarkovStep>): MarkovStep => ({ successProb, ...extra })

describe('吸收马尔可夫链：期望执行次数', () => {
  it('确定性单步 p=1 → 恰好执行 1 次', () => {
    expect(expectedVisits([step(1)])).toEqual([1])
  })

  it('无退化单步 → 1/p（几何分布期望）', () => {
    const [v] = expectedVisits([step(0.25)])
    expect(v).toBeCloseTo(4)
  })

  it('无退化多步 → 每步 1/p，与旧 Σ1/p 口径一致（向后兼容）', () => {
    const v = expectedVisits([step(0.5), step(0.2), step(1)])
    expect(v[0]).toBeCloseTo(2)
    expect(v[1]).toBeCloseTo(5)
    expect(v[2]).toBeCloseTo(1)
  })

  it('退化边：末步失败必退回起点 → 期望显著高于无退化（误删惩罚）', () => {
    const plain = expectedVisits([step(0.5), step(0.5)])
    // 第 2 步(索引1)失败时 100% 退化回第 1 步(索引0)：删中已成型词需重做
    const degrade = expectedVisits([step(0.5), step(0.5, { degradeTo: 0, degradeProb: 1 })])
    const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0)
    expect(sum(degrade)).toBeGreaterThan(sum(plain))
    // 退化只增不减：每一步的期望访问次数都 ≥ 无退化版本
    expect(degrade[0]).toBeGreaterThan(plain[0])
  })

  it('部分退化（degradeProb<1）介于纯重试与纯退化之间', () => {
    const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0)
    const retry = sum(expectedVisits([step(0.5), step(0.4)]))
    const half = sum(expectedVisits([step(0.5), step(0.4, { degradeTo: 0, degradeProb: 0.5 })]))
    const full = sum(expectedVisits([step(0.5), step(0.4, { degradeTo: 0, degradeProb: 1 })]))
    expect(half).toBeGreaterThan(retry)
    expect(half).toBeLessThan(full)
  })
})
