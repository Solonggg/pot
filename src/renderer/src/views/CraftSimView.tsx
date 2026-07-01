/**
 * 模拟做装：左侧按基底/类别列出可选词缀（点击词条切换目标，默认 T1，可标记底材词缀）；
 * 右侧「自动做装方案」基于真实词缀权重的精确概率求解（happy-path 状态搜索，参考 pyoe2-craftpath）。
 * 护甲类基底按 力量/敏捷/智慧 属性类别筛选词缀池（避免护甲基底误出闪避/能量护盾）。
 * author: wangjie
 */
import { useEffect, useMemo, useState } from 'react'
import {
  craftClassByCode, CRAFT_GROUPS, groupByMod, modKey, weightsBaseFor, weightFor, tagFor, targetsConflict, familyTitle, currencyName, modText, type CraftClass, type CraftMod
} from '../lexicon/craft'
import { pick } from '../lexicon/labels'
import type { DisplayLang } from '../lexicon/match'
import {
  analyzeTargets, craftFeasibility, evaluatePoolHit, solveCraftRoutes, solveGuaranteedPlan, solveMdp, extractPlan, extractTopPlans, MDP_CURRENCY,
  type CraftAffixInstance, type CraftItemState, type CraftRoute, type CraftRoutePools, type Gen, type SolEssence, type SolMod, type SolSocket, type TargetAffixSpec
} from '@shared/craft-solver'
import { formatPrice } from '@shared/prices'
import { iconSrc } from '../lib/icon'
import { useAppStore } from '../store'
import { t } from '../i18n'

const ARMOUR_CLASSES = new Set(['Body Armour', 'Helmet', 'Gloves', 'Boots', 'Shield', 'Buckler'])
interface Category { id: string; label: { cn: string; tw: string; en: string }; def: string[] }
const CATEGORIES: Category[] = [
  { id: 'str', label: { cn: '力量', tw: '力量', en: 'Str' }, def: ['armour'] },
  { id: 'dex', label: { cn: '敏捷', tw: '敏捷', en: 'Dex' }, def: ['evasion'] },
  { id: 'int', label: { cn: '智慧', tw: '智慧', en: 'Int' }, def: ['es'] },
  { id: 'str_dex', label: { cn: '力敏', tw: '力敏', en: 'Str/Dex' }, def: ['armour', 'evasion'] },
  { id: 'str_int', label: { cn: '力智', tw: '力智', en: 'Str/Int' }, def: ['armour', 'es'] },
  { id: 'dex_int', label: { cn: '敏智', tw: '敏智', en: 'Dex/Int' }, def: ['evasion', 'es'] }
]
function modDefenceStats(text: string): string[] {
  const s: string[] = []
  if (/Armour/.test(text)) s.push('armour')
  if (/Evasion/.test(text)) s.push('evasion')
  if (/Energy Shield/.test(text)) s.push('es')
  return s
}
function filterModsByCategory(mods: CraftMod[], allowed: Set<string>): CraftMod[] {
  return mods.filter((m) => { const ds = modDefenceStats(m.textEn); return ds.length === 0 || ds.every((d) => allowed.has(d)) })
}
// 重新按 family 推导 T 阶：同 family 按 ilvl 降序连续编号 1..N（修正合并 family 导致的非连续/错误 T 阶）
function reTierMods(mods: CraftMod[]): CraftMod[] {
  const byKey = new Map<string, CraftMod[]>()
  for (const m of mods) { const k = modKey(m); const l = byKey.get(k); if (l) l.push(m); else byKey.set(k, [m]) }
  const out: CraftMod[] = []
  for (const list of byKey.values()) {
    [...list].sort((a, b) => b.ilvl - a.ilvl || b.weight - a.weight).forEach((m, i) => out.push({ ...m, tier: i + 1 }))
  }
  return out
}
function filteredClass(cls: CraftClass, category: string | null): CraftClass {
  const allowed = (category && ARMOUR_CLASSES.has(cls.code)) ? new Set(CATEGORIES.find((c) => c.id === category)?.def ?? []) : null
  const f = (mods: CraftMod[]): CraftMod[] => reTierMods(allowed ? filterModsByCategory(mods, allowed) : mods)
  return {
    ...cls,
    prefix: f(cls.prefix), suffix: f(cls.suffix),
    desecrated: { prefix: f(cls.desecrated.prefix), suffix: f(cls.desecrated.suffix) }
  }
}

const essenceRoot = (name: string): string => name.replace(/^(Lesser|Greater|Perfect)\s+/i, '').trim()

function solverPools(cls: CraftClass, weightsBase: string | null): CraftRoutePools {
  const norm = (gen: Gen): SolMod[] => (gen === 'prefix' ? cls.prefix : cls.suffix).map((x) => ({ statId: modKey(x), family: x.family, gen, tier: x.tier, ilvl: x.ilvl, weight: weightFor(weightsBase, gen, x.textEn, x.tier) ?? x.weight, tags: tagFor(x.statId, x.family) }))
  const desec = (gen: Gen): SolMod[] => (gen === 'prefix' ? cls.desecrated.prefix : cls.desecrated.suffix).map((x) => ({ statId: modKey(x), family: x.family, gen, tier: x.tier, ilvl: x.ilvl, weight: weightFor(weightsBase, gen, x.textEn, x.tier) ?? x.weight, tags: tagFor(x.statId, x.family) }))
  const statFamily = new Map<string, string>()
  for (const x of [...cls.prefix, ...cls.suffix]) if (x.statId) statFamily.set(x.statId, x.family)
  const rootFamily = new Map<string, string>()
  for (const e of cls.essence) { const f = e.statId ? statFamily.get(e.statId) : undefined; if (f) rootFamily.set(essenceRoot(e.essenceName), f) }
  const essFamily = (e: { statId: string | null; essenceName: string }): string | null => (e.statId && statFamily.get(e.statId)) || rootFamily.get(essenceRoot(e.essenceName)) || null
  return {
    normal: [...norm('prefix'), ...norm('suffix')],
    desecrated: [...desec('prefix'), ...desec('suffix')],
    essence: cls.essence.map((e): SolEssence => ({ statId: e.statId, gen: e.gen, essenceName: e.essenceName, isPerfect: e.isPerfect, removes: e.removes, family: essFamily(e) })),
    socket: cls.socketable.map((s): SolSocket => ({ statId: s.statId, name: s.name }))
  }
}

const CUR_DESC: Record<string, string> = {
  'Orb of Transmutation': 'craftsim.desc.transmute', 'Orb of Augmentation': 'craftsim.desc.augment', 'Regal Orb': 'craftsim.desc.regal',
  'Orb of Alchemy': 'craftsim.desc.alchemy', 'Exalted Orb': 'craftsim.desc.exalt', 'Greater Exalted Orb': 'craftsim.desc.greaterExalt',
  'Perfect Exalted Orb': 'craftsim.desc.perfectExalt', 'Chaos Orb': 'craftsim.desc.chaos', 'Orb of Annulment': 'craftsim.desc.annul',
  'Fracturing Orb': 'craftsim.desc.fracture', 'Abyssal Bone': 'craftsim.desc.desecrate'
}
function currencyDesc(en: string, lang: DisplayLang): string {
  if (en.includes('Perfect Essence')) return t('craftsim.desc.perfectEssence', lang)
  if (en.includes('Essence')) return t('craftsim.desc.essence', lang)
  if (en.startsWith('Omen of')) {
    if (en.includes('Greater Exaltation')) return t('craftsim.desc.omenGreaterExalt', lang)
    if (en.includes('Sinistral Exaltation')) return t('craftsim.desc.omenExaltPre', lang)
    if (en.includes('Dextral Exaltation')) return t('craftsim.desc.omenExaltSuf', lang)
    if (en.includes('Sinistral Erasure')) return t('craftsim.desc.omenErasePre', lang)
    if (en.includes('Dextral Erasure')) return t('craftsim.desc.omenEraseSuf', lang)
    if (en.includes('Sinistral Annulment')) return t('craftsim.desc.omenAnnulPre', lang)
    if (en.includes('Dextral Annulment')) return t('craftsim.desc.omenAnnulSuf', lang)
    if (en.includes('Sinistral Crystallisation')) return t('craftsim.desc.omenCrystalPre', lang)
    if (en.includes('Dextral Crystallisation')) return t('craftsim.desc.omenCrystalSuf', lang)
    if (en === 'Omen of Light') return t('craftsim.desc.omenLight', lang)
    if (en.includes('Whittling')) return t('craftsim.desc.omenWhittle', lang)
  }
  return CUR_DESC[en] ? t(CUR_DESC[en], lang) : ''
}

const tiersFor = (mods: CraftMod[]): number[] => [...new Set(mods.map((m) => m.tier))].sort((a, b) => a - b)

interface FamInfo { key: string; gen: Gen; family: string; statId: string; mods: CraftMod[]; label: string; bestTier: number; hasEssence: boolean; hasDesec: boolean; desecOnly: boolean; essTier: Map<number, string>; desTier: Set<number> }

function buildStart(code: string, itemLevel: number, existing: CraftAffixInstance[]): CraftItemState {
  const prefix = existing.filter((a) => a.gen === 'prefix')
  const suffix = existing.filter((a) => a.gen === 'suffix')
  const n = prefix.length + suffix.length
  const rarity: CraftItemState['rarity'] = n === 0 ? 'normal' : (prefix.length <= 1 && suffix.length <= 1 && n <= 2 ? 'magic' : 'rare')
  return { baseCode: code, itemLevel, rarity, corrupted: false, prefix, suffix, sockets: [], craftedUsed: false, desecratedUsed: false }
}

const ILVL_PRESETS = [70, 75, 80, 81, 82]

// 模块级暂存：离开"模拟做装"再回来时保留已选基底/类别/物等/目标（组件卸载不丢）
const persisted: { code: string | null; category: string | null; ilvl: number; rowTier: Record<string, number>; targetKeys: string[]; existingKeys: string[] } =
  { code: null, category: null, ilvl: 82, rowTier: {}, targetKeys: [], existingKeys: [] }

export function CraftSimView({ lang }: { lang: DisplayLang }): JSX.Element {
  const league = useAppStore((s) => s.league)
  const [code, setCode] = useState<string | null>(persisted.code)
  const [category, setCategory] = useState<string | null>(persisted.category)
  const [ilvl, setIlvl] = useState(persisted.ilvl)
  const [rowTier, setRowTier] = useState<Record<string, number>>(persisted.rowTier)
  const [targetKeys, setTargetKeys] = useState<string[]>(persisted.targetKeys)
  const [existingKeys, setExistingKeys] = useState<string[]>(persisted.existingKeys)
  const [prices, setPrices] = useState<Record<string, number>>({})
  const [icons, setIcons] = useState<Record<string, string>>({})
  const [divine, setDivine] = useState(1)
  useEffect(() => { persisted.code = code; persisted.category = category; persisted.ilvl = ilvl; persisted.rowTier = rowTier; persisted.targetKeys = targetKeys; persisted.existingKeys = existingKeys })

  const rawSel = code ? craftClassByCode.get(code) ?? null : null
  const needsCategory = !!rawSel && ARMOUR_CLASSES.has(rawSel.code)
  const sel = useMemo(() => (rawSel ? filteredClass(rawSel, category) : null), [rawSel, category])
  const weightsBase = useMemo(() => (rawSel ? weightsBaseFor(rawSel.code, category) : null), [rawSel, category])
  const pools = useMemo(() => (sel ? solverPools(sel, weightsBase) : null), [sel, weightsBase])
  const ready = !!sel && (!needsCategory || !!category)

  const labelOf = (c: string): string => { const cl = craftClassByCode.get(c); return cl ? pick(lang, cl.label.en, cl.label.tw, cl.label.cn) : c }

  const famByKey = useMemo(() => {
    const m = new Map<string, FamInfo>()
    if (!sel || !ready) return m
    // 精华覆盖的 stat/family（普通精华 statId 直配，完美精华按同名词根回推 family）
    const statFamily = new Map<string, string>()
    for (const x of [...sel.prefix, ...sel.suffix]) if (x.statId) statFamily.set(x.statId, x.family)
    const rootFam = new Map<string, string>()
    for (const e of sel.essence) { if (e.statId && statFamily.has(e.statId)) rootFam.set(essenceRoot(e.essenceName), statFamily.get(e.statId)!) }
    const essStat = new Set<string>(); const essFam = new Set<string>()
    for (const e of sel.essence) { if (e.statId) essStat.add(e.statId); const f = rootFam.get(essenceRoot(e.essenceName)); if (f) essFam.add(f) }
    const desFam = new Set<string>([...sel.desecrated.prefix, ...sel.desecrated.suffix].map((x) => x.family))
    const hasEss = (statId: string, family: string): boolean => essStat.has(statId) || essFam.has(family)
    // 精华绑定到具体 T 阶：用精华产出的数值范围(textEn)精确匹配该 family 各阶
    const essTierOf = (statId: string, gen: Gen, mods: CraftMod[]): Map<number, string> => {
      const mm = new Map<number, string>()
      for (const e of sel.essence) { if (e.gen === gen && e.statId === statId) { const md = mods.find((x) => x.textEn === e.textEn); if (md) mm.set(md.tier, e.essenceName) } }
      return mm
    }
    // 渎灵可做的 T 阶：用渎灵池(textEn)匹配该 family 各阶
    const desTierOf = (statId: string, family: string, gen: Gen, mods: CraftMod[]): Set<number> => {
      const set = new Set<number>()
      const pool = gen === 'prefix' ? sel.desecrated.prefix : sel.desecrated.suffix
      for (const dm of pool) { if (dm.statId === statId || dm.family === family) { const md = mods.find((x) => x.textEn === dm.textEn); if (md) set.add(md.tier) } }
      return set
    }

    for (const gen of ['prefix', 'suffix'] as Gen[]) {
      for (const f of groupByMod(gen === 'prefix' ? sel.prefix : sel.suffix)) {
        const statId = f.statId ?? f.key
        m.set(`${gen}|${f.key}`, { key: `${gen}|${f.key}`, gen, family: f.family, statId, mods: f.mods, label: familyTitle(f.mods, lang), bestTier: tiersFor(f.mods)[0] ?? 1, hasEssence: hasEss(statId, f.family), hasDesec: desFam.has(f.family), desecOnly: false, essTier: essTierOf(statId, gen, f.mods), desTier: desTierOf(statId, f.family, gen, f.mods) })
      }
      // 亵渎独有词缀（普通池没有的）补进选择列表
      for (const f of groupByMod(gen === 'prefix' ? sel.desecrated.prefix : sel.desecrated.suffix)) {
        const statId = f.statId ?? f.key
        const key = `${gen}|${f.key}`
        const exist = m.get(key)
        if (exist) { exist.hasDesec = true; continue }
        m.set(key, { key, gen, family: f.family, statId, mods: f.mods, label: familyTitle(f.mods, lang), bestTier: tiersFor(f.mods)[0] ?? 1, hasEssence: hasEss(statId, f.family), hasDesec: true, desecOnly: true, essTier: essTierOf(statId, gen, f.mods), desTier: desTierOf(statId, f.family, gen, f.mods) })
      }
    }
    return m
  }, [sel, ready, lang])
  const preFams = useMemo(() => [...famByKey.values()].filter((f) => f.gen === 'prefix'), [famByKey])
  const sufFams = useMemo(() => [...famByKey.values()].filter((f) => f.gen === 'suffix'), [famByKey])
  const tierOf = (info: FamInfo): number => rowTier[info.key] ?? info.bestTier

  const makeExisting = (info: FamInfo, tier: number): CraftAffixInstance => {
    const mod = info.mods.find((x) => x.tier === tier) ?? info.mods[0]
    return { instanceId: `exist-${info.key}`, statId: info.statId, family: info.family, gen: info.gen, tier, ilvl: mod.ilvl, weight: mod.weight, source: 'normal', fractured: false, crafted: false, corrupted: false, label: mod.textEn }
  }
  const targets = useMemo<TargetAffixSpec[]>(() => targetKeys.map((k): TargetAffixSpec | null => {
    const info = famByKey.get(k); if (!info) return null
    return { targetId: k, statId: info.statId, family: info.family, gen: info.gen, label: info.label, tier: { mode: 'minimum', tier: rowTier[k] ?? info.bestTier }, source: 'any', required: true }
  }).filter((x): x is TargetAffixSpec => !!x), [targetKeys, famByKey, rowTier])
  const existingAffixes = useMemo<CraftAffixInstance[]>(() => existingKeys.map((k) => { const info = famByKey.get(k); return info ? makeExisting(info, rowTier[k] ?? info.bestTier) : null }).filter((x): x is CraftAffixInstance => !!x), [existingKeys, famByKey, rowTier])
  const startState = useMemo(() => buildStart(sel?.code ?? '', ilvl, existingAffixes), [sel, ilvl, existingAffixes])

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const meta = await window.pot.prices.meta()
        const lg = meta.leagues.find((l) => l.value === league) ?? meta.leagues.find((l) => l.isCurrent)
        if (lg) setDivine(lg.divinePrice || 1)
        const map: Record<string, number> = {}
        const ic: Record<string, string> = {}
        for (const cat of meta.currency) {
          const snap = await window.pot.prices.list(league, 'currency', cat.apiId)
          for (const e of snap.entries) { map[e.name] = e.currentPrice; if (e.iconUrl) ic[e.name] = e.iconUrl }
        }
        if (alive) { setPrices(map); setIcons(ic) }
      } catch { /* 价格失败不阻断 */ }
    })()
    return () => { alive = false }
  }, [league])

  const feasibility = useMemo(() => (pools && targets.length ? craftFeasibility(targets, pools, ilvl) : null), [pools, targets, ilvl])
  const exclusionReasons = useMemo(() => {
    const fams = targetKeys.map((k) => famByKey.get(k)).filter((x): x is FamInfo => !!x)
    const out: string[] = []
    for (let i = 0; i < fams.length; i++) for (let j = i + 1; j < fams.length; j++) {
      if (targetsConflict(fams[i].mods[0].textEn, fams[j].mods[0].textEn)) out.push(t('craftsim.exclusionConflict', lang, { a: fams[i].label, b: fams[j].label }))
    }
    return out
  }, [targetKeys, famByKey, lang])
  const result = useMemo(() => {
    if (!pools || !targets.length || !feasibility?.legal) return null
    return solveCraftRoutes({ state: startState, targets, pools }, { topN: 6, maxDepth: 8, beamWidth: 160 })
  }, [pools, targets, startState, feasibility])
  const analysis = useMemo(() => (targets.length ? analyzeTargets(startState, targets) : null), [startState, targets])
  const satisfiedIds = new Set(analysis?.satisfied.map((s) => s.targetId))

  const routeCost = (route: CraftRoute): { total: number; partial: boolean } => {
    let total = 0; let partial = false
    for (const k in route.currency) { const price = prices[k]; if (price == null) partial = true; else total += route.currency[k] * price }
    return { total, partial }
  }
  const rankedRoutes = useMemo<CraftRoute[]>(() => {
    if (!result) return []
    return [...result.routes].sort((a, b) => {
      const ca = routeCost(a), cb = routeCost(b)
      if (ca.total > 0 && cb.total > 0 && Math.abs(ca.total - cb.total) > 1e-6) return ca.total - cb.total
      return a.expectedTries - b.expectedTries
    })
  }, [result, prices])

  const guaranteed = useMemo(() => (pools && targets.length && feasibility?.legal ? solveGuaranteedPlan({ state: startState, targets, pools }) : null), [pools, targets, startState, feasibility])
  // 全枚举状态图 MDP(craft-mdp):目标抽象后状态有限,求最小期望次数最优策略
  const mdp = useMemo(() => {
    if (!pools || !targets.length || !feasibility?.legal) return null
    try {
      const costOf = (a: { kind: keyof typeof MDP_CURRENCY }) => prices[MDP_CURRENCY[a.kind]] ?? 1
      const sol = solveMdp({ state: startState, targets, pools }, { costOf })
      if (!sol.solvable) return null
      return { plan: extractPlan(sol), tops: extractTopPlans(sol, 3) }
    } catch { return null }
  }, [pools, targets, startState, feasibility, prices])
  const guaranteedCost = useMemo(() => {
    if (!guaranteed) return { total: 0, partial: false, estimated: false }
    let total = 0; let partial = false
    for (const k in guaranteed.currency) { const pr = prices[k]; if (pr == null) partial = true; else total += guaranteed.currency[k] * pr }
    // 估算步(完美崇高存疑 min_level→天文期望)成本不可信，不计入精确总价、只标"含估算"(§6.7)
    const estimated = Object.keys(guaranteed.estimatedCurrency).length > 0
    return { total, partial, estimated }
  }, [guaranteed, prices])

  const baseRecs = useMemo<{ owned: TargetAffixSpec[]; route: CraftRoute | null }[]>(() => {
    if (!pools || !sel || !feasibility?.legal || targets.length < 2) return []
    const freshRare: CraftItemState = { baseCode: sel.code, itemLevel: ilvl, rarity: 'rare', corrupted: false, prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false }
    const hardestFirst = [...targets].map((tg) => ({ tg, chance: evaluatePoolHit(pools.normal, freshRare, tg).chance })).sort((a, b) => a.chance - b.chance)
    const recs: { owned: TargetAffixSpec[]; route: CraftRoute | null }[] = []
    for (let k = 1; k <= Math.min(3, targets.length - 1); k++) {
      const owned = hardestFirst.slice(0, k).map((x) => x.tg)
      const existing = owned.map((tg) => { const info = famByKey.get(tg.targetId); return info ? makeExisting(info, tg.tier.tier ?? info.bestTier) : null }).filter((x): x is CraftAffixInstance => !!x)
      const start = buildStart(sel.code, ilvl, existing)
      const res = solveCraftRoutes({ state: start, targets, pools }, { topN: 3, maxDepth: 8, beamWidth: 140 })
      recs.push({ owned, route: res.routes[0] ?? null })
    }
    return recs
  }, [pools, sel, feasibility, targets, ilvl, famByKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggleTarget = (info: FamInfo): void => setTargetKeys((ks) => ks.includes(info.key) ? ks.filter((k) => k !== info.key) : [...ks, info.key])
  const toggleExisting = (info: FamInfo): void => setExistingKeys((ks) => ks.includes(info.key) ? ks.filter((k) => k !== info.key) : [...ks, info.key])
  const selectTier = (info: FamInfo, tier: number): void => { setRowTier((m) => ({ ...m, [info.key]: tier })); setTargetKeys((ks) => ks.includes(info.key) ? ks : [...ks, info.key]) }
  const resetSel = (): void => { setTargetKeys([]); setExistingKeys([]); setRowTier({}) }
  const pickClass = (c: string): void => { setCode(c); setCategory(null); resetSel() }
  const importBase = (owned: TargetAffixSpec[]): void => {
    setRowTier((m) => { const next = { ...m }; for (const o of owned) if (o.tier.tier != null) next[o.targetId] = o.tier.tier; return next })
    setExistingKeys((ks) => { const s2 = new Set(ks); for (const o of owned) s2.add(o.targetId); return [...s2] })
  }

  const renderAffix = (info: FamInfo): JSX.Element => {
    const isTarget = targetKeys.includes(info.key)
    const isExisting = existingKeys.includes(info.key)
    const done = satisfiedIds.has(info.key)
    const tiers = tiersFor(info.mods).filter((ti) => ti <= 4)
    const allTiers = tiersFor(info.mods)
    const modOf = (ti: number): CraftMod | undefined => info.mods.find((x) => x.tier === ti)
    const overLevel = (ti: number): boolean => (modOf(ti)?.ilvl ?? 0) > ilvl // 该 T 阶需要的等级超过当前基底物等
    const rowOver = isTarget && overLevel(tierOf(info))
    const stop = (e: React.MouseEvent): void => e.stopPropagation()
    return (
      <div key={info.key} className={`cs2-aff${isTarget ? ' target' : ''}${isExisting ? ' existing' : ''}${done ? ' done' : ''}${rowOver ? ' over' : ''}`} data-family={info.family} role="button" onClick={() => toggleTarget(info)} data-action="toggle-target">
        <div className="cs2-aff-r1">
          <span className="cs2-aff-name">{info.label}</span>
          <span className="cs2-aff-w">{weightFor(weightsBase, info.gen, info.mods[0].textEn, info.mods[0].tier) ?? info.mods[0].weight}{done ? ' ✓' : ''}</span>
          <div className="cs2-tip cs2-aff-tip">
            <div className="cs2-tip-title">{info.label}</div>
            <div className="cs2-tip-row cs2-tip-head"><b>{t('craftsim.tierCol', lang)}</b><i>{t('craftsim.reqLevel', lang)}</i><span>{t('craftsim.valueRange', lang)}</span></div>
            {allTiers.map((ti) => { const m = info.mods.find((x) => x.tier === ti); const et = info.essTier.get(ti); const dt = !et && info.desTier.has(ti); return (
              <div key={ti} className={`cs2-tip-row${et ? ' ess' : ''}${dt ? ' des' : ''}`}><b>T{ti}{et ? t('craftsim.badge.essShort', lang) : dt ? t('craftsim.badge.desShort', lang) : ''}</b><i className="cs2-tip-lvl">{m ? m.ilvl : ''}</i><span>{m ? modText(m.textEn, lang) : ''}{et ? ' · ' + currencyName(et, lang) : ''}</span></div>
            ) })}
          </div>
        </div>
        <div className="cs2-aff-r2">
          <button type="button" className={`cs2-have-btn${isExisting ? ' active' : ''}`} onClick={(e) => { stop(e); toggleExisting(info) }} data-action="toggle-existing">{t('craftsim.existing', lang)}</button>
          <div className="cs2-aff-tiers">
            {tiers.map((ti) => { const et = info.essTier.get(ti); const dt = !et && info.desTier.has(ti); return (
              <button key={ti} type="button" className={`cs2-tier-btn${isTarget && tierOf(info) === ti ? ' active' : ''}${overLevel(ti) ? ' over' : ''}${et ? ' ess' : ''}${dt ? ' des' : ''}`} data-tier={ti} onClick={(e) => { stop(e); selectTier(info, ti) }}>T{ti}{et ? t('craftsim.badge.essShort', lang) : dt ? t('craftsim.badge.desShort', lang) : ''}</button>
            ) })}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="cs2-layout cs2-layout-2">
      <div className="cs2-pick">
        <div className="regex-panel cs2-setup">
          <div className="cs2-setup-block">
            <label>{t('craftsim.base', lang)}</label>
            <div className="cs2-base-groups">
              {CRAFT_GROUPS.map((g) => {
                const codes = g.codes.filter((c) => craftClassByCode.has(c))
                if (!codes.length) return null
                return (
                  <div key={g.group} className="cs2-base-group">
                    <span className="cs2-group-label">{t(`craftsim.group.${g.group}`, lang)}</span>
                    <div className="cs2-btn-grid">
                      {codes.map((c) => (
                        <button key={c} type="button" className={`cs2-pick-btn${code === c ? ' active' : ''}`} onClick={() => pickClass(c)} data-base={c}>{labelOf(c)}</button>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
          {needsCategory && (
            <div className="cs2-setup-block">
              <label>{t('craftsim.category', lang)}</label>
              <div className="cs2-btn-grid">
                {CATEGORIES.map((cat) => (
                  <button key={cat.id} type="button" className={`cs2-pick-btn${category === cat.id ? ' active' : ''}`} onClick={() => { setCategory(cat.id); resetSel() }} data-cat={cat.id}>{cat.label[lang === 'en' ? 'en' : lang === 'tw' ? 'tw' : 'cn']}</button>
                ))}
              </div>
            </div>
          )}
          <div className="cs2-setup-block">
            <label>{t('craftsim.ilvl', lang)}</label>
            <div className="cs2-btn-grid">
              {ILVL_PRESETS.map((L) => (
                <button key={L} type="button" className={`cs2-pick-btn${ilvl === L ? ' active' : ''}`} onClick={() => setIlvl(L)} data-ilvl={L}>{L}</button>
              ))}
              <input className="input cs2-ilvl" type="number" min={1} max={100} value={ilvl} onChange={(e) => setIlvl(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} />
            </div>
          </div>
        </div>

        <div className="regex-panel cs2-affpanel">
          <h4>{t('craftsim.pickAffix', lang)}</h4>
          {!rawSel ? <div className="regex-empty">{t('craftsim.pickBaseFirst', lang)}</div>
            : needsCategory && !category ? <div className="regex-empty">{t('craftsim.pickCategoryFirst', lang)}</div> : (
              <>
                <div className="cs2-aff-cols">
                  <div className="cs2-aff-col">
                    <h5 className="craft-col-head prefix">{t('mods.prefix', lang)}<i>{preFams.length}</i></h5>
                    <div className="cs2-aff-list">{preFams.map(renderAffix)}</div>
                  </div>
                  <div className="cs2-aff-col">
                    <h5 className="craft-col-head suffix">{t('mods.suffix', lang)}<i>{sufFams.length}</i></h5>
                    <div className="cs2-aff-list">{sufFams.map(renderAffix)}</div>
                  </div>
                </div>
              </>
            )}
        </div>
      </div>

      <div className="cs2-plancol">
        <div className="regex-panel">
          <h4>{t('craftsim.autoPlan', lang)}</h4>
          <div className="cs2-weightnote">ⓘ {t('craftsim.weightNote', lang)}</div>
          {targets.length === 0 ? <div className="regex-empty">{t('craftsim.noTargets', lang)}</div> : (
            <>
              <div className="cs2-chip-groups">
                {(['prefix', 'suffix'] as const).map((gen) => {
                  const chips = targets.filter((tg) => tg.gen === gen)
                  if (!chips.length) return null
                  return (
                    <div key={gen} className={`cs2-chip-group ${gen}`}>
                      <span className="cs2-chip-grouplabel">{t(gen === 'prefix' ? 'mods.prefix' : 'mods.suffix', lang)}<i>{chips.length}</i></span>
                      <div className="cs2-target-chips">
                        {chips.map((tg) => (
                          <span key={tg.targetId} className={`cs2-chip ${tg.gen}${satisfiedIds.has(tg.targetId) ? ' done' : ''}`}>
                            {tg.label} <b>T≤{tg.tier.tier}</b>
                            <button type="button" className="cs2-chip-x" aria-label="remove" onClick={() => setTargetKeys((ks) => ks.filter((k) => k !== tg.targetId))}>×</button>
                          </span>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>

              {(feasibility && !feasibility.legal ? feasibility.reasons : []).concat(exclusionReasons).length > 0 ? (
                <div className="cs2-illegal" data-illegal>
                  <div className="cs2-illegal-head">{t('craftsim.illegalTitle', lang)}</div>
                  {(feasibility && !feasibility.legal ? feasibility.reasons : []).concat(exclusionReasons).map((r) => <div key={r} className="cs2-illegal-row">{r}</div>)}
                </div>
              ) : rankedRoutes.length === 0 ? (
                <div className="cs2-warn">{t('craftsim.noRoute', lang)}</div>
              ) : (
                <>
                  {guaranteed && guaranteed.steps.length > 0 && (
                    <div className="cs2-manual">
                      <div className="cs2-stable-head">
                        <span className="cs2-stable-title">{t('craftsim.stablePlan', lang)}</span>
                        <span className={`cs2-stable-cost${guaranteedCost.estimated ? ' has-est' : ''}`} title={guaranteedCost.estimated ? t('craftsim.costEstNote', lang) : ''}>{guaranteedCost.total > 0 ? formatPrice(guaranteedCost.total, divine) + (guaranteedCost.partial ? '+' : '') + (guaranteedCost.estimated ? ' ' + t('craftsim.costPlusEst', lang) : '') : (guaranteedCost.estimated ? t('craftsim.costEstOnly', lang) : '—')}</span>
                      </div>
                      <div className="cs2-prep">
                        <div className="cs2-prep-title">{t('craftsim.manual.prepTitle', lang)}</div>
                        <div className="cs2-prep-line"><b>{t('craftsim.manual.prepBase', lang)}</b> {labelOf(sel?.code ?? '')} · {t('craftsim.manual.prepLevel', lang)} ≥{ilvl}</div>
                        {(() => {
                          const fr = guaranteed.steps.filter((s) => s.method === 'fracture')
                          return fr.length > 0 ? (
                            <>
                              <div className="cs2-prep-line cs2-prep-must"><b>{t('craftsim.manual.prepMustHave', lang)}</b> {fr.map((s) => s.targetLabel).join(' · ')}</div>
                              <div className="cs2-prep-why">{t('craftsim.manual.prepWhy', lang)}</div>
                            </>
                          ) : <div className="cs2-prep-why">{t('craftsim.manual.prepBlank', lang)}</div>
                        })()}
                      </div>
                      <div className="cs2-msteps">
                        {guaranteed.steps.filter((s) => s.method !== 'fracture').map((s, i) => {
                          const mkey = s.method === 'normal-essence' ? 'normalEssence' : s.method
                          const odds = s.certain ? t('craftsim.certain', lang)
                            : s.estimatedOdds ? t(s.expectedTries <= 10 ? 'craftsim.oddsMid' : s.expectedTries <= 50 ? 'craftsim.oddsHigh' : 'craftsim.oddsExtreme', lang)
                            : t('craftsim.manual.tries', lang, { n: Math.max(1, Math.round(s.expectedTries)) })
                          return (
                            <div key={i} className={`cs2-mstep ${s.gen}`}>
                              <div className="cs2-mstep-head">
                                <span className="cs2-mstep-n">{t('craftsim.manual.stepN', lang, { n: i + 1 })}</span>
                                <i className={`cs2-step-side ${s.gen}`}>{t(s.gen === 'prefix' ? 'mods.prefix' : 'mods.suffix', lang)}</i>
                                <span className="cs2-mstep-title">{t(`craftsim.manual.title.${mkey}`, lang)} · {s.targetLabel}</span>
                                <span className={`cs2-mstep-odds${s.certain ? ' certain' : ''}${s.estimatedOdds ? ' estimated' : ''}`} title={s.estimatedOdds ? t('craftsim.oddsEstimateNote', lang) : ''}>{odds}</span>
                              </div>
                              <div className="cs2-mstep-do">
                                <b>{t('craftsim.manual.howto', lang)}：</b>
                                {s.currencies.map((c) => icons[c] ? <img key={c} className="cs2-cur-icon" src={iconSrc(icons[c])} alt="" loading="lazy" /> : null)}
                                <span className="cs2-mstep-cur">{s.currencies.map((c) => currencyName(c, lang)).join(' + ')}</span>
                                <span className="cs2-mstep-tip">{t(`craftsim.manual.tip.${mkey}`, lang)}</span>
                              </div>
                              {s.method === 'exalt' && (
                                <div className="cs2-mstep-fail"><b>{t('craftsim.manual.onFail', lang)}：</b>{t('craftsim.manual.fail.exalt', lang)}</div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                      {guaranteed.notes.map((n) => <div key={n} className="cs2-warn">{n}</div>)}
                      {guaranteed.buyAdvice && (
                        <div className={`cs2-buyadvice ${guaranteed.buyAdvice.kind}`}>
                          <span className="cs2-buyadvice-title">{t('craftsim.buyAdviceTitle', lang)}</span>
                          <span className="cs2-buyadvice-reason">{guaranteed.buyAdvice.reason}</span>
                        </div>
                      )}
                    </div>
                  )}
                  {mdp && mdp.plan.steps.length > 0 && (
                    <div className="cs2-manual cs2-mdp">
                      <div className="cs2-stable-head">
                        <span className="cs2-stable-title">{t('craftsim.mdpTitle', lang)}</span>
                        <span className="cs2-stable-cost">{mdp.plan.expectedTotal > 0 ? '≈' + formatPrice(mdp.plan.expectedTotal, divine) : '—'}</span>
                      </div>
                      <div className="cs2-msteps">
                        {mdp.plan.steps.map((s, i) => (
                          <div key={i} className={`cs2-mstep ${s.action.gen ?? ''}`}>
                            <div className="cs2-mstep-head">
                              <span className="cs2-mstep-n">{t('craftsim.manual.stepN', lang, { n: i + 1 })}</span>
                              {s.action.gen && <i className={`cs2-step-side ${s.action.gen}`}>{t(s.action.gen === 'prefix' ? 'mods.prefix' : 'mods.suffix', lang)}</i>}
                              <span className="cs2-mstep-title">{currencyName(MDP_CURRENCY[s.action.kind], lang)}</span>
                              <span className={`cs2-mstep-odds${s.forwardProb >= 0.999 ? ' certain' : ''}`}>{s.forwardProb >= 0.999 ? t('craftsim.certain', lang) : `${Math.round(s.forwardProb * 100)}%`}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                      {mdp.tops.length > 1 && (
                        <div className="cs2-mdp-alts">
                          {mdp.tops.slice(1, 3).map((tp, i) => (
                            <span key={i} className="cs2-mdp-alt">{currencyName(MDP_CURRENCY[tp.steps[0].action.kind], lang)} → ≈{formatPrice(tp.expectedTotal, divine)}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="cs2-alt-head">{t('craftsim.altPlans', lang)}</div>
                  <div className="cs2-plans">
                    {rankedRoutes.map((r, i) => {
                      const cost = routeCost(r)
                      return (
                        <div key={r.rank} className={`cs2-plan${i === 0 ? ' best' : ''}`} data-plan={r.rank}>
                          <div className="cs2-plan-head">
                            <span className="cs2-plan-rank">#{i + 1}</span>
                            <span className="cs2-plan-name">{r.steps.map((s) => currencyName(s.action, lang)).filter((v, idx, arr) => v !== arr[idx - 1]).join(' → ')}</span>
                            <span className="cs2-plan-rate">{cost.total > 0 ? formatPrice(cost.total, divine) + (cost.partial ? '+' : '') : '—'}</span>
                          </div>
                          <div className="cs2-plan-meta"><span>{t('craftsim.expectedTries', lang)} ≈ {r.expectedTries < 10 ? r.expectedTries.toFixed(1) : Math.round(r.expectedTries)}×</span></div>
                          <div className="cs2-steps">
                            {r.steps.map((s, j) => (
                              <div key={j} className="cs2-step">
                                <span className="cs2-step-n">{j + 1}</span>
                                <span className="cs2-step-cur">
                                  {icons[s.action] ? <img className="cs2-cur-icon" src={iconSrc(icons[s.action])} alt="" loading="lazy" /> : <span className="cs2-cur-dot" />}
                                  <span className="cs2-step-act">{currencyName(s.action, lang)}</span>
                                  {prices[s.action] != null && <span className="cs2-step-price">{formatPrice(prices[s.action], divine)}</span>}
                                  <div className="cs2-tip cs2-cur-tip">
                                    <div className="cs2-tip-title">{currencyName(s.action, lang)}{prices[s.action] != null ? ` · ${formatPrice(prices[s.action], divine)}` : ''}</div>
                                    <div className="cs2-tip-desc">{currencyDesc(s.action, lang)}</div>
                                  </div>
                                </span>
                                <span className="cs2-step-tgt">{modText(s.targetLabel, lang)}</span>
                                <span className="cs2-step-pct">{(s.chance * 100).toFixed(s.chance < 0.01 ? 2 : 1)}%</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                  <div className="cs2-note">{t('craftsim.methodNote', lang)}</div>
                  {baseRecs.length > 0 && (
                    <div className="cs2-baserec">
                      <div className="cs2-baserec-head">{t('craftsim.baseRec', lang)}</div>
                      {baseRecs.map((rec, i) => (
                        <div key={i} className="cs2-baserec-row">
                          <div className="cs2-baserec-line">
                            <span className="cs2-baserec-own">{t('craftsim.baseOwn', lang)} {rec.owned.map((o) => `${o.label} T${o.tier.tier}`).join(' + ')}</span>
                            <button type="button" className="btn small cs2-baserec-import" onClick={() => importBase(rec.owned)} data-action="import-base">{t('craftsim.importBase', lang)}</button>
                          </div>
                          <span className="cs2-baserec-craft">{t('craftsim.baseCraft', lang)} {rec.route ? (rec.route.steps.map((st) => currencyName(st.action, lang)).filter((v, idx, arr) => v !== arr[idx - 1]).join(' → ') || t('craftsim.allDone', lang)) : t('craftsim.allDone', lang)}</span>
                        </div>
                      ))}
                      <div className="cs2-note">{t('craftsim.baseRecNote', lang)}</div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
