/**
 * 渲染层做装词缀池装配共享工具（单源复用，供 CraftSimView / 盈利推荐 / 实操 HUD 共用）。
 * author: wangjie
 */
import {
  craftClassByCode,
  effectiveDefSet,
  filterModsByCategory,
  groupByMod,
  groupTitle,
  isArmourVariantClass,
  modKey,
  tagFor,
  weightFor,
  weightsBaseFor,
  type CraftClass,
  type CraftMod
} from '../modifier/craft'
import type { DisplayLang } from '../modifier/match'
import type {
  CraftRoutePools,
  Gen,
  ParserModEntry,
  SolEssence,
  SolMod,
  SolSocket,
  TargetAffixSpec,
  WorkshopModTemplate,
  WorkshopRecipeTemplate
} from '@shared/craft-solver'
import { generateBatchStashRegex } from '@shared/craft-solver'
import type { CraftHudSession } from '@shared/workshop'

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

const essenceRoot = (name: string): string => name.replace(/^(Lesser|Greater|Perfect)\s+/i, '').trim()

/** 将基底的精华表解析为求解器 SolEssence[]（含防具/盾牌/法器增强精华到各防御变体 DefencesPercent 的精确映射）。 */
export function buildEssencePoolEntries(cls: CraftClass): SolEssence[] {
  const statFamily = new Map<string, string>()
  for (const x of [...cls.prefix, ...cls.suffix]) if (x.statId) statFamily.set(x.statId, x.family)
  const rootFamily = new Map<string, string>()
  for (const e of cls.essence) {
    const f = e.statId ? statFamily.get(e.statId) : undefined
    if (f) rootFamily.set(essenceRoot(e.essenceName), f)
  }
  const essFamily = (e: { statId: string | null; essenceName: string }): string | null =>
    (e.statId && statFamily.get(e.statId)) || rootFamily.get(essenceRoot(e.essenceName)) || null

  const out: SolEssence[] = []
  for (const e of cls.essence) {
    const sideMods = e.gen === 'prefix' ? cls.prefix : cls.suffix
    const exact = sideMods.find((m) => m.textEn === e.textEn)
    if (exact) {
      out.push({
        statId: e.statId ?? modKey(exact),
        gen: e.gen,
        essenceName: e.essenceName,
        isPerfect: e.isPerfect,
        removes: e.removes,
        family: essFamily(e) ?? exact.family ?? null,
        tier: exact.tier
      })
      continue
    }
    // 增强精华（Lesser/Normal/Greater Essence of Enhancement）在防具/盾牌/法器上写合并三防文案，
    // 实际归属 DefencesPercent 族并按同数值区间对齐当前防具变体的精确 statId 与 T 阶（头/鞋/手/法器 T3，胸甲/盾 T4）。
    const rangePrefix = e.textEn.match(/^\([^)]+\)%/)?.[0] ?? null
    if (
      e.gen === 'prefix' &&
      !e.isPerfect &&
      rangePrefix &&
      /increased Armour, Evasion and Energy Shield$/i.test(e.textEn)
    ) {
      const defMatches = sideMods.filter((m) => m.family === 'DefencesPercent' && m.textEn.startsWith(rangePrefix))
      if (defMatches.length) {
        const seen = new Set<string>()
        for (const m of defMatches) {
          const sk = modKey(m)
          if (seen.has(sk)) continue
          seen.add(sk)
          out.push({
            statId: sk,
            gen: e.gen,
            essenceName: e.essenceName,
            isPerfect: e.isPerfect,
            removes: e.removes,
            family: 'DefencesPercent',
            tier: m.tier
          })
        }
        continue
      }
    }
    out.push({
      statId: e.statId,
      gen: e.gen,
      essenceName: e.essenceName,
      isPerfect: e.isPerfect,
      removes: e.removes,
      family: essFamily(e),
      tier: null
    })
  }
  return out
}

/** 按基底 + 防具变体过滤并重算连续 T 阶，返回求解词缀池与剪贴板解析词缀池。 */
export function buildCraftClassPools(
  code: string,
  category: string | null = null
): { cls: CraftClass; pools: CraftRoutePools; parserPool: ParserModEntry[] } | null {
  const raw = craftClassByCode.get(code)
  if (!raw) return null
  const allowed = effectiveDefSet(raw.code, isArmourVariantClass(raw.code) ? category : null)
  const filt = (mods: CraftMod[]): CraftMod[] => reTierMods(allowed ? filterModsByCategory(mods, allowed) : mods)
  const cls: CraftClass = {
    ...raw,
    prefix: filt(raw.prefix),
    suffix: filt(raw.suffix),
    desecrated: { prefix: filt(raw.desecrated.prefix), suffix: filt(raw.desecrated.suffix) }
  }

  const weightsBase = weightsBaseFor(raw.code, category)
  const vals = new Set<number>()
  let hasReal = false
  for (const gen of ['prefix', 'suffix'] as const) {
    for (const x of cls[gen]) {
      const w = (weightsBase ? weightFor(weightsBase, gen, x.textEn, x.tier) : null) ?? x.weight
      vals.add(w)
      if (w > 1) hasReal = true
    }
  }
  const weighted = hasReal && vals.size > 1
  const wOf = (gen: Gen, x: CraftMod): number =>
    weighted ? ((weightsBase ? weightFor(weightsBase, gen, x.textEn, x.tier) : null) ?? x.weight) : 1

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

  const essence = buildEssencePoolEntries(cls)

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
  const parserPool: ParserModEntry[] = [
    ...toParser('prefix', cls.prefix, false),
    ...toParser('suffix', cls.suffix, false),
    ...toParser('prefix', cls.desecrated.prefix, true),
    ...toParser('suffix', cls.desecrated.suffix, true)
  ]

  return {
    cls,
    pools: {
      normal: [...norm('prefix'), ...norm('suffix')],
      desecrated: [...desec('prefix'), ...desec('suffix')],
      essence,
      socket
    },
    parserPool
  }
}

/** 将盈利选品模板的词缀列表解析为真实 TargetAffixSpec[] 与锚点词缀。 */
export function resolveWorkshopRecipeTargets(
  tpl: WorkshopRecipeTemplate,
  cls: CraftClass,
  lang: DisplayLang
): { targets: TargetAffixSpec[]; anchor: TargetAffixSpec | null; targetKeys: string[]; rowTier: Record<string, number> } {
  const targets: TargetAffixSpec[] = []
  const targetKeys: string[] = []
  const rowTier: Record<string, number> = {}
  let anchor: TargetAffixSpec | null = null

  const findMod = (m: WorkshopModTemplate): ReturnType<typeof groupByMod>[number] | undefined => {
    const list = m.desecrated
      ? m.gen === 'prefix'
        ? cls.desecrated.prefix
        : cls.desecrated.suffix
      : m.gen === 'prefix'
        ? cls.prefix
        : cls.suffix
    const groups = groupByMod(list)
    const re = m.textPattern ? new RegExp(m.textPattern, 'i') : null
    return groups.find((g) => {
      if (m.family && g.family !== m.family) return false
      if (re && !g.mods.some((x) => re.test(x.textEn))) return false
      return true
    })
  }

  for (const m of tpl.mods) {
    const hit = findMod(m)
    if (!hit) continue
    const key = `${m.gen}|${hit.key}`
    const bestTier = Math.min(...hit.mods.map((x) => x.tier))
    const tier = Math.max(bestTier, m.tier)
    const spec: TargetAffixSpec = {
      targetId: key,
      statId: hit.statId ?? hit.key,
      family: hit.family,
      gen: m.gen,
      label: groupTitle(hit.mods, lang),
      tier: { mode: 'minimum', tier },
      source: m.desecrated ? 'desecrated' : 'any',
      required: true
    }
    targets.push(spec)
    targetKeys.push(key)
    rowTier[key] = tier
    if (m.anchor) anchor = spec
  }

  return { targets, anchor, targetKeys, rowTier }
}

/** 根据基底与目标词缀快速构造实操 HUD 会话对象（含中英文批量洗底正则）。 */
export function buildHudSessionFromTargets(opts: {
  recipeName: string
  baseCode: string
  armourCat: string | null
  itemLevel: number
  divinePrice: number
  baseCostEx: number
  sellPriceEx: number
  salvageValueEx: number
  targets: TargetAffixSpec[]
  defaultNextAction: string
  defaultNextMeta: string
}): CraftHudSession {
  const built = buildCraftClassPools(opts.baseCode, opts.armourCat)
  const regexInputs = opts.targets.map((tg) => {
    const list = built ? (tg.gen === 'prefix' ? built.cls.prefix : built.cls.suffix) : []
    const tTier = tg.tier.tier ?? 1
    const mod = list.find((m) => m.family === tg.family && m.tier <= tTier) ?? list.find((m) => m.family === tg.family)
    return {
      modName: mod?.name ?? null,
      textEn: mod?.textEn ?? tg.label,
      textTw: mod?.textTw ?? null
    }
  })
  const rxEn = generateBatchStashRegex(regexInputs, 'en').regex
  const rxTw = generateBatchStashRegex(regexInputs, 'tw').regex

  return {
    active: true,
    recipeName: opts.recipeName,
    baseCode: opts.baseCode,
    armourCat: opts.armourCat,
    itemLevel: opts.itemLevel,
    divinePrice: opts.divinePrice,
    baseCostEx: opts.baseCostEx,
    sellPriceEx: opts.sellPriceEx,
    salvageValueEx: opts.salvageValueEx,
    spentEx: 0,
    stepCount: 0,
    targets: opts.targets.map((tg) => ({
      targetId: tg.targetId,
      statId: tg.statId,
      family: tg.family,
      gen: tg.gen,
      tier: tg.tier.tier ?? 1,
      label: tg.label
    })),
    defaultNextAction: opts.defaultNextAction,
    defaultNextMeta: opts.defaultNextMeta,
    batchRegexEn: rxEn,
    batchRegexTw: rxTw
  }
}
