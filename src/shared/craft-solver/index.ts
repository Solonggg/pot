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

export type Gen = 'prefix' | 'suffix'

export interface SolMod { statId: string | null; family: string; gen: Gen; tier: number; ilvl: number; weight: number }
export interface SolEssence { statId: string | null; gen: Gen; essenceName: string; isPerfect: boolean; removes: boolean }
export interface SolSocket { statId: string | null; name: string }

export interface SolverTarget {
  statId: string
  gen: Gen
  label: string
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

function rngFamily(s: TargetSources): string {
  return s.rng?.tiers[0]?.family ?? s.target.statId
}
function sourceFamily(sources: TargetSources[], t: SolverTarget): string {
  const s = sources.find((x) => x.target === t)
  return s ? rngFamily(s) : t.statId
}
