/**
 * 做装方案求解器：来源标注(L1) + 锚点分配/必成判定(L2)
 */
import { describe, it, expect } from 'vitest'
import { labelSources, solve, type SolverInput, type SolMod, type SolEssence } from '@shared/craft-solver'
import craft from '@/assets/craft.json'

const nmod = (statId: string, gen: 'prefix' | 'suffix', weight: number): SolMod => ({ statId, family: statId, gen, tier: 1, ilvl: 1, weight })

// normal 池：life(前缀,1000) + 干扰; essence 保证 life
const base: Omit<SolverInput, 'targets'> = {
  normal: [nmod('life', 'prefix', 1000), nmod('p1', 'prefix', 1000), nmod('p2', 'prefix', 1000), nmod('res', 'suffix', 1000), nmod('s1', 'suffix', 1000)],
  desecrated: [],
  essence: [{ statId: 'life', gen: 'prefix', essenceName: 'Essence of the Body', isPerfect: false, removes: false } as SolEssence],
  socket: [],
  itemLevel: 80
}

describe('labelSources (L1)', () => {
  it('标注目标的精华/RNG 途径', () => {
    const src = labelSources({ ...base, targets: [{ statId: 'life', gen: 'prefix', label: '+生命' }] })
    expect(src[0].essence.length).toBe(1)
    expect(src[0].rng?.weight).toBe(1000)
    expect(src[0].deterministic).toBe(true)
  })
  it('只在 RNG 池的目标非确定性', () => {
    const src = labelSources({ ...base, targets: [{ statId: 'res', gen: 'suffix', label: '+抗性' }] })
    expect(src[0].essence.length).toBe(0)
    expect(src[0].deterministic).toBe(false)
  })
})

describe('solve (L2)', () => {
  it('目标可被精华确定锚定 → 必成，消耗含该精华', () => {
    const plan = solve({ ...base, targets: [{ statId: 'life', gen: 'prefix', label: '+生命' }] })
    expect(plan.mustSucceed).toBe(true)
    expect(plan.assignments[0].method).toBe('essence')
    expect(plan.currency['Essence of the Body']).toBe(1)
  })

  it('精华槽只 1 个：两个需精华的目标，第二个落 RNG → 非必成', () => {
    const input: SolverInput = {
      ...base,
      essence: [
        { statId: 'life', gen: 'prefix', essenceName: 'E-Life', isPerfect: false, removes: false },
        { statId: 'res', gen: 'suffix', essenceName: 'E-Res', isPerfect: false, removes: false }
      ],
      targets: [{ statId: 'life', gen: 'prefix', label: '+生命' }, { statId: 'res', gen: 'suffix', label: '+抗性' }]
    }
    const plan = solve(input)
    const methods = plan.assignments.map((a) => a.method).sort()
    expect(methods).toContain('essence')
    expect(methods).toContain('rng') // 第二个精华目标只能落 RNG（crafted 槽仅 1）
    expect(plan.mustSucceed).toBe(false)
    expect(plan.rngSuccessRate).toBeGreaterThan(0)
  })

  it('纯 RNG 目标：给出成功概率与崇高石消耗', () => {
    const plan = solve({ ...base, essence: [], targets: [{ statId: 'res', gen: 'suffix', label: '+抗性' }] })
    expect(plan.mustSucceed).toBe(false)
    expect(plan.rngSuccessRate).toBeGreaterThan(0)
    expect(plan.rngSuccessRate).toBeLessThanOrEqual(1)
  })

  it('真实 craft.json：魔法装 + 普通精髓可保证的目标 → 判定必成', () => {
    const c = (craft as { classes: Record<string, { prefix: unknown[][]; suffix: unknown[][]; essence: unknown[][] }> }).classes['Body Armour']
    // 取一个普通精髓（非完美）保证、且 statId 非空的前缀目标
    const ess = c.essence.find((e) => e[3] && e[0] === 'p' && !e[4]) as unknown[]
    const statId = ess[3] as string
    const mkMod = (r: unknown[], gen: 'prefix' | 'suffix'): SolMod => ({ statId: r[6] as string, family: r[0] as string, gen, tier: r[2] as number, ilvl: r[3] as number, weight: r[4] as number })
    const input: SolverInput = {
      normal: [...c.prefix.map((r) => mkMod(r, 'prefix')), ...c.suffix.map((r) => mkMod(r, 'suffix'))],
      desecrated: [], socket: [],
      essence: c.essence.map((e): SolEssence => ({ statId: e[3] as string, gen: e[0] === 'p' ? 'prefix' : 'suffix', essenceName: e[1] as string, isPerfect: !!e[4], removes: !!e[5] })),
      itemLevel: 82,
      rarity: 'magic',
      targets: [{ statId, gen: 'prefix', label: '目标' }]
    }
    const plan = solve(input)
    expect(plan.assignments[0].method).toBe('essence')
    expect(plan.mustSucceed).toBe(true)
  })
})

describe('model 驱动：稀有度决定精髓适用性', () => {
  const ess = (isPerfect: boolean): SolEssence => ({ statId: 'life', gen: 'prefix', essenceName: isPerfect ? 'Perfect-Life' : 'E-Life', isPerfect, removes: isPerfect })
  const mk = (rarity: 'normal' | 'magic' | 'rare', essence: SolEssence[]): SolverInput => ({
    normal: [nmod('life', 'prefix', 1000), nmod('s1', 'suffix', 1000)],
    desecrated: [], socket: [], essence, itemLevel: 80, rarity,
    used: rarity === 'rare' ? { prefix: 2, suffix: 2 } : rarity === 'magic' ? { prefix: 1, suffix: 0 } : { prefix: 0, suffix: 0 },
    targets: [{ statId: 'life', gen: 'prefix', label: '+生命' }]
  })

  it('普通起点 → 先蜕变(prep)再用普通精髓，必成', () => {
    const plan = solve(mk('normal', [ess(false)]))
    expect(plan.steps[0].method).toBe('prep')
    expect(plan.steps[0].action).toBe('Orb of Transmutation')
    expect(plan.assignments[0].method).toBe('essence')
    expect(plan.mustSucceed).toBe(true)
  })

  it('稀有起点 + 完美精髓 → 直接锚定，必成', () => {
    const plan = solve(mk('rare', [ess(true)]))
    expect(plan.assignments.find((a) => a.method === 'essence')?.detail).toBe('Perfect-Life')
    expect(plan.mustSucceed).toBe(true)
  })

  it('稀有起点但只有普通精髓 → 金装不能用普通精髓，目标退 RNG', () => {
    const plan = solve(mk('rare', [ess(false)]))
    expect(plan.assignments.some((a) => a.method === 'essence')).toBe(false)
    expect(plan.assignments.some((a) => a.method === 'rng')).toBe(true)
  })
})

describe('终调步骤（按基底标签）', () => {
  const one = (itemTags: ('weapon' | 'armour' | 'jewellery')[]): SolverInput => ({
    ...base, itemTags, targets: [{ statId: 'life', gen: 'prefix', label: '+生命' }]
  })
  const finals = (input: SolverInput): string[] => solve(input).steps.filter((s) => s.method === 'final').map((s) => s.action)

  it('武器：磨刀石 + 神圣石', () => {
    const f = finals(one(['weapon']))
    expect(f).toContain("Blacksmith's Whetstone")
    expect(f).toContain('Divine Orb')
    expect(f).not.toContain('Catalyst')
  })
  it('护甲：护甲片 + 神圣石', () => {
    const f = finals(one(['armour']))
    expect(f).toContain("Armourer's Scrap")
    expect(f).not.toContain("Blacksmith's Whetstone")
  })
  it('首饰：催化剂 + 神圣石（无磨刀石/护甲片）', () => {
    const f = finals(one(['jewellery']))
    expect(f).toContain('Catalyst')
    expect(f).toContain('Divine Orb')
    expect(f).not.toContain("Blacksmith's Whetstone")
  })
  it('槽位溢出 → 不输出终调步骤', () => {
    // 4 个目标全走 RNG，超出 3 前缀位
    const input: SolverInput = {
      ...base, essence: [], rarity: 'rare', itemTags: ['weapon'],
      normal: [nmod('a', 'prefix', 1000), nmod('b', 'prefix', 1000), nmod('c', 'prefix', 1000), nmod('d', 'prefix', 1000)],
      targets: ['a', 'b', 'c', 'd'].map((id) => ({ statId: id, gen: 'prefix' as const, label: id }))
    }
    const plan = solve(input)
    expect(plan.slotOverflow).toBe(true)
    expect(plan.steps.some((s) => s.method === 'final')).toBe(false)
  })
})

describe('端到端：真实 craft.json 典型场景', () => {
  type RawCls = { label: unknown; prefix: unknown[][]; suffix: unknown[][]; desecrated?: { prefix: unknown[][]; suffix: unknown[][] }; essence: unknown[][]; socketable?: unknown[][] }
  const classes = (craft as { classes: Record<string, RawCls> }).classes
  const mkMod = (r: unknown[], gen: 'prefix' | 'suffix'): SolMod => ({ statId: r[6] as string, family: r[0] as string, gen, tier: r[2] as number, ilvl: r[3] as number, weight: r[4] as number })
  const buildInput = (code: string, extra: Partial<SolverInput>): SolverInput => {
    const c = classes[code]
    return {
      normal: [...c.prefix.map((r) => mkMod(r, 'prefix')), ...c.suffix.map((r) => mkMod(r, 'suffix'))],
      desecrated: [...(c.desecrated?.prefix ?? []).map((r) => mkMod(r, 'prefix')), ...(c.desecrated?.suffix ?? []).map((r) => mkMod(r, 'suffix'))],
      essence: c.essence.map((e): SolEssence => ({ statId: e[3] as string, gen: e[0] === 'p' ? 'prefix' : 'suffix', essenceName: e[1] as string, isPerfect: !!e[4], removes: !!e[5] })),
      socket: [], itemLevel: 82, targets: [], ...extra
    }
  }

  it('胸甲：普通精髓前缀目标(魔法起点) → 必成 + 终调含护甲片，步骤有序', () => {
    const c = classes['Body Armour']
    const ess = c.essence.find((e) => e[3] && e[0] === 'p' && !e[4]) as unknown[]
    const plan = solve(buildInput('Body Armour', {
      rarity: 'magic', itemTags: ['armour'],
      targets: [{ statId: ess[3] as string, gen: 'prefix', label: '前缀目标' }]
    }))
    expect(plan.mustSucceed).toBe(true)
    expect(plan.steps[0].method).toBe('essence')
    expect(plan.steps.map((s) => s.order)).toEqual([...plan.steps.keys()].map((i) => i + 1)) // 序号连续递增
    expect(plan.steps.some((s) => s.action === "Armourer's Scrap")).toBe(true)
  })

  it('戒指：纯 RNG 双目标 → 给出概率与崇高消耗 + 催化剂终调', () => {
    const c = classes['Ring']
    const pre = c.prefix.find((r) => r[6]) as unknown[]
    const suf = c.suffix.find((r) => r[6]) as unknown[]
    const plan = solve(buildInput('Ring', {
      rarity: 'rare', itemTags: ['jewellery'], essence: [],
      used: { prefix: 0, suffix: 0 },
      targets: [{ statId: pre[6] as string, gen: 'prefix', label: 'P' }, { statId: suf[6] as string, gen: 'suffix', label: 'S' }]
    }))
    expect(plan.rngSuccessRate).toBeGreaterThan(0)
    expect(plan.rngSuccessRate).toBeLessThanOrEqual(1)
    expect(plan.currency['Exalted Orb']).toBeGreaterThan(0)
    expect(plan.steps.some((s) => s.action === 'Catalyst')).toBe(true)
  })
})
