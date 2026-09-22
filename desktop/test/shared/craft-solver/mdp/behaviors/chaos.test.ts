/**
 * 混沌石高阶变体(Greater/Perfect) minFloor 语义:只约束「新增词」的池——
 * 新词只从 required ilvl ≥ floor 的池抽,删词不受影响。手工构造 pools/targets/ctx,不依赖 game.db。
 * author: wangjie
 */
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
  targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', label: 'x',
  tier: { mode: 'minimum', tier: 2 }, source: 'any', required: true, ...o,
})
const mod = (o: Partial<SolMod>): SolMod => ({ statId: 'a', family: 'A', gen: 'suffix', tier: 1, ilvl: 80, weight: 100, ...o })
const pools = (o: Partial<CraftRoutePools> = {}): CraftRoutePools => ({ normal: [], desecrated: [], essence: [], socket: [], ...o })
const sum = (ts: { prob: number }[]): number => ts.reduce((a, t) => a + t.prob, 0)

const tg = [T({})]
// 后缀池:目标 a(ilvl80,w100) + 低档填充 flo(ilvl10,w300);floor=40 时 flo 被滤掉、a 保留
const POOL = [mod({ statId: 'a', family: 'A', ilvl: 80, weight: 100 }), mod({ statId: 'flo', family: 'FLO', ilvl: 10, weight: 300 })]
const ctx = (normal: SolMod[] = POOL): MdpContext => ({ targets: tg, itemLevel: 82, pools: pools({ normal }) })
// 稀有物:后缀挂一条填充 z(可被混沌删),删后腾出一个后缀空槽供加词
const withFiller = toAbstract(state({ suffix: [affix({ statId: 'z', family: 'Z' })] }), tg)

describe('混沌石 minFloor(高阶变体)只约束加词池', () => {
  it('minFloor 过滤低档填充 → 命中目标概率上升(0.25 → 1.0)', () => {
    // 删 z(唯一填充,prob 1)后加词:未限 floor 时命中 a = 100/(100+300)=0.25
    const base = applyAction(withFiller, { kind: 'chaos', label: '混沌石' }, ctx())
    expect(sum(base)).toBeCloseTo(1)
    expect(base.find((t) => t.next.targetHits[0] === 'hit')!.prob).toBeCloseTo(0.25)

    // 高阶(floor=40)滤掉 flo(ilvl10<40),加词池只剩 a → 命中 a 概率 1.0
    const hi = applyAction(withFiller, { kind: 'chaos', label: '混沌石·高阶', minFloor: 40 }, ctx())
    expect(sum(hi)).toBeCloseTo(1)
    expect(hi.find((t) => t.next.targetHits[0] === 'hit')!.prob).toBeCloseTo(1)
  })

  it('加词侧池被 minFloor 滤空 → 退化为只删不加', () => {
    // 全池 ilvl<40:floor=40 滤空加词池,连目标 a 也不可加 → 只剩删 z 的分支
    const lowPool = [mod({ statId: 'a', family: 'A', ilvl: 10, weight: 100 }), mod({ statId: 'flo', family: 'FLO', ilvl: 10, weight: 300 })]
    const ts = applyAction(withFiller, { kind: 'chaos', label: '混沌石·高阶', minFloor: 40 }, ctx(lowPool))
    expect(sum(ts)).toBeCloseTo(1)
    expect(ts).toHaveLength(1)
    expect(ts[0].next.targetHits[0]).toBe('miss') // 未命中
    expect(fillOf(ts[0].next, 'suffix')).toBe(0) // z 已删、未加新词
  })
})
