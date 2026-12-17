/**
 * 通货行为共性助手：从 transition.ts / macro.ts / cost.ts / actions.ts 抽出的
 * 池聚合、加词/删词分布、填充分层、预知(lock)折叠、命中写入、成本横切等公用计算。
 * 各 behavior 模块调这里的纯函数而非各自重写；池聚合缓存(poolAgg/aggCache)热点机制原样保留。
 * author: wangjie
 */
import type { AbstractState, TargetHit } from '../state'
import { fillOf, packState, sideCap, slotUsage } from '../state'
import type { MdpAction, MdpActionKind } from '../actions'
import type { MdpContext, PoolAgg, Transition } from '../transition'
import type { TargetAffixSpec } from '../../types'
import { modMatchesTarget, splitFamilies, tierMatches } from '../../state'
import type { SolEssence, SolMod, SolSocket } from '../../index'
import type { MdpCostItem } from './types'

// —— 动作合法性:池覆盖判定(actions.ts 搬移) ——
// 各判定都含目标 source 门槛(对齐 state.ts sourceMatches 与 poolAgg 的普通加词语义):
// 通货产出的词缀 source 固定(精髓=essence/亵渎=desecrated/镶嵌=socket),只可满足同 source 或 'any' 目标。
export const essenceCoversTarget = (essences: SolEssence[], t: TargetAffixSpec, perfect: boolean): boolean =>
  (t.source === 'any' || t.source === 'essence') &&
  essences.some((e) => {
    if (e.isPerfect !== perfect || e.gen !== t.gen || !modMatchesTarget(e, t)) return false
    // 若数据库已标注精髓精确 T 阶（tier != null），严格按 tierMatches 校验；否则沿用旧兜底
    if (e.tier != null) return tierMatches(e.tier, t.tier)
    return perfect || t.tier.mode === 'any'
  })

export const desecrateCoversTarget = (mods: SolMod[], t: TargetAffixSpec): boolean =>
  (t.source === 'any' || t.source === 'desecrated') &&
  mods.some((m) => m.gen === t.gen && modMatchesTarget(m, t) && tierMatches(m.tier, t.tier))

export const socketCoversTarget = (socks: SolSocket[], t: TargetAffixSpec): boolean =>
  (t.source === 'any' || t.source === 'socket') && socks.some((sk) => sk.statId === t.statId)

// —— pool 重建(transition.ts 搬移) ——
const occupiedFamilies = (s: AbstractState, ctx: MdpContext): Set<string> => {
  const occ = new Set<string>()
  s.targetHits.forEach((h, i) => {
    if (h !== 'miss') {
      for (const f of splitFamilies(ctx.targets[i].family)) occ.add(f)
    }
  })
  return occ
}
/** 同化锚点:已命中目标对应词的 tag 并集(§5.2;§4.3-A 忽略填充 tag) */
const anchorTags = (s: AbstractState, ctx: MdpContext): Set<string> => {
  const tags = new Set<string>()
  s.targetHits.forEach((h, i) => {
    if (h === 'miss') return
    const t = ctx.targets[i]
    for (const m of ctx.pools.normal) if (m.gen === t.gen && modMatchesTarget(m, t)) m.tags?.forEach((g) => tags.add(g))
  })
  return tags
}
const sidePool = (mods: SolMod[], gen: 'prefix' | 'suffix', itemLevel: number, occ: Set<string>): SolMod[] =>
  mods.filter((m) => {
    if (m.gen !== gen || (m.ilvl != null && m.ilvl > itemLevel)) return false
    if (!m.family.includes('+')) return !occ.has(m.family)
    return !splitFamilies(m.family).some((f) => occ.has(f))
  })
const weightOf = (pool: SolMod[]): number => pool.reduce((a, m) => a + m.weight, 0)
const targetWeight = (pool: SolMod[], t: TargetAffixSpec): number =>
  pool.filter((m) => modMatchesTarget(m, t) && tierMatches(m.tier, t.tier)).reduce((a, m) => a + m.weight, 0)

// —— 状态变换(transition.ts 搬移) ——
/** 单态克隆(显式字面量):spread+计算属性走 V8 慢路径,建图克隆是千万次级热点 */
const cloneState = (s: AbstractState): AbstractState => ({
  rarity: s.rarity,
  corrupted: s.corrupted,
  craftedCount: s.craftedCount,
  astridUsed: s.astridUsed,
  serleUsed: s.serleUsed,
  desecratedUsed: s.desecratedUsed,
  fractureUsed: s.fractureUsed,
  targetHits: s.targetHits,
  prefixFillLow: s.prefixFillLow,
  prefixFillHigh: s.prefixFillHigh,
  suffixFillLow: s.suffixFillLow,
  suffixFillHigh: s.suffixFillHigh,
})
export const withHit = (s: AbstractState, i: number, hit: TargetHit): AbstractState => {
  const c = cloneState(s)
  const th = s.targetHits.slice()
  th[i] = hit
  c.targetHits = th
  return c
}
type FillTier = 'low' | 'high'
const FILL_KEY: Record<'prefix' | 'suffix', Record<FillTier, 'prefixFillLow' | 'prefixFillHigh' | 'suffixFillLow' | 'suffixFillHigh'>> = {
  prefix: { low: 'prefixFillLow', high: 'prefixFillHigh' },
  suffix: { low: 'suffixFillLow', high: 'suffixFillHigh' },
}
const withFill = (s: AbstractState, gen: 'prefix' | 'suffix', tier: FillTier): AbstractState => {
  const c = cloneState(s)
  if (gen === 'prefix') { if (tier === 'low') c.prefixFillLow++; else c.prefixFillHigh++ }
  else if (tier === 'low') c.suffixFillLow++
  else c.suffixFillHigh++
  return c
}
const dropFill = (s: AbstractState, gen: 'prefix' | 'suffix', tier: FillTier): AbstractState => {
  const c = cloneState(s)
  if (gen === 'prefix') { if (tier === 'low') c.prefixFillLow--; else c.prefixFillHigh-- }
  else if (tier === 'low') c.suffixFillLow--
  else c.suffixFillHigh--
  return c
}
export const asRare = (s: AbstractState): AbstractState => { const c = cloneState(s); c.rarity = 'rare'; return c }
export const asMagic = (s: AbstractState): AbstractState => { const c = cloneState(s); c.rarity = 'magic'; return c }

/** 合并等价状态转移(概率相加;packState 数字键,签名字符串不进建图热路径) */
export function mergeTransitions(ts: Transition[]): Transition[] {
  const m = new Map<number, Transition>()
  for (const t of ts) {
    const k = packState(t.next)
    const e = m.get(k)
    if (e) e.prob += t.prob
    else m.set(k, { prob: t.prob, next: t.next })
  }
  return [...m.values()]
}

const HIT_N: Record<TargetHit, number> = { miss: 0, hit: 1, 'hit-fractured': 2 }

/** 池聚合(带缓存):命中组合决定 family 占用与"目标词"集合,同键全局只扫一次池 */
function poolAgg(s: AbstractState, gen: 'prefix' | 'suffix', ctx: MdpContext, minFloor: number, homo: boolean): PoolAgg {
  // 数字键(热路径,避免每次 join 长字符串):命中组合按 3 进制 + 侧/遗骨档/同化混合进制
  let key = 0
  for (const h of s.targetHits) key = key * 3 + HIT_N[h]
  key = ((key * 2 + (gen === 'prefix' ? 0 : 1)) * 256 + minFloor) * 2 + (homo ? 1 : 0)
  const cached = ctx.aggCache?.get(key)
  if (cached) return cached
  const occ = occupiedFamilies(s, ctx)
  let pool = sidePool(ctx.pools.normal, gen, ctx.itemLevel, occ)
  if (minFloor > 0) pool = pool.filter((m) => (m.ilvl ?? 0) >= minFloor)
  if (homo) {
    const tags = anchorTags(s, ctx)
    pool = tags.size ? pool.filter((m) => m.tags?.some((g) => tags.has(g))) : pool
  }
  const lowThr = ctx.lowThr ?? 0
  const targetW = ctx.targets.map((t, i) => {
    if (t.gen !== gen || s.targetHits[i] !== 'miss') return 0
    if (t.source !== 'normal' && t.source !== 'any') return 0 // 非 normal 目标不由普通加词命中
    return targetWeight(pool, t)
  })
  let fillLow = 0, fillHigh = 0
  for (const m of pool) {
    const isTargetMod = ctx.targets.some((t, i) => s.targetHits[i] === 'miss' && t.gen === gen && (t.source === 'normal' || t.source === 'any') && modMatchesTarget(m, t) && tierMatches(m.tier, t.tier))
    if (isTargetMod) continue
    if (m.ilvl < lowThr) fillLow += m.weight
    else fillHigh += m.weight
  }
  const agg: PoolAgg = { total: weightOf(pool), targetW, fillLow, fillHigh }
  ctx.aggCache?.set(key, agg)
  return agg
}

/** 定向加一条词(某侧):命中该侧剩余目标 or 填充(分低/高档) */
export function addOneWord(s: AbstractState, gen: 'prefix' | 'suffix', ctx: MdpContext, transform: (x: AbstractState) => AbstractState = (x) => x, minFloor = 0, homo = false): Transition[] {
  const use = slotUsage(s, ctx.targets)
  if ((gen === 'prefix' ? use.prefix : use.suffix) >= sideCap(s, gen, ctx.baseCap ?? 3)) return [] // 该侧槽满,无法加词
  const a = poolAgg(s, gen, ctx, minFloor, homo)
  if (a.total <= 0) return []
  const out: Transition[] = []
  a.targetW.forEach((w, i) => { if (w > 0) out.push({ prob: w / a.total, next: transform(withHit(s, i, 'hit')) }) })
  if (a.fillLow / a.total > 1e-9) out.push({ prob: a.fillLow / a.total, next: transform(withFill(s, gen, 'low')) })
  if (a.fillHigh / a.total > 1e-9) out.push({ prob: a.fillHigh / a.total, next: transform(withFill(s, gen, 'high')) })
  return out
}

/** 强效崇高:同侧连加两词(链式;第二词无处落=槽满/池空则退化为一词)。§5.2 数量维度 */
export function addTwoWords(s: AbstractState, gen: 'prefix' | 'suffix', ctx: MdpContext, minFloor: number, homo = false): Transition[] {
  const out: Transition[] = []
  for (const f of addOneWord(s, gen, ctx, (x) => x, minFloor, homo)) {
    const second = addOneWord(f.next, gen, ctx, (x) => x, minFloor, homo)
    if (!second.length) out.push(f)
    else for (const g of second) out.push({ prob: f.prob * g.prob, next: g.next })
  }
  return mergeTransitions(out)
}

/** 加一条词落在随机侧(蜕变/富豪/增幅):命中各剩余目标 or 按侧+档位填充 */
export function addOneWordAnySide(s: AbstractState, ctx: MdpContext, transform: (x: AbstractState) => AbstractState, minFloor = 0, homo = false): Transition[] {
  const use = slotUsage(s, ctx.targets)
  // 加词只落有空槽的侧(§4:槽满侧不再落词,否则填充无界、状态爆炸)
  const empty: PoolAgg = { total: 0, targetW: [], fillLow: 0, fillHigh: 0 }
  const baseCap = ctx.baseCap ?? 3
  const aP = use.prefix < sideCap(s, 'prefix', baseCap) ? poolAgg(s, 'prefix', ctx, minFloor, homo) : empty
  const aS = use.suffix < sideCap(s, 'suffix', baseCap) ? poolAgg(s, 'suffix', ctx, minFloor, homo) : empty
  const total = aP.total + aS.total
  if (total <= 0) return []
  const out: Transition[] = []
  const sideBranches = (gen: 'prefix' | 'suffix', a: PoolAgg): void => {
    a.targetW.forEach((w, i) => { if (w > 0) out.push({ prob: w / total, next: transform(withHit(s, i, 'hit')) }) })
    if (a.fillLow / total > 1e-9) out.push({ prob: a.fillLow / total, next: transform(withFill(s, gen, 'low')) })
    if (a.fillHigh / total > 1e-9) out.push({ prob: a.fillHigh / total, next: transform(withFill(s, gen, 'high')) })
  }
  sideBranches('prefix', aP)
  sideBranches('suffix', aS)
  return out
}

export interface DelBranch { prob: number; afterDel: AbstractState }

/** 删一条词分布(fractured 命中受保护;可限定侧 gen;低/高档填充与命中目标均匀随机) */
export function deleteDistribution(s: AbstractState, ctx: MdpContext, gen?: 'prefix' | 'suffix'): DelBranch[] {
  const hitIdx = s.targetHits
    .map((h, i) => (h === 'hit' ? i : -1))
    .filter((i) => i >= 0 && ctx.targets[i].source !== 'socket' && (!gen || ctx.targets[i].gen === gen))
  const cells: { n: number; make: () => AbstractState }[] = []
  for (const g of ['prefix', 'suffix'] as const) {
    if (gen && g !== gen) continue
    for (const tier of ['low', 'high'] as const) {
      const n = s[FILL_KEY[g][tier]]
      if (n > 0) cells.push({ n, make: () => dropFill(s, g, tier) })
    }
  }
  const N = cells.reduce((a, c) => a + c.n, 0) + hitIdx.length
  if (N <= 0) return []
  const out: DelBranch[] = cells.map((c) => ({ prob: c.n / N, afterDel: c.make() }))
  for (const i of hitIdx) out.push({ prob: 1 / N, afterDel: withHit(s, i, 'miss') })
  return out
}

/**
 * 削切删除分布(§7A.4/§7A.6):删「modifier level 最低」的词,不分前后缀。
 * 低档填充(ilvl < 全部目标需求) > 0 → 安全:只在低档里随机删;
 * 低档耗尽 → 风险转移:高档填充与命中目标 ilvl 无法排序(抽象丢失),保守按均匀随机删,
 * 不能当安全循环(设计红线)。并列最低随机删的规则 poe2db 未载,按社区通行认知近似(已标注)。
 */
export function whittleDelete(s: AbstractState, ctx: MdpContext): DelBranch[] {
  const cells: { n: number; make: () => AbstractState }[] = []
  for (const g of ['prefix', 'suffix'] as const) {
    const n = s[FILL_KEY[g].low]
    if (n > 0) cells.push({ n, make: () => dropFill(s, g, 'low') })
  }
  const NLow = cells.reduce((a, c) => a + c.n, 0)
  if (NLow > 0) return cells.map((c) => ({ prob: c.n / NLow, afterDel: c.make() }))
  return deleteDistribution(s, ctx) // k=0:风险删除(可能删中目标)
}

/**
 * 分裂石:随机锁定物品上任一词缀(poe2db:"Fracture a random modifier",不可定向)。
 * socket 来源的命中(符文/魂核)不是显式词缀、物理上不可被分裂,排除出候选与分母(对齐 deleteDistribution)。
 */
export function fractureBranches(s: AbstractState, targets: TargetAffixSpec[]): Transition[] {
  const hits = s.targetHits.map((h, i) => (h === 'hit' ? i : -1)).filter((i) => i >= 0 && targets[i].source !== 'socket')
  const fills = fillOf(s, 'prefix') + fillOf(s, 'suffix')
  const N = hits.length + fills
  if (N <= 0) return []
  const out: Transition[] = hits.map((i) => ({ prob: 1 / N, next: { ...withHit(s, i, 'hit-fractured'), fractureUsed: true } }))
  // 锁中填充 → 浪费一次(占分裂槽;近似:被锁填充仍按可删词计,方向保守、不高估分裂收益)
  if (fills > 0) out.push({ prob: fills / N, next: { ...s, fractureUsed: true } })
  return out
}

export const hitCount = (x: AbstractState): number => x.targetHits.filter((h) => h !== 'miss').length

/**
 * 预知(悉妮蔻拉的发丝)折叠:预知下一通货结果、不满意就打 1 级品质清除预知重摇 →
 * 「只保留前进分支并归一」(exalt/chaos=命中新目标,fracture=锁中目标);
 * 期望预知轮数 = 1/P(前进) 回填 action.lockTries 供成本计价。
 */
export function foldLock(s: AbstractState, action: MdpAction, raw: Transition[]): Transition[] {
  if (!action.lock || !raw.length) return raw
  const cur = hitCount(s)
  const forward = action.kind === 'fracture'
    ? raw.filter((t) => t.next.targetHits.some((h, i) => h === 'hit-fractured' && s.targetHits[i] === 'hit'))
    : raw.filter((t) => hitCount(t.next) > cur)
  const pF = forward.reduce((a, t) => a + t.prob, 0)
  if (pF <= 1e-12) return [] // 无前进分支,预知无意义
  action.lockTries = 1 / pF
  return forward.map((t) => ({ prob: t.prob / pF, next: t.next }))
}

// —— 宏边状态写入(macro.ts 搬移) ——
export const setHitById = (s: AbstractState, ctx: MdpContext, targetId?: string): AbstractState => {
  const i = ctx.targets.findIndex((t) => t.targetId === targetId)
  if (i < 0) return s
  const th = [...s.targetHits]
  th[i] = 'hit'
  return { ...s, targetHits: th }
}

/** 移一随机词(优先移一填充，指定 preferGen 时优先删该侧填充保证不越槽上限；低档优先) */
export const removeOneFill = (s: AbstractState, preferGen?: 'prefix' | 'suffix'): AbstractState => {
  const order: readonly ('suffixFillLow' | 'suffixFillHigh' | 'prefixFillLow' | 'prefixFillHigh')[] =
    preferGen === 'prefix'
      ? ['prefixFillLow', 'prefixFillHigh', 'suffixFillLow', 'suffixFillHigh']
      : ['suffixFillLow', 'suffixFillHigh', 'prefixFillLow', 'prefixFillHigh']
  for (const k of order) {
    if (s[k] > 0) return { ...s, [k]: s[k] - 1 }
  }
  return s
}

// —— 成本横切(cost.ts 搬移) ——
/** 预知通货(悉妮蔻拉的发丝,poe2db: Hinekora's Lock) */
export const HINEKORA = "Hinekora's Lock"
/** 预知计价:每轮发丝×期望轮数(失败打品质重置,品质通货价忽略) */
export const lockItems = (action: MdpAction): MdpCostItem[] =>
  action.lock ? [{ currency: HINEKORA, count: Math.max(1, action.lockTries ?? 1) }] : []

export const targetById = (targets: TargetAffixSpec[], id?: string): TargetAffixSpec | undefined => targets.find((t) => t.targetId === id)

/** 宏边确定性通货种类(精髓/亵渎/镶嵌/Serle/Astrid):转移由 macro 分发、随机通货管线返回 [] */
export const MACRO_KINDS: ReadonlySet<MdpActionKind> = new Set<MdpActionKind>([
  'essence', 'perfect-essence', 'desecrate', 'socket', 'serle', 'astrid',
])

/** MDP 动作 → 对应通货英文名(供成本兜底;精确组合计价见各 behavior.costItems) */
export const MDP_CURRENCY: Record<MdpActionKind, string> = {
  transmute: 'Orb of Transmutation',
  alchemy: 'Orb of Alchemy',
  augment: 'Orb of Augmentation',
  regal: 'Regal Orb',
  exalt: 'Exalted Orb',
  chaos: 'Chaos Orb',
  annul: 'Orb of Annulment',
  essence: 'Essence',
  'perfect-essence': 'Perfect Essence',
  desecrate: 'Abyssal Bone',
  socket: "Artificer's Orb",
  fracture: 'Fracturing Orb',
  serle: "Serle's Triumph",
  astrid: "Astrid's Creativity",
}
