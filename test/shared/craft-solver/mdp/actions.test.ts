import { describe, expect, it } from 'vitest'
import { enumerateActions } from '@shared/craft-solver/mdp/actions'
import { toAbstract } from '@shared/craft-solver/mdp/state'
import type { CraftAffixInstance, CraftItemState, CraftRoutePools, TargetAffixSpec } from '@shared/craft-solver'
import type { SolEssence, SolMod } from '@shared/craft-solver'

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
const pools = (o: Partial<CraftRoutePools> = {}): CraftRoutePools => ({ normal: [], desecrated: [], essence: [], socket: [], ...o })
const kinds = (s: CraftItemState, tg: TargetAffixSpec[], p: CraftRoutePools) => [...new Set(enumerateActions(toAbstract(s, tg), tg, p).map((a) => `${a.kind}${a.gen ? ':' + a.gen : ''}`))].sort()

describe('MDP 动作枚举(阶段②前半)', () => {
  const t1 = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix' })]

  it('normal:蜕变 + 点金', () => {
    expect(kinds(state({ rarity: 'normal' }), t1, pools())).toEqual(['alchemy', 'transmute'])
  })

  it('magic 单词:增幅 + 富豪 + 点金(poe2db 0.5:点金可用于 magic)', () => {
    const s = state({ rarity: 'magic', suffix: [affix({ statId: 'z', family: 'Z' })] })
    expect(kinds(s, t1, pools())).toEqual(['alchemy', 'augment', 'regal'])
  })

  it('magic 双词:无增幅(槽满),仍富豪 + 点金', () => {
    const s = state({ rarity: 'magic', prefix: [affix({ statId: 'y', family: 'Y', gen: 'prefix' })], suffix: [affix({ statId: 'z', family: 'Z' })] })
    expect(kinds(s, t1, pools())).toEqual(['alchemy', 'regal'])
  })

  it('rare 空物 + 后缀 miss:崇高只在有 miss 的后缀侧,无混沌/湮灭(无词)', () => {
    expect(kinds(state({}), t1, pools())).toEqual(['exalt:suffix'])
  })

  it('rare 有词 + 后缀 miss:崇高:suffix + 混沌 + 湮灭', () => {
    const s = state({ suffix: [affix({ statId: 'z', family: 'Z' })] })
    expect(kinds(s, t1, pools())).toEqual(['annul', 'chaos', 'exalt:suffix'])
  })

  it('rare 前缀目标:崇高只在 prefix 侧', () => {
    const tp = [T({ targetId: 'tp', statId: 'a', family: 'A', gen: 'prefix' })]
    expect(kinds(state({}), tp, pools())).toEqual(['exalt:prefix'])
  })

  it('完美精髓:rare + 有词 + 池覆盖目标', () => {
    const s = state({ suffix: [affix({ statId: 'z', family: 'Z' })] })
    const ess: SolEssence[] = [{ statId: 'a', gen: 'suffix', essenceName: 'Perfect Essence of A', isPerfect: true, removes: true, family: 'A' }]
    expect(kinds(s, t1, pools({ essence: ess }))).toContain('perfect-essence:suffix')
  })

  it('PoE2 无制造槽:CraftItemState.craftedUsed 不影响精髓可用性(poe2db 核实:精髓无次数限制)', () => {
    const s = state({ suffix: [affix({ statId: 'z', family: 'Z' })], craftedUsed: true })
    const ess: SolEssence[] = [{ statId: 'a', gen: 'suffix', essenceName: 'Perfect Essence of A', isPerfect: true, removes: true, family: 'A' }]
    expect(kinds(s, t1, pools({ essence: ess }))).toContain('perfect-essence:suffix')
  })

  it('亵渎:rare + 亵渎槽空 + 有空槽 + 亵渎池覆盖', () => {
    const des: SolMod[] = [{ statId: 'a', family: 'A', gen: 'suffix', tier: 1, ilvl: 80, weight: 100 }]
    expect(kinds(state({}), t1, pools({ desecrated: des }))).toContain('desecrate:suffix')
  })

  it('goal(全命中)→ 无动作', () => {
    const s = state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1 })] })
    expect(kinds(s, t1, pools())).toEqual([])
  })

  it('腐化 → 无动作(吸收态)', () => {
    expect(kinds(state({ corrupted: true }), t1, pools())).toEqual([])
  })

  it('崇高变体:枚举基础 + Greater(35) + Perfect(50) 带 minFloor', () => {
    const ex = enumerateActions(toAbstract(state({}), t1), t1, pools()).filter((a) => a.kind === 'exalt')
    expect(ex.some((a) => !a.minFloor)).toBe(true)
    expect(ex.some((a) => a.minFloor === 35)).toBe(true)
    expect(ex.some((a) => a.minFloor === 50)).toBe(true)
  })

  it('分裂锁定:rare ≥4 词、有已命中目标且未全达成 → 枚举 fracture', () => {
    const tg = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix' }), T({ targetId: 't2', statId: 'b', family: 'B', gen: 'prefix' })]
    const s = state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1 }), affix({ statId: 'z1', family: 'Z1' }), affix({ statId: 'z2', family: 'Z2' })], prefix: [affix({ statId: 'zp', family: 'ZP', gen: 'prefix' })] })
    expect(kinds(s, tg, pools())).toContain('fracture')
  })
})
