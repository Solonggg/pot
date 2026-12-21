/**
 * 模拟做装：左侧按基底/类别列出可选词缀（点击词条切换目标，默认 T1，可标记底材词缀）；
 * 词缀身份名统一用 groupTitle（组内首条三语文本 modTemplate 归一为 #，与词缀库一致；无 statId 复合词缀不再暴露具体数值区间）；
 * 右侧列出已选目标，并检查组合是否可做（同族互斥、同侧数量上限、物等门槛）。
 * 护甲类基底按 力量/敏捷/智慧 属性类别筛选词缀池（避免护甲基底误出闪避/能量护盾）。
 * author: wangjie
 */
import { useEffect, useMemo, useState } from 'react'
import {
  craftClassByCode, CRAFT_GROUPS, groupByMod, modKey, weightsBaseFor, weightFor, tagFor, targetsConflict, groupTitle, currencyName, currencyMeta, modText,
  variantsFor, isArmourVariantClass, effectiveDefSet, filterModsByCategory, variantShortLabel, groupStripsBasePrefix, classLabel, type CraftClass, type CraftMod
} from '../modifier/craft'
import { tagLabel, TAG_LABELS } from '../modifier/labels'
import { currencyIconSrc } from '../lib/icon'
import type { DisplayLang } from '../modifier/match'
// 直接引用子模块而非 barrel，避免把仅测试/iOS 样例用的 mdp/ 规则栈（~800 行）打进渲染层生产包
import { analyzeTargets } from '@shared/craft-solver/state'
import { craftFeasibility } from '@shared/craft-solver/feasibility'
import type {
  CraftAffixInstance,
  CraftItemState,
  CraftRoutePools,
  TargetAffixSpec
} from '@shared/craft-solver/types'
import type { Gen, SolEssence, SolMod, SolSocket } from '@shared/craft-solver/index'
import { t } from '../i18n'
import { useAppStore } from '../store'
import type { PriceEntry } from '@shared/prices'
import {
  DEFAULT_WORKSHOP_STATE,
  type CraftHudPrefs,
  type CraftHudSession,
  type CraftHudStateSnapshot,
  type CraftLedgerEntry,
  type WorkshopPersistedState,
  type WorkshopPriceOverride
} from '@shared/workshop'
import { PageTabs } from '../components/PageTabs'
import { CraftPlannerPanel } from '../components/craft/CraftPlannerPanel'
import { CraftProfitRadarTab, type CustomizeRecipePayload } from '../components/craft/CraftProfitRadarTab'
import { CraftHudLedgerTab } from '../components/craft/CraftHudLedgerTab'
import { buildHudSessionFromTargets } from '../lib/craft-pools'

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
  // 防具族按选中变体过滤防御词缀，固定防御盾牌（塔盾/圆盾/纹章盾）按固有防御过滤；其余不过滤
  const allowed = effectiveDefSet(cls.code, isArmourVariantClass(cls.code) ? category : null)
  const f = (mods: CraftMod[]): CraftMod[] => reTierMods(allowed ? filterModsByCategory(mods, allowed) : mods)
  return {
    ...cls,
    prefix: f(cls.prefix), suffix: f(cls.suffix),
    desecrated: { prefix: f(cls.desecrated.prefix), suffix: f(cls.desecrated.suffix) }
  }
}

/** 该基底单侧最大词缀数：珠宝/石板稀有最多 2，药剂/圣物仅魔法 1，其余稀有 3。 */
function sideCapFor(cls: CraftClass): number {
  if (cls.group === 'jewel' || cls.group === 'tablet' || cls.code.endsWith('Tablet')) return 2
  if (cls.group === 'flask' || cls.group === 'relic' || cls.code.endsWith('Flask') || cls.code.endsWith('Relic')) return 1
  return 3
}

const essenceRoot = (name: string): string => name.replace(/^(Lesser|Greater|Perfect)\s+/i, '').trim()

/**
 * 类目是否有可信权重数据：合并真实权重表与行级 weight 后必须存在真实分布（distinct > 1 且非全 ≤ 1 占位值）。
 * 匕首/剑/斧/珠宝全 DC=1、药剂/圣物全 0 属占位无数据 → 按等权重算，UI 不显示占位数字。
 */
function classHasWeightData(cls: CraftClass, weightsBase: string | null): boolean {
  const vals = new Set<number>()
  let hasReal = false
  for (const gen of ['prefix', 'suffix'] as const) {
    for (const x of cls[gen]) {
      const w = (weightsBase ? weightFor(weightsBase, gen, x.textEn, x.tier) : null) ?? x.weight
      vals.add(w)
      if (w > 1) hasReal = true
    }
  }
  return hasReal && vals.size > 1
}

/**
 * 全阶统一权重（设计 §23 定案，推翻 §20 求和）：取该词缀全部 T 阶的 weightFor(真实社区权重) ?? m.weight；
 * 各阶权重全部相同 → 返回该权重值（卡片显示该数字）；存在差异 → 返回 null（卡片不显示数字，
 * 逐阶差异到 T 阶 tip 权重列查看）。空池亦返回 null。
 */
function affixWeightUniform(base: string | null, gen: Gen, mods: CraftMod[]): number | null {
  if (!mods.length) return null
  let first: number | null = null
  for (const m of mods) {
    const w = weightFor(base, gen, m.textEn, m.tier) ?? m.weight
    if (first === null) first = w
    else if (w !== first) return null
  }
  return first
}

function solverPools(cls: CraftClass, weightsBase: string | null, weighted: boolean): CraftRoutePools {
  const w = (gen: Gen, x: CraftMod): number => (weighted ? weightFor(weightsBase, gen, x.textEn, x.tier) ?? x.weight : 1)
  const norm = (gen: Gen): SolMod[] => (gen === 'prefix' ? cls.prefix : cls.suffix).map((x) => ({ statId: modKey(x), family: x.family, gen, tier: x.tier, ilvl: x.ilvl, weight: w(gen, x), tags: tagFor(x.statId, x.family) }))
  const desec = (gen: Gen): SolMod[] => (gen === 'prefix' ? cls.desecrated.prefix : cls.desecrated.suffix).map((x) => ({ statId: modKey(x), family: x.family, gen, tier: x.tier, ilvl: x.ilvl, weight: w(gen, x), tags: tagFor(x.statId, x.family), name: x.name }))
  const statFamily = new Map<string, string>()
  for (const x of [...cls.prefix, ...cls.suffix]) if (x.statId) statFamily.set(x.statId, x.family)
  const rootFamily = new Map<string, string>()
  for (const e of cls.essence) { const f = e.statId ? statFamily.get(e.statId) : undefined; if (f) rootFamily.set(essenceRoot(e.essenceName), f) }
  const essFamily = (e: { statId: string | null; essenceName: string }): string | null => (e.statId && statFamily.get(e.statId)) || rootFamily.get(essenceRoot(e.essenceName)) || null
  return {
    normal: [...norm('prefix'), ...norm('suffix')],
    desecrated: [...desec('prefix'), ...desec('suffix')],
    essence: cls.essence.map((e): SolEssence => {
      const matched = (e.gen === 'prefix' ? cls.prefix : cls.suffix).find((m) => m.textEn === e.textEn)
      return {
        statId: e.statId,
        gen: e.gen,
        essenceName: e.essenceName,
        isPerfect: e.isPerfect,
        removes: e.removes,
        family: essFamily(e) ?? matched?.family ?? null,
        tier: matched?.tier ?? null
      }
    }),
    socket: cls.socketable.map((s): SolSocket => ({ statId: s.statId, name: s.name }))
  }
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

/**
 * 通用轻量 hover-tip（设计 §24.3）：包裹任意子元素，悬停在其上方弹出 .cs2-tip 深色面板浮层。
 * 纯 CSS hover 显隐（见 craftsim.css .cs2-hint / .cs2-hint-tip），替代原生 title——底材按钮、
 * tag chip 共用。浮层 position:absolute 上方弹出、水平居中限宽防溢出，与游戏风格金框 tip（§17）无关。
 * author: wangjie
 */
function HintTip({ tip, children }: { tip: string; children: React.ReactNode }): JSX.Element {
  return (
    <span className="cs2-hint">
      {children}
      <span className="cs2-tip cs2-hint-tip" role="tooltip">{tip}</span>
    </span>
  )
}

/** 通货 chip：图标 + 当前语言通货名；图标精确匹配 currencyMeta，缺失时只显示名字 */
export function CurrencyChip({ en, lang }: { en: string; lang: DisplayLang }): JSX.Element {
  const src = currencyIconSrc(currencyMeta(en).image)
  return (
    <span className="cs2-cur-chip no-tip">
      {src && <img className="cs2-cur-chip-icon" src={src} alt="" loading="lazy" />}
      <span className="cs2-cur-chip-name">{currencyName(en, lang)}</span>
    </span>
  )
}

// 模块级暂存：离开"模拟做装"再回来时保留已选基底/变体类别/物等/目标/分类条折叠态（组件卸载不丢）
const persisted: { code: string | null; category: string | null; ilvl: number; rowTier: Record<string, number>; targetKeys: string[]; existingKeys: string[]; fracturedKey: string | null; collapsed: boolean } =
  { code: null, category: null, ilvl: 82, rowTier: {}, targetKeys: [], existingKeys: [], fracturedKey: null, collapsed: false }

/** 变体短名（§27 修订：纯文本无着色，字形本身表意）；非变体（category=null）渲染 null */
const VariantShort = ({ category, lang }: { category: string | null; lang: DisplayLang }): JSX.Element | null => {
  const label = variantShortLabel(category, lang)
  return label ? <span className="cs2-variant-short">{label}</span> : null
}

// 模块级通货行情暂存：切页或重挂载时直接命中，避免先用离线兜底价空跑一遍再重算一遍
let cachedWorkshopPrices: { league: string; entries: PriceEntry[]; divinePrice: number } | null = null

export type CraftWorkshopTab = 'radar' | 'custom' | 'hud'

export function CraftSimView({
  lang,
  initialTab = 'custom'
}: {
  lang: DisplayLang
  initialTab?: CraftWorkshopTab
}): JSX.Element {
  const urlParams = new URLSearchParams(window.location.search)
  const ctabParam = urlParams.get('ctab') as CraftWorkshopTab | null
  const hasDemoParam = !!urlParams.get('craftDemo')
  const [activeTab, setActiveTab] = useState<CraftWorkshopTab>(() => {
    if (ctabParam === 'radar' || ctabParam === 'custom' || ctabParam === 'hud') return ctabParam
    if (hasDemoParam) return 'custom'
    return initialTab
  })

  const globalLeague = useAppStore((s) => s.league)
  const hasCachedLeague = cachedWorkshopPrices?.league === globalLeague
  const [liveEntries, setLiveEntries] = useState<PriceEntry[]>(() => (hasCachedLeague ? cachedWorkshopPrices!.entries : []))
  const [divinePrice, setDivinePrice] = useState<number>(() => (hasCachedLeague ? cachedWorkshopPrices!.divinePrice : 250))
  const [pricesReady, setPricesReady] = useState<boolean>(() => !window.pot?.prices?.meta || hasCachedLeague)
  const [workshopState, setWorkshopState] = useState<WorkshopPersistedState>(() => ({
    ...DEFAULT_WORKSHOP_STATE,
    hudPrefs: { ...DEFAULT_WORKSHOP_STATE.hudPrefs }
  }))
  const [hudSnap, setHudSnap] = useState<CraftHudStateSnapshot | null>(null)
  const [customCostPreset, setCustomCostPreset] = useState<{
    baseCostEx?: number
    sellPriceEx?: number
    salvageValueEx?: number
  }>({})

  // 加载持久化账本 / 估价记忆 / HUD 偏好与实时 HUD 状态广播
  useEffect(() => {
    let alive = true
    const wApi = window.pot?.workshop
    if (!wApi) return
    wApi
      .state()
      .then((s) => {
        if (alive && s) setWorkshopState(s)
      })
      .catch(() => {})
    wApi
      .hudStatus()
      .then((st) => {
        if (alive && st) setHudSnap(st)
      })
      .catch(() => {})
    const off = wApi.onHudState((st) => {
      if (alive) setHudSnap(st)
    })
    return () => {
      alive = false
      off()
    }
  }, [])

  // 复用本地 poe.ninja 通货价缓存（零额外网络请求）；先就绪再触发盈利雷达，避免兜底价+实时价双倍求解卡顿
  useEffect(() => {
    let alive = true
    const api = window.pot?.prices
    if (!api?.meta || !api?.list) {
      setPricesReady(true)
      return
    }
    if (cachedWorkshopPrices?.league === globalLeague) {
      setLiveEntries(cachedWorkshopPrices.entries)
      setDivinePrice(cachedWorkshopPrices.divinePrice)
      setPricesReady(true)
    } else {
      setPricesReady(false)
    }
    api
      .meta()
      .then(async (meta) => {
        if (!alive || !meta?.leagues?.length) return
        const lg = meta.leagues.find((l) => l.value === globalLeague) ?? meta.leagues.find((l) => l.isCurrent) ?? meta.leagues[0]
        if (!lg) return
        const dpNext = lg.divinePrice > 0 ? lg.divinePrice : 250
        if (lg.divinePrice > 0) setDivinePrice(dpNext)
        const cats = (meta.currency ?? []).map((c) => c.apiId)
        if (!cats.length) return
        const snaps = await Promise.allSettled(cats.map((c) => api.list(lg.value, 'currency', c)))
        if (!alive) return
        const merged = snaps.flatMap((r) => (r.status === 'fulfilled' ? r.value.entries : []))
        cachedWorkshopPrices = { league: globalLeague, entries: merged, divinePrice: dpNext }
        if (merged.length) setLiveEntries(merged)
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setPricesReady(true)
      })
    return () => {
      alive = false
    }
  }, [globalLeague])

  const persistWorkshop = (next: WorkshopPersistedState): void => {
    setWorkshopState(next)
    void window.pot?.workshop?.saveState(next).catch(() => {})
  }

  const handleSavePriceOverride = (recipeId: string, patch: Partial<WorkshopPriceOverride>): void => {
    const prev = workshopState.priceMemory[recipeId]
    const merged: WorkshopPriceOverride = {
      ...prev,
      ...patch,
      baseDiv: { ...(prev?.baseDiv ?? {}), ...(patch.baseDiv ?? {}) },
      updatedAt: new Date().toISOString()
    }
    persistWorkshop({
      ...workshopState,
      priceMemory: { ...workshopState.priceMemory, [recipeId]: merged }
    })
  }

  const handleUpdateHudPrefs = (patch: Partial<CraftHudPrefs>): void => {
    const nextPrefs = { ...workshopState.hudPrefs, ...patch }
    persistWorkshop({ ...workshopState, hudPrefs: nextPrefs })
    void window.pot?.workshop?.hudSetPrefs(patch).catch(() => {})
  }

  const handleLaunchHudSession = (session: CraftHudSession): void => {
    setActiveTab('hud')
    setHudSnap((prev) => ({
      open: prev?.open ?? false,
      lang,
      prefs: workshopState.hudPrefs,
      session,
      lastClipboardText: prev?.lastClipboardText ?? null,
      lastScanAt: prev?.lastScanAt ?? null
    }))
    void window.pot?.workshop?.hudSetSession(session).catch(() => {})
  }

  const handleToggleHudWindow = (): void => {
    const wApi = window.pot?.workshop
    if (!wApi) return
    void wApi.hudToggle(hudSnap?.session ?? undefined).then(setHudSnap).catch(() => {})
  }

  const handleAddLedger = (entry: Omit<CraftLedgerEntry, 'id' | 'createdAt'>): void => {
    const item: CraftLedgerEntry = {
      ...entry,
      id: `cl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString()
    }
    persistWorkshop({ ...workshopState, ledger: [item, ...workshopState.ledger] })
  }

  const handleRemoveLedger = (id: string): void => {
    persistWorkshop({ ...workshopState, ledger: workshopState.ledger.filter((x) => x.id !== id) })
  }

  // 热更新换库后若旧 persisted.code 已不存在（如 1.0.0 拆掉旧 Shield），自动重置避免停在空白态
  const initValid = persisted.code && craftClassByCode.has(persisted.code)
  const [code, setCode] = useState<string | null>(initValid ? persisted.code : null)
  const [category, setCategory] = useState<string | null>(initValid ? persisted.category : null)
  const [ilvl, setIlvl] = useState(persisted.ilvl)
  const [rowTier, setRowTier] = useState<Record<string, number>>(initValid ? persisted.rowTier : {})
  const [targetKeys, setTargetKeys] = useState<string[]>(initValid ? persisted.targetKeys : [])
  const [existingKeys, setExistingKeys] = useState<string[]>(initValid ? persisted.existingKeys : [])
  const [fracturedKey, setFracturedKey] = useState<string | null>(initValid ? persisted.fracturedKey : null)
  // 分类条折叠态（设计 §25.3）：手动折叠/展开，随 persisted 存续（不自动折叠）
  const [collapsed, setCollapsed] = useState(persisted.collapsed)
  // 标签点击过滤（设计 §23）：多选 AND——词缀 cardTags 须含全部选中 tag 才显示；切基底重置
  const [tagFilter, setTagFilter] = useState<Set<string>>(new Set())
  const pendingCraftBridge = useAppStore((s) => s.pendingCraftBridge)
  const clearCraftBridge = useAppStore((s) => s.clearCraftBridge)
  useEffect(() => {
    if (!pendingCraftBridge) return
    if (craftClassByCode.has(pendingCraftBridge.baseCode)) {
      setCode(pendingCraftBridge.baseCode)
      setCategory(pendingCraftBridge.category)
      setIlvl(pendingCraftBridge.itemLevel)
      setTargetKeys([...pendingCraftBridge.targetKeys])
      setRowTier({ ...pendingCraftBridge.rowTier })
      setExistingKeys([])
      setFracturedKey(null)
      setTagFilter(new Set())
      setCollapsed(true)
      setActiveTab('custom')
    }
    clearCraftBridge()
  }, [pendingCraftBridge, clearCraftBridge])
  useEffect(() => {
    persisted.code = code
    persisted.category = category
    persisted.ilvl = ilvl
    persisted.rowTier = rowTier
    persisted.targetKeys = targetKeys
    persisted.existingKeys = existingKeys
    persisted.fracturedKey = fracturedKey
    persisted.collapsed = collapsed
  }, [code, category, ilvl, rowTier, targetKeys, existingKeys, fracturedKey, collapsed])

  const rawSel = code ? craftClassByCode.get(code) ?? null : null
  const sel = useMemo(() => (rawSel ? filteredClass(rawSel, category) : null), [rawSel, category])
  const weightsBase = useMemo(() => (rawSel ? weightsBaseFor(rawSel.code, category) : null), [rawSel, category])
  const weighted = useMemo(() => (sel ? classHasWeightData(sel, weightsBase) : true), [sel, weightsBase])
  const pools = useMemo(() => (sel ? solverPools(sel, weightsBase, weighted) : null), [sel, weightsBase, weighted])
  // 变体平铺后点变体即同时定 code+category，无独立第二步：选中基底即就绪
  const ready = !!sel

  // 基底名统一走 classLabel 收口点（EN 驼峰拆词在此生效，两视图/折叠摘要/变体前缀同源）
  const labelOf = (c: string): string => { const cl = craftClassByCode.get(c); return cl ? classLabel(cl, lang) : c }
  // 当前选中变体的显示名（分类条折叠摘要用）：基底名 + ·变体短名；折叠态无组上下文故保留基底名
  const selVariantLabel = useMemo((): JSX.Element => {
    if (!code) return <></>
    const base = labelOf(code)
    const short = isArmourVariantClass(code) && category ? <>·<VariantShort category={category} lang={lang} /></> : null
    return <>{base}{short}</>
  }, [code, category, lang])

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
        m.set(`${gen}|${f.key}`, { key: `${gen}|${f.key}`, gen, family: f.family, statId, mods: f.mods, label: groupTitle(f.mods, lang), bestTier: tiersFor(f.mods)[0] ?? 1, hasEssence: hasEss(statId, f.family), hasDesec: desFam.has(f.family), desecOnly: false, essTier: essTierOf(statId, gen, f.mods), desTier: desTierOf(statId, f.family, gen, f.mods) })
      }
      // 亵渎独有词缀（普通池没有的）补进选择列表
      for (const f of groupByMod(gen === 'prefix' ? sel.desecrated.prefix : sel.desecrated.suffix)) {
        const statId = f.statId ?? f.key
        const key = `${gen}|${f.key}`
        const exist = m.get(key)
        if (exist) { exist.hasDesec = true; continue }
        m.set(key, { key, gen, family: f.family, statId, mods: f.mods, label: groupTitle(f.mods, lang), bestTier: tiersFor(f.mods)[0] ?? 1, hasEssence: hasEss(statId, f.family), hasDesec: true, desecOnly: true, essTier: essTierOf(statId, gen, f.mods), desTier: desTierOf(statId, f.family, gen, f.mods) })
      }
    }
    return m
  }, [sel, ready, lang])
  const preFams = useMemo(() => [...famByKey.values()].filter((f) => f.gen === 'prefix'), [famByKey])
  const sufFams = useMemo(() => [...famByKey.values()].filter((f) => f.gen === 'suffix'), [famByKey])
  const tierOf = (info: FamInfo): number => rowTier[info.key] ?? info.bestTier

  // 词缀标签 chips（设计 §21）：取该词缀 tag（真实 mod 的 statId 优先，family 兜底），
  // 只保留 TAG_LABELS 已映射的语义标签——未映射的多为内部机制标记（unveiled_mod/kurgal_mod/
  // *_abyss_* 等，英文原文对玩家无意义）或已被父标签覆盖的细分（physical_damage⊂physical+damage），
  // 一律隐藏以保持三语一致与卡片整洁。去重后按出现序最多取 4 个。
  const cardTags = (info: FamInfo): string[] => {
    const raw = tagFor(info.mods[0]?.statId ?? null, info.family) ?? []
    const out: string[] = []
    for (const tg of raw) {
      if (!(tg in TAG_LABELS)) continue
      if (!out.includes(tg)) out.push(tg)
      if (out.length >= 4) break
    }
    return out
  }
  // 点击卡片 tag chip：toggle 进/出过滤集合（阻止冒泡，不触发卡片选目标）
  const toggleTag = (tg: string): void => setTagFilter((s) => { const n = new Set(s); n.has(tg) ? n.delete(tg) : n.add(tg); return n })
  // AND 语义过滤：词缀 cardTags 须含全部选中 tag 才保留（激活集合为空时不过滤）
  const passTagFilter = (info: FamInfo): boolean => { if (!tagFilter.size) return true; const tags = new Set(cardTags(info)); for (const tg of tagFilter) if (!tags.has(tg)) return false; return true }
  const activeTags = [...tagFilter]

  const makeExisting = (info: FamInfo, tier: number, fractured: boolean): CraftAffixInstance => {
    const mod = info.mods.find((x) => x.tier === tier) ?? info.mods[0]
    return { instanceId: `exist-${info.key}`, statId: info.statId, family: info.family, gen: info.gen, tier, ilvl: mod.ilvl, weight: mod.weight, source: 'normal', fractured, crafted: false, corrupted: false, label: mod.textEn }
  }
  const targets = useMemo<TargetAffixSpec[]>(() => targetKeys.map((k): TargetAffixSpec | null => {
    const info = famByKey.get(k); if (!info) return null
    return { targetId: k, statId: info.statId, family: info.family, gen: info.gen, label: info.label, tier: { mode: 'minimum', tier: rowTier[k] ?? info.bestTier }, source: 'any', required: true }
  }).filter((x): x is TargetAffixSpec => !!x), [targetKeys, famByKey, rowTier])
  const existingAffixes = useMemo<CraftAffixInstance[]>(() => existingKeys.map((k) => { const info = famByKey.get(k); return info ? makeExisting(info, rowTier[k] ?? info.bestTier, fracturedKey === k) : null }).filter((x): x is CraftAffixInstance => !!x), [existingKeys, famByKey, rowTier, fracturedKey])
  const startState = useMemo(() => buildStart(sel?.code ?? '', ilvl, existingAffixes), [sel, ilvl, existingAffixes])

  const feasibility = useMemo(() => (pools && sel && targets.length ? craftFeasibility(targets, pools, ilvl, sideCapFor(sel)) : null), [pools, sel, targets, ilvl])
  const exclusionReasons = useMemo(() => {
    const fams = targetKeys.map((k) => famByKey.get(k)).filter((x): x is FamInfo => !!x)
    const out: string[] = []
    for (let i = 0; i < fams.length; i++) for (let j = i + 1; j < fams.length; j++) {
      if (targetsConflict(fams[i].mods[0].textEn, fams[j].mods[0].textEn)) out.push(t('craftsim.exclusionConflict', lang, { a: fams[i].label, b: fams[j].label }))
    }
    return out
  }, [targetKeys, famByKey, lang])
  const analysis = useMemo(() => (targets.length ? analyzeTargets(startState, targets) : null), [startState, targets])
  const satisfiedIds = new Set(analysis?.satisfied.map((s) => s.targetId))

  const toggleTarget = (info: FamInfo): void => setTargetKeys((ks) => ks.includes(info.key) ? ks.filter((k) => k !== info.key) : [...ks, info.key])
  const toggleExisting = (info: FamInfo): void => {
    setExistingKeys((ks) => {
      const next = ks.includes(info.key) ? ks.filter((k) => k !== info.key) : [...ks, info.key]
      if (!next.includes(info.key) && fracturedKey === info.key) setFracturedKey(null)
      return next
    })
  }
  const toggleFractured = (info: FamInfo): void => setFracturedKey((cur) => (cur === info.key ? null : info.key))
  const selectTier = (info: FamInfo, tier: number): void => { setRowTier((m) => ({ ...m, [info.key]: tier })); setTargetKeys((ks) => ks.includes(info.key) ? ks : [...ks, info.key]) }
  const resetSel = (): void => { setTargetKeys([]); setExistingKeys([]); setFracturedKey(null); setRowTier({}); setTagFilter(new Set()) }

  // 开发截图深链（POT_SHOT_ARGS="&craftDemo=boots"）：自动预选 35% 移速鞋 4 词并自动求解，供视觉验收
  const [autoSolveDemo, setAutoSolveDemo] = useState(false)
  useEffect(() => {
    const demo = new URLSearchParams(window.location.search).get('craftDemo')
    if (!demo || code) return
    if (demo === 'boots' && craftClassByCode.has('Boots')) {
      setCode('Boots')
      setCategory('int')
      setIlvl(82)
      setCollapsed(true)
      setAutoSolveDemo(true)
    }
  }, [code])
  useEffect(() => {
    if (!autoSolveDemo || !famByKey.size || targetKeys.length > 0) return
    const want = ['MovementVelocity', 'BaseLocalDefences', 'ChaosResistance', 'LightningResistance']
    const picked: string[] = []
    for (const fam of want) {
      const hit = [...famByKey.values()].find((f) => f.family === fam)
      if (hit) picked.push(hit.key)
    }
    if (picked.length) setTargetKeys(picked)
  }, [autoSolveDemo, famByKey, targetKeys.length])
  // 点分类条变体按钮：同时定 code+category（防具族 category=变体属性；其余基底 null），并重置选择
  const pickVariant = (c: string, cat: string | null): void => { setCode(c); setCategory(cat); resetSel() }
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
          <span className="cs2-aff-w">{(() => { const w = weighted ? affixWeightUniform(weightsBase, info.gen, info.mods) : null; return w != null ? w : '' })()}{done ? ' ✓' : ''}</span>
          <div className={`cs2-tip cs2-aff-tip${weighted ? ' has-w' : ''}`}>
            <div className="cs2-tip-title">{info.label}</div>
            <div className="cs2-tip-row cs2-tip-head"><b>{t('craftsim.tierCol', lang)}</b><i>{t('craftsim.reqLevel', lang)}</i>{weighted && <em>{t('craftsim.weightCol', lang)}</em>}<span>{t('craftsim.valueRange', lang)}</span></div>
            {allTiers.map((ti) => { const m = info.mods.find((x) => x.tier === ti); const et = info.essTier.get(ti); const dt = !et && info.desTier.has(ti); return (
              <div key={ti} className={`cs2-tip-row${et ? ' ess' : ''}${dt ? ' des' : ''}`}><b>T{ti}{et ? t('craftsim.badge.essShort', lang) : dt ? t('craftsim.badge.desShort', lang) : ''}</b><i className="cs2-tip-lvl">{m ? m.ilvl : ''}</i>{weighted && <em className="cs2-tip-w">{m ? weightFor(weightsBase, info.gen, m.textEn, m.tier) ?? m.weight : ''}</em>}<span>{m ? modText(m, lang) : ''}{et && <> · <CurrencyChip en={et} lang={lang} /></>}</span></div>
            ) })}
          </div>
        </div>
        <div className="cs2-aff-r2">
          <HintTip tip={t('craftsim.existingTip', lang)}>
            <button type="button" className={`cs2-have-btn${isExisting ? ' active' : ''}`} onClick={(e) => { stop(e); toggleExisting(info) }} data-action="toggle-existing">{t('craftsim.existing', lang)}</button>
          </HintTip>
          {isExisting && (
            <button
              type="button"
              className={`cs2-have-btn${fracturedKey === info.key ? ' active' : ''}`}
              onClick={(e) => { stop(e); toggleFractured(info) }}
              data-action="toggle-fractured"
              title={lang === 'en' ? 'Fractured' : '分裂锁定'}
            >
              {lang === 'en' ? 'Frac' : '分裂'}
            </button>
          )}
          {(() => { const tags = cardTags(info); return tags.length ? (
            <span className="cs2-aff-tags" data-testid="aff-tags">
              {tags.map((tg) => (
                <HintTip key={tg} tip={t('craftsim.tagFilterHint', lang)}>
                  <button type="button" className={`cs2-aff-tag${tagFilter.has(tg) ? ' active' : ''}`} data-tag={tg}
                    onClick={(e) => { stop(e); toggleTag(tg) }}>{tagLabel(tg, lang)}</button>
                </HintTip>
              ))}
            </span>
          ) : null })()}
          <div className="cs2-aff-tiers">
            {tiers.map((ti) => { const et = info.essTier.get(ti); const dt = !et && info.desTier.has(ti); return (
              <button key={ti} type="button" className={`cs2-tier-btn${isTarget && tierOf(info) === ti ? ' active' : ''}${overLevel(ti) ? ' over' : ''}${et ? ' ess' : ''}${dt ? ' des' : ''}`} data-tier={ti} onClick={(e) => { stop(e); selectTier(info, ti) }}>T{ti}{et ? t('craftsim.badge.essShort', lang) : dt ? t('craftsim.badge.desShort', lang) : ''}</button>
            ) })}
          </div>
        </div>
      </div>
    )
  }

  const handleCustomizeFromRadar = (p: CustomizeRecipePayload): void => {
    if (!craftClassByCode.has(p.baseCode)) return
    setCode(p.baseCode)
    setCategory(p.category)
    setIlvl(p.itemLevel)
    setTargetKeys([...p.targetKeys])
    setRowTier({ ...p.rowTier })
    setExistingKeys(p.existingKey ? [p.existingKey] : [])
    setFracturedKey(p.fracturedKey)
    setTagFilter(new Set())
    setCollapsed(true)
    setCustomCostPreset({
      baseCostEx: p.baseCostEx,
      sellPriceEx: p.sellPriceEx,
      salvageValueEx: p.salvageValueEx
    })
    setAutoSolveDemo(true)
    setActiveTab('custom')
  }

  return (
    <div className="cw-page">
      <PageTabs<CraftWorkshopTab>
        ariaLabel={t('workshop.tabsLabel', lang)}
        value={activeTab}
        onChange={setActiveTab}
        tabs={[
          { key: 'radar', label: t('workshop.tab.radar', lang) },
          { key: 'custom', label: t('workshop.tab.custom', lang) },
          { key: 'hud', label: t('workshop.tab.hud', lang) }
        ]}
      />

      {activeTab === 'radar' ? (
        <CraftProfitRadarTab
          lang={lang}
          liveEntries={liveEntries}
          divinePrice={divinePrice}
          pricesReady={pricesReady}
          priceMemory={workshopState.priceMemory}
          onSavePriceOverride={handleSavePriceOverride}
          onCustomize={handleCustomizeFromRadar}
          onLaunchHud={handleLaunchHudSession}
        />
      ) : activeTab === 'hud' ? (
        <CraftHudLedgerTab
          lang={lang}
          hudOpen={!!hudSnap?.open}
          prefs={workshopState.hudPrefs}
          session={hudSnap?.session ?? null}
          ledger={workshopState.ledger}
          lastClipboardText={hudSnap?.lastClipboardText ?? null}
          onToggleHud={handleToggleHudWindow}
          onUpdatePrefs={handleUpdateHudPrefs}
          onScanNow={() => void window.pot?.workshop?.readClipboard().catch(() => {})}
          onAddLedger={handleAddLedger}
          onRemoveLedger={handleRemoveLedger}
        />
      ) : (
        <div className="cs2-layout cs2-layout-2">
      <div className="cs2-pick">
        <div className={`regex-panel cs2-setup${collapsed ? ' collapsed' : ''}`}>
          {/* 折叠/展开角按钮两态常驻同一枚绝对定位元素（不跳位）；仅文字/aria/data-action 随态切换 */}
          <button type="button" className="cs2-collapse-btn cs2-collapse-corner"
            data-action={collapsed ? 'expand-setup' : 'collapse-setup'}
            aria-label={collapsed ? t('craftsim.expandSetup', lang) : t('craftsim.collapseSetup', lang)}
            onClick={() => setCollapsed(!collapsed)}>
            {collapsed ? t('craftsim.expandSetup', lang) : t('craftsim.collapseSetup', lang)}
          </button>
          {collapsed ? (
            // 折叠态：一行摘要（当前变体名 + 物等）；切换按钮为上方常驻角按钮
            <div className="cs2-setup-summary" data-testid="setup-summary">
              <span className="cs2-summary-base">{rawSel ? selVariantLabel : t('craftsim.pickBaseFirst', lang)}</span>
              {rawSel && <span className="cs2-summary-ilvl">{t('craftsim.ilvl', lang)} {ilvl}</span>}
            </div>
          ) : (
            <>
              <div className="cs2-base-groups">
                {CRAFT_GROUPS.map((g) => {
                    const codes = g.codes.filter((c) => craftClassByCode.has(c))
                    if (!codes.length) return null
                    // 单基底组（手套/护甲…）变体按钮去基底名前缀，只显着色短名；多基底组保留基底名（§27）
                    const stripPrefix = groupStripsBasePrefix(codes)
                    return (
                      <div key={g.group} className="cs2-base-group">
                        <span className="cs2-group-label">{t(`craftGroup.${g.group}`, lang)}</span>
                        <div className="cs2-btn-grid">
                          {codes.flatMap((c) => variantsFor(c).map((v) => {
                            const active = code === c && category === v.category
                            const showPrefix = !(stripPrefix && v.category)
                            return (
                              <button key={`${c}|${v.category ?? ''}`} type="button" className={`chip cs2-pick-btn${active ? ' active' : ''}${v.category ? ' cs2-variant-btn' : ''}`} aria-pressed={active} onClick={() => pickVariant(c, v.category)} data-base={c} data-cat={v.category ?? undefined}>
                                {showPrefix && labelOf(c)}{v.category && (showPrefix ? <>·<VariantShort category={v.category} lang={lang} /></> : <VariantShort category={v.category} lang={lang} />)}
                              </button>
                            )
                          }))}
                        </div>
                      </div>
                    )
                  })}
              </div>
              {/* 物等行与基底组同构：cs2-group-label 标签列 + cs2-btn-grid（放在 cs2-base-groups 之外，独立成行） */}
              <div className="cs2-base-group">
                <span className="cs2-group-label">{t('craftsim.ilvl', lang)}</span>
                <div className="cs2-btn-grid">
                  {ILVL_PRESETS.map((L) => (
                    <button key={L} type="button" className={`chip cs2-pick-btn${ilvl === L ? ' active' : ''}`} aria-pressed={ilvl === L} onClick={() => setIlvl(L)} data-ilvl={L}>{L}</button>
                  ))}
                  <input className="input cs2-ilvl" type="number" min={1} max={100} aria-label={t('craftsim.ilvl', lang)} value={ilvl} onChange={(e) => setIlvl(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} />
                </div>
              </div>
            </>
          )}
        </div>

        <div className="regex-panel cs2-affpanel">
          <h4>{t('craftsim.pickAffix', lang)}</h4>
          {!rawSel ? <div className="regex-empty">{t('craftsim.pickBaseFirst', lang)}</div>
            : (() => {
              const prePre = preFams.filter(passTagFilter)
              const sufPre = sufFams.filter(passTagFilter)
              return (
              <>
                {activeTags.length > 0 && (
                  <div className="cs2-tag-filterbar" data-testid="tag-filterbar">
                    {activeTags.map((tg) => (
                      <button key={tg} type="button" className="cs2-tag-filter" data-tag={tg} onClick={() => toggleTag(tg)}>
                        {tagLabel(tg, lang)}<span className="cs2-tag-filter-x">×</span>
                      </button>
                    ))}
                    <button type="button" className="cs2-tag-clear" data-action="clear-tags" onClick={() => setTagFilter(new Set())}>{t('craftsim.clearTagFilter', lang)}</button>
                  </div>
                )}
                <div className="cs2-aff-cols">
                  <div className="cs2-aff-col">
                    <h5 className="craft-col-head prefix">{t('mods.prefix', lang)}<i>{prePre.length}</i></h5>
                    <div className="cs2-aff-list">{prePre.map(renderAffix)}</div>
                  </div>
                  <div className="cs2-aff-col">
                    <h5 className="craft-col-head suffix">{t('mods.suffix', lang)}<i>{sufPre.length}</i></h5>
                    <div className="cs2-aff-list">{sufPre.map(renderAffix)}</div>
                  </div>
                </div>
              </>
            ) })()}
        </div>
      </div>

      <div className="cs2-plancol">
        <div className="regex-panel">
          <h4>{t('craftsim.targetsTitle', lang)}</h4>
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
              ) : null}
            </>
          )}
        </div>
        <CraftPlannerPanel
          lang={lang}
          startState={startState}
          targets={targets}
          pools={pools}
          legal={(!feasibility || feasibility.legal) && exclusionReasons.length === 0}
          autoSolve={autoSolveDemo}
          initialBaseCostEx={customCostPreset.baseCostEx}
          initialSellPriceEx={customCostPreset.sellPriceEx}
          initialSalvageValueEx={customCostPreset.salvageValueEx}
          onDowngradeTarget={(targetId, nextTier) => {
            setRowTier((m) => ({ ...m, [targetId]: nextTier }))
          }}
          onLaunchHud={({ defaultNextAction, defaultNextMeta, baseCostEx, sellPriceEx, salvageValueEx, divinePrice: dp }) => {
            if (!sel) return
            const session = buildHudSessionFromTargets({
              recipeName: `${labelOf(sel.code)} · ilvl ${ilvl}`,
              baseCode: sel.code,
              armourCat: category,
              itemLevel: ilvl,
              divinePrice: dp,
              baseCostEx,
              sellPriceEx,
              salvageValueEx,
              targets,
              defaultNextAction,
              defaultNextMeta
            })
            handleLaunchHudSession(session)
          }}
        />
      </div>
    </div>
      )}
    </div>
  )
}
