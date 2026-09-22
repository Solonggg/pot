/**
 * 2026-07 预兆全集 + 镶嵌+1 + 预知(悉妮蔻拉的发丝)建模测试(poe2db 逐条核实机制)。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import { applyAction, type MdpContext } from '@shared/craft-solver/mdp/transition'
import { applyMacro } from '@shared/craft-solver/mdp/macro'
import { toAbstract, fillOf, sideCap, type AbstractState } from '@shared/craft-solver/mdp/state'
import { enumerateActions, type MdpAction } from '@shared/craft-solver/mdp/actions'
import { mdpCostItems } from '@shared/craft-solver/mdp/cost'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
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
  targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', label: 'x',
  tier: { mode: 'minimum', tier: 1 }, source: 'any', required: true, ...o,
})
const mod = (o: Partial<SolMod>): SolMod => ({ statId: 'a', family: 'A', gen: 'suffix', tier: 1, ilvl: 80, weight: 100, ...o })
const pools = (o: Partial<CraftRoutePools> = {}): CraftRoutePools => ({ normal: [], desecrated: [], essence: [], socket: [], ...o })
const sum = (ts: { prob: number }[]): number => ts.reduce((a, t) => a + t.prob, 0)
const tg = [T({})]
// 目标 a 需求 ilvl 80(lowThr=80);低档填充池 fl(ilvl 10) / 高档 fh(ilvl 81)
const POOL = [mod({ statId: 'a', family: 'A', weight: 100, ilvl: 80 }), mod({ statId: 'fl', family: 'FL', weight: 100, ilvl: 10 }), mod({ statId: 'fh', family: 'FH', weight: 100, ilvl: 81 })]
const ctx = (o: Partial<MdpContext> = {}): MdpContext => ({ targets: tg, itemLevel: 82, pools: pools({ normal: POOL }), lowThr: 80, ...o })
const abs = (s: CraftItemState): AbstractState => toAbstract(s, tg, 80)

describe('削切之兆(whittling)×填充分层(§7A)', () => {
  it('加词填充按 ilvl 阈值分低/高档,概率和=1', () => {
    const ts = applyAction(abs(state({})), { kind: 'exalt', label: '', gen: 'suffix' }, ctx())
    expect(sum(ts)).toBeCloseTo(1)
    expect(ts.find((t) => t.next.suffixFillLow === 1)!.prob).toBeCloseTo(1 / 3) // fl(ilvl10 < 80)
    expect(ts.find((t) => t.next.suffixFillHigh === 1)!.prob).toBeCloseTo(1 / 3) // fh(ilvl81 ≥ 80)
  })

  it('有低档垫词:削切混沌只删低档(保护目标与高档),概率和=1', () => {
    // 后缀:hit 目标 + 1 低档 + 1 高档
    const s = abs(state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1, ilvl: 80 }), affix({ statId: 'fl', family: 'FL', ilvl: 10 }), affix({ statId: 'fh', family: 'FH', ilvl: 81 })] }))
    const ts = applyAction(s, { kind: 'chaos', label: '', removal: 'whittle' }, ctx())
    expect(sum(ts)).toBeCloseTo(1)
    // 删除阶段只动低档:目标保持 hit、高档数不减
    expect(ts.every((t) => t.next.targetHits[0] === 'hit')).toBe(true)
    expect(ts.every((t) => t.next.suffixFillHigh >= 1)).toBe(true)
  })

  it('低档耗尽(k=0):削切退化为风险删除,可能删中目标(设计红线:不能当安全循环)', () => {
    const s = abs(state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1, ilvl: 80 }), affix({ statId: 'fh', family: 'FH', ilvl: 81 })] }))
    const ts = applyAction(s, { kind: 'chaos', label: '', removal: 'whittle' }, ctx())
    expect(sum(ts)).toBeCloseTo(1)
    expect(ts.some((t) => t.next.targetHits[0] === 'miss')).toBe(true)
  })
})

describe('定向删除/数量预兆', () => {
  it('抹除定向(erasure):混沌只删指定侧', () => {
    // 前缀 1 填充 + 后缀 hit 目标;removal=prefix → 目标永不被删
    const s = abs(state({ prefix: [affix({ statId: 'y', family: 'Y', gen: 'prefix', ilvl: 10 })], suffix: [affix({ statId: 'a', family: 'A', tier: 1, ilvl: 80 })] }))
    const ts = applyAction(s, { kind: 'chaos', label: '', removal: 'prefix' }, ctx())
    expect(sum(ts)).toBeCloseTo(1)
    expect(ts.every((t) => t.next.targetHits[0] === 'hit')).toBe(true)
  })

  it('大幅废止(annulCount=2):一次删 2 条', () => {
    const s = abs(state({ suffix: [affix({ statId: 'fl', family: 'FL', ilvl: 10 }), affix({ statId: 'fh', family: 'FH', ilvl: 81 })] }))
    const ts = applyAction(s, { kind: 'annul', label: '', annulCount: 2 }, ctx())
    expect(sum(ts)).toBeCloseTo(1)
    expect(ts.every((t) => fillOf(t.next, 'suffix') === 0)).toBe(true)
  })

  it('废止定向(gen):湮灭只删指定侧', () => {
    const s = abs(state({ prefix: [affix({ statId: 'y', family: 'Y', gen: 'prefix', ilvl: 10 })], suffix: [affix({ statId: 'a', family: 'A', tier: 1, ilvl: 80 })] }))
    const ts = applyAction(s, { kind: 'annul', label: '', gen: 'prefix' }, ctx())
    expect(ts.every((t) => t.next.targetHits[0] === 'hit' && fillOf(t.next, 'prefix') === 0)).toBe(true)
  })
})

describe('预知(悉妮蔻拉的发丝,Hinekora\'s Lock)', () => {
  it('lock 崇高:只保留前进分支并归一,期望轮数回填 lockTries', () => {
    const a: MdpAction = { kind: 'exalt', label: '', gen: 'suffix', lock: true }
    const ts = applyAction(abs(state({})), a, ctx())
    expect(sum(ts)).toBeCloseTo(1)
    expect(ts.every((t) => t.next.targetHits[0] === 'hit')).toBe(true) // 必中
    expect(a.lockTries).toBeCloseTo(3) // p_hit=1/3 → 期望预知 3 轮
  })

  it('lock 分裂:必锁中目标(浪费分支被预知排除)', () => {
    const s = abs(state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1, ilvl: 80 }), affix({ statId: 'f1', family: 'F1', ilvl: 10 }), affix({ statId: 'f2', family: 'F2', ilvl: 10 }), affix({ statId: 'f3', family: 'F3', ilvl: 81 })] }))
    const a: MdpAction = { kind: 'fracture', label: '', lock: true }
    const ts = applyAction(s, a, ctx())
    expect(sum(ts)).toBeCloseTo(1)
    expect(ts.every((t) => t.next.targetHits[0] === 'hit-fractured')).toBe(true)
    expect(a.lockTries).toBeCloseTo(4) // 1/4 锁中目标
  })
})

describe('镶嵌+1(Serle/Astrid)与工艺上限', () => {
  it('瑟雷的凯旋:后缀上限 3→4,宏边置位', () => {
    const s = abs(state({}))
    expect(sideCap(s, 'suffix')).toBe(3)
    const [t] = applyMacro(s, { kind: 'serle', label: '' }, ctx())
    expect(t.prob).toBe(1)
    expect(sideCap(t.next, 'suffix')).toBe(4)
    expect(sideCap(t.next, 'prefix')).toBe(3) // 不存在 +1 前缀版本(poe2db 核实)
  })

  it('阿斯垂德的创造:工艺上限 1→2,已满可镶后恢复完美精髓动作', () => {
    const ess = [{ statId: 'a' as string | null, family: 'A', gen: 'suffix' as const, essenceName: 'Perfect Essence of A', isPerfect: true, removes: true }]
    const p = pools({ normal: POOL, essence: ess })
    const s0 = { ...abs(state({ suffix: [affix({ statId: 'z', family: 'Z', ilvl: 10 })] })), craftedCount: 1 }
    const before = enumerateActions(s0, tg, p)
    expect(before.some((a) => a.kind === 'perfect-essence')).toBe(false)
    expect(before.some((a) => a.kind === 'astrid')).toBe(true)
    const [t] = applyMacro(s0, { kind: 'astrid', label: '' }, ctx())
    const after = enumerateActions(t.next, tg, p)
    expect(after.some((a) => a.kind === 'perfect-essence')).toBe(true)
  })

  it('MDP 端到端:后缀满 3 且分裂锁定后,瑟雷+1 槽是唯一加词出路 → 策略含 serle', () => {
    // 3 条后缀:1 hit-fractured 目标 + 2 填充(fractured 免删;湮灭/混沌只能删填充,但删了还会被 exalt 重新填?
    // 这里用第二个目标 b 只在后缀,后缀满 → 必须 serle 扩容或删填充;成本使删除天价 → 走 serle)
    const tg2 = [T({ targetId: 'a', statId: 'a', family: 'A' }), T({ targetId: 'b', statId: 'b', family: 'B' })]
    const p = pools({ normal: [...POOL, mod({ statId: 'b', family: 'B', weight: 100, ilvl: 80 })] })
    const st = state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1, ilvl: 80, fractured: true }), affix({ statId: 'fl', family: 'FL', ilvl: 10 }), affix({ statId: 'fh', family: 'FH', ilvl: 81 })] })
    const sol = solveMdp({ state: st, targets: tg2, pools: p }, { costOf: (a) => (a.kind === 'chaos' || a.kind === 'annul' ? 1e9 : 1) })
    expect(sol.solvable).toBe(true)
    // 最优路径必经 serle(扩容后 exalt 命中 b)
    let id = sol.startId
    const kindsOnPath: string[] = []
    for (let i = 0; i < 5; i++) {
      const node = sol.nodes[id]
      const actIdx = node ? sol.policy[id] : -1
      if (!node || actIdx < 0) break
      kindsOnPath.push(node.actions[actIdx].action.kind)
      id = node.nexts[node.transStart[actIdx]] // entry.trans[0] 的后继
    }
    expect(kindsOnPath).toContain('serle')
  })
})

describe('成本组合(cost.ts 新预兆)', () => {
  it('削切混沌 = Chaos Orb + 削切之兆;抹除 = + 定向抹除之兆;高阶混沌变体名', () => {
    expect(mdpCostItems({ kind: 'chaos', label: '', removal: 'whittle' }, tg, pools(), 'Ring').map((i) => i.currency)).toEqual(['Chaos Orb', 'Omen of Whittling'])
    expect(mdpCostItems({ kind: 'chaos', label: '', removal: 'suffix', minFloor: 50 }, tg, pools(), 'Ring').map((i) => i.currency)).toEqual(['Perfect Chaos Orb', 'Omen of Dextral Erasure'])
  })

  it('湮灭定向+大幅 / 富豪定向+同化 / 点金定向', () => {
    expect(mdpCostItems({ kind: 'annul', label: '', gen: 'prefix', annulCount: 2 }, tg, pools(), 'Ring').map((i) => i.currency)).toEqual(['Orb of Annulment', 'Omen of Sinistral Annulment', 'Omen of Greater Annulment'])
    expect(mdpCostItems({ kind: 'regal', label: '', gen: 'suffix', homogenising: true }, tg, pools(), 'Ring').map((i) => i.currency)).toEqual(['Regal Orb', 'Omen of Dextral Coronation', 'Omen of Homogenising Coronation'])
    expect(mdpCostItems({ kind: 'alchemy', label: '', gen: 'prefix' }, tg, pools(), 'Ring').map((i) => i.currency)).toEqual(['Orb of Alchemy', 'Omen of Sinistral Alchemy'])
  })

  it('预知变体附悉妮蔻拉的发丝×期望轮数', () => {
    const items = mdpCostItems({ kind: 'exalt', label: '', gen: 'suffix', lock: true, lockTries: 3 }, tg, pools(), 'Ring')
    expect(items).toContainEqual({ currency: "Hinekora's Lock", count: 3 })
  })

  it('亵渎:武器上的巫妖专属词目标 → 领主系预兆保证(轮数=1);死灵术定向计价', () => {
    const dtg = [T({ targetId: 'u', statId: 'u1', family: 'UlamanBleed', gen: 'prefix' })]
    const p = pools({ desecrated: [mod({ statId: 'u1', family: 'UlamanBleed', gen: 'prefix', weight: 1, name: "Ulaman's" }), mod({ statId: 'd2', family: 'D2', gen: 'prefix', weight: 1, name: 'Other' })] })
    const items = mdpCostItems({ kind: 'desecrate', label: '', gen: 'prefix', targetId: 'u' }, dtg, p, 'Bow')
    const names = items.map((i) => i.currency)
    expect(names).toContain('Omen of the Sovereign')
    expect(names).toContain('Omen of Sinistral Necromancy')
    expect(items.find((i) => i.currency === 'Preserved Jawbone')!.count).toBe(1) // 保证词 → 1 轮
  })

  it('亵渎回响之兆:重掷一次降低期望轮数', () => {
    const dtg = [T({ targetId: 'd', statId: 'd1', family: 'D1', gen: 'suffix' })]
    const p = pools({ desecrated: [mod({ statId: 'd1', family: 'D1', weight: 1, name: 'Other1' }), mod({ statId: 'd2', family: 'D2', weight: 2, name: 'Other2' })] })
    const plain = mdpCostItems({ kind: 'desecrate', label: '', gen: 'suffix', targetId: 'd' }, dtg, p, 'Ring')[0].count
    const echo = mdpCostItems({ kind: 'desecrate', label: '', gen: 'suffix', targetId: 'd', echoes: true }, dtg, p, 'Ring')[0].count
    expect(echo).toBeLessThan(plain)
  })
})
