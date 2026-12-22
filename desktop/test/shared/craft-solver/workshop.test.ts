/**
 * 做装工坊纯领域层全量测试：
 *   1. 止损残值（salvageValueEx）降低净重开成本并准确体现在期望花费；
 *   2. 42 套 1.0 热门 BD 聚合需求占比 + 三起点底材对比（白底/蓝底/分裂底）与收购红线；
 *   3. 成本降维防爆建议；
 *   4. EN / TW PoE2 剪贴板装备文本解析（含分裂/亵渎/精确 T 阶区间反推）；
 *   5. 歪货副产物变现雷达（跨 42 套 BD 扫描）；
 *   6. 批量洗底仓库高亮正则（≤ 250 字符）与官方 trade2 双向查询构造 & 去钓鱼中位价。
 *
 * author: wangjie
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { initRenderer } from '../../helpers/game-data'
import { buildsCatalog, initBuilds } from '@/modifier/builds'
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
  WORKSHOP_RECIPE_TEMPLATES,
  buildCraftPriceTable,
  buildTrade2SearchPayload,
  buildTrade2WebUrl,
  buildTrade2WebUrlFromId,
  buildWorkshopRecipesWithDemand,
  computeTradeMedianEx,
  detectCollateralWins,
  evaluateThreeStarts,
  generateBatchStashRegex,
  inferTradeStatMin,
  parsePoE2ClipboardItem,
  planCraftingStrategies,
  suggestCostDowngrades,
  type CraftRoutePools,
  type Gen,
  type ParserModEntry,
  type SolEssence,
  type SolMod,
  type SolSocket,
  type TargetAffixSpec
} from '@shared/craft-solver'
import { gzipSync, gunzipSync } from 'node:zlib'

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

function realPools(code: string, category: string | null = null): { cls: CraftClass; pools: CraftRoutePools; parserPool: ParserModEntry[] } {
  const raw = craftClassByCode.get(code)!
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
  const toParser = (gen: Gen, list: CraftMod[], desecrated: boolean): ParserModEntry[] =>
    list.map((m) => ({
      statId: modKey(m),
      family: m.family,
      gen,
      tier: m.tier,
      ilvl: m.ilvl,
      textEn: m.textEn,
      textCn: m.textCn,
      textTw: m.textTw,
      desecrated
    }))
  const parserPool = [
    ...toParser('prefix', cls.prefix, false),
    ...toParser('suffix', cls.suffix, false),
    ...toParser('prefix', cls.desecrated.prefix, true),
    ...toParser('suffix', cls.desecrated.suffix, true)
  ]
  return {
    cls,
    pools: { normal: [...norm('prefix'), ...norm('suffix')], desecrated: [...desec('prefix'), ...desec('suffix')], essence, socket },
    parserPool
  }
}

function pickMod(cls: CraftClass, gen: Gen, family: string, tier: number, textRe?: RegExp): TargetAffixSpec {
  const groups = groupByMod(gen === 'prefix' ? cls.prefix : cls.suffix)
  const hit = groups.find((g) => g.family === family && (!textRe || g.mods.some((m) => textRe.test(m.textEn))))
  if (!hit) throw new Error(`missing mod ${cls.code}.${gen}.${family}`)
  return {
    targetId: `${gen}|${hit.key}`,
    statId: hit.statId ?? hit.key,
    family: hit.family,
    gen,
    label: hit.mods[0].textEn,
    tier: { mode: 'minimum', tier },
    source: 'any',
    required: true
  }
}

describe('做装工坊（Workshop）纯领域层验证', () => {
  beforeAll(async () => {
    const data = await initRenderer()
    initBuilds(data.builds)
  })

  it('1. 42 套当季热门 BD 聚合需求热度覆盖初期/后期/镜子三档', () => {
    const recipes = buildWorkshopRecipesWithDemand(buildsCatalog, 'cn')
    expect(recipes.length).toBeGreaterThanOrEqual(12)
    expect(recipes.some((r) => r.stage === 'early')).toBe(true)
    expect(recipes.some((r) => r.stage === 'late')).toBe(true)
    expect(recipes.some((r) => r.stage === 'mirror')).toBe(true)
    for (const r of recipes) {
      expect(r.demandPct).toBeGreaterThan(0)
      expect(r.mods.length).toBeGreaterThanOrEqual(3)
    }
  })

  it('2. 止损残值（salvageValueEx）有效降低高底材价下的重开净成本', () => {
    const { cls, pools } = realPools('Bow')
    const targets = [
      pickMod(cls, 'prefix', 'LocalPhysicalDamagePercent', 1),
      pickMod(cls, 'prefix', 'PhysicalDamage', 1),
      pickMod(cls, 'suffix', 'IncreasedAttackSpeed', 1),
      pickMod(cls, 'suffix', 'IncreaseSocketedGemLevel', 1, /Projectile Skills/i)
    ]
    const startState = {
      baseCode: 'Bow',
      itemLevel: 82,
      rarity: 'normal' as const,
      corrupted: false,
      prefix: [],
      suffix: [],
      sockets: [],
      craftedUsed: false,
      desecratedUsed: false
    }
    const noSalvage = planCraftingStrategies({
      startState,
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 500, salvageValueEx: 0 })
    }).strategies[0]
    const withSalvage = planCraftingStrategies({
      startState,
      targets,
      pools,
      priceTable: buildCraftPriceTable({ baseCostEx: 500, salvageValueEx: 350 })
    }).strategies[0]

    expect(noSalvage.reachable).toBe(true)
    expect(withSalvage.reachable).toBe(true)
    expect(withSalvage.expectedCostEx).toBeLessThanOrEqual(noSalvage.expectedCostEx)
  })

  it('3. 三起点底材对比（白底/蓝底/分裂底）准确输出最优起手与收购红线价', () => {
    const { cls, pools } = realPools('Bow')
    const pPhys = pickMod(cls, 'prefix', 'LocalPhysicalDamagePercent', 1)
    const targets = [
      pPhys,
      pickMod(cls, 'prefix', 'PhysicalDamage', 1),
      pickMod(cls, 'prefix', 'ColdDamage', 1),
      pickMod(cls, 'suffix', 'IncreaseSocketedGemLevel', 1, /Projectile Skills/i)
    ]
    const res = evaluateThreeStarts({
      baseCode: 'Bow',
      itemLevel: 82,
      targets,
      pools,
      basePriceTable: buildCraftPriceTable({ divinePrice: 250 }),
      baseCostsEx: { white: 100, blue: 1500, fracture: 3500 },
      sellPriceEx: 28000,
      salvageValueEx: 2500,
      anchorTarget: pPhys,
      maxStates: 650
    })

    expect(res.starts.white.reachable).toBe(true)
    expect(res.starts.blue.reachable).toBe(true)
    expect(res.starts.fracture.reachable).toBe(true)
    expect(res.starts.fracture.expectedCostEx).toBeLessThan(res.starts.white.expectedCostEx)
    expect(res.starts.fracture.maxBuyBaseEx).toBeGreaterThan(3500)
    expect(res.bestStart).toBe('fracture')
  })

  it('4. 降本防爆建议能识别高方差 T1 词缀并给出显著降幅', () => {
    const { cls, pools } = realPools('Bow')
    const targets = [
      pickMod(cls, 'prefix', 'LocalPhysicalDamagePercent', 1),
      pickMod(cls, 'prefix', 'PhysicalDamage', 1),
      pickMod(cls, 'suffix', 'IncreasedAttackSpeed', 1),
      pickMod(cls, 'suffix', 'IncreaseSocketedGemLevel', 1, /Projectile Skills/i)
    ]
    const startState = {
      baseCode: 'Bow',
      itemLevel: 82,
      rarity: 'normal' as const,
      corrupted: false,
      prefix: [],
      suffix: [],
      sockets: [],
      craftedUsed: false,
      desecratedUsed: false
    }
    const priceTable = buildCraftPriceTable({ baseCostEx: 50, divinePrice: 250 })
    const cur = planCraftingStrategies({ startState, targets, pools, priceTable, maxStates: 650 }).strategies[0]
    const suggestions = suggestCostDowngrades({ startState, targets, pools, priceTable, current: cur })
    expect(suggestions.length).toBeGreaterThan(0)
    expect(suggestions[0].costDropPct).toBeGreaterThanOrEqual(15)
    expect(suggestions[0].newExpectedEx).toBeLessThan(cur.expectedCostEx)
  })

  it('5. 剪贴板装备文本解析（EN 与 繁中）：精准提取基底、物等、分裂标与 T 阶', () => {
    const { parserPool } = realPools('Bow')
    const enClip = [
      'Item Class: Bows',
      'Rarity: Rare',
      'Bramble Fletcher',
      'Dualstring Bow',
      '--------',
      'Physical Damage: 180-320',
      '--------',
      'Item Level: 82',
      '--------',
      'Bow Attacks fire an additional Arrow (implicit)',
      '--------',
      '165% increased Physical Damage (fractured)',
      'Adds 32 to 58 Physical Damage',
      '26% increased Attack Speed',
      '+4 to Level of all Projectile Skills'
    ].join('\n')

    const parsed = parsePoE2ClipboardItem(enClip, () => parserPool)
    expect(parsed.ok).toBe(true)
    expect(parsed.baseCode).toBe('Bow')
    expect(parsed.rarity).toBe('rare')
    expect(parsed.itemLevel).toBe(82)
    expect(parsed.affixes.length).toBe(4)
    expect(parsed.affixes[0].fractured).toBe(true)
    expect(parsed.affixes[0].matched).toBe(true)
    expect(parsed.affixes[0].gen).toBe('prefix')
    expect(parsed.affixes[0].tier).toBeLessThanOrEqual(2)
    expect(parsed.itemState?.prefix.length).toBe(2)
    expect(parsed.itemState?.suffix.length).toBe(2)

    // 非 PoE2 文本应安全拒绝
    expect(parsePoE2ClipboardItem('hello world').ok).toBe(false)
  })

  it('6. 歪货副产物变现雷达：洗装歪出热门 BD 核心组合时自动报警', () => {
    const { cls } = realPools('Gloves', 'dex_int')
    // 构造一件歪出「夏乌拉/武器大师」热门近战手套 4 核心词的装备
    const pPhys = pickMod(cls, 'prefix', 'PhysicalDamage', 1)
    const pLife = pickMod(cls, 'prefix', 'IncreasedLife', 1)
    const sAs = pickMod(cls, 'suffix', 'IncreasedAttackSpeed', 1)
    const sMelee = pickMod(cls, 'suffix', 'IncreaseSocketedGemLevel', 1, /Melee Skills/i)

    const rolledItem = {
      baseCode: 'Gloves',
      itemLevel: 82,
      rarity: 'rare' as const,
      corrupted: false,
      prefix: [
        { instanceId: 'p1', statId: pPhys.statId, family: pPhys.family, gen: 'prefix' as const, tier: 1, ilvl: 82, weight: 1000, fractured: false, crafted: false, corrupted: false, source: 'normal' as const, label: pPhys.label },
        { instanceId: 'p2', statId: pLife.statId, family: pLife.family, gen: 'prefix' as const, tier: 1, ilvl: 82, weight: 1000, fractured: false, crafted: false, corrupted: false, source: 'normal' as const, label: pLife.label }
      ],
      suffix: [
        { instanceId: 's1', statId: sAs.statId, family: sAs.family, gen: 'suffix' as const, tier: 1, ilvl: 82, weight: 1000, fractured: false, crafted: false, corrupted: false, source: 'normal' as const, label: sAs.label },
        { instanceId: 's2', statId: sMelee.statId, family: sMelee.family, gen: 'suffix' as const, tier: 1, ilvl: 82, weight: 1000, fractured: false, crafted: false, corrupted: false, source: 'normal' as const, label: sMelee.label }
      ],
      sockets: [],
      craftedUsed: false,
      desecratedUsed: false
    }

    // 假设玩家原本在洗别的词缀（例如纯元素抗性）
    const fakeTargets: TargetAffixSpec[] = [
      { targetId: 'suffix|fake', statId: 'fake', family: 'ColdResistance', gen: 'suffix', label: 'Cold Res', tier: { mode: 'minimum', tier: 1 }, source: 'any', required: true }
    ]

    const wins = detectCollateralWins(rolledItem, buildsCatalog, fakeTargets, 'cn')
    expect(wins.length).toBeGreaterThan(0)
    expect(wins[0].hitCount).toBeGreaterThanOrEqual(3)
  })

  it('7. 批量洗底仓库正则 ≤ 250 字符 & 官方 trade2 双向查询构造与去钓鱼中位价', () => {
    const rxEn = generateBatchStashRegex(
      [
        { modName: 'Merciless', textEn: '(155—169)% increased Physical Damage' },
        { modName: 'Flaring', textEn: 'Adds (30—40) to (50—65) Physical Damage' },
        { textEn: '+4 to Level of all Projectile Skills' }
      ],
      'en',
      ['reduced']
    )
    expect(rxEn.overLimit).toBe(false)
    expect(rxEn.regex).toContain('merciless')
    expect(rxEn.regex).toContain('!reduced')

    const rxTw = generateBatchStashRegex(
      [{ textEn: 'increased Movement Speed', textTw: '移動速度提高 (30—35)%' }],
      'tw'
    )
    expect(rxTw.regex).toContain('移動速度')
    expect(rxTw.length).toBeLessThanOrEqual(250)

    const payload = buildTrade2SearchPayload({
      league: 'Conquerors of Wraeclast',
      baseCode: 'Bow',
      itemLevel: 82,
      kind: 'base',
      startKind: 'fracture',
      stats: [{ statId: 'explicit.stat_1509134228', min: 155, fractured: true }]
    })
    expect((payload.query as Record<string, unknown>).status).toEqual({ option: 'available' })
    const url = buildTrade2WebUrl({
      league: 'Conquerors of Wraeclast',
      baseCode: 'Bow',
      itemLevel: 82,
      kind: 'finished',
      stats: [{ statId: 'explicit.stat_1509134228', min: 155 }]
    })
    expect(url).toContain('https://www.pathofexile.com/trade2/search/poe2/')
    // ?q= 兜底必须包含外层 { query, sort }，不能裸传 query
    const qParam = new URL(url).searchParams.get('q')
    expect(qParam).toBeTruthy()
    const parsedQ = JSON.parse(qParam!) as { query?: unknown; sort?: unknown }
    expect(parsedQ.query).toBeTruthy()
    expect(parsedQ.sort).toEqual({ price: 'asc' })

    // 传入无状态 gzip+base64url 编码器时生成官方原生路径链接 /{league}/{id}
    const statelessUrl = buildTrade2WebUrl(
      {
        league: 'Conquerors of Wraeclast',
        baseCode: 'TrapTool',
        itemLevel: 82,
        kind: 'base',
        startKind: 'blue',
        stats: [{ statId: 'explicit.stat_1037193709', min: 96 }]
      },
      (q) => {
        const gz = gzipSync(Buffer.from(JSON.stringify(q), 'utf8'))
        gz[9] = 0x00
        return gz.toString('base64url')
      }
    )
    expect(statelessUrl).not.toContain('?q=')
    const segId = statelessUrl.split('/').pop()!
    const decoded = JSON.parse(gunzipSync(Buffer.from(segId, 'base64url')).toString('utf8')) as {
      filters: { type_filters: { filters: { category?: { option: string }; rarity?: { option: string } } } }
      stats: Array<{ filters: Array<{ id: string; value?: { min?: number } }> }>
    }
    expect(decoded.filters.type_filters.filters.category?.option).toBe('weapon.trap')
    expect(decoded.filters.type_filters.filters.rarity?.option).toBe('magic')
    expect(decoded.stats[0].filters[0]).toEqual({ id: 'explicit.stat_1037193709', value: { min: 96 } })
    expect(buildTrade2WebUrlFromId('Conquerors of Wraeclast', 'abc123')).toBe(
      'https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast/abc123'
    )

    // 纯防御与复合防御均正确排他（纯 ES 胸甲排除 AR/EV）
    const esChest = buildTrade2SearchPayload({
      league: 'Conquerors of Wraeclast',
      baseCode: 'Body Armour',
      armourCat: 'int',
      itemLevel: 82,
      kind: 'base',
      startKind: 'white',
      stats: []
    })
    const eq = (esChest.query as { filters: { equipment_filters?: { filters: Record<string, unknown> } } }).filters
      .equipment_filters?.filters
    expect(eq).toEqual({ es: { min: 1 }, ar: { max: 0 }, ev: { max: 0 } })

    // 数值下限提取：单区间 / 双点伤区间 / 固定值 / 多行复合词
    expect(inferTradeStatMin('(155—169)% increased Physical Damage')).toBe(155)
    expect(inferTradeStatMin('Adds (77—98) to (115—148) Cold Damage')).toBe(96)
    expect(inferTradeStatMin('35% increased Movement Speed')).toBe(35)
    expect(inferTradeStatMin('+4 to Level of all Lightning Spell Skills')).toBe(4)
    expect(inferTradeStatMin('+(26—30) to maximum Energy Shield\n(39—42)% increased Energy Shield')).toBeUndefined()

    // 全部 18 套内置选品的 baseCode 均能映射到有效 trade2 category
    for (const tpl of WORKSHOP_RECIPE_TEMPLATES) {
      const p = buildTrade2SearchPayload({
        league: 'Conquerors of Wraeclast',
        baseCode: tpl.baseCode,
        armourCat: tpl.armourCat,
        itemLevel: tpl.itemLevel,
        kind: 'base',
        startKind: 'white',
        stats: []
      })
      const cat = (p.query as { filters: { type_filters: { filters: { category?: { option: string } } } } }).filters
        .type_filters.filters.category?.option
      expect(cat, `recipe ${tpl.id} (${tpl.baseCode}) missing trade2 category`).toBeTruthy()
    }

    // 去钓鱼异常值中位价测试（最低 1ex 钓鱼价 + 最高 999D 挂单被剔除）
    const med = computeTradeMedianEx(
      [
        { amount: 1, currency: 'exalted' },
        { amount: 100, currency: 'divine' },
        { amount: 110, currency: 'divine' },
        { amount: 115, currency: 'divine' },
        { amount: 120, currency: 'divine' },
        { amount: 999, currency: 'divine' }
      ],
      250
    )
    expect(med.medianEx).toBe(112.5 * 250)
  })
})
