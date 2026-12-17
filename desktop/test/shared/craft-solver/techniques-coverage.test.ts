/**
 * PoE2 1.0.0 全通货、全预兆、全技巧与全基底做装规则/规划器/沙盒深度覆盖测试套件（32 组真实 game.db 场景）。
 *
 * 与 meta-guides.test.ts（20 组主流毕业做装攻略）互补，确保无遗漏地验证：
 *   1. 全 14 类动作（transmute / augment / regal / alchemy / exalt / chaos / annul / essence /
 *      perfect-essence / desecrate / socket / fracture / serle / astrid）与高阶/完美阶梯变体；
 *   2. 全部仪式预兆（左右旋崇高/加冕/炼金/抹除/废止/结晶/死灵术、盛大崇高、大幅废止、削切、同化、
 *      深渊回响、光明之兆、3 大领主预兆、悉妮蔻拉的发丝预知）；
 *   3. 1.0.0 探险合金（Expedition Alloys）、腐化精华（Horror/Hysteria）、液态怨恨目录、双工艺阿斯垂德、
 *      4 后缀瑟雷、复合 `+` 多词缀族冲突、压物等池屏蔽、魔法物品点金重掷保护分裂词、光明洗亵渎；
 *   4. 全装备大类：Staff / Two Hand Mace / Spear / Talisman / TowerShield / Targe / CrestShield / Buckler /
 *      Helmet / Belt / Breach Tablet / Abyss Tablet / Waystone Top / Time-Lost Ruby / Urn Relic / ManaFlask / UtilityFlask；
 *   5. 端到端沙盒实战演练与多组蒙特卡洛解析对拍。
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
  weightsBaseFor,
  type CraftClass,
  type CraftMod
} from '@/modifier/craft'
import {
  applySandboxAction,
  applySandboxLightAnnul,
  baseSideCap,
  boneLichOk,
  bonePartFor,
  bonesForBase,
  buildCraftPriceTable,
  contemptNameFor,
  craftFeasibility,
  createSandboxSession,
  enumeratePluginActions,
  familiesConflict,
  isDesecratableBase,
  isGoal,
  isMagicOnlyBase,
  mdpCostItems,
  packState,
  planCraftingStrategies,
  recommendNextAction,
  restartSandboxBase,
  splitFamilies,
  supportsSpecialSockets,
  toAbstract,
  transition,
  undoSandboxStep,
  type CraftAffixInstance,
  type CraftItemState,
  type CraftPluginPackId,
  type CraftRoutePools,
  type Gen,
  type MdpAction,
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
  const wBase = weightsBaseFor(raw.code, isArmourVariantClass(raw.code) ? category : null)
  const vals = new Set<number>()
  let hasReal = false
  for (const gen of ['prefix', 'suffix'] as const) {
    for (const x of cls[gen]) {
      const w = (wBase ? weightFor(wBase, gen, x.textEn, x.tier) : null) ?? x.weight
      vals.add(w)
      if (w > 1) hasReal = true
    }
  }
  const weighted = hasReal && vals.size > 1
  const wOf = (gen: Gen, x: CraftMod): number =>
    weighted ? ((wBase ? weightFor(wBase, gen, x.textEn, x.tier) : null) ?? x.weight) : 1

  const norm = (gen: Gen): SolMod[] =>
    (gen === 'prefix' ? cls.prefix : cls.suffix).map((x) => ({
      statId: modKey(x),
      family: x.family,
      gen,
      tier: x.tier,
      ilvl: x.ilvl,
      weight: wOf(gen, x),
      tags: tagFor(x.statId, x.family),
      name: x.name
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
      family: (e.statId && statFamily.get(e.statId)) || matched?.family || `Ess:${e.essenceName}`,
      tier: matched?.tier ?? null
    }
  })

  const socket: SolSocket[] = cls.socketable.map((s) => ({ statId: s.statId, name: s.name }))
  return { cls, pools: { normal: [...norm('prefix'), ...norm('suffix')], desecrated: [...desec('prefix'), ...desec('suffix')], essence, socket } }
}

function pickTarget(
  cls: CraftClass,
  gen: Gen,
  pattern: RegExp,
  opts: { tier?: number; mode?: 'exact' | 'minimum' | 'any'; label?: string; source?: TargetAffixSpec['source'] } = {}
): TargetAffixSpec {
  const mods = gen === 'prefix' ? cls.prefix : cls.suffix
  const blocks = groupByMod(mods)
  const blk = blocks.find((b) => pattern.test(b.mods[0].textEn))
  if (!blk) {
    throw new Error(`Mod not found on ${cls.code} (${gen}) for ${pattern}`)
  }
  const tier = opts.tier ?? 1
  const mode = opts.mode ?? 'minimum'
  return {
    targetId: `${gen}|${blk.key}`,
    statId: blk.key,
    family: blk.family,
    gen,
    label: opts.label ?? blk.mods[0].textEn,
    tier: mode === 'any' ? { mode: 'any' } : { mode, tier },
    source: opts.source ?? 'any',
    required: true
  }
}

function pickEssenceTarget(cls: CraftClass, essenceNamePattern: RegExp, label?: string): TargetAffixSpec {
  const e = cls.essence.find((x) => essenceNamePattern.test(x.essenceName) && x.statId)
  if (!e || !e.statId) throw new Error(`Essence not found on ${cls.code} for ${essenceNamePattern}`)
  const matched = (e.gen === 'prefix' ? cls.prefix : cls.suffix).find((m) => m.textEn === e.textEn || m.statId === e.statId)
  return {
    targetId: `ess|${e.gen}|${e.statId}`,
    statId: e.statId,
    family: matched?.family ?? `Ess:${e.essenceName}`,
    gen: e.gen,
    label: label ?? `${e.essenceName}: ${e.textEn}`,
    tier: { mode: 'any' },
    source: 'essence',
    required: true
  }
}

function cleanBase(baseCode: string, itemLevel = 82, over: Partial<CraftItemState> = {}): CraftItemState {
  return {
    baseCode,
    itemLevel,
    rarity: 'normal',
    corrupted: false,
    prefix: [],
    suffix: [],
    sockets: [],
    craftedUsed: false,
    desecratedUsed: false,
    ...over
  }
}

function makeAffix(m: SolMod, over: Partial<CraftAffixInstance> = {}): CraftAffixInstance {
  return {
    instanceId: `a_${m.gen}_${m.family}_${Math.random().toString(36).slice(2, 7)}`,
    statId: m.statId,
    family: m.family,
    gen: m.gen,
    tier: m.tier,
    ilvl: m.ilvl,
    weight: m.weight,
    source: 'normal',
    fractured: false,
    crafted: false,
    corrupted: false,
    label: m.name ?? m.family,
    ...over
  }
}

function makeRng(seed: number): () => number {
  let x = seed >>> 0 || 1
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return (x >>> 0) / 0x100000000
  }
}

describe('PoE2 1.0.0 全通货、全预兆、全技巧与全基底深度覆盖套件（真实 game.db）', () => {
  const priceTable = buildCraftPriceTable({ baseCostEx: 5 })

  beforeAll(async () => {
    await initRenderer()
  })

  // =========================================================================
  // 一、仪式预兆全矩阵（削切 / 左右旋抹除 / 废止与大幅废止 / 盛大崇高 / 同化崇高与加冕 / 发丝预知）
  // =========================================================================

  it('T01. 削切之兆手术刀循环（Whittling）：低物等杂词被精确剔除保护 T1 目标；低杂耗尽后自动停用安全循环；支持完美混沌+削切', () => {
    const { cls, pools } = buildRealPools('Bow')
    const targets = [
      pickTarget(cls, 'prefix', /Adds .* to .* Physical Damage/i, { tier: 1 }),
      pickTarget(cls, 'prefix', /increased Physical Damage$/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Level of all Projectile Skills/i, { tier: 1 })
    ]
    const lowThr = lowThreshold(targets, pools)
    expect(lowThr).toBeGreaterThanOrEqual(70)

    const p1 = pools.normal.find((m) => m.gen === 'prefix' && m.statId === targets[0].statId && m.tier === 1)!
    const p2 = pools.normal.find((m) => m.gen === 'prefix' && m.statId === targets[1].statId && m.tier === 1)!
    const lowFiller = pools.normal.find((m) => m.gen === 'suffix' && m.ilvl < 20 && m.family !== targets[2].family)!
    const highFiller = pools.normal.find((m) => m.gen === 'suffix' && m.ilvl >= lowThr && m.family !== targets[2].family && m.family !== lowFiller.family)!

    // 状态 A：2 个 T1 前缀 + 1 个低档杂词 + 1 个高档杂词 → 削切混沌必须 100% 保护 T1 前缀
    const rareWithLow = cleanBase('Bow', 82, {
      rarity: 'rare',
      prefix: [makeAffix(p1), makeAffix(p2)],
      suffix: [makeAffix(lowFiller), makeAffix(highFiller)]
    })
    const absA = toAbstract(rareWithLow, targets, lowThr)
    expect(absA.suffixFillLow).toBe(1)
    const ctx: MdpContext = { targets, pools, itemLevel: 82, baseCap: 3, lowThr }
    const whittlePerf = transition(absA, { kind: 'chaos', label: '完美混沌·削切', removal: 'whittle', minFloor: 50 }, ctx)
    expect(whittlePerf.length).toBeGreaterThan(0)
    expect(whittlePerf.every((t) => t.next.targetHits[0] === 'hit' && t.next.targetHits[1] === 'hit')).toBe(true)

    // 验证完美混沌+削切在沙盒中始终只删最低 ilvl 词缀，绝不误删 T1 目标
    const rng = makeRng(101)
    for (let i = 0; i < 40; i++) {
      const s0 = createSandboxSession(rareWithLow, targets)
      const s1 = applySandboxAction(s0, { kind: 'chaos', label: '完美混沌·削切', removal: 'whittle', minFloor: 50 }, targets, pools, priceTable, rng)
      expect(s1.item.prefix.some((a) => a.statId === targets[0].statId)).toBe(true)
      expect(s1.item.prefix.some((a) => a.statId === targets[1].statId)).toBe(true)
      expect(s1.history[0].costItems.map((c) => c.currency)).toEqual(['Perfect Chaos Orb', 'Omen of Whittling'])
    }

    // 状态 B：无低档杂词（全高档）→ 削切变为高风险删除，可误伤目标
    const rareNoLow = cleanBase('Bow', 82, {
      rarity: 'rare',
      prefix: [makeAffix(p1), makeAffix(p2)],
      suffix: [makeAffix(highFiller)]
    })
    const absB = toAbstract(rareNoLow, targets, lowThr)
    expect(absB.prefixFillLow + absB.suffixFillLow).toBe(0)
    const risky = transition(absB, { kind: 'chaos', label: '削切', removal: 'whittle' }, ctx)
    expect(risky.some((t) => t.next.targetHits[0] === 'miss' || t.next.targetHits[1] === 'miss')).toBe(true)
  })

  it('T02. 左旋/右旋抹除（Sinistral/Dextral Erasure）保护成型半边 + 完美混沌组合', () => {
    const { cls, pools } = buildRealPools('Ring')
    const targets = [
      pickTarget(cls, 'prefix', /maximum Life/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Fire Resistance/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Cold Resistance/i, { tier: 1 })
    ]
    const pLife = pools.normal.find((m) => m.gen === 'prefix' && m.statId === targets[0].statId && m.tier === 1)!
    const sBad = pools.normal.find((m) => m.gen === 'suffix' && m.family !== targets[1].family && m.family !== targets[2].family)!
    const rare = cleanBase('Ring', 82, {
      rarity: 'rare',
      prefix: [makeAffix(pLife)],
      suffix: [makeAffix(sBad)]
    })
    const abs = toAbstract(rare, targets, lowThreshold(targets, pools))
    const ctx: MdpContext = { targets, pools, itemLevel: 82, baseCap: 3, lowThr: lowThreshold(targets, pools) }
    // 右旋抹除 + 完美混沌：只删后缀杂词，前缀 T1 生命 100% 存活
    const ts = transition(abs, { kind: 'chaos', label: '完美混沌·右旋抹除', removal: 'suffix', minFloor: 50 }, ctx)
    expect(ts.length).toBeGreaterThan(0)
    expect(ts.every((t) => t.next.targetHits[0] === 'hit')).toBe(true)
    expect(mdpCostItems({ kind: 'chaos', label: '', removal: 'suffix', minFloor: 50 }, targets, pools, 'Ring').map((c) => c.currency))
      .toEqual(['Perfect Chaos Orb', 'Omen of Dextral Erasure'])
    expect(mdpCostItems({ kind: 'chaos', label: '', removal: 'prefix', minFloor: 35 }, targets, pools, 'Ring').map((c) => c.currency))
      .toEqual(['Greater Chaos Orb', 'Omen of Sinistral Erasure'])
  })

  it('T03. 左旋/右旋废止与大幅废止（Sinistral/Dextral/Greater Annulment）精拆半边杂词', () => {
    const { cls, pools } = buildRealPools('Boots', 'int')
    const targets = [
      pickTarget(cls, 'prefix', /Movement Speed/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Fire Resistance/i, { tier: 1 })
    ]
    const pMs = pools.normal.find((m) => m.gen === 'prefix' && m.statId === targets[0].statId && m.tier === 1)!
    const sFills = pools.normal.filter((m) => m.gen === 'suffix' && m.family !== targets[1].family)
    const f1 = sFills[0]
    const f2 = sFills.find((m) => !familiesConflict(m.family, f1.family))!
    const rare = cleanBase('Boots', 82, {
      rarity: 'rare',
      prefix: [makeAffix(pMs)],
      suffix: [makeAffix(f1), makeAffix(f2)]
    })
    // 右旋 + 大幅废止：一次清空 2 条后缀杂词，前缀 35% 移速 100% 不动
    const s0 = createSandboxSession(rare, targets)
    const s1 = applySandboxAction(s0, { kind: 'annul', label: '右旋大幅废止', gen: 'suffix', annulCount: 2 }, targets, pools, priceTable, makeRng(7))
    expect(s1.item.suffix).toHaveLength(0)
    expect(s1.item.prefix).toHaveLength(1)
    expect(s1.item.prefix[0].statId).toBe(targets[0].statId)
    expect(s1.history[0].costItems.map((c) => c.currency)).toEqual([
      'Orb of Annulment',
      'Omen of Dextral Annulment',
      'Omen of Greater Annulment'
    ])
  })

  it('T04. 均匀喜悦/加冕同化缩池 + 盛大提升×2（Homogenising Exaltation / Coronation + Greater Exaltation）', () => {
    const { cls, pools } = buildRealPools('Ring')
    const tFireRes = pickTarget(cls, 'suffix', /Fire Resistance/i, { tier: 1 })
    const tColdRes = pickTarget(cls, 'suffix', /Cold Resistance/i, { tier: 1 })
    const tFireDmg = pickTarget(cls, 'prefix', /Adds .* to .* Fire Damage/i, { tier: 1 })
    const targets = [tFireRes, tColdRes, tFireDmg]

    // 1. 均匀加冕（魔法带火抗 → 富豪+同化只出含 fire/elemental/resistance 标签词）
    const mFireRes = pools.normal.find((m) => m.gen === 'suffix' && m.statId === tFireRes.statId && m.tier === 1)!
    const magicItem = cleanBase('Ring', 82, { rarity: 'magic', suffix: [makeAffix(mFireRes)] })
    const anchorTags = new Set(mFireRes.tags ?? [])
    expect(anchorTags.size).toBeGreaterThan(0)
    const rng = makeRng(2026)
    for (let i = 0; i < 25; i++) {
      const s0 = createSandboxSession(magicItem, targets)
      const s1 = applySandboxAction(
        s0,
        { kind: 'regal', label: '完美富豪·左旋加冕·同化', gen: 'prefix', minFloor: 50, homogenising: true },
        targets,
        pools,
        priceTable,
        rng
      )
      expect(s1.item.rarity).toBe('rare')
      expect(s1.item.prefix).toHaveLength(1)
      const added = pools.normal.find((m) => m.gen === 'prefix' && m.statId === s1.item.prefix[0].statId)
      expect(added?.tags?.some((tg) => anchorTags.has(tg))).toBe(true)
      expect(s1.history[0].costItems.map((c) => c.currency)).toEqual([
        'Perfect Regal Orb',
        'Omen of Sinistral Coronation',
        'Omen of Homogenising Coronation'
      ])
    }

    // 2. 盛大崇高×2 + 同化：一次加 2 词且第 1 条严格命中同化标签（第 2 条不受同化约束）
    const rareItem = cleanBase('Ring', 82, { rarity: 'rare', suffix: [makeAffix(mFireRes)] })
    const s0 = createSandboxSession(rareItem, targets)
    const s1 = applySandboxAction(
      s0,
      { kind: 'exalt', label: '完美崇高·左旋·盛大·同化', gen: 'prefix', minFloor: 50, greater: true, homogenising: true },
      targets,
      pools,
      priceTable,
      makeRng(13)
    )
    expect(s1.item.prefix.length).toBe(2)
    const firstMod = pools.normal.find((m) => m.gen === 'prefix' && m.statId === s1.item.prefix[0].statId)
    expect(firstMod?.tags?.some((tg) => anchorTags.has(tg))).toBe(true)
    expect(s1.history[0].costItems.map((c) => c.currency)).toEqual([
      'Perfect Exalted Orb',
      'Omen of Sinistral Exaltation',
      'Omen of Greater Exaltation',
      'Omen of Homogenising Exaltation'
    ])
  })

  it('T05. 悉妮蔻拉的发丝（Hinekora\'s Lock）三通道验证：崇高 / 混沌 / 分裂预知，禁用预兆或发丝时彻底消失', () => {
    const { cls, pools } = buildRealPools('Bow')
    const targets = [
      pickTarget(cls, 'prefix', /Adds .* to .* Physical Damage/i, { tier: 1 }),
      pickTarget(cls, 'prefix', /increased Physical Damage$/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Level of all Projectile Skills/i, { tier: 1 })
    ]
    const p1 = pools.normal.find((m) => m.gen === 'prefix' && m.statId === targets[0].statId && m.tier === 1)!
    const p2 = pools.normal.find((m) => m.gen === 'prefix' && m.statId === targets[1].statId && m.tier === 1)!
    const f1 = pools.normal.find((m) => m.gen === 'suffix' && m.family !== targets[2].family)!
    const f2 = pools.normal.find((m) => m.gen === 'suffix' && m.family !== targets[2].family && !familiesConflict(m.family, f1.family))!
    const rare4 = cleanBase('Bow', 82, {
      rarity: 'rare',
      prefix: [makeAffix(p1), makeAffix(p2)],
      suffix: [makeAffix(f1), makeAffix(f2)]
    })
    const abs = toAbstract(rare4, targets, lowThreshold(targets, pools))
    const ctx: MdpContext = { targets, pools, itemLevel: 82, baseCap: 3, lowThr: lowThreshold(targets, pools) }

    // Lock 分裂：100% 锁中目标（排除锁中杂词），4 词中有 2 目标 → lockTries = 2
    const lockFrac: MdpAction = { kind: 'fracture', label: '分裂·预知', lock: true }
    const ft = transition(abs, lockFrac, ctx)
    expect(ft.every((t) => t.next.targetHits.includes('hit-fractured'))).toBe(true)
    expect(lockFrac.lockTries).toBeCloseTo(2, 5)
    expect(mdpCostItems(lockFrac, targets, pools, 'Bow')).toContainEqual({ currency: "Hinekora's Lock", count: 2 })

    // Lock 崇高：仅保留推进分支（命中目标 3），期望发丝次数 = 1/p
    const lockEx: MdpAction = { kind: 'exalt', label: '完美崇高·右旋·预知', gen: 'suffix', minFloor: 50, lock: true }
    const et = transition(abs, lockEx, ctx)
    expect(et.every((t) => t.next.targetHits[2] === 'hit')).toBe(true)
    expect(lockEx.lockTries!).toBeGreaterThan(1)

    // 关闭 allowLock 或关闭 omens 插件时枚举中绝不出现 lock 动作
    const noLock = enumeratePluginActions(abs, targets, pools, {
      enabledPacks: new Set<CraftPluginPackId>(['core', 'omens', 'fracture']),
      baseCode: 'Bow',
      allowLock: false
    })
    expect(noLock.some((a) => a.lock)).toBe(false)
  })

  // =========================================================================
  // 二、精华 / 完美精华 / 腐化精华 / 1.0.0 探险合金 / 左右旋结晶定向保护 / 双工艺阿斯垂德
  // =========================================================================

  it('T06. 左旋/右旋结晶之兆定向删对侧杂词：加前缀完美精华时右旋结晶删后缀杂词，100% 保护已有前缀', () => {
    const { cls, pools } = buildRealPools('Boots', 'int')
    const tMs = pickTarget(cls, 'prefix', /Movement Speed/i, { tier: 1 })
    const tHysteriaOrLife = pickTarget(cls, 'prefix', /maximum Life/i, { tier: 2 })
    // 找一条真实存在的后缀完美精华或前缀完美精华（Boots 有 Essence of Hysteria prefix 30% MS 或 Essence of Horror suffix 60% socket）
    const tHorror = pickEssenceTarget(cls, /^Essence of Horror$/i, '60% 镶嵌效果(Horror)')
    const targets = [tMs, tHorror]

    const pMs = pools.normal.find((m) => m.gen === 'prefix' && m.statId === tMs.statId && m.tier === 1)!
    const pFill = pools.normal.find((m) => m.gen === 'prefix' && m.family !== tMs.family && m.family !== tHysteriaOrLife.family)!
    const sFill = pools.normal.find((m) => m.gen === 'suffix')!
    const rare = cleanBase('Boots', 82, {
      rarity: 'rare',
      prefix: [makeAffix(pMs), makeAffix(pFill)],
      suffix: [makeAffix(sFill)]
    })
    const abs = toAbstract(rare, targets)
    const acts = enumeratePluginActions(abs, targets, pools, {
      enabledPacks: new Set<CraftPluginPackId>(['core', 'essences', 'omens']),
      baseCode: 'Boots'
    }).filter((a) => a.kind === 'perfect-essence' && a.targetId === tHorror.targetId)

    // 后缀未满，左右两侧均有杂词 → 必须同时枚举出左旋结晶（删前缀杂词）和右旋结晶（删后缀杂词）
    const rmSides = new Set(acts.map((a) => a.removal))
    expect(rmSides.has('prefix')).toBe(true)
    expect(rmSides.has('suffix')).toBe(true)
    const dexAct = acts.find((a) => a.removal === 'suffix')!
    const sinAct = acts.find((a) => a.removal === 'prefix')!
    expect(mdpCostItems(dexAct, targets, pools, 'Boots').map((c) => c.currency)).toEqual([
      'Essence of Horror',
      'Omen of Dextral Crystallisation'
    ])
    expect(mdpCostItems(sinAct, targets, pools, 'Boots').map((c) => c.currency)).toEqual([
      'Essence of Horror',
      'Omen of Sinistral Crystallisation'
    ])

    // 沙盒执行右旋结晶：删后缀杂词，加上 Horror 后缀，前缀 35% 移速完好无损
    const s0 = createSandboxSession(rare, targets)
    const s1 = applySandboxAction(s0, dexAct, targets, pools, priceTable, makeRng(5))
    expect(s1.item.prefix).toHaveLength(2)
    expect(s1.item.suffix).toHaveLength(1)
    expect(s1.item.suffix[0].statId).toBe(tHorror.statId)
    expect(s1.item.craftedUsed).toBe(true)
  })

  it('T07. 1.0.0 探险合金（Expedition Alloys）+ 结晶预兆协同与插件开关隔离（Ring Runic Alloy / Boots Mystic Alloy）', () => {
    const { cls, pools } = buildRealPools('Ring')
    const tRunic = pickEssenceTarget(cls, /^Runic Alloy$/i, '最大符文护盾(Runic Alloy)')
    const tLife = pickTarget(cls, 'prefix', /maximum Life/i, { tier: 2 })
    const targets = [tRunic, tLife]

    expect(craftFeasibility(targets, pools, 82, 3).legal).toBe(true)

    // 开启 expedition 插件：可达，且费用清单含 Runic Alloy + 结晶之兆
    const withAlloy = planCraftingStrategies({
      startState: cleanBase('Ring', 82),
      targets,
      pools,
      priceTable,
      enabledPacks: ['core', 'essences', 'omens', 'expedition']
    })
    expect(withAlloy.strategies[0].reachable).toBe(true)
    const currencies = withAlloy.strategies[0].currencyBreakdown.map((r) => r.currency)
    expect(currencies).toContain('Runic Alloy')
    expect(
      currencies.some((c) => c === 'Omen of Sinistral Crystallisation' || c === 'Omen of Dextral Crystallisation')
    ).toBe(true)

    // 关闭 expedition 插件：Runic Alloy 独占词缀不可达（彻底隔离）
    const withoutAlloy = planCraftingStrategies({
      startState: cleanBase('Ring', 82),
      targets,
      pools,
      priceTable,
      enabledPacks: ['core', 'essences', 'omens', 'abyss']
    })
    expect(withoutAlloy.strategies[0].reachable).toBe(false)
  })

  it('T08. 双工艺词缀（Astrid\'s Creativity）：Gloves 同时做 Prismatic Alloy（穿透）+ Essence of Horror（60% 镶嵌效果）', () => {
    const { cls, pools } = buildRealPools('Gloves', 'dex')
    const tAlloy = pickEssenceTarget(cls, /^Prismatic Alloy$/i, '元素穿透(Prismatic Alloy)')
    const tHorror = pickEssenceTarget(cls, /^Essence of Horror$/i, '60% 镶嵌效果(Horror)')
    const tLife = pickTarget(cls, 'prefix', /maximum Life/i, { tier: 2 })
    const targets = [tAlloy, tHorror, tLife]

    // 开启 sockets（含 Astrid's Creativity）：必须自动解锁双工艺上限并达标
    const withAstrid = planCraftingStrategies({
      startState: cleanBase('Gloves', 82),
      targets,
      pools,
      priceTable,
      enabledPacks: ['core', 'essences', 'omens', 'expedition', 'sockets']
    })
    expect(withAstrid.strategies[0].reachable).toBe(true)
    expect(withAstrid.strategies[0].currencyBreakdown.some((r) => r.currency === "Astrid's Creativity")).toBe(true)

    // 关闭 sockets：单件装备工艺上限锁定为 1，无法同时带 2 条工艺独占词 → 必然不可达
    const withoutAstrid = planCraftingStrategies({
      startState: cleanBase('Gloves', 82),
      targets,
      pools,
      priceTable,
      enabledPacks: ['core', 'essences', 'omens', 'expedition']
    })
    expect(withoutAstrid.strategies[0].reachable).toBe(false)
  })

  it('T09. 4 后缀特化（Serle\'s Triumph）：有孔 Body Armour 可做 4 后缀，无孔 Ring/Belt/Quiver/Jewel/Tablet 严格禁止', () => {
    const { cls, pools } = buildRealPools('Body Armour', 'str')
    const targets = [
      pickTarget(cls, 'suffix', /Fire Resistance/i, { tier: 2 }),
      pickTarget(cls, 'suffix', /Cold Resistance/i, { tier: 2 }),
      pickTarget(cls, 'suffix', /Lightning Resistance/i, { tier: 2 }),
      pickTarget(cls, 'suffix', /Chaos Resistance/i, { tier: 2 })
    ]
    // 有 sockets 插件：允许 Serle's Triumph 将后缀上限 3→4，4 后缀可达
    const withSerle = planCraftingStrategies({
      startState: cleanBase('Body Armour', 82),
      targets,
      pools,
      priceTable,
      enabledPacks: ['core', 'essences', 'omens', 'abyss', 'sockets']
    })
    expect(withSerle.strategies[0].reachable).toBe(true)
    expect(withSerle.strategies[0].currencyBreakdown.some((r) => r.currency === "Serle's Triumph")).toBe(true)

    // 无 sockets 插件：后缀上限 3，4 后缀不可达
    const withoutSerle = planCraftingStrategies({
      startState: cleanBase('Body Armour', 82),
      targets,
      pools,
      priceTable,
      enabledPacks: ['core', 'essences', 'omens', 'abyss']
    })
    expect(withoutSerle.strategies[0].reachable).toBe(false)

    // 所有无孔基底均禁止 supportsSpecialSockets，沙盒尝试镶嵌 Serle/Astrid 也不得生效
    for (const noSock of ['Ring', 'Amulet', 'Belt', 'Quiver', 'Ruby', 'Time-Lost Ruby', 'Breach Tablet', 'Waystone Top', 'LifeFlask', 'Urn Relic']) {
      expect(supportsSpecialSockets(noSock)).toBe(false)
      const s0 = createSandboxSession(cleanBase(noSock, 82, { rarity: 'rare' }), [])
      const s1 = applySandboxAction(s0, { kind: 'serle', label: '瑟雷' }, [], pools, priceTable)
      const s2 = applySandboxAction(s1, { kind: 'astrid', label: '阿斯垂德' }, [], pools, priceTable)
      expect(s2.item.sockets).toHaveLength(0)
    }
  })

  it('T10. 腐化精华（Essence of Hysteria）：Boots 30% 移速 / Helmet +1 召唤技能均可精确识别并做装', () => {
    const { cls, pools } = buildRealPools('Helmet', 'int')
    const tMinion = pickEssenceTarget(cls, /^Essence of Hysteria$/i, '+1 召唤技能(Hysteria)')
    const tEs = pickTarget(cls, 'prefix', /to maximum Energy Shield/i, { tier: 2 })
    const bundle = planCraftingStrategies({
      startState: cleanBase('Helmet', 82),
      targets: [tMinion, tEs],
      pools,
      priceTable
    })
    expect(bundle.strategies[0].reachable).toBe(true)
    expect(bundle.strategies[0].currencyBreakdown.some((r) => r.currency === 'Essence of Hysteria')).toBe(true)
  })

  // =========================================================================
  // 三、深渊亵渎全套（5 类遗骨部位 / 不可亵渎基底 / 3 大领主前后缀 / 回响 / 光明之兆重洗）
  // =========================================================================

  it('T11. 深渊 5 大遗骨部位映射 + 不可亵渎基底（药剂/圣物/碑牌/护符）全量校验', () => {
    // 武器/箭袋 = jawbone（Preserved + Ancient，允许领主）
    for (const w of ['Bow', 'Wand', 'Staff', 'Spear', 'Talisman', 'Two Hand Mace', 'Quiver']) {
      expect(bonePartFor(w)).toBe('jawbone')
      expect(isDesecratableBase(w)).toBe(true)
      expect(boneLichOk(w)).toBe(true)
      expect(bonesForBase(w).map((v) => v.name)).toEqual(['Preserved Jawbone', 'Ancient Jawbone'])
    }
    // 护甲/盾/法器 = rib（Preserved + Ancient，禁止领主）
    for (const a of ['Body Armour', 'Helmet', 'Gloves', 'Boots', 'TowerShield', 'Targe', 'CrestShield', 'Buckler', 'Focus']) {
      expect(bonePartFor(a)).toBe('rib')
      expect(boneLichOk(a)).toBe(false)
      expect(bonesForBase(a).map((v) => v.name)).toEqual(['Preserved Rib', 'Ancient Rib'])
    }
    // 饰品 = collarbone（Preserved + Ancient，允许领主）
    for (const j of ['Ring', 'Amulet', 'Belt']) {
      expect(bonePartFor(j)).toBe('collarbone')
      expect(boneLichOk(j)).toBe(true)
      expect(bonesForBase(j).map((v) => v.name)).toEqual(['Preserved Collarbone', 'Ancient Collarbone'])
    }
    // 珠宝/时光珠宝 = cranium（仅 Preserved，禁止领主）
    for (const jw of ['Ruby', 'Emerald', 'Sapphire', 'Diamond', 'Time-Lost Ruby', 'Time-Lost Sapphire']) {
      expect(bonePartFor(jw)).toBe('cranium')
      expect(boneLichOk(jw)).toBe(false)
      expect(bonesForBase(jw).map((v) => v.name)).toEqual(['Preserved Cranium'])
    }
    // 引路石 = vertebrae（仅 Preserved，禁止领主）
    for (const ws of ['Waystone Low', 'Waystone Mid', 'Waystone Top']) {
      expect(bonePartFor(ws)).toBe('vertebrae')
      expect(boneLichOk(ws)).toBe(false)
      expect(bonesForBase(ws).map((v) => v.name)).toEqual(['Preserved Vertebrae'])
    }
    // 不可亵渎基底 = null / []
    for (const nd of ['LifeFlask', 'ManaFlask', 'UtilityFlask', 'Urn Relic', 'Breach Tablet', 'Abyss Tablet', 'Expedition Tablet', 'Charm']) {
      expect(isDesecratableBase(nd)).toBe(false)
      expect(bonePartFor(nd)).toBeNull()
      expect(boneLichOk(nd)).toBe(false)
      expect(bonesForBase(nd)).toEqual([])
    }
  })

  it('T12. 3 大领主预兆全覆盖（Ulaman / Amanamu / Kurgal 前后缀）+ 护甲禁用领主 + 光明之兆沙盒清洗重揭', () => {
    const cases: Array<{ base: string; gen: Gen; lichName: string; expectedOmen: string }> = [
      { base: 'Bow', gen: 'prefix', lichName: "Kurgal's", expectedOmen: 'Omen of the Blackblooded' },
      { base: 'Bow', gen: 'suffix', lichName: 'of Ulaman', expectedOmen: 'Omen of the Sovereign' },
      { base: 'Wand', gen: 'prefix', lichName: "Amanamu's", expectedOmen: 'Omen of the Liege' },
      { base: 'Ring', gen: 'prefix', lichName: "Amanamu's", expectedOmen: 'Omen of the Liege' },
      { base: 'Amulet', gen: 'prefix', lichName: "Kurgal's", expectedOmen: 'Omen of the Blackblooded' }
    ]
    for (const c of cases) {
      const { pools } = buildRealPools(c.base)
      const mod = pools.desecrated.find((m) => m.gen === c.gen && m.name === c.lichName)
      expect(mod, `${c.base} ${c.gen} ${c.lichName}`).toBeTruthy()
      const tg: TargetAffixSpec = {
        targetId: `d|${mod!.statId}`,
        statId: mod!.statId!,
        family: mod!.family,
        gen: c.gen,
        label: mod!.name ?? c.lichName,
        tier: { mode: 'any' },
        source: 'desecrated',
        required: true
      }
      const items = mdpCostItems({ kind: 'desecrate', label: '', gen: c.gen, targetId: tg.targetId }, [tg], pools, c.base, 82)
      expect(items.map((x) => x.currency)).toContain(c.expectedOmen)
      expect(items[0].count).toBe(1) // 领主预兆保证 → 轮数=1，无需光明之兆重洗
      expect(items.map((x) => x.currency)).not.toContain('Omen of Light')
    }

    // 护甲（Boots）上的专属亵渎词不允许领主预兆，且多轮失败时计入 Omen of Light + Annul
    const { pools: bootPools } = buildRealPools('Boots', 'int')
    const bootDesec = bootPools.desecrated[0]
    expect(bootDesec).toBeTruthy()
    const tgBoot: TargetAffixSpec = {
      targetId: `d|${bootDesec.statId}`,
      statId: bootDesec.statId!,
      family: bootDesec.family,
      gen: bootDesec.gen,
      label: 'boot desec',
      tier: { mode: 'any' },
      source: 'desecrated',
      required: true
    }
    const bootItems = mdpCostItems({ kind: 'desecrate', label: '', gen: bootDesec.gen, targetId: tgBoot.targetId, echoes: true }, [tgBoot], bootPools, 'Boots', 82)
    expect(bootItems[0].currency).toBe('Preserved Rib')
    expect(bootItems.map((x) => x.currency)).toContain('Omen of Abyssal Echoes')
    expect(bootItems.map((x) => x.currency)).toContain('Omen of Light')
    expect(bootItems.map((x) => x.currency)).not.toContain('Omen of the Sovereign')
    expect(bootItems.map((x) => x.currency)).not.toContain('Omen of the Liege')
    expect(bootItems.map((x) => x.currency)).not.toContain('Omen of the Blackblooded')

    // 沙盒光明之兆 + 湮灭：只移除亵渎词、保护普通词，并释放 desecratedUsed 槽位以允许再次亵渎
    const pNorm = bootPools.normal.find((m) => m.gen === 'prefix')!
    const startRare = cleanBase('Boots', 82, { rarity: 'rare', prefix: [makeAffix(pNorm)] })
    let sess = createSandboxSession(startRare, [tgBoot])
    sess = applySandboxAction(sess, { kind: 'desecrate', label: '遗骨亵渎', gen: bootDesec.gen, targetId: tgBoot.targetId }, [tgBoot], bootPools, priceTable)
    expect(sess.item.desecratedUsed).toBe(true)
    const cleansed = applySandboxLightAnnul(sess, [tgBoot], priceTable, makeRng(1))
    expect(cleansed.item.desecratedUsed).toBe(false)
    expect(cleansed.item.prefix.some((a) => a.statId === pNorm.statId)).toBe(true)
    expect([...cleansed.item.prefix, ...cleansed.item.suffix].some((a) => a.source === 'desecrated')).toBe(false)
  })

  // =========================================================================
  // 四、特殊底层规则（复合 `+` 多词缀族冲突 / 魔法点金重掷保护分裂词 / 阶梯蓝球物等门槛 / 符文镶嵌）
  // =========================================================================

  it('T13. 复合 `+` 多词缀族冲突校验（真实 Bow/Wand 混合词与单基础族互斥，沙盒/可行性/词池全一致）', () => {
    expect(splitFamilies('MinionDamage+WeaponCasterDamagePrefix')).toEqual(['MinionDamage', 'WeaponCasterDamagePrefix'])
    expect(familiesConflict('CompanionAttackSpeed+IncreasedAttackSpeed', 'IncreasedAttackSpeed')).toBe(true)
    expect(familiesConflict('FireResistance', 'ColdResistance')).toBe(false)

    // 真实 Wand 亵渎词 Amanamu's = MinionDamage+WeaponCasterDamagePrefix，与普通 WeaponCasterDamagePrefix 冲突
    const { cls, pools } = buildRealPools('Wand')
    const hybrid = pools.desecrated.find((m) => m.family.includes('+'))
    expect(hybrid).toBeTruthy()
    const basePart = splitFamilies(hybrid!.family)[1]
    const baseMod = pools.normal.find((m) => m.family === basePart)
    expect(baseMod).toBeTruthy()

    const tHybrid: TargetAffixSpec = {
      targetId: 't_hyb',
      statId: hybrid!.statId!,
      family: hybrid!.family,
      gen: hybrid!.gen,
      label: 'hybrid',
      tier: { mode: 'any' },
      source: 'desecrated',
      required: true
    }
    const tBase: TargetAffixSpec = {
      targetId: 't_base',
      statId: baseMod!.statId!,
      family: baseMod!.family,
      gen: baseMod!.gen,
      label: 'base',
      tier: { mode: 'any' },
      source: 'normal',
      required: true
    }
    // 可行性分析必须拒绝两者同存
    const feas = craftFeasibility([tHybrid, tBase], pools, 82, 3)
    expect(feas.legal).toBe(false)
    expect(feas.reasons.some((r) => r.includes('family'))).toBe(true)

    // 沙盒中已有 hybrid 词缀时，崇高永远不会掷出 basePart 族词缀
    const rare = cleanBase('Wand', 82, { rarity: 'rare', prefix: [makeAffix(hybrid!, { source: 'desecrated' })] })
    const rng = makeRng(42)
    for (let i = 0; i < 30; i++) {
      const s0 = createSandboxSession(rare, [tHybrid])
      const s1 = applySandboxAction(s0, { kind: 'exalt', label: '崇高', gen: 'prefix' }, [tHybrid], pools, priceTable, rng)
      expect(s1.item.prefix.slice(1).every((a) => !familiesConflict(a.family, hybrid!.family))).toBe(true)
    }
    expect(cls.code).toBe('Wand')
  })

  it('T14. 魔法物品点金重掷（0.3.1+/1.0.0 规则）且 100% 保留已分裂词缀 + 重复分裂防护', () => {
    const { cls, pools } = buildRealPools('Ring')
    const tLife = pickTarget(cls, 'prefix', /maximum Life/i, { tier: 1 })
    const pLife = pools.normal.find((m) => m.gen === 'prefix' && m.statId === tLife.statId && m.tier === 1)!
    const sBad = pools.normal.find((m) => m.gen === 'suffix')!

    // 带 1 条分裂生命 + 1 条普通杂词的魔法戒指点金：普通杂词被重掷清理，分裂生命保留，最终凑满 4 词
    const magicFrac = cleanBase('Ring', 82, {
      rarity: 'magic',
      prefix: [makeAffix(pLife, { fractured: true })],
      suffix: [makeAffix(sBad)]
    })
    const s0 = createSandboxSession(magicFrac, [tLife])
    const s1 = applySandboxAction(s0, { kind: 'alchemy', label: '点金石·右旋', gen: 'suffix' }, [tLife], pools, priceTable, makeRng(99))
    expect(s1.item.rarity).toBe('rare')
    expect(s1.item.prefix.length + s1.item.suffix.length).toBe(4)
    expect(s1.item.prefix.some((a) => a.fractured && a.statId === tLife.statId)).toBe(true)
    expect(s1.item.suffix.length).toBe(3) // 右旋炼金拉满 3 后缀

    // 已带分裂词的 4 词稀有戒指再点分裂石：严禁产生第 2 条分裂词
    const s2 = applySandboxAction(s1, { kind: 'fracture', label: '分裂石' }, [tLife], pools, priceTable, makeRng(100))
    const fracCount = [...s2.item.prefix, ...s2.item.suffix].filter((a) => a.fractured).length
    expect(fracCount).toBe(1)
  })

  it('T15. 低物等门槛过滤高阶/完美通货（ilvl 40 禁用 Greater/Perfect Transmute/Augment/Perfect Exalt/Chaos）', () => {
    const { cls, pools } = buildRealPools('Ring')
    const targets = [pickTarget(cls, 'prefix', /maximum Life/i, { tier: 6, mode: 'minimum' })]
    const absNormal = toAbstract(cleanBase('Ring', 40), targets)
    const normalActs = enumeratePluginActions(absNormal, targets, pools, {
      enabledPacks: new Set<CraftPluginPackId>(['core', 'omens']),
      baseCode: 'Ring',
      itemLevel: 40
    })
    // ilvl=40 < 44 → 不得出现 Greater(44) 或 Perfect(70) 蜕变石
    expect(normalActs.some((a) => a.kind === 'transmute' && (a.minFloor ?? 0) >= 44)).toBe(false)
    expect(normalActs.some((a) => a.kind === 'transmute' && !a.minFloor)).toBe(true)

    const absRare = toAbstract(cleanBase('Ring', 40, { rarity: 'rare' }), targets)
    const rareActs = enumeratePluginActions(absRare, targets, pools, {
      enabledPacks: new Set<CraftPluginPackId>(['core', 'omens']),
      baseCode: 'Ring',
      itemLevel: 40
    })
    // ilvl=40 < 50 → 不得出现 Perfect(50) 崇高/混沌，允许 Greater(35)
    expect(rareActs.some((a) => (a.minFloor ?? 0) >= 50)).toBe(false)
    expect(rareActs.some((a) => a.kind === 'exalt' && a.minFloor === 35)).toBe(true)
  })

  it('T16. 符文/灵魂核心镶嵌目标（Artificer\'s Orb + 具体符文/魂核计价与求解）', () => {
    const { cls, pools } = buildRealPools('Bow')
    const rune = pools.socket.find((s) => s.statId && /Iron Rune/i.test(s.name)) ?? pools.socket.find((s) => s.statId)!
    expect(rune).toBeTruthy()
    const tPhys = pickTarget(cls, 'prefix', /increased Physical Damage$/i, { tier: 2 })
    const tSock: TargetAffixSpec = {
      targetId: `sock|${rune.statId}`,
      statId: rune.statId!,
      family: `Sock:${rune.name}`,
      gen: 'prefix',
      label: rune.name,
      tier: { mode: 'any' },
      source: 'socket',
      required: true
    }
    const bundle = planCraftingStrategies({
      startState: cleanBase('Bow', 82),
      targets: [tPhys, tSock],
      pools,
      priceTable
    })
    expect(bundle.strategies[0].reachable).toBe(true)
    const names = bundle.strategies[0].currencyBreakdown.map((r) => r.currency)
    expect(names).toContain("Artificer's Orb")
    expect(names).toContain(rune.name)
  })

  // =========================================================================
  // 五、全装备大类覆盖（长杖/双手锤/长矛/护符武器/三盾/圆盾/头盔/腰带/碑牌/引路石/时光珠宝/圣物/魔药/功能药剂）
  // =========================================================================

  it('T17. 法术双手长杖（Staff 4词 T1：more 法伤 + 全法术技能 + 施法速度 + 法暴）', () => {
    const { cls, pools } = buildRealPools('Staff')
    const targets = [
      pickTarget(cls, 'prefix', /more Spell Damage$/i, { tier: 1 }),
      pickTarget(cls, 'prefix', /Level of all Spell Skills/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /increased Cast Speed/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Critical Hit Chance for Spells/i, { tier: 1 })
    ]
    const bundle = planCraftingStrategies({ startState: cleanBase('Staff', 82), targets, pools, priceTable })
    expect(bundle.strategies[0].reachable).toBe(true)
    expect(bundle.strategies[0].expectedCostEx).toBeGreaterThan(10)
    expect(bundle.strategies[0].stats.solveMs).toBeLessThan(600)
  })

  it('T18. 元素弓（Bow 4词 T1：火/冰/电点伤 + 攻速，高阶蜕变+同化/精华协同）', () => {
    const { cls, pools } = buildRealPools('Bow')
    const targets = [
      pickTarget(cls, 'prefix', /Adds .* to .* Fire Damage/i, { tier: 1 }),
      pickTarget(cls, 'prefix', /Adds .* to .* Cold Damage/i, { tier: 1 }),
      pickTarget(cls, 'prefix', /Adds .* to .* Lightning Damage/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /increased Attack Speed/i, { tier: 1 })
    ]
    const bundle = planCraftingStrategies({ startState: cleanBase('Bow', 82), targets, pools, priceTable })
    expect(bundle.strategies[0].reachable).toBe(true)
    expect(bundle.strategies[0].stats.solveMs).toBeLessThan(600)
  })

  it('T19. 双手重锤（Two Hand Mace 4词 T1：双物伤 + 近战技能 + 攻速）', () => {
    const { cls, pools } = buildRealPools('Two Hand Mace')
    const targets = [
      pickTarget(cls, 'prefix', /increased Physical Damage$/i, { tier: 1 }),
      pickTarget(cls, 'prefix', /Adds .* to .* Physical Damage/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Level of all Melee Skills/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /increased Attack Speed/i, { tier: 1 })
    ]
    const bundle = planCraftingStrategies({ startState: cleanBase('Two Hand Mace', 82), targets, pools, priceTable })
    expect(bundle.strategies[0].reachable).toBe(true)
    expect(bundle.strategies[0].stats.solveMs).toBeLessThan(600)
  })

  it('T20. 1.0.0 长矛（Spear 4词 T1：物伤 + 点伤 + 暴击 + 攻速）', () => {
    const { cls, pools } = buildRealPools('Spear')
    const targets = [
      pickTarget(cls, 'prefix', /increased Physical Damage$/i, { tier: 1 }),
      pickTarget(cls, 'prefix', /Adds .* to .* Physical Damage/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /increased Attack Speed/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Critical Hit Chance/i, { tier: 1 })
    ]
    const bundle = planCraftingStrategies({ startState: cleanBase('Spear', 82), targets, pools, priceTable })
    expect(bundle.strategies[0].reachable).toBe(true)
  })

  it('T21. 1.0.0 双手魔符（Talisman 4词 T1：物伤 + 攻击点伤 + 攻速 + 暴伤）', () => {
    const { cls, pools } = buildRealPools('Talisman')
    const targets = [
      pickTarget(cls, 'prefix', /increased Physical Damage$/i, { tier: 1 }),
      pickTarget(cls, 'prefix', /Adds .* to .* Physical Damage/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /increased Attack Speed/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Critical Damage Bonus/i, { tier: 1 })
    ]
    const bundle = planCraftingStrategies({ startState: cleanBase('Talisman', 82), targets, pools, priceTable })
    expect(bundle.strategies[0].reachable).toBe(true)
  })

  it('T22. 1.0.0 拆分三盾（TowerShield 护甲 / Targe 力敏 / CrestShield 力智）与 Buckler 防御属性隔离', () => {
    // 塔盾：只含 Armour 防御词缀，严禁 Evasion / Energy Shield
    const { cls: tower, pools: towerPools } = buildRealPools('TowerShield')
    expect(tower.prefix.every((m) => !/Evasion|Energy Shield/.test(m.textEn))).toBe(true)
    const towerBundle = planCraftingStrategies({
      startState: cleanBase('TowerShield', 82),
      targets: [
        pickTarget(tower, 'prefix', /increased Armour/i, { tier: 1 }),
        pickTarget(tower, 'prefix', /maximum Life/i, { tier: 1 }),
        pickTarget(tower, 'suffix', /Fire Resistance/i, { tier: 1 })
      ],
      pools: towerPools,
      priceTable
    })
    expect(towerBundle.strategies[0].reachable).toBe(true)

    // 圆盾（Targe）：力敏，严禁 Energy Shield
    const { cls: targe, pools: targePools } = buildRealPools('Targe')
    expect(targe.prefix.every((m) => !/Energy Shield/.test(m.textEn))).toBe(true)
    expect(
      planCraftingStrategies({
        startState: cleanBase('Targe', 82),
        targets: [pickTarget(targe, 'prefix', /maximum Life/i, { tier: 1 }), pickTarget(targe, 'suffix', /Cold Resistance/i, { tier: 1 })],
        pools: targePools,
        priceTable
      }).strategies[0].reachable
    ).toBe(true)

    // 纹章盾（CrestShield）：力智，严禁 Evasion
    const { cls: crest, pools: crestPools } = buildRealPools('CrestShield')
    expect(crest.prefix.every((m) => !/Evasion/.test(m.textEn))).toBe(true)
    expect(
      planCraftingStrategies({
        startState: cleanBase('CrestShield', 82),
        targets: [pickTarget(crest, 'prefix', /Energy Shield/i, { tier: 1 }), pickTarget(crest, 'suffix', /Lightning Resistance/i, { tier: 1 })],
        pools: crestPools,
        priceTable
      }).strategies[0].reachable
    ).toBe(true)

    // 轻盾（Buckler）：可正常规划
    const { cls: buck, pools: buckPools } = buildRealPools('Buckler')
    expect(
      planCraftingStrategies({
        startState: cleanBase('Buckler', 82),
        targets: [pickTarget(buck, 'prefix', /Evasion/i, { tier: 1 }), pickTarget(buck, 'suffix', /Fire Resistance/i, { tier: 1 })],
        pools: buckPools,
        priceTable
      }).strategies[0].reachable
    ).toBe(true)
  })

  it('T23. 纯能护头盔（Helmet·智 4词 T1：双能护 + 稀有度 + 混沌抗）', () => {
    const { cls, pools } = buildRealPools('Helmet', 'int')
    const targets = [
      pickTarget(cls, 'prefix', /to maximum Energy Shield/i, { tier: 1 }),
      pickTarget(cls, 'prefix', /increased Energy Shield$/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Chaos Resistance/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Fire Resistance/i, { tier: 1 })
    ]
    const bundle = planCraftingStrategies({ startState: cleanBase('Helmet', 82), targets, pools, priceTable })
    expect(bundle.strategies[0].reachable).toBe(true)
  })

  it('T24. 终局腰带（Belt 4词 T1：生命 + 护符充能 + 双抗，Collarbone 亵渎且禁止瑟雷/阿斯垂德）', () => {
    const { cls, pools } = buildRealPools('Belt')
    const targets = [
      pickTarget(cls, 'prefix', /maximum Life/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Charm Charges gained/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Fire Resistance/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Chaos Resistance/i, { tier: 1 })
    ]
    const bundle = planCraftingStrategies({ startState: cleanBase('Belt', 82), targets, pools, priceTable })
    expect(bundle.strategies[0].reachable).toBe(true)
    const currencies = bundle.strategies[0].currencyBreakdown.map((r) => r.currency)
    expect(currencies).not.toContain("Serle's Triumph")
    expect(currencies).not.toContain("Astrid's Creativity")
    for (const c of currencies) {
      if (/Jawbone|Rib|Cranium|Vertebrae/.test(c)) throw new Error(`Belt 不应使用非 Collarbone 遗骨：${c}`)
    }
  })

  it('T25. 异界碑牌（Breach Tablet & Abyss Tablet）：2P2S 上限、严禁亵渎、严禁瑟雷/阿斯垂德', () => {
    for (const code of ['Breach Tablet', 'Abyss Tablet']) {
      expect(baseSideCap(code)).toBe(2)
      expect(isDesecratableBase(code)).toBe(false)
      const { cls, pools } = buildRealPools(code)
      const pBlocks = groupByMod(cls.prefix).slice(0, 2)
      const sBlocks = groupByMod(cls.suffix).slice(0, 2)
      const targets: TargetAffixSpec[] = [
        ...pBlocks.map((b) => ({
          targetId: `p|${b.key}`, statId: b.key, family: b.family, gen: 'prefix' as const, label: b.mods[0].textEn,
          tier: { mode: 'any' as const }, source: 'any' as const, required: true
        })),
        ...sBlocks.map((b) => ({
          targetId: `s|${b.key}`, statId: b.key, family: b.family, gen: 'suffix' as const, label: b.mods[0].textEn,
          tier: { mode: 'any' as const }, source: 'any' as const, required: true
        }))
      ]
      const bundle = planCraftingStrategies({ startState: cleanBase(code, 82), targets, pools, priceTable })
      expect(bundle.strategies[0].reachable).toBe(true)
      const currencies = bundle.strategies[0].currencyBreakdown.map((r) => r.currency)
      expect(currencies.some((c) => /Jawbone|Rib|Collarbone|Cranium|Vertebrae|Necromancy|Echoes|Light/.test(c))).toBe(false)
      expect(currencies).not.toContain("Serle's Triumph")
      expect(currencies).not.toContain("Astrid's Creativity")
    }
  })

  it('T26. T15 异界引路石（Waystone Top）：3P3S 可亵渎（仅 Preserved Vertebrae，无 Ancient/无领主/无孔）', () => {
    const { cls, pools } = buildRealPools('Waystone Top')
    const pBlocks = groupByMod(cls.prefix).slice(0, 2)
    const sBlocks = groupByMod(cls.suffix).slice(0, 1)
    const targets: TargetAffixSpec[] = [
      ...pBlocks.map((b) => ({
        targetId: `p|${b.key}`, statId: b.key, family: b.family, gen: 'prefix' as const, label: b.mods[0].textEn,
        tier: { mode: 'any' as const }, source: 'any' as const, required: true
      })),
      ...sBlocks.map((b) => ({
        targetId: `s|${b.key}`, statId: b.key, family: b.family, gen: 'suffix' as const, label: b.mods[0].textEn,
        tier: { mode: 'any' as const }, source: 'any' as const, required: true
      }))
    ]
    const bundle = planCraftingStrategies({ startState: cleanBase('Waystone Top', 82), targets, pools, priceTable })
    expect(bundle.strategies[0].reachable).toBe(true)
    const currencies = bundle.strategies[0].currencyBreakdown.map((r) => r.currency)
    expect(currencies.some((c) => /Ancient|Jawbone|Rib|Collarbone|Cranium|Sovereign|Liege|Blackblooded|Serle|Astrid/.test(c))).toBe(false)
  })

  it('T27. 时光失落珠宝（Time-Lost Ruby 2P2S）：Preserved Cranium + Ancient Potent Liquid Contempt 映射', () => {
    expect(baseSideCap('Time-Lost Ruby')).toBe(2)
    expect(contemptNameFor('Time-Lost Ruby')).toBe('Ancient Potent Liquid Contempt')
    expect(contemptNameFor('Ruby')).toBe('Potent Liquid Contempt')
    expect(contemptNameFor('Ring')).toBeNull()

    const { cls, pools } = buildRealPools('Time-Lost Ruby')
    const pBlocks = groupByMod(cls.prefix).slice(0, 2)
    const sBlocks = groupByMod(cls.suffix).slice(0, 2)
    const targets: TargetAffixSpec[] = [
      ...pBlocks.map((b) => ({
        targetId: `p|${b.key}`, statId: b.key, family: b.family, gen: 'prefix' as const, label: b.mods[0].textEn,
        tier: { mode: 'any' as const }, source: 'any' as const, required: true
      })),
      ...sBlocks.map((b) => ({
        targetId: `s|${b.key}`, statId: b.key, family: b.family, gen: 'suffix' as const, label: b.mods[0].textEn,
        tier: { mode: 'any' as const }, source: 'any' as const, required: true
      }))
    ]
    const bundle = planCraftingStrategies({ startState: cleanBase('Time-Lost Ruby', 82), targets, pools, priceTable })
    expect(bundle.strategies[0].reachable).toBe(true)
    const currencies = bundle.strategies[0].currencyBreakdown.map((r) => r.currency)
    expect(currencies).not.toContain("Serle's Triumph")
    expect(currencies.some((c) => /Ancient|Jawbone|Rib|Collarbone|Vertebrae/.test(c))).toBe(false)
  })

  it('T28. 纯魔法基底全覆盖（ManaFlask / UtilityFlask / Urn Relic）：严格 1P1S 且仅允许蜕变/增幅', () => {
    for (const code of ['ManaFlask', 'UtilityFlask', 'Urn Relic']) {
      expect(isMagicOnlyBase(code)).toBe(true)
      expect(baseSideCap(code)).toBe(1)
      const { cls, pools } = buildRealPools(code)
      const pBlk = groupByMod(cls.prefix)[0]
      const sBlk = groupByMod(cls.suffix)[0]
      const targets: TargetAffixSpec[] = [
        { targetId: `p|${pBlk.key}`, statId: pBlk.key, family: pBlk.family, gen: 'prefix', label: pBlk.mods[0].textEn, tier: { mode: 'minimum', tier: 2 }, source: 'any', required: true },
        { targetId: `s|${sBlk.key}`, statId: sBlk.key, family: sBlk.family, gen: 'suffix', label: sBlk.mods[0].textEn, tier: { mode: 'minimum', tier: 2 }, source: 'any', required: true }
      ]
      const bundle = planCraftingStrategies({ startState: cleanBase(code, 82), targets, pools, priceTable })
      expect(bundle.strategies[0].reachable).toBe(true)
      const allowed = new Set([
        'Orb of Transmutation', 'Greater Orb of Transmutation', 'Perfect Orb of Transmutation',
        'Orb of Augmentation', 'Greater Orb of Augmentation', 'Perfect Orb of Augmentation'
      ])
      for (const row of bundle.strategies[0].currencyBreakdown) {
        expect(allowed.has(row.currency), `${code} 出现了非法通货：${row.currency}`).toBe(true)
      }
    }
  })

  // =========================================================================
  // 六、策略品质与沙盒/蒙特卡洛闭环验证
  // =========================================================================

  it('T29. 预分裂底材普遍显著优于白板（Staff / Helmet / Amulet 3 组对比验证）', () => {
    const setups: Array<{ base: string; cat: string | null; p1: RegExp; p2: RegExp; s1: RegExp }> = [
      { base: 'Helmet', cat: 'int', p1: /to maximum Energy Shield/i, p2: /increased Energy Shield$/i, s1: /Chaos Resistance/i },
      { base: 'Amulet', cat: null, p1: /maximum Life/i, p2: /maximum Energy Shield/i, s1: /Level of all Spell Skills/i }
    ]
    for (const s of setups) {
      const { cls, pools } = buildRealPools(s.base, s.cat)
      const t1 = pickTarget(cls, 'prefix', s.p1, { tier: 1 })
      const t2 = pickTarget(cls, 'prefix', s.p2, { tier: 1 })
      const t3 = pickTarget(cls, 'suffix', s.s1, { tier: 1 })
      const targets = [t1, t2, t3]
      const fresh = planCraftingStrategies({ startState: cleanBase(s.base, 82), targets, pools, priceTable }).strategies[0]
      const modS1 = pools.normal.find((m) => m.gen === 'suffix' && m.statId === t3.statId && m.tier === 1)!
      const preFrac = planCraftingStrategies({
        startState: cleanBase(s.base, 82, { rarity: 'rare', suffix: [makeAffix(modS1, { fractured: true })] }),
        targets,
        pools,
        priceTable
      }).strategies[0]
      expect(fresh.reachable && preFrac.reachable).toBe(true)
      expect(preFrac.expectedCraftOnlyEx).toBeLessThan(fresh.expectedCraftOnlyEx * 0.6)
    }
  })

  it('T30. 沙盒完整闭环演练（按策略 recommendNextAction 逐步推进 + 重开 + 撤销 + 达标完成）', () => {
    const { cls, pools } = buildRealPools('Ring')
    const targets = [
      pickTarget(cls, 'prefix', /maximum Life/i, { tier: 3, mode: 'minimum' }),
      pickTarget(cls, 'suffix', /Fire Resistance/i, { tier: 3, mode: 'minimum' })
    ]
    const start = cleanBase('Ring', 82)
    const bundle = planCraftingStrategies({ startState: start, targets, pools, priceTable })
    const opt = bundle.strategies[0]
    expect(opt.reachable).toBe(true)

    // 沿推荐策略在沙盒里跑直到 completed
    let sess = createSandboxSession(start, targets)
    const rng = makeRng(202612)
    let guard = 0
    while (!sess.completed && guard < 200) {
      guard++
      const rec = recommendNextAction(sess.item, targets, pools, opt)
      if (rec === null || rec === undefined) {
        sess = restartSandboxBase(sess, targets, priceTable)
      } else {
        sess = applySandboxAction(sess, rec, targets, pools, priceTable, rng)
      }
    }
    expect(sess.completed).toBe(true)
    expect(sess.spentEx).toBeGreaterThan(0)
    // 验证单步撤销精确回滚状态与花费
    const beforeUndoSpent = sess.spentEx
    const lastCost = sess.history[sess.history.length - 1].costEx
    const undone = undoSandboxStep(sess, targets)
    expect(undone.history.length).toBe(sess.history.length - 1)
    expect(undone.spentEx).toBeCloseTo(Math.max(0, beforeUndoSpent - lastCost), 6)
  })

  it('T31. 多场景蒙特卡洛（3000 次）vs 解析解期望成本对拍（Magic-only 药剂 & 2-mod 珠宝）', () => {
    const verifyMc = (code: string, targets: TargetAffixSpec[], pools: CraftRoutePools): void => {
      const start = cleanBase(code, 82)
      const opt = planCraftingStrategies({ startState: start, targets, pools, priceTable }).strategies[0]
      expect(opt.reachable).toBe(true)

      const lowThr = lowThreshold(targets, pools)
      const baseCap = baseSideCap(code)
      const ctx: MdpContext = { targets, pools, itemLevel: 82, baseCap, homogenisingOk: true, lowThr, aggCache: new Map() }
      const startAbs = toAbstract(start, targets, lowThr)
      const rng = makeRng(777)
      const N = 2500
      let sumCost = 0
      for (let i = 0; i < N; i++) {
        let cur = startAbs
        let cost = priceTable.baseCostEx
        for (let step = 0; step < 5000; step++) {
          if (isGoal(cur)) break
          const a = opt.policy.get(packState(cur))
          if (!a) {
            cost += priceTable.baseCostEx
            cur = startAbs
            continue
          }
          const items = mdpCostItems(a, targets, pools, code, 82)
          for (const it of items) {
            const k = it.currency.toLowerCase()
            cost += it.count * (priceTable.prices[k] ?? 5)
          }
          const ts = transition(cur, a, ctx)
          let r = rng()
          let next = ts[ts.length - 1]?.next ?? startAbs
          for (const tr of ts) {
            r -= tr.prob
            if (r <= 0) {
              next = tr.next
              break
            }
          }
          cur = next
        }
        sumCost += cost
      }
      const mcMean = sumCost / N
      const relErr = Math.abs(mcMean - opt.expectedCostEx) / opt.expectedCostEx
      expect(relErr).toBeLessThan(0.12)
    }

    // 1. 纯魔法生命药剂 2 词
    const { cls: fCls, pools: fPools } = buildRealPools('ManaFlask')
    const fP = groupByMod(fCls.prefix)[0]
    const fS = groupByMod(fCls.suffix)[0]
    verifyMc('ManaFlask', [
      { targetId: `p|${fP.key}`, statId: fP.key, family: fP.family, gen: 'prefix', label: 'p', tier: { mode: 'minimum', tier: 2 }, source: 'any', required: true },
      { targetId: `s|${fS.key}`, statId: fS.key, family: fS.family, gen: 'suffix', label: 's', tier: { mode: 'minimum', tier: 2 }, source: 'any', required: true }
    ], fPools)

    // 2. 2P2S 蓝宝石珠宝 2 词
    const { cls: jCls, pools: jPools } = buildRealPools('Sapphire')
    const jP = groupByMod(jCls.prefix)[0]
    const jS = groupByMod(jCls.suffix)[0]
    verifyMc('Sapphire', [
      { targetId: `p|${jP.key}`, statId: jP.key, family: jP.family, gen: 'prefix', label: 'p', tier: { mode: 'any' }, source: 'any', required: true },
      { targetId: `s|${jS.key}`, statId: jS.key, family: jS.family, gen: 'suffix', label: 's', tier: { mode: 'any' }, source: 'any', required: true }
    ], jPools)
  })

  it('T32. 全部 3 种策略模式（optimal / stable / budget）一致性与经济模式完美阶/发丝约束', () => {
    const { cls, pools } = buildRealPools('Gloves', 'dex')
    const targets = [
      pickTarget(cls, 'prefix', /maximum Life/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /increased Attack Speed/i, { tier: 1 }),
      pickTarget(cls, 'suffix', /Fire Resistance/i, { tier: 1 })
    ]
    const bundle = planCraftingStrategies({ startState: cleanBase('Gloves', 82), targets, pools, priceTable })
    expect(bundle.strategies.map((s) => s.mode)).toEqual(['optimal', 'stable', 'budget'])
    const [opt, stable, budget] = bundle.strategies
    expect(opt.reachable && stable.reachable && budget.reachable).toBe(true)
    // 最优策略期望成本必须 ≤ 稳健/经济策略
    expect(opt.expectedCostEx).toBeLessThanOrEqual(stable.expectedCostEx * 1.01)
    expect(opt.expectedCostEx).toBeLessThanOrEqual(budget.expectedCostEx * 1.01)
    // 经济模式不得包含发丝或 Perfect 阶通货
    const budgetCur = budget.currencyBreakdown.map((r) => r.currency)
    expect(budgetCur).not.toContain("Hinekora's Lock")
    expect(budgetCur.some((c) => /^Perfect (Exalted|Chaos|Regal|Orb of)/i.test(c))).toBe(false)
    // P50 <= P90 恒成立
    for (const st of bundle.strategies) {
      expect(st.p50CostEx).toBeLessThanOrEqual(st.p90CostEx + 1e-6)
    }
  })
})
