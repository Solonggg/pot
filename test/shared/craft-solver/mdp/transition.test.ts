import { describe, expect, it } from 'vitest'
import { applyAction, type MdpContext } from '@shared/craft-solver/mdp/transition'
import { toAbstract, fillOf } from '@shared/craft-solver/mdp/state'
import type { CraftAffixInstance, CraftItemState, CraftRoutePools, TargetAffixSpec, SolMod } from '@shared/craft-solver'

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
const mod = (o: Partial<SolMod>): SolMod => ({ statId: 'a', family: 'A', gen: 'suffix', tier: 1, ilvl: 80, weight: 100, ...o })
const pools = (o: Partial<CraftRoutePools> = {}): CraftRoutePools => ({ normal: [], desecrated: [], essence: [], socket: [], ...o })
const sum = (ts: { prob: number }[]) => ts.reduce((a, t) => a + t.prob, 0)

// 后缀池:目标 a(w100) + 填充 FILL(w300) → 命中率 100/400
const suffixPool = [mod({ statId: 'a', family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 300 })]
const ctx = (tg: TargetAffixSpec[], normal: SolMod[] = suffixPool): MdpContext => ({ targets: tg, itemLevel: 82, pools: pools({ normal }) })

describe('MDP 转移(阶段②后半)', () => {
  const tg = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix' })]

  it('崇高加后缀:命中目标 + 填充,概率和=1', () => {
    const ts = applyAction(toAbstract(state({}), tg), { kind: 'exalt', label: '崇高石', gen: 'suffix' }, ctx(tg))
    expect(sum(ts)).toBeCloseTo(1)
    expect(ts.find((t) => t.next.targetHits[0] === 'hit')!.prob).toBeCloseTo(100 / 400)
    expect(ts.filter((t) => fillOf(t.next, 'suffix') === 1).reduce((a, t) => a + t.prob, 0)).toBeCloseTo(300 / 400) // 填充分低/高档两支,合计 300/400
  })

  it('崇高:命中后 family 占用,再加词分母去掉目标 family', () => {
    // 已命中 → 无剩余后缀目标,加词全填充
    const s = toAbstract(state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1 })] }), tg)
    const ts = applyAction(s, { kind: 'exalt', label: '崇高石', gen: 'suffix' }, ctx(tg))
    // goal 已达成,该动作其实不会被枚举;但若强算:无 miss 目标 → 全填充
    expect(sum(ts)).toBeCloseTo(1)
    expect(ts.every((t) => fillOf(t.next, 'suffix') >= 1)).toBe(true)
  })

  it('蜕变:normal→magic 且加一条词', () => {
    const ts = applyAction(toAbstract(state({ rarity: 'normal' }), tg), { kind: 'transmute', label: '蜕变石' }, ctx(tg))
    expect(sum(ts)).toBeCloseTo(1)
    expect(ts.every((t) => t.next.rarity === 'magic')).toBe(true)
  })

  it('湮灭:删填充或删命中目标,概率和=1', () => {
    const s = toAbstract(state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1 }), affix({ statId: 'z', family: 'Z' })] }), tg)
    // 命中 a + 填充 z(1) → N=2
    const ts = applyAction(s, { kind: 'annul', label: '湮灭石' }, ctx(tg))
    expect(sum(ts)).toBeCloseTo(1)
    expect(ts.find((t) => t.next.targetHits[0] === 'miss')!.prob).toBeCloseTo(1 / 2) // 删命中目标
    expect(ts.find((t) => fillOf(t.next, 'suffix') === 0 && t.next.targetHits[0] === 'hit')!.prob).toBeCloseTo(1 / 2) // 删填充
  })

  it('fractured 命中不被湮灭删', () => {
    const s = toAbstract(state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1, fractured: true }), affix({ statId: 'z', family: 'Z' })] }), tg)
    const ts = applyAction(s, { kind: 'annul', label: '湮灭石' }, ctx(tg))
    // 只有填充 z 可删 → N=1,唯一分支删填充,fractured 目标保持
    expect(sum(ts)).toBeCloseTo(1)
    expect(ts.every((t) => t.next.targetHits[0] === 'hit-fractured')).toBe(true)
  })

  it('混沌:删1加1,概率和=1', () => {
    const s = toAbstract(state({ suffix: [affix({ statId: 'z', family: 'Z' })] }), tg)
    const ts = applyAction(s, { kind: 'chaos', label: '混沌石' }, ctx(tg))
    expect(sum(ts)).toBeCloseTo(1)
    // 存在"命中目标 a"的结果(删 z 后加 a)
    expect(ts.some((t) => t.next.targetHits[0] === 'hit')).toBe(true)
  })

  it('强效崇高:一次加 2 词、可同时命中 2 个同侧目标(§5.2 数量维度)', () => {
    const tg2 = [T({ targetId: 's1', statId: 's1', family: 'S1', gen: 'suffix' }), T({ targetId: 's2', statId: 's2', family: 'S2', gen: 'suffix' })]
    const ctx2 = { targets: tg2, itemLevel: 82, pools: pools({ normal: [mod({ statId: 's1', family: 'S1', weight: 100 }), mod({ statId: 's2', family: 'S2', weight: 100 }), mod({ statId: 'f', family: 'F', weight: 200 })] }) }
    const ts = applyAction(toAbstract(state({}), tg2), { kind: 'exalt', label: '崇高+盛大', gen: 'suffix', greater: true }, ctx2)
    expect(sum(ts)).toBeCloseTo(1)
    expect(ts.some((t) => t.next.targetHits[0] !== 'miss' && t.next.targetHits[1] !== 'miss')).toBe(true)
  })

  it('同化崇高:锚点=已命中目标 tag,只加 tag 有交集的词(缩池提命中)(§5.2 同化维度)', () => {
    const tg2 = [T({ targetId: 'a', statId: 'a', family: 'A', gen: 'suffix' }), T({ targetId: 'b', statId: 'b', family: 'B', gen: 'suffix' })]
    // 已命中 a(tag[1]);同化池缩到 tag 含 1 → 排除 d(tag[9]),只剩 b(tag[1]) → 命中 b 概率 1
    const s = state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1 })] })
    const pool = [mod({ statId: 'a', family: 'A', weight: 100, tags: ['1'] }), mod({ statId: 'b', family: 'B', weight: 100, tags: ['1'] }), mod({ statId: 'd', family: 'D', weight: 800, tags: ['9'] })]
    const ctx2 = { targets: tg2, itemLevel: 82, pools: pools({ normal: pool }), homogenisingOk: true }
    const ts = applyAction(toAbstract(s, tg2), { kind: 'exalt', label: '崇高+同化', gen: 'suffix', homogenising: true }, ctx2)
    const hitB = ts.find((t) => t.next.targetHits[1] === 'hit')
    expect(hitB).toBeTruthy()
    expect(hitB!.prob).toBeCloseTo(1) // d(tag9) 被同化过滤,只剩 b → 命中 b 概率 1(对比无同化 100/900)
  })
})
