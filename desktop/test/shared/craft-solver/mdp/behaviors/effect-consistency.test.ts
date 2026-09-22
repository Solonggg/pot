/**
 * behavior.effect() 与 behavior.transitions() 一致性对拍:
 * 结构化效果不是死数据,必须与真实转移行为吻合。逐 behavior 的每类枚举变体断言——
 *  - setRarity:全部后继 rarity 一致;
 *  - added.guaranteedTargetId(精髓/亵渎/镶嵌保证词):全部后继该目标命中;
 *  - removed.side=prefix|suffix(定向删):全部后继该侧占用 ≤ 当前;
 *  - added.side=prefix|suffix 且非保证词(定向随机加):存在后继该侧占用 +1;
 *  - slots-only(fracture/serle/astrid):effect 至少声明占槽。
 * 并断言 14 个通货 kind 全部被覆盖到。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import { REGISTRY, REGISTRY_ORDER } from '@shared/craft-solver/mdp/behaviors/registry'
import { enumerateActions } from '@shared/craft-solver/mdp/actions'
import { lowThreshold, type MdpContext } from '@shared/craft-solver/mdp/transition'
import { toAbstract, fillOf, type AbstractState } from '@shared/craft-solver/mdp/state'
import type { CraftAffixInstance, CraftItemState, CraftRoutePools, TargetAffixSpec, SolEssence, SolMod, SolSocket } from '@shared/craft-solver'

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

/** 某侧占用:命中目标(该侧,含 socket 目标) + 该侧填充 */
const sideCount = (s: AbstractState, gen: 'prefix' | 'suffix', targets: TargetAffixSpec[]): number =>
  s.targetHits.filter((h, i) => h !== 'miss' && targets[i].gen === gen).length + fillOf(s, gen)

const covered = new Set<string>()

/** 对一个具体场景:枚举全部合法动作,逐个校验 effect ↔ transitions */
function checkScenario(st: CraftItemState, targets: TargetAffixSpec[], p: CraftRoutePools, homogenisingOk = true, boneFloors = [0]): void {
  const lowThr = lowThreshold(targets, p)
  const abs = toAbstract(st, targets, lowThr)
  const ctx: MdpContext = { targets, pools: p, itemLevel: st.itemLevel, homogenisingOk, lowThr, aggCache: new Map() }
  for (const a of enumerateActions(abs, targets, p, homogenisingOk, boneFloors)) {
    const eff = REGISTRY[a.kind].effect(a)
    const ts = REGISTRY[a.kind].transitions(abs, a, ctx)
    covered.add(a.kind)
    if (!ts.length) continue

    if (eff.setRarity) expect(ts.every((t) => t.next.rarity === eff.setRarity), `${a.label}: setRarity`).toBe(true)

    if (eff.added?.guaranteedTargetId) {
      const idx = targets.findIndex((t) => t.targetId === eff.added!.guaranteedTargetId)
      if (idx >= 0) expect(ts.every((t) => t.next.targetHits[idx] !== 'miss'), `${a.label}: guaranteed 命中`).toBe(true)
    }

    if (eff.removed && (eff.removed.side === 'prefix' || eff.removed.side === 'suffix')) {
      const side = eff.removed.side
      const cur = sideCount(abs, side, targets)
      expect(ts.every((t) => sideCount(t.next, side, targets) <= cur), `${a.label}: removed ${side} 单调不增`).toBe(true)
    }

    if (eff.added && (eff.added.side === 'prefix' || eff.added.side === 'suffix') && !eff.added.guaranteedTargetId) {
      const side = eff.added.side
      const cur = sideCount(abs, side, targets)
      expect(ts.some((t) => sideCount(t.next, side, targets) > cur), `${a.label}: added ${side} 存在 +1`).toBe(true)
    }

    if (a.kind === 'fracture' || a.kind === 'serle' || a.kind === 'astrid') {
      expect(eff.slots && eff.slots.length > 0, `${a.label}: 占槽声明`).toBe(true)
    }
  }
}

describe('behavior effect ↔ transitions 一致性', () => {
  const ess: SolEssence[] = [{ statId: 'a', gen: 'suffix', essenceName: 'Essence of A', isPerfect: false, removes: false, family: 'A' }]
  const essP: SolEssence[] = [{ statId: 'a', gen: 'suffix', essenceName: 'Perfect Essence of A', isPerfect: true, removes: true, family: 'A' }]
  const sock: SolSocket[] = [{ statId: 'rune1', name: 'Greater Desert Rune' }]
  const suffixPool = [mod({ statId: 'a', family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 300 })]
  const bothPool = [
    mod({ statId: 'a', family: 'A', gen: 'suffix', weight: 100 }), mod({ statId: 'fs', family: 'FS', gen: 'suffix', weight: 300 }),
    mod({ statId: 'b', family: 'B', gen: 'prefix', weight: 100 }), mod({ statId: 'fp', family: 'FP', gen: 'prefix', weight: 300 }),
  ]
  const tA = T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix' })

  it('normal:蜕变/点金', () => {
    checkScenario(state({ rarity: 'normal' }), [tA], pools({ normal: bothPool }))
  })

  it('magic:增幅/富豪/点金/精髓', () => {
    // 精髓覆盖需 tier.mode='any'(普通精髓只保证出现不保 T 阶);双侧池供定向点金交付
    const tAny = T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', tier: { mode: 'any' } })
    checkScenario(state({ rarity: 'magic', suffix: [affix({ statId: 'z', family: 'Z' })] }), [tAny], pools({ normal: bothPool, essence: ess }))
  })

  it('rare:崇高/混沌/湮灭/完美精髓/亵渎(有词、双侧目标)', () => {
    const tB = T({ targetId: 't2', statId: 'b', family: 'B', gen: 'prefix' })
    const des: SolMod[] = [mod({ statId: 'a', family: 'A', gen: 'suffix', weight: 1 }), mod({ statId: 'd2', family: 'D2', gen: 'suffix', weight: 2 })]
    const st = state({ suffix: [affix({ statId: 'z', family: 'Z' })], prefix: [affix({ statId: 'zp', family: 'ZP', gen: 'prefix' })] })
    checkScenario(st, [tA, tB], pools({ normal: bothPool, desecrated: des, essence: essP }), true, [0, 40])
  })

  it('rare:分裂(≥4 词、有命中)', () => {
    const tB = T({ targetId: 't2', statId: 'b', family: 'B', gen: 'prefix' })
    const st = state({
      suffix: [affix({ statId: 'a', family: 'A', tier: 1 }), affix({ statId: 'z1', family: 'Z1' }), affix({ statId: 'z2', family: 'Z2' })],
      prefix: [affix({ statId: 'zp', family: 'ZP', gen: 'prefix' })],
    })
    checkScenario(st, [tA, tB], pools({ normal: bothPool }))
  })

  it('镶嵌:符文/魂核 socket', () => {
    const tSk = T({ targetId: 'sk', statId: 'rune1', gen: 'suffix', source: 'socket' })
    checkScenario(state({}), [tSk], pools({ socket: sock }))
  })

  it('瑟雷(+1后缀)', () => {
    // 后缀三词满 + 后缀 miss 目标 → serle 合法
    const st = state({ suffix: [affix({ statId: 'z1', family: 'Z1' }), affix({ statId: 'z2', family: 'Z2' }), affix({ statId: 'z3', family: 'Z3' })] })
    checkScenario(st, [tA], pools({ normal: suffixPool }))
  })

  it('阿斯垂德(工艺+1):已用满工艺槽', () => {
    const st = state({ suffix: [affix({ statId: 'z', family: 'Z' })], craftedUsed: true })
    checkScenario(st, [tA], pools({ essence: essP }))
  })

  it('14 个通货 kind 全部覆盖', () => {
    const all = new Set(REGISTRY_ORDER.map((b) => b.kind))
    expect([...all].filter((k) => !covered.has(k))).toEqual([])
  })
})
