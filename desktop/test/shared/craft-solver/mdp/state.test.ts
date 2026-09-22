import { describe, expect, it } from 'vitest'
import { toAbstract, abstractSignature, packState, isGoal, slotUsage, fillOf, type AbstractState } from '@shared/craft-solver/mdp/state'
import type { CraftAffixInstance, CraftItemState, TargetAffixSpec } from '@shared/craft-solver'

let seq = 0
const affix = (o: Partial<CraftAffixInstance>): CraftAffixInstance => ({
  instanceId: `a${seq++}`, statId: 's', family: 'F', gen: 'suffix', tier: 1, ilvl: 80, weight: 100,
  source: 'normal', fractured: false, crafted: false, corrupted: false, label: 'x', ...o,
})
const state = (o: Partial<CraftItemState>): CraftItemState => ({
  baseCode: 'Ring', itemLevel: 82, rarity: 'rare', corrupted: false,
  prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false, ...o,
})
const T = (o: Partial<TargetAffixSpec>): TargetAffixSpec => ({
  targetId: 't', statId: 's', family: 'F', gen: 'suffix', label: 'x',
  tier: { mode: 'minimum', tier: 2 }, source: 'any', required: true, ...o,
})

describe('MDP 抽象状态(阶段①)', () => {
  it('空稀有物:全 miss,填充 0,非吸收态', () => {
    const a = toAbstract(state({}), [T({ targetId: 't1', statId: 'a', family: 'A' }), T({ targetId: 't2', statId: 'b', family: 'B' })])
    expect(a.targetHits).toEqual(['miss', 'miss'])
    expect(fillOf(a, 'prefix') + fillOf(a, 'suffix')).toBe(0)
    expect(isGoal(a)).toBe(false)
  })

  it('命中一个后缀目标:该 hit,不计填充', () => {
    const s = state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1 })] })
    const a = toAbstract(s, [T({ targetId: 't1', statId: 'a', family: 'A' })])
    expect(a.targetHits).toEqual(['hit'])
    expect(fillOf(a, 'suffix')).toBe(0)
    expect(isGoal(a)).toBe(true)
  })

  it('非目标词计为填充(按侧)', () => {
    const s = state({ suffix: [affix({ statId: 'z', family: 'Z' })], prefix: [affix({ statId: 'y', family: 'Y', gen: 'prefix' })] })
    const a = toAbstract(s, [T({ targetId: 't1', statId: 'a', family: 'A' })])
    expect(a.targetHits).toEqual(['miss'])
    expect(fillOf(a, 'suffix')).toBe(1)
    expect(fillOf(a, 'prefix')).toBe(1)
  })

  it('fractured 命中 → hit-fractured', () => {
    const s = state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1, fractured: true })] })
    const a = toAbstract(s, [T({ targetId: 't1', statId: 'a', family: 'A' })])
    expect(a.targetHits).toEqual(['hit-fractured'])
    expect(isGoal(a)).toBe(true)
  })

  it('tier 不达标不算命中,计为填充(近似 A)', () => {
    const s = state({ suffix: [affix({ statId: 'a', family: 'A', tier: 5 })] })
    const a = toAbstract(s, [T({ targetId: 't1', statId: 'a', family: 'A', tier: { mode: 'minimum', tier: 2 } })])
    expect(a.targetHits).toEqual(['miss'])
    expect(fillOf(a, 'suffix')).toBe(1)
  })

  it('等价状态(填充身份不同)→ 同签名(无损去重)', () => {
    const tg = [T({ targetId: 't1', statId: 'a', family: 'A' })]
    const s1 = state({ suffix: [affix({ statId: 'z1', family: 'Z1' })] })
    const s2 = state({ suffix: [affix({ statId: 'z2', family: 'Z2' })] })
    expect(abstractSignature(toAbstract(s1, tg))).toBe(abstractSignature(toAbstract(s2, tg)))
  })

  it('不同命中组合 → 不同签名', () => {
    const tg = [T({ targetId: 't1', statId: 'a', family: 'A' }), T({ targetId: 't2', statId: 'b', family: 'B' })]
    const s1 = state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1 })] })
    const s2 = state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1 }), affix({ statId: 'b', family: 'B', tier: 1 })] })
    expect(abstractSignature(toAbstract(s1, tg))).not.toBe(abstractSignature(toAbstract(s2, tg)))
  })

  it('packState 与 abstractSignature 同一划分:pack 相等 ⟺ 签名相等(无损去重键)', () => {
    const HITS: AbstractState['targetHits'][number][] = ['miss', 'hit', 'hit-fractured']
    const rnd = (mulberry: () => number, n: number): number => Math.floor(mulberry() * n)
    // 确定性伪随机(mulberry32),构造一批随机抽象状态两两比对
    let seed = 0x9e3779b9
    const rng = (): number => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
    const gen = (nTargets: number): AbstractState => ({
      rarity: (['normal', 'magic', 'rare'] as const)[rnd(rng, 3)],
      corrupted: rng() < 0.5,
      craftedCount: rnd(rng, 3),
      astridUsed: rng() < 0.5,
      serleUsed: rng() < 0.5,
      desecratedUsed: rng() < 0.5,
      fractureUsed: rng() < 0.5,
      targetHits: Array.from({ length: nTargets }, () => HITS[rnd(rng, 3)]),
      prefixFillLow: rnd(rng, 4),
      prefixFillHigh: rnd(rng, 4),
      suffixFillLow: rnd(rng, 4),
      suffixFillHigh: rnd(rng, 4),
    })
    // 固定目标数(同一 solve 内 targets 定长),每档随机 200 个两两比对
    for (const nT of [1, 3, 6, 12]) {
      const samples = Array.from({ length: 200 }, () => gen(nT))
      for (let i = 0; i < samples.length; i++) for (let j = i; j < samples.length; j++) {
        const packEq = packState(samples[i]) === packState(samples[j])
        const sigEq = abstractSignature(samples[i]) === abstractSignature(samples[j])
        expect(packEq).toBe(sigEq)
      }
    }
  })

  it('packState:12 目标封顶,超限抛错', () => {
    const s = toAbstract(state({}), Array.from({ length: 13 }, (_, i) => T({ targetId: `t${i}`, family: `F${i}` })))
    expect(() => packState(s)).toThrow(/12/)
    expect(Number.isSafeInteger(packState(toAbstract(state({}), Array.from({ length: 12 }, (_, i) => T({ targetId: `t${i}`, family: `F${i}` })))))).toBe(true)
  })

  it('slotUsage:命中目标 + 填充都占槽', () => {
    const tg = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'prefix' }), T({ targetId: 't2', statId: 'b', family: 'B', gen: 'suffix' })]
    const s = state({
      prefix: [affix({ statId: 'a', family: 'A', tier: 1, gen: 'prefix' }), affix({ statId: 'fill', family: 'FP', gen: 'prefix' })],
      suffix: [affix({ statId: 'b', family: 'B', tier: 1 })],
    })
    const u = slotUsage(toAbstract(s, tg), tg)
    expect(u.prefix).toBe(2) // 命中 a + 填充
    expect(u.suffix).toBe(1) // 命中 b
  })
})
