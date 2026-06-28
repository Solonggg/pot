/**
 * 做装方案求解器（纯函数，可测）：给物品 + 目标词缀，分析每个目标的获取途径，
 * 贪心分配确定性锚点（精华1 / 亵渎1 / 镶嵌 / RNG），输出有序操作步骤、是否必成、成功概率、总消耗。
 *
 * 规则底座 = craft-model：每一步锚定都经 canApply 校验在当时状态合法，再推进物品状态。
 * 据此区分普通精髓（魔法→稀有，蓝→金保证）与完美精髓（稀有，移除1+保证1），正确判定槽位/必成。
 * RNG 剩余部分概率/消耗复用 craft-sim 蒙特卡洛子引擎。
 *
 * 步骤 note 输出为 i18n key（noteKey）+ 参数（gen/weight），由 UI 层按语言渲染。
 * author: wangjie
 */
import { simulate, type SimMod, type SimTarget } from '../craft-sim'
import { CATALOG, canApply, type Currency, type ItemState, type ItemTag, type Rarity } from '../craft-model'
import { solveMatrixPaths } from './matrix-search'

export type Gen = 'prefix' | 'suffix'

export interface SolMod { statId: string | null; family: string; gen: Gen; tier: number; ilvl: number; weight: number }
export interface SolEssence { statId: string | null; gen: Gen; essenceName: string; isPerfect: boolean; removes: boolean }
export interface SolSocket { statId: string | null; name: string }

export interface SolverTarget {
  statId: string
  gen: Gen
  label: string
  /** Accept tiers up to this value. 1 means T1 only; undefined means any tier. */
  maxTier?: number
}

export interface SolverInput {
  normal: SolMod[]
  desecrated: SolMod[]
  essence: SolEssence[]
  socket: SolSocket[]
  itemLevel: number
  targets: SolverTarget[]
  used?: { prefix: number; suffix: number }
  /** 起始稀有度；缺省按已占词缀数推断（0→普通，1-2→魔法，≥3→稀有） */
  rarity?: Rarity
  /** 基底标签（武器/护甲/首饰），决定终调步骤（磨刀石/护甲片/催化剂） */
  itemTags?: ItemTag[]
  maxPrefix?: number
  maxSuffix?: number
}

export type Method = 'prep' | 'essence' | 'desecrate' | 'socket' | 'rng' | 'final'

export interface TargetSources {
  target: SolverTarget
  essence: SolEssence[]
  desecrate: SolMod[]
  socket: SolSocket[]
  rng: { weight: number; tiers: SolMod[] } | null
  deterministic: boolean
}

export interface Assignment {
  target: SolverTarget
  method: Method
  detail: string
}

/** 一个有序操作步骤 */
export interface CraftStep {
  /** 步骤序号（1-based） */
  order: number
  /** 操作方法 */
  method: Method
  /** 目标描述（该步瞄准的词缀家庭名） */
  targetLabel: string
  /** 具体操作通货英文名（UI 用 currencyName 翻译为三语） */
  action: string
  /** 操作说明的 i18n key（UI 用 t(noteKey, lang, { gen, weight }) 渲染） */
  noteKey: string
  /** 该步针对的前/后缀（note 插值用），无则不传 */
  gen?: Gen
  /** RNG 步骤的词缀权重（note 插值用） */
  weight?: number
  /** 该步消耗数量 */
  quantity: number
  /** 是否确定性成功 */
  deterministic: boolean
}

export interface SolverPlan {
  sources: TargetSources[]
  assignments: Assignment[]
  /** 有序操作步骤（准备→镶嵌→精华→亵渎→崇高填充） */
  steps: CraftStep[]
  mustSucceed: boolean
  rngSuccessRate: number
  /** 各通货期望消耗（键为英文名，供物价匹配 + UI 翻译） */
  currency: Record<string, number>
  slotOverflow: boolean
}

export interface SolvePathsOptions {
  topN?: number
}

export interface CraftPathCandidate {
  rank: number
  title: string
  steps: CraftStep[]
  mustSucceed: boolean
  successRate: number
  currency: Record<string, number>
  score: number
  warnings: string[]
  slotOverflow: boolean
}

/** L1：标注每个目标的可用途径 */
export function labelSources(input: SolverInput): TargetSources[] {
  return input.targets.map((t) => {
    const essence = input.essence.filter((e) => e.statId === t.statId)
    const desecrate = input.desecrated.filter((m) => m.statId === t.statId && m.ilvl <= input.itemLevel)
    const socket = input.socket.filter((s) => s.statId === t.statId)
    const rngTiers = input.normal.filter((m) => m.statId === t.statId && m.ilvl <= input.itemLevel)
    const rng = rngTiers.length ? { weight: Math.max(...rngTiers.map((m) => m.weight)), tiers: rngTiers } : null
    return { target: t, essence, desecrate, socket, rng, deterministic: essence.length > 0 || socket.length > 0 }
  })
}

function rngHardness(src: TargetSources): number {
  return src.rng ? src.rng.weight : -1
}

const cur = (id: string): Currency => CATALOG.find((c) => c.id === id)!

/**
 * L2：贪心锚点分配 + 输出有序步骤。每步锚定经 craft-model.canApply 校验合法、再推进状态。
 */
export function solve(input: SolverInput, rng: () => number = Math.random): SolverPlan {
  const sources = labelSources(input)
  const maxPre = input.maxPrefix ?? 3
  const maxSuf = input.maxSuffix ?? 3
  const usedPre = input.used?.prefix ?? 0
  const usedSuf = input.used?.suffix ?? 0
  const usedTotal = usedPre + usedSuf
  const startRarity: Rarity = input.rarity ?? (usedTotal >= 3 ? 'rare' : usedTotal >= 1 ? 'magic' : 'normal')

  // 物品状态：solver 按 gen 精确维护前/后缀计数（apply 不区分 gen，故自行推进）
  const state: ItemState = {
    rarity: startRarity, prefix: usedPre, suffix: usedSuf, crafted: 0, desecrated: 0,
    fractured: 0, corrupted: false, quality: 0, sockets: 0, maxPrefix: maxPre, maxSuffix: maxSuf, itemClass: '', tags: []
  }
  const addAffix = (g: Gen): void => { if (g === 'prefix') state.prefix++; else state.suffix++ }

  const assignments: Assignment[] = []
  const steps: CraftStep[] = []
  let order = 0
  const currency: Record<string, number> = {}
  const bump = (k: string, n = 1): void => { currency[k] = (currency[k] ?? 0) + n }
  const assigned = new Set<SolverTarget>()

  // ---- 步骤 1：镶嵌（符文/魂核，不占词缀位，确定，可多目标） ----
  for (const s of sources) {
    if (assigned.has(s.target) || !s.socket.length) continue
    const sock = s.socket[0]
    order++
    assignments.push({ target: s.target, method: 'socket', detail: sock.name })
    steps.push({ order, method: 'socket', targetLabel: s.target.label, action: sock.name, noteKey: 'craftsim.note.socket', quantity: 1, deterministic: true })
    bump(sock.name)
    assigned.add(s.target)
  }

  // ---- 步骤 2：精华（共享 1 个制造槽）。按当前稀有度选普通/完美精髓，canApply 守门 ----
  const essCands = sources
    .filter((s) => !assigned.has(s.target) && s.essence.length)
    .sort((a, b) => rngHardness(a) - rngHardness(b))
  for (const s of essCands) {
    const g = s.target.gen
    const basic = s.essence.find((e) => !e.isPerfect) // 普通精髓：魔法→稀有
    const perfect = s.essence.find((e) => e.isPerfect) // 完美精髓：稀有，移除1+保证1
    if ((state.rarity === 'normal' || state.rarity === 'magic') && basic) {
      // 普通装需先蜕变成魔法（必成）才能用普通精髓
      if (state.rarity === 'normal') {
        order++
        steps.push({ order, method: 'prep', targetLabel: s.target.label, action: 'Orb of Transmutation', noteKey: 'craftsim.note.prepTransmute', quantity: 1, deterministic: true })
        bump('Orb of Transmutation')
        state.rarity = 'magic'
        addAffix(g === 'prefix' ? 'suffix' : 'prefix') // 蜕变加 1 随机词缀（占对侧，近似）
      }
      if (!canApply(state, cur('essence_magic'))) continue
      order++
      assignments.push({ target: s.target, method: 'essence', detail: basic.essenceName })
      bump(basic.essenceName)
      assigned.add(s.target)
      steps.push({ order, method: 'essence', targetLabel: s.target.label, action: basic.essenceName, noteKey: 'craftsim.note.essMagic', gen: g, quantity: 1, deterministic: true })
      state.rarity = 'rare'; state.crafted = 1; addAffix(g)
      break
    }
    if (state.rarity === 'rare' && perfect && canApply(state, cur('essence_rare'))) {
      order++
      assignments.push({ target: s.target, method: 'essence', detail: perfect.essenceName })
      bump(perfect.essenceName)
      assigned.add(s.target)
      steps.push({ order, method: 'essence', targetLabel: s.target.label, action: perfect.essenceName, noteKey: 'craftsim.note.essPerfect', gen: g, quantity: 1, deterministic: true })
      state.crafted = 1; addAffix(g) // 完美精髓移除1+保证1，净 gen 侧 +1
      break
    }
    // 当前稀有度无适配精髓（如金装只有普通精髓）→ 该目标留给亵渎/RNG
  }

  // ---- 步骤 3：亵渎（独立亵渎槽，需稀有、槽空、总词缀<6） ----
  const desCands = sources
    .filter((s) => !assigned.has(s.target) && s.desecrate.length)
    .sort((a, b) => rngHardness(a) - rngHardness(b))
  for (const s of desCands) {
    if (!canApply(state, cur('desecrate'))) break // 非稀有 / 槽满 / 满位
    order++
    assignments.push({ target: s.target, method: 'desecrate', detail: '亡骨三选一' })
    bump('Abyssal Bone')
    assigned.add(s.target)
    state.desecrated = 1 // 亵渎词缀独立槽，不占前后缀位
    steps.push({ order, method: 'desecrate', targetLabel: s.target.label, action: 'Abyssal Bone', noteKey: 'craftsim.note.desecrate', gen: s.target.gen, quantity: 1, deterministic: false })
    break
  }

  // ---- 步骤 4：崇高石填充（剩余目标走 RNG） ----
  const rngTargets = sources.filter((s) => !assigned.has(s.target))
  let rngPre = 0, rngSuf = 0
  for (const s of rngTargets) { if (s.target.gen === 'prefix') rngPre++; else rngSuf++ }
  const slotOverflow = state.prefix + rngPre > maxPre || state.suffix + rngSuf > maxSuf || state.prefix + state.suffix + rngPre + rngSuf > 6

  const rngOnly = rngTargets.filter((s) => s.target.statId && s.rng)
  let rngSuccessRate = 1
  if (rngOnly.length && !slotOverflow) {
    const anchoredFamilies = new Set(assignments.filter((a) => a.method === 'essence' || a.method === 'desecrate' || a.method === 'socket').map((a) => sourceFamily(sources, a.target)))
    const toSim = (m: SolMod): SimMod => ({ family: m.family, tier: m.tier, ilvl: m.ilvl, weight: m.weight })
    const prefixPool = input.normal.filter((m) => m.gen === 'prefix' && !anchoredFamilies.has(m.family)).map(toSim)
    const suffixPool = input.normal.filter((m) => m.gen === 'suffix' && !anchoredFamilies.has(m.family)).map(toSim)
    const simTargets: SimTarget[] = rngOnly.map((s) => ({ gen: s.target.gen, family: rngFamily(s) }))
    const r = simulate({ prefixPool, suffixPool, itemLevel: input.itemLevel, targets: simTargets, method: 'exaltFill', iterations: 6000, maxRebase: 150 }, rng)
    rngSuccessRate = r.successRate
    for (const k in r.avgCurrency) bump(k, r.avgCurrency[k])
  }

  for (const s of rngTargets) {
    order++
    assignments.push({ target: s.target, method: 'rng', detail: s.rng ? `权重 ${s.rng.weight}` : '无可用途径' })
    const hasRng = !!s.rng
    steps.push({
      order, method: 'rng', targetLabel: s.target.label, action: 'Exalted Orb',
      noteKey: hasRng ? 'craftsim.note.rng' : 'craftsim.note.rngNone',
      gen: hasRng ? s.target.gen : undefined,
      weight: s.rng?.weight,
      quantity: hasRng ? (rngOnly.length && rngSuccessRate > 0 ? 1 / rngSuccessRate : 1) : 0,
      deterministic: false
    })
  }

  const unreachable = rngTargets.some((s) => !s.rng && !s.essence.length && !s.desecrate.length && !s.socket.length)
  const mustSucceed = !slotOverflow && !unreachable && rngOnly.length === 0

  // ---- 步骤 5：终调（确定性收尾，按基底标签；不影响必成/概率） ----
  if (!slotOverflow) {
    const tags = input.itemTags ?? []
    const final = (action: string, noteKey: string, quantity: number, cost?: number): void => {
      order++
      steps.push({ order, method: 'final', targetLabel: '—', action, noteKey, quantity, deterministic: true })
      if (cost) bump(action, cost)
    }
    if (tags.includes('jewellery')) final('Catalyst', 'craftsim.note.finalCatalyst', 1) // 催化剂无统一物价，不计入成本
    const qualityOrb = tags.includes('weapon') ? "Blacksmith's Whetstone" : tags.includes('armour') ? "Armourer's Scrap" : null
    if (qualityOrb) final(qualityOrb, 'craftsim.note.finalQuality', 4, 4) // 4×5% → 20%
    final('Divine Orb', 'craftsim.note.finalDivine', 1, 1) // 数值终调
  }

  return { sources, assignments, steps, mustSucceed, rngSuccessRate, currency, slotOverflow }
}

/** Top-N path candidates built from deterministic anchors plus weighted RNG fallback. */
function legacySolvePaths(input: SolverInput, options: SolvePathsOptions = {}): CraftPathCandidate[] {
  const topN = options.topN ?? 3
  const sources = labelSources(input)
  const candidates: Omit<CraftPathCandidate, 'rank'>[] = []

  const start = startContext(input)

  const anchored = buildAnchoredCandidate(input, sources, start)
  if (anchored) candidates.push(anchored)

  const rngOnly = buildRngOnlyCandidate(input, sources, start)
  if (rngOnly) candidates.push(rngOnly)

  for (const s of sources) {
    const perfect = buildPerfectEssenceCandidate(input, s, start)
    if (perfect) candidates.push(perfect)
    const desecrate = buildDesecrateCandidate(input, s, start)
    if (desecrate) candidates.push(desecrate)
  }

  const unique = new Map<string, Omit<CraftPathCandidate, 'rank'>>()
  for (const c of candidates) {
    if (c.successRate <= 0 || c.slotOverflow) {
      unique.set(candidateSignature(c), c)
      continue
    }
    const key = candidateSignature(c)
    const prev = unique.get(key)
    if (!prev || comparePathCandidate(c, prev) < 0) unique.set(key, c)
  }

  return [...unique.values()]
    .sort(comparePathCandidate)
    .slice(0, topN)
    .map((c, i) => ({ ...c, rank: i + 1 }))
}

export { solveMatrixPaths }

export function solvePaths(input: SolverInput, options: SolvePathsOptions = {}): CraftPathCandidate[] {
  const matrix = solveMatrixPaths(input, options)
  const usableMatrix = matrix.filter((p) => p.successRate > 0 || p.warnings.some((w) => w.includes('不可达')))
  const legacy = legacySolvePaths(input, options)
  const combined = [...usableMatrix, ...legacy].map(normalizePathRisk)
  if (!combined.length) return matrix

  const unique = new Map<string, CraftPathCandidate>()
  for (const c of combined) {
    const key = c.steps.map((s) => `${s.method}:${s.action}:${s.targetLabel}`).join('|') || c.warnings.join('|')
    const prev = unique.get(key)
    if (!prev || comparePathCandidate(c, prev) < 0) unique.set(key, c)
  }

  return [...unique.values()]
    .sort(comparePathCandidate)
    .slice(0, options.topN ?? 3)
    .map((c, i) => ({ ...c, rank: i + 1, title: i === 0 ? '推荐路径' : c.title }))
}

function normalizePathRisk(candidate: CraftPathCandidate): CraftPathCandidate {
  const hasPerfectEssence = candidate.steps.some((s) => s.noteKey === 'craftsim.note.essPerfect')
  if (!hasPerfectEssence || candidate.successRate < 1) return candidate
  const warnings = candidate.warnings.length
    ? candidate.warnings
    : ['Perfect Essence 会随机移除一条现有词缀，当前结果不是必成。']
  return { ...candidate, mustSucceed: false, successRate: 0.75, warnings }
}

interface PathContext {
  rarity: Rarity
  prefix: number
  suffix: number
  maxPrefix: number
  maxSuffix: number
  craftedUsed: boolean
  desecratedUsed: boolean
}

function startContext(input: SolverInput): PathContext {
  const prefix = input.used?.prefix ?? 0
  const suffix = input.used?.suffix ?? 0
  const rarity = input.rarity ?? (prefix + suffix >= 3 ? 'rare' : prefix + suffix >= 1 ? 'magic' : 'normal')
  return {
    rarity,
    prefix,
    suffix,
    maxPrefix: input.maxPrefix ?? 3,
    maxSuffix: input.maxSuffix ?? 3,
    craftedUsed: false,
    desecratedUsed: false
  }
}

function buildAnchoredCandidate(input: SolverInput, sources: TargetSources[], start: PathContext): Omit<CraftPathCandidate, 'rank'> | null {
  const ctx: PathContext = { ...start }
  const assigned = new Set<SolverTarget>()
  const steps: CraftStep[] = []
  const currency: Record<string, number> = {}
  const warnings: string[] = []
  let successRate = 1

  for (const s of sources) {
    const essence = pickUsableEssence(s, ctx)
    if (!essence) continue

    if (ctx.rarity === 'normal' && !essence.isPerfect) {
      pushStep(steps, 'prep', s.target.label, 'Orb of Transmutation', 'craftsim.note.prepTransmute', 1, true)
      bumpCurrency(currency, 'Orb of Transmutation', 1)
      ctx.rarity = 'magic'
      addFillerAffix(ctx, opposite(s.target.gen))
    }

    if (essence.isPerfect) {
      const removeChance = perfectEssenceSafeChance(ctx)
      successRate *= removeChance
      if (removeChance < 1) warnings.push('Perfect Essence 会随机移除一条现有词缀，当前结果不是必成。')
    }

    pushStep(steps, 'essence', s.target.label, essence.essenceName, essence.isPerfect ? 'craftsim.note.essPerfect' : 'craftsim.note.essMagic', 1, !essence.isPerfect)
    bumpCurrency(currency, essence.essenceName, 1)
    ctx.rarity = 'rare'
    ctx.craftedUsed = true
    addTargetAffix(ctx, s.target.gen)
    assigned.add(s.target)
    break
  }

  for (const s of sources) {
    if (assigned.has(s.target) || !s.socket.length) continue
    const sock = s.socket[0]
    pushStep(steps, 'socket', s.target.label, sock.name, 'craftsim.note.socket', 1, true)
    bumpCurrency(currency, sock.name, 1)
    assigned.add(s.target)
  }

  for (const s of sources) {
    if (assigned.has(s.target) || !s.desecrate.length || ctx.desecratedUsed || ctx.rarity !== 'rare') continue
    const chance = desecrateChance(s)
    pushStep(steps, 'desecrate', s.target.label, 'Abyssal Bone', 'craftsim.note.desecrate', 1 / chance, false)
    bumpCurrency(currency, 'Abyssal Bone', 1 / chance)
    successRate *= chance
    ctx.desecratedUsed = true
    assigned.add(s.target)
    warnings.push('亵渎按三选一近似计算，未引入强制命中预兆时不是必成。')
    break
  }

  const rest = sources.filter((s) => !assigned.has(s.target))
  const rng = applyRngTargets(input, rest, ctx, steps, currency)
  successRate *= rng.successRate
  warnings.push(...rng.warnings)

  if (!steps.length) return null
  const slotOverflow = isOverflow(ctx)
  return finalizeCandidate('推荐路径', steps, successRate, currency, warnings, slotOverflow, input.itemTags)
}

function buildRngOnlyCandidate(input: SolverInput, sources: TargetSources[], start: PathContext): Omit<CraftPathCandidate, 'rank'> | null {
  const ctx: PathContext = { ...start, craftedUsed: start.craftedUsed, desecratedUsed: start.desecratedUsed }
  const steps: CraftStep[] = []
  const currency: Record<string, number> = {}
  const warnings: string[] = []
  const rng = applyRngTargets(input, sources, ctx, steps, currency)
  warnings.push(...rng.warnings)
  if (!steps.length || rng.successRate <= 0) return null
  return finalizeCandidate('纯 RNG 路径', steps, rng.successRate, currency, warnings, isOverflow(ctx), input.itemTags)
}

function buildPerfectEssenceCandidate(input: SolverInput, source: TargetSources, start: PathContext): Omit<CraftPathCandidate, 'rank'> | null {
  const essence = source.essence.find((e) => e.isPerfect)
  if (!essence || start.rarity !== 'rare' || start.craftedUsed) return null
  const ctx: PathContext = { ...start }
  const steps: CraftStep[] = []
  const currency: Record<string, number> = {}
  const warnings = ['Perfect Essence 会随机移除一条现有词缀；可用填充对侧或预兆降低风险。']
  const successRate = perfectEssenceSafeChance(ctx)
  pushStep(steps, 'essence', source.target.label, essence.essenceName, 'craftsim.note.essPerfect', 1 / successRate, false)
  bumpCurrency(currency, essence.essenceName, 1 / successRate)
  ctx.craftedUsed = true
  addTargetAffix(ctx, source.target.gen)
  return finalizeCandidate('Perfect Essence 路径', steps, successRate, currency, warnings, isOverflow(ctx), input.itemTags)
}

function buildDesecrateCandidate(input: SolverInput, source: TargetSources, start: PathContext): Omit<CraftPathCandidate, 'rank'> | null {
  if (!source.desecrate.length || start.rarity !== 'rare' || start.desecratedUsed) return null
  const ctx: PathContext = { ...start, desecratedUsed: true }
  const steps: CraftStep[] = []
  const currency: Record<string, number> = {}
  const chance = desecrateChance(source)
  pushStep(steps, 'desecrate', source.target.label, 'Abyssal Bone', 'craftsim.note.desecrate', 1 / chance, false)
  bumpCurrency(currency, 'Abyssal Bone', 1 / chance)
  return finalizeCandidate('亵渎路径', steps, chance, currency, ['亵渎按三选一近似计算，未引入强制命中预兆时不是必成。'], isOverflow(ctx), input.itemTags)
}

function applyRngTargets(
  input: SolverInput,
  sources: TargetSources[],
  ctx: PathContext,
  steps: CraftStep[],
  currency: Record<string, number>
): { successRate: number; warnings: string[] } {
  let successRate = 1
  const warnings: string[] = []
  const usedFamilies = new Set<string>()

  for (const s of sources) {
    const chance = rngTargetChance(input, s.target, usedFamilies)
    if (chance <= 0) {
      warnings.push(`${s.target.label} 当前词缀池不可达。`)
      successRate = 0
      continue
    }

    const action = nextRngAction(ctx, s.target.gen)
    if (!action) {
      warnings.push(`${s.target.label} 没有可用词缀位。`)
      successRate = 0
      continue
    }

    pushStep(steps, 'rng', s.target.label, action, 'craftsim.note.rng', 1 / chance, false, s.target.gen, targetWeight(input, s.target, usedFamilies))
    bumpCurrency(currency, action, 1 / chance)
    successRate *= chance
    usedFamilies.add(rngFamily(s))
    if (ctx.rarity === 'magic' && action === 'Regal Orb') ctx.rarity = 'rare'
    addTargetAffix(ctx, s.target.gen)
  }

  return { successRate, warnings }
}

function nextRngAction(ctx: PathContext, gen: Gen): string | null {
  if (!hasOpenAffix(ctx, gen)) return null
  if (ctx.rarity === 'rare') return 'Exalted Orb'
  if (ctx.rarity === 'magic') return ctx.prefix + ctx.suffix <= 1 ? 'Orb of Augmentation' : 'Regal Orb'
  if (ctx.rarity === 'normal') {
    ctx.rarity = 'magic'
    return 'Orb of Transmutation'
  }
  return null
}

function rngTargetChance(input: SolverInput, target: SolverTarget, blockedFamilies: Set<string>): number {
  const pool = normalPool(input, target.gen, blockedFamilies)
  const total = pool.reduce((sum, m) => sum + m.weight, 0)
  const targetSum = pool
    .filter((m) => m.statId === target.statId && (target.maxTier == null || m.tier <= target.maxTier))
    .reduce((sum, m) => sum + m.weight, 0)
  return total > 0 ? targetSum / total : 0
}

function targetWeight(input: SolverInput, target: SolverTarget, blockedFamilies: Set<string>): number {
  return normalPool(input, target.gen, blockedFamilies)
    .filter((m) => m.statId === target.statId && (target.maxTier == null || m.tier <= target.maxTier))
    .reduce((sum, m) => sum + m.weight, 0)
}

function normalPool(input: SolverInput, gen: Gen, blockedFamilies: Set<string>): SolMod[] {
  return input.normal.filter((m) => m.gen === gen && m.ilvl <= input.itemLevel && !blockedFamilies.has(m.family))
}

function pickUsableEssence(source: TargetSources, ctx: PathContext): SolEssence | null {
  if (ctx.craftedUsed) return null
  if (ctx.rarity === 'rare') return source.essence.find((e) => e.isPerfect) ?? null
  return source.essence.find((e) => !e.isPerfect) ?? null
}

function perfectEssenceSafeChance(ctx: PathContext): number {
  const removable = ctx.prefix + ctx.suffix
  if (removable <= 0) return 1
  // Without exact current affix identities, keep this conservative: one random
  // removal is treated as risky and exposed to the user instead of guaranteed.
  return Math.max(1 / removable, (removable - 1) / removable)
}

function desecrateChance(source: TargetSources): number {
  return 1 / Math.max(3, source.desecrate.length)
}

function addTargetAffix(ctx: PathContext, gen: Gen): void {
  if (gen === 'prefix') ctx.prefix++
  else ctx.suffix++
}

function addFillerAffix(ctx: PathContext, gen: Gen): void {
  addTargetAffix(ctx, gen)
}

function opposite(gen: Gen): Gen {
  return gen === 'prefix' ? 'suffix' : 'prefix'
}

function hasOpenAffix(ctx: PathContext, gen?: Gen): boolean {
  if (gen === 'prefix') return ctx.prefix < ctx.maxPrefix
  if (gen === 'suffix') return ctx.suffix < ctx.maxSuffix
  return ctx.prefix < ctx.maxPrefix || ctx.suffix < ctx.maxSuffix
}

function isOverflow(ctx: PathContext): boolean {
  return ctx.prefix > ctx.maxPrefix || ctx.suffix > ctx.maxSuffix || ctx.prefix + ctx.suffix > 6
}

function pushStep(
  steps: CraftStep[],
  method: Method,
  targetLabel: string,
  action: string,
  noteKey: string,
  quantity: number,
  deterministic: boolean,
  gen?: Gen,
  weight?: number
): void {
  steps.push({
    order: steps.length + 1,
    method,
    targetLabel,
    action,
    noteKey,
    gen,
    weight,
    quantity,
    deterministic
  })
}

function bumpCurrency(currency: Record<string, number>, name: string, n: number): void {
  currency[name] = (currency[name] ?? 0) + n
}

function finalizeCandidate(
  title: string,
  steps: CraftStep[],
  successRate: number,
  currency: Record<string, number>,
  warnings: string[],
  slotOverflow: boolean,
  itemTags?: string[]
): Omit<CraftPathCandidate, 'rank'> {
  const clamped = Math.max(0, Math.min(1, successRate))
  if (!slotOverflow) appendFinalSteps(steps, currency, itemTags)
  return {
    title,
    steps,
    mustSucceed: clamped === 1 && warnings.length === 0 && !slotOverflow,
    successRate: clamped,
    currency,
    score: pathScore(clamped, currency, warnings, slotOverflow),
    warnings,
    slotOverflow
  }
}

function appendFinalSteps(steps: CraftStep[], currency: Record<string, number>, itemTags?: string[]): void {
  const tags = itemTags ?? []
  if (tags.includes('jewellery')) pushStep(steps, 'final', '-', 'Catalyst', 'craftsim.note.finalCatalyst', 1, true)
  const qualityOrb = tags.includes('weapon') ? "Blacksmith's Whetstone" : tags.includes('armour') ? "Armourer's Scrap" : null
  if (qualityOrb) {
    pushStep(steps, 'final', '-', qualityOrb, 'craftsim.note.finalQuality', 4, true)
    bumpCurrency(currency, qualityOrb, 4)
  }
  pushStep(steps, 'final', '-', 'Divine Orb', 'craftsim.note.finalDivine', 1, true)
  bumpCurrency(currency, 'Divine Orb', 1)
}

function pathScore(successRate: number, currency: Record<string, number>, warnings: string[], slotOverflow: boolean): number {
  const cost = Object.values(currency).reduce((sum, n) => sum + n, 0)
  return (slotOverflow ? 1_000_000 : 0) + warnings.length * 100 + (1 - successRate) * 1000 + cost
}

function comparePathCandidate(a: Omit<CraftPathCandidate, 'rank'>, b: Omit<CraftPathCandidate, 'rank'>): number {
  if (a.slotOverflow !== b.slotOverflow) return a.slotOverflow ? 1 : -1
  if (a.mustSucceed !== b.mustSucceed) return a.mustSucceed ? -1 : 1
  if (Math.abs(a.successRate - b.successRate) > 0.000001) return b.successRate - a.successRate
  return a.score - b.score
}

function candidateSignature(c: Omit<CraftPathCandidate, 'rank'>): string {
  return c.steps.map((s) => `${s.method}:${s.targetLabel}:${s.action}`).join('|')
}

function rngFamily(s: TargetSources): string {
  return s.rng?.tiers[0]?.family ?? s.target.statId
}
function sourceFamily(sources: TargetSources[], t: SolverTarget): string {
  const s = sources.find((x) => x.target === t)
  return s ? rngFamily(s) : t.statId
}
