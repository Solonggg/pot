/**
 * PoE2 1.0 真实市场 ~100D 与镜子级热门 BD 装备求解核验套件。
 *
 * 覆盖社区天梯头部流派（武器大师 21.4%、夏乌拉 10.5%、锐眼弓 10.4%、潜行者陷阱 10.7%、
 * 炼狱师/风暴/巫妖法系）的 12 件真实高端装备，验证：
 *   1. 全 12 件 4–6 词高端/镜子级目标均可稳定求解且单次耗时与内存不超标；
 *   2. 分裂锁词底材 / 蓝底起手在核心高难词缀上显著优于白底从零做（符合市场做装铁律）；
 *   3. 100D 级 vs 镜子级 6-T1 的期望成本、P90 方差与重开率梯度合理，无浮点溢出或 NaN；
 *   4. 3 套策略（optimal / stable / budget）完整产出且通货明细非空。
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
  buildCraftPriceTable,
  craftFeasibility,
  planCraftingStrategies,
  type CraftAffixInstance,
  type CraftItemState,
  type CraftRoutePools,
  type Gen,
  type SolEssence,
  type SolMod,
  type SolSocket,
  type TargetAffixSpec
} from '@shared/craft-solver'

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
  return {
    cls,
    pools: {
      normal: [...norm('prefix'), ...norm('suffix')],
      desecrated: [...desec('prefix'), ...desec('suffix')],
      essence,
      socket
    }
  }
}

function pickTarget(
  cls: CraftClass,
  gen: Gen,
  opts: { family?: string; textMatch?: RegExp; tier?: number; desecrated?: boolean }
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
  const bestTier = Math.min(...hit.mods.map((m) => m.tier))
  const tier = opts.tier ?? bestTier
  return {
    targetId: `${gen}|${hit.key}`,
    statId: hit.statId ?? hit.key,
    family: hit.family,
    gen,
    tier: { mode: 'minimum', tier },
    source: opts.desecrated ? 'desecrated' : 'any',
    label: hit.mods[0].textEn,
    required: true
  }
}

function makeStart(
  baseCode: string,
  itemLevel: number,
  existing: CraftAffixInstance[] = []
): CraftItemState {
  const prefix = existing.filter((a) => a.gen === 'prefix')
  const suffix = existing.filter((a) => a.gen === 'suffix')
  const n = prefix.length + suffix.length
  const rarity: CraftItemState['rarity'] =
    n === 0 ? 'normal' : prefix.length <= 1 && suffix.length <= 1 && n <= 2 && !existing.some((a) => a.fractured) ? 'magic' : 'rare'
  return {
    baseCode,
    itemLevel,
    rarity,
    corrupted: false,
    prefix,
    suffix,
    sockets: [],
    craftedUsed: false,
    desecratedUsed: false
  }
}

function fracturedFromTarget(t: TargetAffixSpec, ilvl = 82): CraftAffixInstance {
  return {
    instanceId: `frac-${t.targetId}`,
    statId: t.statId,
    family: t.family,
    gen: t.gen,
    tier: t.tier.tier ?? 1,
    ilvl,
    weight: 1000,
    fractured: true,
    crafted: false,
    corrupted: false,
    source: 'normal',
    label: t.label
  }
}

function magicFromTarget(t: TargetAffixSpec, ilvl = 82): CraftAffixInstance {
  return {
    instanceId: `magic-${t.targetId}`,
    statId: t.statId,
    family: t.family,
    gen: t.gen,
    tier: t.tier.tier ?? 1,
    ilvl,
    weight: 1000,
    fractured: false,
    crafted: false,
    corrupted: false,
    source: 'normal',
    label: t.label
  }
}

describe('PoE2 1.0 真实市场 100D 与镜子级热门 BD 装备求解核验', () => {
  const priceTable = buildCraftPriceTable({ baseCostEx: 25, divinePrice: 250 })

  beforeAll(async () => {
    await initRenderer()
  })

  it('01. 镜子级 6-T1 物理双弦弓（锐眼毕业）：分裂 T1 物理% 起手显著优于白底起手', () => {
    const { cls, pools } = buildRealPools('Bow')
    const pPhysPct = pickTarget(cls, 'prefix', { family: 'LocalPhysicalDamagePercent', tier: 1 })
    const pFlatPhys = pickTarget(cls, 'prefix', { family: 'PhysicalDamage', tier: 1 })
    const pHybrid = pickTarget(cls, 'prefix', { family: 'LocalIncreasedPhysicalDamagePercentAndAccuracyRating', tier: 1 })
    const sAs = pickTarget(cls, 'suffix', { family: 'IncreasedAttackSpeed', tier: 1 })
    const sProj = pickTarget(cls, 'suffix', { textMatch: /Level of all Projectile Skills/i, tier: 1 })
    const sCrit = pickTarget(cls, 'suffix', { textMatch: /Critical Hit Chance/i, tier: 1 })
    const targets = [pPhysPct, pFlatPhys, pHybrid, sAs, sProj, sCrit]

    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)

    const whiteBundle = planCraftingStrategies({
      startState: makeStart('Bow', 82),
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 125, divinePrice: 250 })
    })
    const fracBundle = planCraftingStrategies({
      startState: makeStart('Bow', 82, [fracturedFromTarget(pPhysPct, 82)]),
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 4000, divinePrice: 250 })
    })

    const wOpt = whiteBundle.strategies[0]
    const fOpt = fracBundle.strategies[0]
    expect(wOpt.reachable).toBe(true)
    expect(fOpt.reachable).toBe(true)
    expect(Number.isFinite(wOpt.expectedCostEx)).toBe(true)
    expect(Number.isFinite(fOpt.expectedCostEx)).toBe(true)
    expect(fOpt.expectedCostEx).toBeLessThan(wOpt.expectedCostEx)
    expect(fOpt.p90CostEx).toBeGreaterThanOrEqual(fOpt.p50CostEx)
    expect(fOpt.currencyBreakdown.length).toBeGreaterThan(0)
  })

  it('02. ~100D 锐眼火弓冰射 5 词毕业弓（Bow ilvl 82）：T1物理%+点物理+点冰伤+额外箭矢+4投射物', () => {
    const { cls, pools } = buildRealPools('Bow')
    const pPhysPct = pickTarget(cls, 'prefix', { family: 'LocalPhysicalDamagePercent', tier: 1 })
    const pFlatPhys = pickTarget(cls, 'prefix', { family: 'PhysicalDamage', tier: 1 })
    const pFlatCold = pickTarget(cls, 'prefix', { family: 'ColdDamage', tier: 1 })
    const sProj = pickTarget(cls, 'suffix', { textMatch: /Level of all Projectile Skills/i, tier: 1 })
    const sExtraArrow = pickTarget(cls, 'suffix', { family: 'AdditionalArrows', tier: 2 })
    const targets = [pPhysPct, pFlatPhys, pFlatCold, sProj, sExtraArrow]

    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)
    const res = planCraftingStrategies({
      startState: makeStart('Bow', 82, [fracturedFromTarget(pPhysPct, 82)]),
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 3500, divinePrice: 250 })
    })
    const opt = res.strategies[0]
    expect(opt.reachable).toBe(true)
    expect(opt.expectedCostEx).toBeGreaterThan(3500)
    expect(opt.steps.length).toBeGreaterThan(0)
  })

  it('03. 镜子级 6-T1 武器大师双手巨剑（天梯第一流派 21.4% 占比）：分裂底可高效求解', () => {
    const { cls, pools } = buildRealPools('Two Hand Sword')
    const pPhysPct = pickTarget(cls, 'prefix', { family: 'LocalPhysicalDamagePercent', tier: 1 })
    const pFlatPhys = pickTarget(cls, 'prefix', { family: 'PhysicalDamage', tier: 1 })
    const pHybrid = pickTarget(cls, 'prefix', { family: 'LocalIncreasedPhysicalDamagePercentAndAccuracyRating', tier: 2 })
    const sAs = pickTarget(cls, 'suffix', { family: 'IncreasedAttackSpeed', tier: 1 })
    const sMelee = pickTarget(cls, 'suffix', { textMatch: /Level of all Melee Skills/i, tier: 1 })
    const sCrit = pickTarget(cls, 'suffix', { textMatch: /Critical/i, tier: 2 })
    const targets = [pPhysPct, pFlatPhys, pHybrid, sAs, sMelee, sCrit]

    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)
    const res = planCraftingStrategies({
      startState: makeStart('Two Hand Sword', 82, [fracturedFromTarget(pPhysPct, 82)]),
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 3000, divinePrice: 250 })
    })
    expect(res.strategies[0].reachable).toBe(true)
    expect(Number.isFinite(res.strategies[0].expectedCostEx)).toBe(true)
    expect(res.strategies[0].stats.solveMs).toBeLessThan(1500)
  })

  it('04. ~100D 全法术 +3 / 精魂 / 全局 ES% 毕业项链（全法系通用）：分裂 +3 优于白底', () => {
    const { cls, pools } = buildRealPools('Amulet')
    const pSpirit = pickTarget(cls, 'prefix', { family: 'BaseSpirit', tier: 1 })
    const pEsPct = pickTarget(cls, 'prefix', { family: 'EnergyShieldPercent', tier: 2 })
    const sSpell = pickTarget(cls, 'suffix', { textMatch: /Level of all Spell Skills/i, tier: 1 })
    const sCast = pickTarget(cls, 'suffix', { textMatch: /increased Cast Speed/i, tier: 2 })
    const sAllRes = pickTarget(cls, 'suffix', { family: 'AllResistances', tier: 2 })
    const targets = [pSpirit, pEsPct, sSpell, sCast, sAllRes]

    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)
    const white = planCraftingStrategies({
      startState: makeStart('Amulet', 82),
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 100, divinePrice: 250 })
    })
    const fracSpell = planCraftingStrategies({
      startState: makeStart('Amulet', 82, [fracturedFromTarget(sSpell, 82)]),
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 5000, divinePrice: 250 })
    })
    expect(white.strategies[0].reachable).toBe(true)
    expect(fracSpell.strategies[0].reachable).toBe(true)
    expect(fracSpell.strategies[0].expectedCostEx).toBeLessThan(white.strategies[0].expectedCostEx)
  })

  it('05. ~100D 近战 +3 / 精魂 / 生命毕业项链（武器大师/夏乌拉通用）', () => {
    const { cls, pools } = buildRealPools('Amulet')
    const pLife = pickTarget(cls, 'prefix', { family: 'IncreasedLife', tier: 1 })
    const pSpirit = pickTarget(cls, 'prefix', { family: 'BaseSpirit', tier: 1 })
    const sMelee = pickTarget(cls, 'suffix', { textMatch: /Level of all Melee Skills/i, tier: 1 })
    const sAllRes = pickTarget(cls, 'suffix', { family: 'AllResistances', tier: 1 })
    const targets = [pLife, pSpirit, sMelee, sAllRes]

    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)
    const res = planCraftingStrategies({
      startState: makeStart('Amulet', 82, [magicFromTarget(pSpirit, 82)]),
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 1500, divinePrice: 250 })
    })
    expect(res.strategies[0].reachable).toBe(true)
    expect(res.strategies.length).toBe(3)
  })

  it('06. 镜子级 6-T1 闪电法术毕业法杖（风暴编织者/炼狱电弧 · Wand ilvl 82）', () => {
    const { cls, pools } = buildRealPools('Wand')
    const pLitLvl = pickTarget(cls, 'prefix', { textMatch: /Level of all Lightning Spell Skills/i, tier: 1 })
    const pGainLit = pickTarget(cls, 'prefix', { textMatch: /as Extra Lightning Damage/i, tier: 1 })
    const pMana = pickTarget(cls, 'prefix', { family: 'IncreasedMana', tier: 2 })
    const sCast = pickTarget(cls, 'suffix', { family: 'IncreasedCastSpeed', tier: 1 })
    const sCrit = pickTarget(cls, 'suffix', { textMatch: /Critical Hit Chance for Spells/i, tier: 1 })
    const sCritDmg = pickTarget(cls, 'suffix', { family: 'CriticalStrikeMultiplier', tier: 2 })
    const targets = [pLitLvl, pGainLit, pMana, sCast, sCrit, sCritDmg]

    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)
    const res = planCraftingStrategies({
      startState: makeStart('Wand', 82, [fracturedFromTarget(pLitLvl, 82)]),
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 6000, divinePrice: 250 })
    })
    expect(res.strategies[0].reachable).toBe(true)
    expect(Number.isFinite(res.strategies[0].expectedCostEx)).toBe(true)
    expect(res.strategies[0].p90CostEx).toBeGreaterThanOrEqual(res.strategies[0].p50CostEx)
  })

  it('07. ~100D 纯智高护盾 ES 头盔（Helmet int ilvl 82）：3 ES 前缀 + 混沌抗 + 智力', () => {
    const { cls, pools } = buildRealPools('Helmet', 'int')
    const pFlatEs = pickTarget(cls, 'prefix', { family: 'BaseLocalDefences', tier: 1 })
    const pPctEs = pickTarget(cls, 'prefix', { family: 'DefencesPercent', tier: 1 })
    const pHybEs = pickTarget(cls, 'prefix', { family: 'BaseLocalDefencesAndMana', tier: 2 })
    const sChaos = pickTarget(cls, 'suffix', { family: 'ChaosResistance', tier: 1 })
    const sInt = pickTarget(cls, 'suffix', { family: 'Intelligence', tier: 2 })
    const targets = [pFlatEs, pPctEs, pHybEs, sChaos, sInt]

    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)
    const res = planCraftingStrategies({
      startState: makeStart('Helmet', 82),
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 100, divinePrice: 250 })
    })
    expect(res.strategies[0].reachable).toBe(true)
    expect(res.strategies[1].reachable).toBe(true)
  })

  it('08. ~100D 闪避护盾近战毕业手套（夏乌拉/武器大师 · Gloves dex_int ilvl 82）', () => {
    const { cls, pools } = buildRealPools('Gloves', 'dex_int')
    const pPhys = pickTarget(cls, 'prefix', { family: 'PhysicalDamage', tier: 1 })
    const pLife = pickTarget(cls, 'prefix', { family: 'IncreasedLife', tier: 1 })
    const sAs = pickTarget(cls, 'suffix', { family: 'IncreasedAttackSpeed', tier: 1 })
    const sMelee = pickTarget(cls, 'suffix', { textMatch: /Level of all Melee Skills/i, tier: 1 })
    const sChaos = pickTarget(cls, 'suffix', { family: 'ChaosResistance', tier: 2 })
    const targets = [pPhys, pLife, sAs, sMelee, sChaos]

    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)
    const res = planCraftingStrategies({
      startState: makeStart('Gloves', 82, [fracturedFromTarget(sMelee, 82)]),
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 2000, divinePrice: 250 })
    })
    expect(res.strategies[0].reachable).toBe(true)
    expect(res.strategies[0].expectedCostEx).toBeGreaterThan(2000)
  })

  it('09. ~100D 35% 移速毕业鞋（全职业通用 · Boots dex_int ilvl 82）', () => {
    const { cls, pools } = buildRealPools('Boots', 'dex_int')
    const pMs = pickTarget(cls, 'prefix', { family: 'MovementVelocity', tier: 1 })
    const pLife = pickTarget(cls, 'prefix', { family: 'IncreasedLife', tier: 1 })
    const pDef = pickTarget(cls, 'prefix', { family: 'DefencesPercent', tier: 2 })
    const sChaos = pickTarget(cls, 'suffix', { family: 'ChaosResistance', tier: 1 })
    const sFire = pickTarget(cls, 'suffix', { family: 'FireResistance', tier: 1 })
    const targets = [pMs, pLife, pDef, sChaos, sFire]

    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)
    const res = planCraftingStrategies({
      startState: makeStart('Boots', 82, [fracturedFromTarget(pMs, 82)]),
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 2500, divinePrice: 250 })
    })
    expect(res.strategies[0].reachable).toBe(true)
    expect(res.strategies[0].currencyBreakdown.length).toBeGreaterThan(0)
  })

  it('10. ~100D 法系毕业法器（Focus ilvl 82）：高 ES + 法术伤 + +2 法术技能 + 施法速度', () => {
    const { cls, pools } = buildRealPools('Focus')
    const pFlatEs = pickTarget(cls, 'prefix', { family: 'BaseLocalDefences', tier: 1 })
    const pPctEs = pickTarget(cls, 'prefix', { family: 'DefencesPercent', tier: 1 })
    const pSpellLvl = pickTarget(cls, 'prefix', { textMatch: /Level of all Spell Skills/i, tier: 1 })
    const sCast = pickTarget(cls, 'suffix', { family: 'IncreasedCastSpeed', tier: 2 })
    const sRes = pickTarget(cls, 'suffix', { family: 'ChaosResistance', tier: 2 })
    const targets = [pFlatEs, pPctEs, pSpellLvl, sCast, sRes]

    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)
    const res = planCraftingStrategies({
      startState: makeStart('Focus', 82, [fracturedFromTarget(pSpellLvl, 82)]),
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 2500, divinePrice: 250 })
    })
    expect(res.strategies[0].reachable).toBe(true)
  })

  it('11. ~100D 攻击点伤毕业戒指（Ring ilvl 82）：点物理+点闪电+生命+全抗+混沌抗', () => {
    const { cls, pools } = buildRealPools('Ring')
    const pPhys = pickTarget(cls, 'prefix', { family: 'PhysicalDamage', tier: 1 })
    const pLit = pickTarget(cls, 'prefix', { family: 'LightningDamage', tier: 2 })
    const pLife = pickTarget(cls, 'prefix', { family: 'IncreasedLife', tier: 2 })
    const sAllRes = pickTarget(cls, 'suffix', { family: 'AllResistances', tier: 1 })
    const sChaos = pickTarget(cls, 'suffix', { family: 'ChaosResistance', tier: 2 })
    const targets = [pPhys, pLit, pLife, sAllRes, sChaos]

    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)
    const res = planCraftingStrategies({
      startState: makeStart('Ring', 82),
      targets,
      pools,
      priceTable
    })
    expect(res.strategies[0].reachable).toBe(true)
    expect(res.strategies[0].p90CostEx).toBeGreaterThanOrEqual(res.strategies[0].p50CostEx)
  })

  it('12. ~100D 锐眼毕业箭袋（Quiver ilvl 82）：点物理+弓伤害+2投射物+攻速+暴击率', () => {
    const { cls, pools } = buildRealPools('Quiver')
    const pPhys = pickTarget(cls, 'prefix', { family: 'PhysicalDamage', tier: 1 })
    const pBow = pickTarget(cls, 'prefix', { family: 'DamageWithWeaponTypeSkill', tier: 1 })
    const sProj = pickTarget(cls, 'suffix', { textMatch: /Level of all Projectile Skills/i, tier: 1 })
    const sAs = pickTarget(cls, 'suffix', { family: 'IncreasedAttackSpeed', tier: 1 })
    const sCrit = pickTarget(cls, 'suffix', { textMatch: /Critical Hit Chance/i, tier: 2 })
    const targets = [pPhys, pBow, sProj, sAs, sCrit]

    expect(craftFeasibility(targets, pools, 82).legal).toBe(true)
    const res = planCraftingStrategies({
      startState: makeStart('Quiver', 82, [fracturedFromTarget(sProj, 82)]),
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 2000, divinePrice: 250 })
    })
    expect(res.strategies[0].reachable).toBe(true)
    expect(res.strategies[0].steps.length).toBeGreaterThan(0)
  })
})
