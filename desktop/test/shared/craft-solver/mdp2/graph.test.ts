/**
 * mdp2 模板化建图单测：状态表、差向量编解码往返、小规模全图对拍旧 solveMdp 建图、
 * 支配剪除溢出表回退、临时结构封存后的写保护。
 * 重型对拍（Warstaff 3 目标、键复用开/关 3 目标）在 test/heavy，默认集不跑。
 * author: wangjie
 */
import { describe, expect, it, beforeAll } from 'vitest'
import { buildGraph, decodeActionCode } from '@shared/craft-solver/mdp2/graph'
import { maskOf } from '@shared/craft-solver/mdp2/candidates'
import { solveGraph } from '@shared/craft-solver/mdp2/solve'
import { mdpCostItems } from '@shared/craft-solver/mdp/cost'
import { TemplateStore } from '@shared/craft-solver/mdp2/templates'
import {
  decodeDiff, decodeState, diffDelta, encodeDiff, encodeState, makeLayout, PackedTable,
} from '@shared/craft-solver/mdp2/states'
import type { CraftItemState, CraftRoutePools, TargetAffixSpec } from '@shared/craft-solver'
import {
  ALL_KINDS, compareKeyReuse, compareWithOld, loadClasses, macroCase, makeCase,
} from '../../../helpers/mdp2-graph-cases'

describe('mdp2 状态表', () => {
  it('插入/查找一致，扩容后仍能找回全部键（含负键与超 2^32 的键）', () => {
    const t = new PackedTable(16)
    const keys: number[] = []
    let x = 123456789
    for (let i = 0; i < 5000; i++) {
      x = (x * 1103515245 + 12345) % 2147483647
      const k = (i % 3 === 0 ? -1 : 1) * (x * (i % 5 === 0 ? 7919 : 1))
      keys.push(k)
      const id = t.intern(k)
      expect(t.keys[id]).toBe(k)
    }
    const ids = new Map<number, number>()
    for (const k of keys) {
      const id = t.find(k)
      expect(id).toBeGreaterThanOrEqual(0)
      const prev = ids.get(k)
      if (prev == null) ids.set(k, id)
      else expect(id).toBe(prev)
    }
    expect(t.size).toBe(ids.size)
    expect(t.find(2 ** 52 + 1)).toBe(-1)
  })
})

describe('mdp2 状态/差向量编解码', () => {
  it('packState 与 decodeState/encodeState 往返一致', () => {
    const L = makeLayout(6)
    const fields = new Int32Array(L.fieldCount)
    const back = new Int32Array(L.fieldCount)
    let seed = 7
    const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483647; return seed % n }
    for (let it = 0; it < 2000; it++) {
      for (let i = 0; i < L.fieldCount; i++) fields[i] = rnd(L.radix[i])
      const packed = encodeState(L, fields)
      decodeState(L, packed, back)
      expect(Array.from(back)).toEqual(Array.from(fields))
    }
  })

  it('差向量编解码往返一致，且 diffDelta = 后继 packed − 源 packed', () => {
    const L = makeLayout(6)
    const src = new Int32Array(L.fieldCount)
    const dst = new Int32Array(L.fieldCount)
    const back = new Int32Array(L.fieldCount)
    let seed = 99
    const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483647; return seed % n }
    for (let it = 0; it < 2000; it++) {
      for (let i = 0; i < L.fieldCount; i++) { src[i] = rnd(L.radix[i]); dst[i] = rnd(L.radix[i]) }
      const code = encodeDiff(L, src, dst)
      expect(code).toBeLessThan(L.diffSpan)
      decodeDiff(L, code, back)
      for (let i = 0; i < L.fieldCount; i++) expect(back[i]).toBe(dst[i] - src[i])
      expect(diffDelta(L, code)).toBe(encodeState(L, dst) - encodeState(L, src))
    }
  })
})

describe('mdp2 建图期临时结构封存', () => {
  it('模板表封存后再 intern 直接抛错（不会空转死循环）', () => {
    const store = new TemplateStore()
    const diff = Int32Array.from([0])
    const prob = Float64Array.from([1])
    expect(store.intern(diff, prob, 1)).toBe(0)
    store.seal()
    expect(() => store.intern(diff, prob, 1)).toThrow('模板表已封存')
  })
})

// —— 小规模全图对拍：真实 Warstaff 词缀池 + 2 个 T1 目标 ——
beforeAll(async () => {
  await loadClasses()
})

describe('mdp2 模板键复用护栏', () => {
  it('开/关键复用的全部 (状态,动作) 模板逐条一致，且每个 kind 至少覆盖一次', () => {
    const cover = new Map<string, number>()
    const merge = (m: Map<string, number>): void => {
      for (const [k, v] of m) cover.set(k, (cover.get(k) ?? 0) + v)
    }
    merge(compareKeyReuse(makeCase('Warstaff', [
      { gen: 'prefix', family: 'PhysicalDamage', name: 'Flaring' },
      { gen: 'suffix', family: 'CriticalStrikeMultiplier', name: 'of Destruction' },
    ])))
    merge(compareKeyReuse(macroCase(), false))
    for (const kind of ALL_KINDS) expect(`${kind}:${(cover.get(kind) ?? 0) > 0}`).toBe(`${kind}:true`)
  })
})

describe('mdp2 建图对拍旧实现（小规模真实用例）', () => {
  it('Warstaff 2 目标：状态集合/动作数/转移分布/成本一致（模板键复用开）', () => {
    compareWithOld(makeCase('Warstaff', [
      { gen: 'prefix', family: 'PhysicalDamage', name: 'Flaring' },
      { gen: 'suffix', family: 'CriticalStrikeMultiplier', name: 'of Destruction' },
    ]), true)
  })

  it('Warstaff 2 目标：关掉模板键复用同样一致', () => {
    compareWithOld(makeCase('Warstaff', [
      { gen: 'prefix', family: 'PhysicalDamage', name: 'Flaring' },
      { gen: 'suffix', family: 'CriticalStrikeMultiplier', name: 'of Destruction' },
    ]), false)
  })
})

/**
 * 支配剪除溢出表：造一个池让崇高石与高阶崇高石在同一状态下分布完全相同
 * （池里的词 ilvl 都在 Greater 的 min_mod_level 之上，缩池不生效），
 * 禁用崇高石后应回退到高阶崇高石，而不是整桶被掩掉变成不可解。
 */
describe('mdp2 支配剪除溢出表', () => {
  const PRICES: Record<string, number> = {
    'Orb of Transmutation': 0.01, 'Orb of Augmentation': 0.05, 'Regal Orb': 0.3, 'Orb of Alchemy': 0.2,
    'Exalted Orb': 1, 'Greater Exalted Orb': 15, 'Perfect Exalted Orb': 300,
    'Chaos Orb': 0.5, 'Greater Chaos Orb': 8, 'Perfect Chaos Orb': 120,
    'Orb of Annulment': 3, 'Fracturing Orb': 25, "Hinekora's Lock": 1500,
    "Serle's Triumph": 40, "Astrid's Creativity": 40,
  }
  const priceOf = (name: string): number => PRICES[name] ?? 20

  const caseHighIlvl = (): { state: CraftItemState; targets: TargetAffixSpec[]; pools: CraftRoutePools } => ({
    state: {
      baseCode: 'Ring', itemLevel: 82, rarity: 'normal', corrupted: false,
      prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false,
    },
    pools: {
      normal: [
        { statId: 'a', family: 'A', gen: 'prefix', tier: 1, ilvl: 80, weight: 100 },
        { statId: 'fill', family: 'FILL', gen: 'prefix', tier: 1, ilvl: 80, weight: 900 },
        { statId: 'b', family: 'B', gen: 'suffix', tier: 1, ilvl: 80, weight: 120 },
        { statId: 'sfill', family: 'SFILL', gen: 'suffix', tier: 1, ilvl: 80, weight: 800 },
      ],
      desecrated: [],
      essence: [],
      socket: [],
    },
    targets: [
      { targetId: 't-a', statId: 'a', family: 'A', gen: 'prefix', label: 'a', tier: { mode: 'any' }, source: 'any', required: true },
      { targetId: 't-b', statId: 'b', family: 'B', gen: 'suffix', label: 'b', tier: { mode: 'any' }, source: 'any', required: true },
    ],
  })

  it('禁用崇高石时回退到同分布的高阶崇高石，V0 与「重建图 + disabled」一致', () => {
    const input = caseHighIlvl()
    const itemsOf = (a: Parameters<typeof mdpCostItems>[0]): ReturnType<typeof mdpCostItems> =>
      mdpCostItems(a, input.targets, input.pools, input.state.baseCode)
    const costOf = (a: Parameters<typeof mdpCostItems>[0]): number =>
      itemsOf(a).reduce((s, it) => s + it.count * priceOf(it.currency), 0)
    const labelAt = (g: ReturnType<typeof buildGraph>, a: number): string =>
      decodeActionCode(g.actCodeAt(a), g.targets).label

    const g = buildGraph(input, { costOf })
    expect(g.stats.dominatedMembers).toBeGreaterThan(0)
    // 支配剪除留下的代表里有崇高石（最便宜），溢出表里有它的高阶变体
    const before: string[] = []
    for (let a = 0; a < g.actionCount; a++) before.push(labelAt(g, a))
    expect(before.includes('崇高石')).toBe(true)
    const domLabels = new Set<string>()
    for (let i = 0; i < g.dominated.count; i++) domLabels.add(decodeActionCode(g.dominated.codeAt(i), g.targets).label)
    expect(domLabels.has('崇高石·高阶')).toBe(true)

    // 动作级掩码：代表是崇高石的条目换成同分布的次便宜成员，而不是整桶被掩掉
    const mask = maskOf(g, ['Exalted Orb'], itemsOf, costOf)
    let swapped = 0
    for (let a = 0; a < g.actionCount; a++) {
      if (before[a] !== '崇高石') continue
      expect(mask[a]).toBe(0)
      expect(labelAt(g, a)).toBe('崇高石·高阶')
      swapped++
    }
    expect(swapped).toBeGreaterThan(0)

    const resNew = solveGraph(g, { actionMask: mask })
    const resOld = solveGraph(buildGraph(input, { costOf, disabled: ['Exalted Orb'] }))
    const vNew = resNew.value[resNew.startId]
    const vOld = resOld.value[resOld.startId]
    expect(Number.isFinite(vOld)).toBe(true)
    expect(Math.abs(vNew - vOld) / vOld).toBeLessThanOrEqual(1e-9)

    // 还原后代表动作回到崇高石，不影响后续候选
    g.restoreSubstitutions()
    for (let a = 0; a < g.actionCount; a++) expect(labelAt(g, a)).toBe(before[a])
  })
})
