import { describe, expect, it } from 'vitest'
import {
  analyzeTargets,
  evaluatePoolHit,
  GUARANTEE_CURRENCY,
  makeUnknownAffix,
  solveCraftRoutes,
  stateSignature,
  type CraftAffixInstance,
  type CraftItemState,
  type SolEssence,
  type SolMod,
  type SolSocket,
  type TargetAffixSpec
} from '@shared/craft-solver'

const baseState = (extra?: Partial<CraftItemState>): CraftItemState => ({
  baseCode: 'Body Armour',
  itemLevel: 82,
  rarity: 'rare',
  corrupted: false,
  prefix: [],
  suffix: [],
  sockets: [],
  craftedUsed: false,
  desecratedUsed: false,
  ...extra
})

const target = (extra?: Partial<TargetAffixSpec>): TargetAffixSpec => ({
  targetId: 'life-t2',
  statId: 'life',
  family: 'Life',
  gen: 'prefix',
  label: '+生命',
  tier: { mode: 'minimum', tier: 2 },
  source: 'normal',
  required: true,
  ...extra
})

const affix = (extra?: Partial<CraftAffixInstance>): CraftAffixInstance => ({
  instanceId: 'p1',
  statId: 'life',
  family: 'Life',
  gen: 'prefix',
  tier: 4,
  ilvl: 20,
  weight: 1000,
  source: 'normal',
  fractured: false,
  crafted: false,
  corrupted: false,
  label: 'T4 Life',
  ...extra
})

describe('craft route state analysis', () => {
  it('已有同 family 但 tier 不满足目标时判定为 unwanted 且目标缺失', () => {
    const state = baseState({ prefix: [affix()] })

    const result = analyzeTargets(state, [target()])

    expect(result.satisfied).toHaveLength(0)
    expect(result.missing.map((t) => t.targetId)).toEqual(['life-t2'])
    expect(result.unwanted.map((a) => a.instanceId)).toEqual(['p1'])
    expect(result.blocked.some((b) => b.reason.includes('低于目标 T 级'))).toBe(true)
  })

  it('unknown 词缀只占槽不占 family，签名稳定', () => {
    const state = baseState({ prefix: [makeUnknownAffix('u1', 'prefix')] })

    expect(analyzeTargets(state, [target()]).blocked).toEqual([])
    expect(stateSignature(state)).toBe(stateSignature({ ...state, prefix: [...state.prefix] }))
  })

  it('exact T2 不接受 T1，minimum T2 接受 T1', () => {
    const state = baseState({ prefix: [affix({ tier: 1, ilvl: 82, weight: 100, label: 'T1 Life' })] })

    expect(analyzeTargets(state, [target({ tier: { mode: 'minimum', tier: 2 } })]).satisfied).toHaveLength(1)
    expect(analyzeTargets(state, [target({ tier: { mode: 'exact', tier: 2 } })]).satisfied).toHaveLength(0)
  })
})

const mods: SolMod[] = [
  { statId: 'life', family: 'Life', gen: 'prefix', tier: 1, ilvl: 80, weight: 100 },
  { statId: 'life', family: 'Life', gen: 'prefix', tier: 2, ilvl: 70, weight: 200 },
  { statId: 'life', family: 'Life', gen: 'prefix', tier: 3, ilvl: 60, weight: 300 },
  { statId: 'mana', family: 'Mana', gen: 'prefix', tier: 1, ilvl: 1, weight: 400 }
]

const essenceMods: SolEssence[] = [
  { statId: 'life', gen: 'prefix', essenceName: 'Essence of Body', isPerfect: false, removes: false },
  { statId: 'life', gen: 'prefix', essenceName: 'Perfect Essence of Body', isPerfect: true, removes: true }
]

const socketMods: SolSocket[] = [
  { statId: 'life', name: 'Iron Rune' }
]

describe('craft route affix pool', () => {
  it('按 tier 模式计算目标权重和命中概率', () => {
    const state = baseState()
    const minimum = evaluatePoolHit(mods, state, target({ tier: { mode: 'minimum', tier: 2 } }))
    const exact = evaluatePoolHit(mods, state, target({ tier: { mode: 'exact', tier: 2 } }))

    expect(minimum.totalWeight).toBe(1000)
    expect(minimum.targetWeight).toBe(300)
    expect(minimum.chance).toBeCloseTo(0.3)
    expect(exact.targetWeight).toBe(200)
    expect(exact.chance).toBeCloseTo(0.2)
  })

  it('已占用 family 会从新增池排除', () => {
    const state = baseState({
      suffix: [affix({
        instanceId: 's1',
        statId: 'mana',
        family: 'Mana',
        gen: 'suffix',
        tier: 1,
        ilvl: 1,
        weight: 1,
        label: 'mana'
      })]
    })

    const hit = evaluatePoolHit(mods, state, target({ statId: 'mana', family: 'Mana', gen: 'prefix' }))
    expect(hit.targetWeight).toBe(0)
    expect(hit.blockedReasons.some((r) => r.includes('family 已占用'))).toBe(true)
  })
})

describe('craft route search', () => {
  it('稀有装缺 T1 目标时生成 Exalted 路径并显示权重公式', () => {
    const result = solveCraftRoutes({
      state: baseState(),
      targets: [target({ tier: { mode: 'exact', tier: 1 } })],
      pools: { normal: mods, desecrated: [], essence: [], socket: [] }
    }, { topN: 8, maxDepth: 2 })

    const exalt = result.routes.find((r) => r.steps.length === 1 && r.steps[0].action === 'Exalted Orb')
    expect(exalt).toBeTruthy()
    expect(exalt!.successRate).toBeCloseTo(0.1)
    expect(exalt!.steps[0].formula).toContain('100 / 1000')
  })

  it('已有低 T 坏词时优先生成 Annul 清理再 Exalt 的路径', () => {
    const result = solveCraftRoutes({
      state: baseState({
        prefix: [affix({
          instanceId: 'bad-life',
          statId: 'life',
          family: 'Life',
          gen: 'prefix',
          tier: 4,
          ilvl: 1,
          weight: 100,
          label: 'bad life'
        })],
        suffix: [makeUnknownAffix('u1', 'suffix')]
      }),
      targets: [target({ tier: { mode: 'minimum', tier: 2 } })],
      pools: { normal: mods, desecrated: [], essence: [], socket: [] }
    }, { topN: 12, maxDepth: 3 })

    const cleanupRoute = result.routes.find((route) =>
      route.steps.map((s) => s.action).join(' > ') === 'Orb of Annulment > Exalted Orb'
    )
    const actions = cleanupRoute?.steps.map((s) => s.action)
    expect(actions).toEqual(['Orb of Annulment', 'Exalted Orb'])
    expect(cleanupRoute?.successRate).toBeCloseTo(0.5 * 0.3)
  })

  it('目标不可达时返回 blockedReasons 而不是伪路径', () => {
    const result = solveCraftRoutes({
      state: baseState({ corrupted: true }),
      targets: [target()],
      pools: { normal: mods, desecrated: [], essence: [], socket: [] }
    })

    expect(result.routes).toHaveLength(0)
    expect(result.blockedReasons.some((r) => r.includes('腐化'))).toBe(true)
  })
})

describe('craft route additional propagators', () => {
  it('Chaos 删除 unwanted 后新增目标，概率为删除概率乘新增概率', () => {
    const result = solveCraftRoutes({
      state: baseState({
        prefix: [affix({ instanceId: 'bad-life', tier: 4, label: 'bad life' })],
        suffix: [makeUnknownAffix('u1', 'suffix')]
      }),
      targets: [target({ tier: { mode: 'minimum', tier: 2 } })],
      pools: { normal: mods, desecrated: [], essence: [], socket: [] }
    }, { topN: 5, maxDepth: 2 })

    const chaos = result.routes.find((route) => route.steps.some((step) => step.action === 'Chaos Orb'))
    expect(chaos?.successRate).toBeCloseTo(0.5 * 0.3)
    expect(chaos?.steps[0].formula).toContain('(1 / 2) * (300 / 1000)')
  })

  it('fractured 坏词不会进入删除池，也不会给出伪路线', () => {
    const result = solveCraftRoutes({
      state: baseState({
        prefix: [affix({ instanceId: 'bad-life', tier: 4, fractured: true, label: 'fractured bad life' })],
        suffix: [makeUnknownAffix('u1', 'suffix')]
      }),
      targets: [target({ tier: { mode: 'minimum', tier: 2 } })],
      pools: { normal: mods, desecrated: [], essence: [], socket: [] }
    }, { topN: 3, maxDepth: 2 })

    expect(result.routes).toHaveLength(0)
    expect(result.blockedReasons.some((reason) => reason.includes('裂界'))).toBe(true)
  })

  it('普通精髓在魔法装上保证目标并升级为稀有', () => {
    const result = solveCraftRoutes({
      state: baseState({ rarity: 'magic' }),
      targets: [target({ source: 'essence', tier: { mode: 'any' } })],
      pools: { normal: mods, desecrated: [], essence: essenceMods, socket: [] }
    }, { topN: 3, maxDepth: 1 })

    expect(result.routes[0].steps[0].action).toBe('Essence of Body')
    expect(result.routes[0].successRate).toBe(1)
  })

  it('Perfect Essence 配结晶预兆定向删除 unwanted 并保证顶阶（确定性）', () => {
    const result = solveCraftRoutes({
      state: baseState({
        prefix: [affix({ instanceId: 'bad-life', tier: 4, label: 'bad life' })],
        suffix: [makeUnknownAffix('u1', 'suffix')]
      }),
      targets: [target({ source: 'essence', tier: { mode: 'minimum', tier: 2 } })],
      pools: { normal: mods, desecrated: [], essence: essenceMods, socket: [] }
    }, { topN: 3, maxDepth: 1 })

    expect(result.routes[0].steps[0].action).toBe('Perfect Essence of Body')
    // 完美精髓配结晶预兆定向删除 unwanted、保证目标顶阶 → 确定性
    expect(result.routes[0].successRate).toBeCloseTo(1)
    expect(result.routes[0].steps[0].currencies.some((c) => c.includes('Crystallisation'))).toBe(true)
  })

  it('Desecration 使用亵渎池并标记近似概率', () => {
    const result = solveCraftRoutes({
      state: baseState(),
      targets: [target({ source: 'desecrated', tier: { mode: 'exact', tier: 1 } })],
      pools: {
        normal: mods,
        desecrated: [
          { statId: 'life', family: 'Life', gen: 'prefix', tier: 1, ilvl: 1, weight: 1 },
          { statId: 'mana', family: 'Mana', gen: 'prefix', tier: 1, ilvl: 1, weight: 1 }
        ],
        essence: [],
        socket: []
      }
    }, { topN: 3, maxDepth: 1 })

    // Body Armour=护甲 → Rib。normal 池 life 在 ilvl 60/70/80，mana 在 ilvl 1；Ancient 档(floor 40)
    // 缩掉 ilvl<40 的 mana(400) 与低阶专属词，life T1 命中率反升 → Ancient Rib 作为更优档排 routes[0]。
    expect(result.routes[0].steps[0].action).toBe('Ancient Rib')
    // 揭示池含 normal(Well of Souls 揭示 normal+专属混合)+3选1 → 仍远低于纯专属池的 0.875
    expect(result.routes[0].successRate).toBeLessThan(0.875)
    expect(result.routes[0].successRate).toBeGreaterThan(0)
    expect(result.routes[0].warnings.some((warning) => warning.includes('近似'))).toBe(true)
  })

  it('Socket 目标是确定性路径', () => {
    const result = solveCraftRoutes({
      state: baseState(),
      targets: [target({ source: 'socket', tier: { mode: 'any' } })],
      pools: { normal: mods, desecrated: [], essence: [], socket: socketMods }
    }, { topN: 3, maxDepth: 1 })

    expect(result.routes[0].steps[0].action).toBe('Iron Rune')
    expect(result.routes[0].successRate).toBe(1)
  })

  it('已有达标低权重目标和 4 条词缀时，分裂锁定+混沌洗作为候选生成(但按期望次数排序，更省的崇高路排前)', () => {
    const damage = target({
      targetId: 'damage-t1',
      statId: 'damage',
      family: 'Damage',
      gen: 'prefix',
      label: 'T1 物理伤害',
      tier: { mode: 'minimum', tier: 1 }
    })
    const speed = target({
      targetId: 'speed-t1',
      statId: 'speed',
      family: 'Speed',
      gen: 'suffix',
      label: 'T1 攻速',
      tier: { mode: 'minimum', tier: 1 }
    })
    const pool: SolMod[] = [
      { statId: 'damage', family: 'Damage', gen: 'prefix', tier: 1, ilvl: 80, weight: 50 },
      { statId: 'speed', family: 'Speed', gen: 'suffix', tier: 1, ilvl: 80, weight: 400 },
      { statId: 'res', family: 'Resist', gen: 'suffix', tier: 1, ilvl: 1, weight: 600 }
    ]

    const result = solveCraftRoutes({
      state: baseState({
        prefix: [
          affix({ instanceId: 'damage-hit', statId: 'damage', family: 'Damage', tier: 1, weight: 50, label: 'T1 物理伤害' }),
          makeUnknownAffix('p2', 'prefix')
        ],
        suffix: [makeUnknownAffix('s1', 'suffix'), makeUnknownAffix('s2', 'suffix')]
      }),
      targets: [damage, speed],
      pools: { normal: pool, desecrated: [], essence: [], socket: [] }
    }, { topN: 8, maxDepth: 2 })

    // 排序改为按期望操作次数：直接崇高 speed(期望~2.5次)比"分裂锁定+混沌洗"(期望~11次)更省 → 排前。
    // 分裂+混沌技巧路仍被生成(propagator 能力不变)，只是不再被旧 routePreference 无脑顶到第一。
    const fc = result.routes.find((r) => r.steps.map((s) => s.action).join(',') === 'Fracturing Orb,Chaos Orb')
    expect(fc).toBeTruthy()
    expect(result.routes[0].expectedTries).toBeLessThan(fc!.expectedTries)
    expect(fc!.steps[0].formula).toBe('1 / 4')
    expect(fc!.steps[1].formula).toContain('400 / 1000')
  })

  it('同一互斥 family 内的不同词缀各自独立计权（修正"全算成一条"的串味 bug）', () => {
    // DefencesPercent 是互斥组，但含 %闪避 / %能护 等多条独立词缀，目标只应算自己那条
    const pool: SolMod[] = [
      { statId: 'evaPct', family: 'DefencesPercent', gen: 'prefix', tier: 1, ilvl: 80, weight: 100 },
      { statId: 'esPct', family: 'DefencesPercent', gen: 'prefix', tier: 1, ilvl: 80, weight: 300 },
      { statId: 'life', family: 'Life', gen: 'prefix', tier: 1, ilvl: 1, weight: 600 }
    ]

    const hit = evaluatePoolHit(pool, baseState(), target({
      targetId: 'prefix|evaPct',
      statId: 'evaPct',
      family: 'DefencesPercent',
      label: '%闪避值',
      tier: { mode: 'minimum', tier: 1 }
    }))

    expect(hit.targetWeight).toBe(100) // 不把同组 %能护(300) 计入
    expect(hit.totalWeight).toBe(1000)
    expect(hit.chance).toBeCloseTo(0.1)
  })

  it('source:any 目标存在亵渎池时同时给出遗骨亵渎与崇高两种候选', () => {
    const result = solveCraftRoutes({
      state: baseState(),
      targets: [target({ source: 'any', tier: { mode: 'minimum', tier: 1 } })],
      pools: {
        normal: [
          { statId: 'life', family: 'Life', gen: 'prefix', tier: 1, ilvl: 1, weight: 1000 },
          { statId: 'mana', family: 'Mana', gen: 'prefix', tier: 1, ilvl: 1, weight: 1 }
        ],
        desecrated: [
          { statId: 'life', family: 'Life', gen: 'prefix', tier: 1, ilvl: 1, weight: 1 },
          { statId: 'mana', family: 'Mana', gen: 'prefix', tier: 1, ilvl: 1, weight: 1 }
        ],
        essence: [],
        socket: []
      }
    }, { topN: 3, maxDepth: 1 })

    // 两种候选都应生成；池内全部 ilvl=1 → Ancient 档(floor 40)揭示池为空被剪掉，只留 Preserved Rib。
    // Life 在 normal 池权重碾压(1000/1001≈必中)→ 崇高期望~1次 < 亵渎揭示~1.14次，故崇高排前、遗骨作候选
    expect(result.routes.some((route) => route.steps[0]?.action === 'Preserved Rib')).toBe(true)
    expect(result.routes.some((route) => route.steps[0]?.action === 'Exalted Orb')).toBe(true)
  })
})

describe('定向预兆方向一致性（Sinistral=前缀 / Dextral=后缀）', () => {
  // 取「单目标崇高路线」首步的通货列表，用于断言其携带的定向预兆
  const exaltCurrenciesOf = (gen: 'prefix' | 'suffix', statId: string, family: string): string[] => {
    const pool: SolMod[] = [{ statId, family, gen, tier: 1, ilvl: 1, weight: 100 }]
    const t = target({ targetId: `${statId}-t1`, statId, family, gen, label: statId, tier: { mode: 'exact', tier: 1 } })
    const result = solveCraftRoutes(
      { state: baseState(), targets: [t], pools: { normal: pool, desecrated: [], essence: [], socket: [] } },
      { topN: 8, maxDepth: 1 }
    )
    return result.routes.find((r) => r.steps[0]?.action === 'Exalted Orb')?.steps[0].currencies ?? []
  }

  it('崇高路线：前缀配 Sinistral，后缀配 Dextral', () => {
    expect(exaltCurrenciesOf('prefix', 'life', 'Life')).toContain('Omen of Sinistral Exaltation')
    expect(exaltCurrenciesOf('suffix', 'res', 'Resist')).toContain('Omen of Dextral Exaltation')
  })

  it('两套 API（solveCraftRoutes / GUARANTEE_CURRENCY）预兆方向一致', () => {
    expect(GUARANTEE_CURRENCY.omenExalt.prefix).toBe('Omen of Sinistral Exaltation')
    expect(GUARANTEE_CURRENCY.omenExalt.suffix).toBe('Omen of Dextral Exaltation')
    expect(exaltCurrenciesOf('prefix', 'life', 'Life')).toContain(GUARANTEE_CURRENCY.omenExalt.prefix)
    expect(exaltCurrenciesOf('suffix', 'res', 'Resist')).toContain(GUARANTEE_CURRENCY.omenExalt.suffix)
  })
})

describe('同化预兆 Homogenising（tag 缩池，需 craft-tags 数据）', () => {
  it('目标与已有词同 tag 时，缩池到同 tag、命中率远高于普通崇高', () => {
    const pool: SolMod[] = [
      { statId: 'fire2', family: 'Fire2', gen: 'suffix', tier: 1, ilvl: 1, weight: 100, tags: ['fire', 'elemental'] },
      { statId: 'fire1', family: 'Fire1', gen: 'suffix', tier: 1, ilvl: 1, weight: 100, tags: ['fire', 'elemental'] },
      { statId: 'life', family: 'Life', gen: 'suffix', tier: 1, ilvl: 1, weight: 800, tags: ['life'] }
    ]
    // 物品已有 fire1（成型 fire 词，作同化锚点）
    const state = baseState({
      suffix: [affix({ instanceId: 'a', statId: 'fire1', family: 'Fire1', gen: 'suffix', tier: 1, weight: 100, label: 'fire1' })]
    })
    const result = solveCraftRoutes({
      state,
      targets: [target({ targetId: 'fire2', statId: 'fire2', family: 'Fire2', gen: 'suffix', tier: { mode: 'exact', tier: 1 } })],
      pools: { normal: pool, desecrated: [], essence: [], socket: [] }
    }, { topN: 10, maxDepth: 1 })
    const homo = result.routes.flatMap((r) => r.steps).find((s) => s.currencies.includes('Omen of Homogenising Exaltation'))
    expect(homo).toBeTruthy()
    // 缩池到 fire/elemental tag → life(800) 被排除，只剩 fire2(100) → 命中 100/100=1；普通崇高=100/900≈0.11
    expect(homo!.chance).toBeGreaterThan(0.5)
  })

  it('无 tag 数据时不产生同化边（向后兼容）', () => {
    const pool: SolMod[] = [
      { statId: 'a', family: 'A', gen: 'suffix', tier: 1, ilvl: 1, weight: 100 },
      { statId: 'b', family: 'B', gen: 'suffix', tier: 1, ilvl: 1, weight: 100 }
    ]
    const state = baseState({ suffix: [affix({ instanceId: 'a', statId: 'b', family: 'B', gen: 'suffix', tier: 1, label: 'b' })] })
    const result = solveCraftRoutes({
      state, targets: [target({ targetId: 'a', statId: 'a', family: 'A', gen: 'suffix', tier: { mode: 'exact', tier: 1 } })],
      pools: { normal: pool, desecrated: [], essence: [], socket: [] }
    }, { topN: 10, maxDepth: 1 })
    expect(result.routes.flatMap((r) => r.steps).some((s) => s.currencies.includes('Omen of Homogenising Exaltation'))).toBe(false)
  })
})

describe('search markov 误删惩罚（§11.4 #1）', () => {
  it('同侧两步崇高路线：崇高石用量计入剥离误删退化，高于朴素 Σ1/p', () => {
    const pool: SolMod[] = [
      { statId: 'a', family: 'A', gen: 'prefix', tier: 1, ilvl: 80, weight: 100 },
      { statId: 'b', family: 'B', gen: 'prefix', tier: 1, ilvl: 80, weight: 100 },
      { statId: 'noise', family: 'N', gen: 'prefix', tier: 1, ilvl: 80, weight: 300 }
    ]
    const targets = [
      target({ targetId: 'a', statId: 'a', family: 'A', gen: 'prefix', tier: { mode: 'exact', tier: 1 } }),
      target({ targetId: 'b', statId: 'b', family: 'B', gen: 'prefix', tier: { mode: 'exact', tier: 1 } })
    ]
    const result = solveCraftRoutes(
      { state: baseState(), targets, pools: { normal: pool, desecrated: [], essence: [], socket: [] } },
      { topN: 30, maxDepth: 3 }
    )
    // 一条同侧两步、均为崇高类加词(带 gen)的路线
    const twoExalt = result.routes.find((r) => r.steps.length === 2 && r.steps.every((s) => s.gen === 'prefix'))
    expect(twoExalt).toBeTruthy()
    const naive = twoExalt!.steps.reduce((sum, s) => sum + 1 / s.chance, 0)
    // 崇高石(每步 currencies[0])总用量：markov 计入第二步剥离误删第一步成型词 → 明显高于朴素
    const orbKeys = new Set(twoExalt!.steps.map((s) => s.currencies[0]))
    const orbTotal = [...orbKeys].reduce((sum, k) => sum + (twoExalt!.currency[k] ?? 0), 0)
    expect(orbTotal).toBeGreaterThan(naive * 1.3)
  })
})

describe('craft route desecrate-fracture technique', () => {
  it('亵渎词缀不计入分裂池：3 普通 + 1 亵渎 → 分裂命中率 1/3', () => {
    const damageT1 = target({ targetId: 'damage-t1', statId: 'damage', family: 'Damage', gen: 'prefix', label: 'T1 伤害', tier: { mode: 'minimum', tier: 1 } })
    const speedT1 = target({ targetId: 'speed-t1', statId: 'speed', family: 'Speed', gen: 'suffix', label: 'T1 攻速', tier: { mode: 'minimum', tier: 1 } })
    const pool: SolMod[] = [
      { statId: 'damage', family: 'Damage', gen: 'prefix', tier: 1, ilvl: 80, weight: 50 },
      { statId: 'speed', family: 'Speed', gen: 'suffix', tier: 1, ilvl: 80, weight: 400 }
    ]
    const result = solveCraftRoutes({
      state: baseState({
        prefix: [
          affix({ instanceId: 'dmg', statId: 'damage', family: 'Damage', tier: 1, weight: 50, label: 'dmg' }),
          makeUnknownAffix('p2', 'prefix'),
          makeUnknownAffix('p3', 'prefix')
        ],
        suffix: [{ instanceId: 'desec', statId: 'mana', family: 'Mana', gen: 'suffix', tier: 1, ilvl: 1, weight: 1, source: 'desecrated', fractured: false, crafted: false, corrupted: false, label: 'desec' }]
      }),
      targets: [damageT1, speedT1],
      pools: { normal: pool, desecrated: [], essence: [], socket: [] }
    }, { topN: 10, maxDepth: 3 })

    const frac = result.routes.flatMap((r) => r.steps).find((s) => s.action === 'Fracturing Orb')
    expect(frac?.formula).toBe('1 / 3')
  })
})

describe('chaosRefill 保留裂界词缀并守恒词缀数', () => {
  it('混沌替换填充词时概率计入移除代价（含 (1/N) 因子），而非凭空净增词缀', () => {
    const damage = target({ targetId: 'damage-t1', statId: 'damage', family: 'Damage', gen: 'prefix', label: 'dmg', tier: { mode: 'minimum', tier: 1 } })
    const speed = target({ targetId: 'speed-t1', statId: 'speed', family: 'Speed', gen: 'suffix', label: 'spd', tier: { mode: 'minimum', tier: 1 } })
    const pool: SolMod[] = [
      { statId: 'damage', family: 'Damage', gen: 'prefix', tier: 1, ilvl: 80, weight: 50 },
      { statId: 'speed', family: 'Speed', gen: 'suffix', tier: 1, ilvl: 80, weight: 400 },
      { statId: 'res', family: 'Resist', gen: 'suffix', tier: 1, ilvl: 1, weight: 600 }
    ]
    const result = solveCraftRoutes({
      state: baseState({
        prefix: [affix({ instanceId: 'dmg', statId: 'damage', family: 'Damage', tier: 1, weight: 50, label: 'dmg' }), makeUnknownAffix('p2', 'prefix')],
        suffix: [makeUnknownAffix('s1', 'suffix'), makeUnknownAffix('s2', 'suffix')]
      }),
      targets: [damage, speed],
      pools: { normal: pool, desecrated: [], essence: [], socket: [] }
    }, { topN: 5, maxDepth: 2 })

    // 分裂锁定 damage 后，混沌洗 speed 的步骤应来自 chaosRefill（解释含「裂界」）
    const chaos = result.routes.flatMap((r) => r.steps).find((s) => s.action === 'Chaos Orb' && s.explanation.includes('裂界'))
    expect(chaos).toBeTruthy()
    // 旧实现公式为纯 `400 / 1000`（凭空净增）；修复后必须含移除因子 (1 / N) *
    expect(chaos!.formula).toMatch(/\(1 \/ \d+\) \* \(/)
  })
})
