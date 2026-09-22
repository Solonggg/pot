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

  it('normal:蜕变 + 点金(含定向变体),可镶瑟雷', () => {
    const k = kinds(state({ rarity: 'normal' }), t1, pools())
    expect(k).toEqual(expect.arrayContaining(['alchemy', 'alchemy:suffix', 'transmute', 'serle']))
    expect(k).not.toContain('exalt:suffix') // rare 专属动作不出现在 normal
    expect(k).not.toContain('chaos')
  })

  it('magic 单词:增幅 + 富豪(含定向/变体) + 点金(poe2db 0.5:点金可用于 magic)', () => {
    const s = state({ rarity: 'magic', suffix: [affix({ statId: 'z', family: 'Z' })] })
    const k = kinds(s, t1, pools())
    expect(k).toEqual(expect.arrayContaining(['alchemy', 'augment', 'regal', 'regal:suffix']))
    expect(k).not.toContain('chaos')
  })

  it('magic 双词:无增幅(槽满),仍富豪 + 点金', () => {
    const s = state({ rarity: 'magic', prefix: [affix({ statId: 'y', family: 'Y', gen: 'prefix' })], suffix: [affix({ statId: 'z', family: 'Z' })] })
    const k = kinds(s, t1, pools())
    expect(k).toEqual(expect.arrayContaining(['alchemy', 'regal']))
    expect(k).not.toContain('augment')
  })

  it('rare 空物 + 后缀 miss:崇高只在有 miss 的后缀侧,无混沌/湮灭(无词)', () => {
    const k = kinds(state({}), t1, pools())
    expect(k).toContain('exalt:suffix')
    expect(k).not.toContain('exalt:prefix')
    expect(k).not.toContain('chaos')
    expect(k).not.toContain('annul')
  })

  it('rare 有词 + 后缀 miss:崇高:suffix + 混沌(含削切/抹除/预知变体) + 湮灭(含废止定向)', () => {
    const s = state({ suffix: [affix({ statId: 'z', family: 'Z' })] })
    const k = kinds(s, t1, pools())
    expect(k).toEqual(expect.arrayContaining(['annul', 'annul:suffix', 'chaos', 'exalt:suffix']))
    expect(k).not.toContain('annul:prefix') // 前缀无词,废止定向前缀不合法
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

  it('0.5 工艺上限:已有 1 条工艺词 → 无完美精髓,但可镶阿斯垂德(工艺+1)恢复', () => {
    const s = state({ suffix: [affix({ statId: 'z', family: 'Z' })], craftedUsed: true })
    const ess: SolEssence[] = [{ statId: 'a', gen: 'suffix', essenceName: 'Perfect Essence of A', isPerfect: true, removes: true, family: 'A' }]
    const k = kinds(s, t1, pools({ essence: ess }))
    expect(k).not.toContain('perfect-essence:suffix') // 工艺上限 1 已用
    expect(k).toContain('astrid') // 镶嵌后上限 2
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
