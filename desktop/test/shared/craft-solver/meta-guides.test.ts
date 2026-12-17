/**
 * PoE2 最新版本（0.4 / 1.0.0）主流做装攻略全量实测验收与蒙特卡洛对拍套件。
 *
 * 直接消费真实 shared/data/game.db（1.0.0 词缀池、真实权重、标签、精华、深渊亵渎与镶嵌），
 * 覆盖 18 个社区主流做装场景（武器/防具/饰品/箭袋/法器/4词珠宝/纯魔法药剂/预分裂底材/压物等75级戒指/
 * 深渊后缀巫妖预兆/1.0.0 赛季插件插拔矩阵），并对求解器解析解做 4000 次蒙特卡洛对拍与沙盒机制校验。
 *
 * author: wangjie
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { initRenderer } from '../../helpers/game-data'
import {
  craftClassByCode,
  effectiveDefSet,
  filterModsByCategory,
  groupByMod,
  isArmourVariantClass,
  modKey,
  tagFor,
  weightFor,
  type CraftClass,
  type CraftMod
} from '@/modifier/craft'
import {
  applySandboxAction,
  buildCraftPriceTable,
  craftFeasibility,
  createSandboxSession,
  mdpCostItems,
  planCraftingStrategies,
  recommendNextAction,
  solveCraftStrategy,
  toAbstract,
  transition,
  packState,
  isGoal,
  type CraftAffixInstance,
  type CraftItemState,
  type CraftRoutePools,
  type Gen,
  type SolEssence,
  type SolMod,
  type SolSocket,
  type TargetAffixSpec
} from '@shared/craft-solver'
import { lowThreshold, type MdpContext } from '@shared/craft-solver/mdp/transition'

function reTierMods(mods: CraftMod[]): CraftMod[] {
  const byKey = new Map<string, CraftMod[]>()
  for (const m of mods) {
    const k = modKey(m)
    const l = byKey.get(k)
    if (l) l.push(m)
    else byKey.set(k, [m])
  }
  const out: CraftMod[] = []
  for (const list of byKey.values()) {
    ;[...list]
      .sort((a, b) => b.ilvl - a.ilvl || b.weight - a.weight)
      .forEach((m, i) => out.push({ ...m, tier: i + 1 }))
  }
  return out
}

function buildRealPools(code: string, category: string | null = null): { cls: CraftClass; pools: CraftRoutePools } {
  const raw = craftClassByCode.get(code)
  if (!raw) throw new Error(`craftClass not found: ${code}`)
  const allowed = effectiveDefSet(raw.code, isArmourVariantClass(raw.code) ? category : null)
  const filt = (mods: CraftMod[]): CraftMod[] => reTierMods(allowed ? filterModsByCategory(mods, allowed) : mods)
  const cls: CraftClass = {
    ...raw,
    prefix: filt(raw.prefix),
    suffix: filt(raw.suffix),
    desecrated: { prefix: filt(raw.desecrated.prefix), suffix: filt(raw.desecrated.suffix) }
  }

  // 检查是否具备真实权重分布
  const vals = new Set<number>()
  let hasReal = false
  for (const gen of ['prefix', 'suffix'] as const) {
    for (const x of cls[gen]) {
      const w = weightFor(raw.code, gen, x.textEn, x.tier) ?? x.weight
      vals.add(w)
      if (w > 1) hasReal = true
    }
  }
  const weighted = hasReal && vals.size > 1
  const wOf = (gen: Gen, x: CraftMod): number => (weighted ? (weightFor(raw.code, gen, x.textEn, x.tier) ?? x.weight) : 1)

  const norm = (gen: Gen): SolMod[] =>
    (gen === 'prefix' ? cls.prefix : cls.suffix).map((x) => ({
      statId: modKey(x),
      family: x.family,
      gen,
      tier: x.tier,
      ilvl: x.ilvl,
      weight: wOf(gen, x),
      tags: tagFor(x.statId, x.family)
    }))

  const desec = (gen: Gen): SolMod[] =>
    (gen === 'prefix' ? cls.desecrated.prefix : cls.desecrated.suffix).map((x) => ({
      statId: modKey(x),
      family: x.family,
      gen,
      tier: x.tier,
      ilvl: x.ilvl,
      weight: wOf(gen, x),
      tags: tagFor(x.statId, x.family),
      name: x.name
    }))

  const statFamily = new Map<string, string>()
  for (const x of [...cls.prefix, ...cls.suffix]) if (x.statId) statFamily.set(x.statId, x.family)

  const essence: SolEssence[] = cls.essence.map((e) => {
    const matched = (e.gen === 'prefix' ? cls.prefix : cls.suffix).find((m) => m.textEn === e.textEn)
    return {
      statId: e.statId,
      gen: e.gen,
      essenceName: e.essenceName,
      isPerfect: e.isPerfect,
      removes: e.removes,
      family: (e.statId && statFamily.get(e.statId)) || matched?.family || null,
      tier: matched?.tier ?? null
    }
  })

  const socket: SolSocket[] = cls.socketable.map((s) => ({ statId: s.statId, name: s.name }))
  return { cls, pools: { normal: [...norm('prefix'), ...norm('suffix')], desecrated: [...desec('prefix'), ...desec('suffix')], essence, socket } }
}

/** 按英文关键词/family 从真实类目池精确挑一条目标词缀（避免手写 statId 随版本漂移）。 */
function pickTarget(
  cls: CraftClass,
  gen: Gen,
  opts: { family?: string; textMatch?: RegExp; tier?: number; desecrated?: boolean; label?: string }
): TargetAffixSpec {
  const list = opts.desecrated
    ? gen === 'prefix'
      ? cls.desecrated.prefix
      : cls.desecrated.suffix
    : gen === 'prefix'
      ? cls.prefix
      : cls.suffix

  const groups = groupByMod(list)
  const hit = groups.find((g) => {
    if (opts.family && g.family !== opts.family) return false
    if (opts.textMatch && !g.mods.some((m) => opts.textMatch!.test(m.textEn))) return false
    return true
  })
  if (!hit) {
    throw new Error(`Target not found in ${cls.code}.${gen}: family=${opts.family} text=${opts.textMatch}`)
  }
  const statId = hit.statId ?? hit.key
  const bestTier = Math.min(...hit.mods.map((m) => m.tier))
  const tier = opts.tier ?? bestTier
  return {
    targetId: `${gen}|${hit.key}`,
    statId,
    family: hit.family,
    gen,
    label: opts.label ?? hit.mods[0].textEn,
    tier: { mode: 'minimum', tier },
    source: opts.desecrated ? 'desecrated' : 'any',
    required: true
  }
}

function blankBase(code: string, itemLevel = 82, extra: Partial<CraftItemState> = {}): CraftItemState {
  return {
    baseCode: code,
    itemLevel,
    rarity: 'normal',
    corrupted: false,
    prefix: [],
    suffix: [],
    sockets: [],
    craftedUsed: false,
    desecratedUsed: false,
    ...extra
  }
}

/** 用真实 MDP 转移分布对已求解策略做 N 次独立蒙特卡洛采样，对拍解析期望与分位数。 */
function monteCarloPolicyCost(
  startState: CraftItemState,
  targets: TargetAffixSpec[],
  pools: CraftRoutePools,
  priceTable: ReturnType<typeof buildCraftPriceTable>,
  policy: Map<number, ReturnType<typeof recommendNextAction>>,
  trials = 4000,
  homogenisingOk = true
): { mean: number; p50: number; p90: number; avgRestarts: number } {
  const lowThr = lowThreshold(targets, pools)
  const mdpCtx: MdpContext = {
    targets,
    pools,
    itemLevel: startState.itemLevel,
    homogenisingOk,
    lowThr,
    aggCache: new Map()
  }
  const startAbs = toAbstract(startState, targets, lowThr)
  const transCache = new Map<string, { costEx: number; trans: { prob: number; next: typeof startAbs }[] }>()

  let seed = 0x51a7f319
  const rng = (): number => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 0x100000000
  }

  const samples: number[] = []
  let totalRestarts = 0
  for (let tr = 0; tr < trials; tr++) {
    let cur = startAbs
    let cost = priceTable.baseCostEx
    for (let step = 0; step < 2500; step++) {
      if (isGoal(cur)) break
      const key = packState(cur)
      const act = policy.get(key)
      if (!act) {
        cost += priceTable.baseCostEx
        totalRestarts++
        cur = startAbs
        continue
      }
      const ck = `${key}|${act.kind}|${act.gen ?? ''}|${act.targetId ?? ''}|${act.minFloor ?? 0}|${act.removal ?? ''}|${act.greater ? 1 : 0}|${act.homogenising ? 1 : 0}|${act.lock ? 1 : 0}|${act.echoes ? 1 : 0}|${act.annulCount ?? 1}`
      let cached = transCache.get(ck)
      if (!cached) {
        const copy = { ...act }
        const trans = transition(cur, copy, mdpCtx)
        const items = mdpCostItems(copy, targets, pools, startState.baseCode, startState.itemLevel)
        const costEx = items.reduce((s, it) => s + it.count * (priceTable.prices[it.currency.toLowerCase()] ?? 5), 0)
        cached = { costEx, trans }
        transCache.set(ck, cached)
      }
      cost += cached.costEx
      const u = rng()
      let acc = 0
      let next = startAbs
      let hit = false
      for (const e of cached.trans) {
        acc += e.prob
        if (u <= acc) {
          next = e.next
          hit = true
          break
        }
      }
      if (!hit && cached.trans.length > 0) next = cached.trans[cached.trans.length - 1].next
      cur = next
    }
    samples.push(cost)
  }
  samples.sort((a, b) => a - b)
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length
  return {
    mean,
    p50: samples[Math.floor(samples.length * 0.5)],
    p90: samples[Math.floor(samples.length * 0.9)],
    avgRestarts: totalRestarts / trials
  }
}

beforeAll(async () => {
  await initRenderer()
})

describe('PoE2 最新版本做装攻略全量实测（真实 game.db 1.0.0）', () => {
  const prices = buildCraftPriceTable({ baseCostEx: 15 })

  it('01. +4/+5 法术技能法杖（Wand 5词 T1）且不把火/冰/混沌误判为闪电技能命中', () => {
    const { cls, pools } = buildRealPools('Wand')
    const lightSkill = pickTarget(cls, 'prefix', { family: 'IncreaseSocketedGemLevel', textMatch: /Lightning Spell Skills/ })
    const targets = [
      lightSkill,
      pickTarget(cls, 'prefix', { family: 'WeaponCasterDamagePrefix' }),
      pickTarget(cls, 'prefix', { family: 'LightningDamage' }),
      pickTarget(cls, 'suffix', { family: 'IncreasedCastSpeed' }),
      pickTarget(cls, 'suffix', { family: 'SpellCriticalStrikeChanceIncrease' })
    ]
    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)

    // 关键规则回归锁：同 family 的 Fire Spell Skills 绝不能满足 Lightning Spell Skills！
    const fireMod = cls.prefix.find((m) => m.family === 'IncreaseSocketedGemLevel' && /Fire Spell Skills/.test(m.textEn))!
    const wrongWand = blankBase('Wand', 82, {
      rarity: 'rare',
      prefix: [
        {
          instanceId: 'wrong-fire',
          statId: modKey(fireMod),
          family: fireMod.family,
          gen: 'prefix',
          tier: fireMod.tier,
          ilvl: fireMod.ilvl,
          weight: fireMod.weight,
          source: 'normal',
          fractured: false,
          crafted: false,
          corrupted: false,
          label: fireMod.textEn
        }
      ]
    })
    const absWrong = toAbstract(wrongWand, [lightSkill])
    expect(absWrong.targetHits[0]).toBe('miss')

    const bundle = planCraftingStrategies({ startState: blankBase('Wand', 82), targets, pools, priceTable: prices })
    expect(bundle.strategies[0]?.reachable).toBe(true)
    expect(bundle.strategies[0]?.expectedCostEx).toBeGreaterThan(20)
    expect(bundle.strategies[0]?.stats.solveMs).toBeLessThan(1500)
  })

  it('02. 镜像级物理大伤弓（Bow 满 6 词 T1）', () => {
    const { cls, pools } = buildRealPools('Bow')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'LocalPhysicalDamagePercent' }),
      pickTarget(cls, 'prefix', { family: 'PhysicalDamage' }),
      pickTarget(cls, 'prefix', { family: 'LocalIncreasedPhysicalDamagePercentAndAccuracyRating' }),
      pickTarget(cls, 'suffix', { family: 'AdditionalArrows' }),
      pickTarget(cls, 'suffix', { family: 'IncreaseSocketedGemLevel' }),
      pickTarget(cls, 'suffix', { family: 'CriticalStrikeChanceIncrease' })
    ]
    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)
    const bundle = planCraftingStrategies({ startState: blankBase('Bow', 82), targets, pools, priceTable: buildCraftPriceTable({ baseCostEx: 30 }) })
    expect(bundle.strategies[0]?.reachable).toBe(true)
    expect(bundle.strategies[0]?.p90CostEx).toBeGreaterThanOrEqual(bundle.strategies[0]!.p50CostEx)
    expect(bundle.strategies[0]?.stats.solveMs).toBeLessThan(1500)
  })

  it('03. 攻城/电弧物理战弩（Crossbow 5词 T1）', () => {
    const { cls, pools } = buildRealPools('Crossbow')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'LocalPhysicalDamagePercent' }),
      pickTarget(cls, 'prefix', { family: 'PhysicalDamage' }),
      pickTarget(cls, 'prefix', { family: 'LocalIncreasedPhysicalDamagePercentAndAccuracyRating' }),
      pickTarget(cls, 'suffix', { family: 'AdditionalAmmo' }),
      pickTarget(cls, 'suffix', { family: 'IncreaseSocketedGemLevel' })
    ]
    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)
    const res = solveCraftStrategy({ startState: blankBase('Crossbow', 82), targets, pools, priceTable: prices }, 'optimal')
    expect(res.reachable).toBe(true)
    expect(res.steps.length).toBeGreaterThan(0)
  })

  it('04. 暴击武僧节杖（Warstaff 5词 T1）', () => {
    const { cls, pools } = buildRealPools('Warstaff')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'LocalPhysicalDamagePercent' }),
      pickTarget(cls, 'prefix', { family: 'PhysicalDamage' }),
      pickTarget(cls, 'prefix', { family: 'LocalIncreasedPhysicalDamagePercentAndAccuracyRating' }),
      pickTarget(cls, 'suffix', { family: 'IncreasedAttackSpeed' }),
      pickTarget(cls, 'suffix', { family: 'CriticalStrikeChanceIncrease' })
    ]
    const res = solveCraftStrategy({ startState: blankBase('Warstaff', 82), targets, pools, priceTable: prices }, 'optimal')
    expect(res.reachable).toBe(true)
  })

  it('05. 召唤精魂权杖（Sceptre 4词 T1）', () => {
    const { cls, pools } = buildRealPools('Sceptre')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'LocalIncreasedSpiritPercent' }),
      pickTarget(cls, 'prefix', { family: 'AllDamage' }),
      pickTarget(cls, 'prefix', { family: 'IncreaseSocketedGemLevel' }),
      pickTarget(cls, 'suffix', { family: 'IncreasedAttackSpeed' })
    ]
    const res = solveCraftStrategy({ startState: blankBase('Sceptre', 82), targets, pools, priceTable: prices }, 'optimal')
    expect(res.reachable).toBe(true)
  })

  it('06. 35% 移速高能护鞋（Boots·智 5词 T1）', () => {
    const { cls, pools } = buildRealPools('Boots', 'int')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'MovementVelocity' }),
      pickTarget(cls, 'prefix', { family: 'BaseLocalDefences' }),
      pickTarget(cls, 'prefix', { family: 'DefencesPercent' }),
      pickTarget(cls, 'suffix', { family: 'ChaosResistance' }),
      pickTarget(cls, 'suffix', { family: 'LightningResistance' })
    ]
    const bundle = planCraftingStrategies({ startState: blankBase('Boots', 82), targets, pools, priceTable: prices })
    expect(bundle.strategies[0]?.reachable).toBe(true)
  })

  it('07. 毕业纯能护胸甲（Body Armour·智 满 6 词 T1）', () => {
    const { cls, pools } = buildRealPools('Body Armour', 'int')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'BaseLocalDefences' }),
      pickTarget(cls, 'prefix', { family: 'DefencesPercent' }),
      pickTarget(cls, 'prefix', { family: 'BaseLocalDefencesAndDefencePercent' }),
      pickTarget(cls, 'suffix', { family: 'Intelligence' }),
      pickTarget(cls, 'suffix', { family: 'ChaosResistance' }),
      pickTarget(cls, 'suffix', { family: 'FireResistance' })
    ]
    const bundle = planCraftingStrategies({ startState: blankBase('Body Armour', 82), targets, pools, priceTable: prices })
    expect(bundle.strategies[0]?.reachable).toBe(true)
    expect(bundle.strategies[0]?.stats.solveMs).toBeLessThan(1500)
  })

  it('08. +2 近战技能攻速手套（Gloves·敏 5词 T1）', () => {
    const { cls, pools } = buildRealPools('Gloves', 'dex')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'PhysicalDamage' }),
      pickTarget(cls, 'prefix', { family: 'IncreasedLife' }),
      pickTarget(cls, 'suffix', { family: 'IncreaseSocketedGemLevel' }),
      pickTarget(cls, 'suffix', { family: 'IncreasedAttackSpeed' }),
      pickTarget(cls, 'suffix', { family: 'FireResistance' })
    ]
    const res = solveCraftStrategy({ startState: blankBase('Gloves', 82), targets, pools, priceTable: prices }, 'optimal')
    expect(res.reachable).toBe(true)
  })

  it('09. +3 技能终局项链（Amulet 5词 T1，严禁对无孔饰品推荐瑟雷/阿斯垂德）', () => {
    const { cls, pools } = buildRealPools('Amulet')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'BaseSpirit' }),
      pickTarget(cls, 'prefix', { family: 'IncreasedLife' }),
      pickTarget(cls, 'suffix', { family: 'IncreaseSocketedGemLevel', textMatch: /Spell Skills/ }),
      pickTarget(cls, 'suffix', { family: 'CriticalStrikeChanceIncrease' }),
      pickTarget(cls, 'suffix', { family: 'CriticalStrikeMultiplier' })
    ]
    const res = solveCraftStrategy({ startState: blankBase('Amulet', 82), targets, pools, priceTable: prices }, 'optimal')
    expect(res.reachable).toBe(true)
    const usedCurrencies = res.currencyBreakdown.map((r) => r.currency)
    expect(usedCurrencies.some((c) => /Serle|Astrid/i.test(c))).toBe(false)
  })

  it('10. 终局双点伤混抗戒指（Ring 5词 T1，严禁推荐瑟雷/阿斯垂德）', () => {
    const { cls, pools } = buildRealPools('Ring')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'PhysicalDamage' }),
      pickTarget(cls, 'prefix', { family: 'LightningDamage' }),
      pickTarget(cls, 'prefix', { family: 'IncreasedLife' }),
      pickTarget(cls, 'suffix', { family: 'ChaosResistance' }),
      pickTarget(cls, 'suffix', { family: 'AllResistances' })
    ]
    const res = solveCraftStrategy({ startState: blankBase('Ring', 82), targets, pools, priceTable: prices }, 'optimal')
    expect(res.reachable).toBe(true)
    expect(res.currencyBreakdown.some((r) => /Serle|Astrid/i.test(r.currency))).toBe(false)
  })

  it('11. 经典压物等策略：75 级戒指（目标 T1 均 ≤75 级，屏蔽 79–82 级杂词池）比 82 级更省，且 T3 抗性可触发高阶精华', () => {
    const { cls, pools } = buildRealPools('Ring')
    // T1 点伤物理(lv75) + T1 生命(lv54) + T1 全元素抗性(lv68)：T1 门槛全 ≤75，压物等 75 屏蔽 lv79-82 高阶单抗/回魔杂词
    const blockTargets = [
      pickTarget(cls, 'prefix', { family: 'PhysicalDamage', tier: 1 }),
      pickTarget(cls, 'prefix', { family: 'IncreasedLife', tier: 1 }),
      pickTarget(cls, 'suffix', { family: 'AllResistances', tier: 1 })
    ]
    const cheapBase = buildCraftPriceTable({ baseCostEx: 3 })
    const r75 = solveCraftStrategy({ startState: blankBase('Ring', 75), targets: blockTargets, pools, priceTable: cheapBase }, 'optimal')
    const r82 = solveCraftStrategy({ startState: blankBase('Ring', 82), targets: blockTargets, pools, priceTable: cheapBase }, 'optimal')
    expect(r75.reachable && r82.reachable).toBe(true)
    expect(r75.expectedCostEx).toBeLessThan(r82.expectedCostEx)

    // 高阶精华精确 T 阶覆盖校验：T3 火抗(31-35%) 恰好命中 Greater Essence of Insulation
    const t3Targets = [
      pickTarget(cls, 'prefix', { family: 'IncreasedLife', tier: 3 }),
      pickTarget(cls, 'suffix', { family: 'FireResistance', tier: 3 })
    ]
    const rEss = solveCraftStrategy({ startState: blankBase('Ring', 75), targets: t3Targets, pools, priceTable: cheapBase }, 'optimal')
    expect(rEss.reachable).toBe(true)
    expect(rEss.currencyBreakdown.some((r) => /Greater Essence of (Insulation|the Body)/i.test(r.currency))).toBe(true)
  })

  it('12. 弓手终局箭袋（Quiver 5词 T1，严禁推荐瑟雷/阿斯垂德）', () => {
    const { cls, pools } = buildRealPools('Quiver')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'DamageWithWeaponTypeSkill' }),
      pickTarget(cls, 'prefix', { family: 'PhysicalDamage' }),
      pickTarget(cls, 'suffix', { family: 'IncreasedAttackSpeed' }),
      pickTarget(cls, 'suffix', { family: 'CriticalStrikeChanceIncrease' }),
      pickTarget(cls, 'suffix', { family: 'IncreaseSocketedGemLevel' })
    ]
    const res = solveCraftStrategy({ startState: blankBase('Quiver', 82), targets, pools, priceTable: prices }, 'optimal')
    expect(res.reachable).toBe(true)
    expect(res.currencyBreakdown.some((r) => /Serle|Astrid/i.test(r.currency))).toBe(false)
  })

  it('13. 法系高能护法器（Focus 5词 T1）', () => {
    const { cls, pools } = buildRealPools('Focus')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'WeaponCasterDamagePrefix' }),
      pickTarget(cls, 'prefix', { family: 'BaseLocalDefences' }),
      pickTarget(cls, 'prefix', { family: 'DefencesPercent' }),
      pickTarget(cls, 'suffix', { family: 'IncreasedCastSpeed' }),
      pickTarget(cls, 'suffix', { family: 'SpellCriticalStrikeChanceIncrease' })
    ]
    const res = solveCraftStrategy({ startState: blankBase('Focus', 82), targets, pools, priceTable: prices }, 'optimal')
    expect(res.reachable).toBe(true)
  })

  it('14. 4 词稀有珠宝（Sapphire rare_cap=2）：严禁超过 2 前 2 后、严禁瑟雷/阿斯垂德、亵渎用 Cranium', () => {
    const { cls, pools } = buildRealPools('Sapphire')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'WeaponCasterDamagePrefix' }),
      pickTarget(cls, 'prefix', { family: 'FocusEnergyShield' }),
      pickTarget(cls, 'suffix', { family: 'ShockChanceIncrease' }),
      pickTarget(cls, 'suffix', { family: 'StunThresholdfromEnergyShield' })
    ]
    expect(craftFeasibility(targets, pools, 82, 2).legal).toBe(true)
    const res = solveCraftStrategy({ startState: blankBase('Sapphire', 82), targets, pools, priceTable: buildCraftPriceTable({ baseCostEx: 5 }) }, 'optimal')
    expect(res.reachable).toBe(true)
    expect(res.currencyBreakdown.some((r) => /Serle|Astrid|Jawbone|Rib|Collarbone/i.test(r.currency))).toBe(false)

    // 沙盒强制校验：连续点 6 次崇高，珠宝前后缀绝不超过 2P+2S
    let sess = createSandboxSession(blankBase('Sapphire', 82, { rarity: 'rare' }), targets)
    for (let i = 0; i < 6; i++) {
      sess = applySandboxAction(sess, { kind: 'exalt', label: '崇高石' }, targets, pools, prices, () => 0.37)
    }
    expect(sess.item.prefix.length).toBeLessThanOrEqual(2)
    expect(sess.item.suffix.length).toBeLessThanOrEqual(2)
  })

  it('15. 预分裂底材起手（已分裂 T1 35% 移速鞋）：造价远低于白板起手且绝不丢失分裂词', () => {
    const { cls, pools } = buildRealPools('Boots', 'int')
    const ms = pickTarget(cls, 'prefix', { family: 'MovementVelocity' })
    const targets = [
      ms,
      pickTarget(cls, 'prefix', { family: 'BaseLocalDefences' }),
      pickTarget(cls, 'suffix', { family: 'ChaosResistance' }),
      pickTarget(cls, 'suffix', { family: 'LightningResistance' })
    ]
    const msMod = cls.prefix.find((m) => m.family === 'MovementVelocity' && m.tier === 1)!
    const fracturedAffix: CraftAffixInstance = {
      instanceId: 'fr-ms',
      statId: modKey(msMod),
      family: msMod.family,
      gen: 'prefix',
      tier: 1,
      ilvl: msMod.ilvl,
      weight: msMod.weight,
      source: 'normal',
      fractured: true,
      crafted: false,
      corrupted: false,
      label: msMod.textEn
    }
    const blankRes = solveCraftStrategy({ startState: blankBase('Boots', 82), targets, pools, priceTable: buildCraftPriceTable({ baseCostEx: 10 }) }, 'optimal')
    const fracStart = blankBase('Boots', 82, { rarity: 'rare', prefix: [fracturedAffix] })
    const fracRes = solveCraftStrategy({ startState: fracStart, targets, pools, priceTable: buildCraftPriceTable({ baseCostEx: 100 }) }, 'optimal')
    expect(blankRes.reachable && fracRes.reachable).toBe(true)
    expect(fracRes.expectedCraftOnlyEx).toBeLessThan(blankRes.expectedCraftOnlyEx)
  })

  it('16. 纯魔法生命药剂（LifeFlask magic-only 1P+1S）：严禁推荐富豪/点金/崇高/混沌/精华/亵渎/分裂', () => {
    const { cls, pools } = buildRealPools('LifeFlask')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'FlaskRecoveryAmount' }),
      pickTarget(cls, 'suffix', { family: 'FlaskChargesUsed' })
    ]
    expect(craftFeasibility(targets, pools, 83, 1).legal).toBe(true)
    const res = solveCraftStrategy({ startState: blankBase('LifeFlask', 83), targets, pools, priceTable: buildCraftPriceTable({ baseCostEx: 2 }) }, 'optimal')
    expect(res.reachable).toBe(true)
    const illegal = res.currencyBreakdown.filter((r) => /Regal|Alchemy|Exalted|Chaos|Essence|Bone|Fracturing|Serle|Astrid/i.test(r.currency))
    expect(illegal).toEqual([])
  })

  it('17. 深渊后缀巫妖专属词（Bow of Ulaman）：正确识别并计价 Omen of the Sovereign', () => {
    const { cls, pools } = buildRealPools('Bow')
    const ulamanSuf = pickTarget(cls, 'suffix', { family: 'AdditionalProjectiles', desecrated: true })
    const items = mdpCostItems(
      { kind: 'desecrate', label: '遗骨亵渎', gen: 'suffix', targetId: ulamanSuf.targetId },
      [ulamanSuf],
      pools,
      'Bow',
      82
    )
    expect(items.some((i) => i.currency === 'Omen of the Sovereign')).toBe(true)
    expect(items[0].count).toBe(1) // 领主预兆保底 1 轮揭示
  })

  it('18. 解析期望 vs 4000 次蒙特卡洛对拍 + 沙盒同化/瑟雷/分裂硬规则校验', () => {
    const { cls, pools } = buildRealPools('Ring')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'IncreasedLife', tier: 2 }),
      pickTarget(cls, 'suffix', { family: 'FireResistance', tier: 2 })
    ]
    const pt = buildCraftPriceTable({ baseCostEx: 4 })
    const strat = solveCraftStrategy({ startState: blankBase('Ring', 82), targets, pools, priceTable: pt, homogenisingOk: true }, 'optimal')
    expect(strat.reachable).toBe(true)

    const mc = monteCarloPolicyCost(blankBase('Ring', 82), targets, pools, pt, strat.policy, 4000, true)
    const relErr = Math.abs(strat.expectedCostEx - mc.mean) / Math.max(1, mc.mean)
    expect(relErr).toBeLessThan(0.12) // 解析期望与 4000 次随机模拟高度吻合

    // 沙盒校验 1：Serle / Astrid 镶嵌后 toAbstract 必须翻转，防止死循环推荐
    const { cls: bowCls, pools: bowPools } = buildRealPools('Bow')
    const bowTargets = [pickTarget(bowCls, 'suffix', { family: 'AdditionalArrows' })]
    let sb = createSandboxSession(blankBase('Bow', 82, { rarity: 'rare' }), bowTargets)
    sb = applySandboxAction(sb, { kind: 'serle', label: '瑟雷的凯旋(+1后缀)' }, bowTargets, bowPools, pt)
    expect(toAbstract(sb.item, bowTargets).serleUsed).toBe(true)
    sb = applySandboxAction(sb, { kind: 'astrid', label: '阿斯垂德的创造(工艺+1)' }, bowTargets, bowPools, pt)
    expect(toAbstract(sb.item, bowTargets).astridUsed).toBe(true)

    // 沙盒校验 2：Fracturing Orb 不足 4 词时拒绝分裂
    const beforeFrac = sb.item
    const afterFrac = applySandboxAction(sb, { kind: 'fracture', label: '分裂石' }, bowTargets, bowPools, pt)
    expect([...afterFrac.item.prefix, ...afterFrac.item.suffix].some((a) => a.fractured)).toBe(false)
    expect(beforeFrac.prefix.length + beforeFrac.suffix.length).toBeLessThan(4)
  })

  it('19. 1.0.0 赛季插件插拔矩阵（Core / +精华 / +预兆 / +深渊 / 全开）与探险合金隔离校验', () => {
    const { cls, pools } = buildRealPools('Wand')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'WeaponCasterDamagePrefix' }),
      pickTarget(cls, 'prefix', { family: 'IncreaseSocketedGemLevel', textMatch: /Lightning Spell Skills/ }),
      pickTarget(cls, 'suffix', { family: 'IncreasedCastSpeed' }),
      pickTarget(cls, 'suffix', { family: 'SpellCriticalStrikeChanceIncrease' })
    ]
    const pt = buildCraftPriceTable({ baseCostEx: 15 })
    const coreOnly = solveCraftStrategy({ startState: blankBase('Wand', 82), targets, pools, priceTable: pt, enabledPacks: ['core'] }, 'optimal')
    const withOmens = solveCraftStrategy({ startState: blankBase('Wand', 82), targets, pools, priceTable: pt, enabledPacks: ['core', 'omens'] }, 'optimal')
    const full10 = solveCraftStrategy({ startState: blankBase('Wand', 82), targets, pools, priceTable: pt }, 'optimal')

    expect(coreOnly.reachable && withOmens.reachable && full10.reachable).toBe(true)
    // Core-only 严格不含任何预兆/精华/遗骨/分裂/合金
    expect(coreOnly.currencyBreakdown.some((r) => /Omen|Essence|Jawbone|Fracturing|Alloy|Serle|Astrid/i.test(r.currency))).toBe(false)
    // 禁用深渊后不含任何遗骨
    expect(withOmens.currencyBreakdown.some((r) => /Jawbone/i.test(r.currency))).toBe(false)
    // 工具更丰富时最优期望成本不应高于纯 Core 模式
    expect(full10.expectedCostEx).toBeLessThanOrEqual(coreOnly.expectedCostEx * 1.05)
  })

  it('20. 预算守恒恒等式 + 三策略排序 + 沙盒同化标签严格过滤与完美精华防重复校验', () => {
    const { cls, pools } = buildRealPools('Boots', 'int')
    const targets = [
      pickTarget(cls, 'prefix', { family: 'MovementVelocity' }),
      pickTarget(cls, 'prefix', { family: 'BaseLocalDefences' }),
      pickTarget(cls, 'suffix', { family: 'ChaosResistance' })
    ]
    const pt = buildCraftPriceTable({ baseCostEx: 8 })
    const bundle = planCraftingStrategies({ startState: blankBase('Boots', 82), targets, pools, priceTable: pt, homogenisingOk: true })
    const opt = bundle.strategies.find((s) => s.mode === 'optimal')!
    expect(opt.reachable).toBe(true)

    // 守恒恒等式：通货明细总花费 + 期望重开次数 × 底材价 === expectedCraftOnlyEx（误差 < 1%）
    const currencySum = opt.currencyBreakdown.reduce((a, r) => a + r.expectedCostEx, 0)
    const reconstructed = currencySum + opt.expectedRestarts * pt.baseCostEx
    expect(Math.abs(reconstructed - opt.expectedCraftOnlyEx) / Math.max(1, opt.expectedCraftOnlyEx)).toBeLessThan(0.01)

    // 若同时存在稳健/经济策略，期望最低成本应不高于其它策略
    for (const s of bundle.strategies) {
      if (s.mode !== 'optimal' && s.reachable) {
        expect(opt.expectedCostEx).toBeLessThanOrEqual(s.expectedCostEx * 1.01)
      }
    }

    // 沙盒同化预兆（Omen of Homogenising）：起始带 1 条闪电抗性(tags含 elemental/resistance/lightning)，
    // 同化崇高滚出的新词必须与已有词共享至少 1 个 tag！
    const { cls: ringCls, pools: ringPools } = buildRealPools('Ring')
    const fireMod = ringCls.suffix.find((m) => m.family === 'FireResistance' && m.tier === 1)!
    const fireTags = new Set(tagFor(fireMod.statId, fireMod.family) ?? [])
    expect(fireTags.size).toBeGreaterThan(0)
    const ringTargets = [pickTarget(ringCls, 'suffix', { family: 'ColdResistance' })]
    const startWithFire = blankBase('Ring', 82, {
      rarity: 'rare',
      suffix: [
        {
          instanceId: 'init-fire',
          statId: modKey(fireMod),
          family: fireMod.family,
          gen: 'suffix',
          tier: 1,
          ilvl: fireMod.ilvl,
          weight: fireMod.weight,
          source: 'normal',
          fractured: false,
          crafted: false,
          corrupted: false,
          label: fireMod.textEn
        }
      ]
    })
    let sess = createSandboxSession(startWithFire, ringTargets)
    sess = applySandboxAction(
      sess,
      { kind: 'exalt', label: '崇高石·同化', gen: 'suffix', homogenising: true },
      ringTargets,
      ringPools,
      pt,
      () => 0.42
    )
    expect(sess.item.suffix.length).toBe(2)
    const added = sess.item.suffix[1]
    const addedPoolMod = ringPools.normal.find((m) => m.gen === 'suffix' && m.statId === added.statId)
    expect(addedPoolMod?.tags?.some((tg) => fireTags.has(tg))).toBe(true)
  })
})
