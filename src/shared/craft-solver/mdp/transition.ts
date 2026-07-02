/**
 * 全枚举状态图 MDP —— 阶段②(后半):随机通货转移(方法论 §6 / §7A)。
 *
 * 从抽象状态重建 pool 上下文:占用 family = 命中目标的 family(填充 family 近似忽略,§4.3-A);
 * 加词动作按「Σ剩余目标权重/池」命中各剩余目标,填充分支按 ilvl 阈值分层(低档=削切可牺牲,§7A);
 * 概率和 = 1(池非空时)。
 *
 * 覆盖:蜕变/富豪(定向/同化)/点金(定向,链式补4词)/崇高(全维度)/混沌(随机删/抹除定向/削切/变体)/
 * 湮灭(定向/大幅×2)/分裂(随机锁全词)/预知 lock(前进分支归一,期望轮数回填 action.lockTries)。
 * 宏边(精髓/亵渎/镶嵌/Serle/Astrid)见 macro.ts。
 * author: wangjie
 */
import type { AbstractState, TargetHit } from './state'
import { abstractSignature, fillOf, sideCap, slotUsage } from './state'
import type { MdpAction } from './actions'
import type { CraftRoutePools, TargetAffixSpec } from '../types'
import { tierMatches } from '../state'
import type { SolMod } from '../index'

export interface MdpContext {
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
  itemLevel: number
  /** 同化预兆可用(需有锚点词,§5.2) */
  homogenisingOk?: boolean
  /** 填充分层阈值 = 全部目标的最低需求 ilvl(§7A;solve 预计算) */
  lowThr?: number
  /** 池聚合缓存(键=命中组合×侧×minFloor×同化;BFS 每状态×每动作重复扫池是热点,聚合只依赖这四元) */
  aggCache?: Map<string, PoolAgg>
}

/** 某侧池在给定命中组合下的聚合量:总权重 / 各目标命中权重 / 填充低高档权重 */
interface PoolAgg {
  total: number
  /** 与 targets 同序;非本侧/已命中目标为 0 */
  targetW: number[]
  fillLow: number
  fillHigh: number
}

export interface Transition {
  prob: number
  next: AbstractState
}

/** 全部目标的最低需求 ilvl(满足 tier 约束的池内词最小 ilvl;削切分层阈值) */
export function lowThreshold(targets: TargetAffixSpec[], pools: CraftRoutePools): number {
  let thr = Infinity
  for (const t of targets) {
    for (const m of [...pools.normal, ...pools.desecrated]) {
      if (m.gen === t.gen && (m.statId === t.statId || m.family === t.family) && tierMatches(m.tier, t.tier)) thr = Math.min(thr, m.ilvl)
    }
  }
  return Number.isFinite(thr) ? thr : 0
}

// —— pool 重建 ——
const occupiedFamilies = (s: AbstractState, ctx: MdpContext): Set<string> => {
  const occ = new Set<string>()
  s.targetHits.forEach((h, i) => { if (h !== 'miss') occ.add(ctx.targets[i].family) })
  return occ
}
/** 同化锚点:已命中目标对应词的 tag 并集(§5.2;§4.3-A 忽略填充 tag) */
const anchorTags = (s: AbstractState, ctx: MdpContext): Set<string> => {
  const tags = new Set<string>()
  s.targetHits.forEach((h, i) => {
    if (h === 'miss') return
    const t = ctx.targets[i]
    for (const m of ctx.pools.normal) if (m.gen === t.gen && (m.statId === t.statId || m.family === t.family)) m.tags?.forEach((g) => tags.add(g))
  })
  return tags
}
const sidePool = (mods: SolMod[], gen: 'prefix' | 'suffix', itemLevel: number, occ: Set<string>): SolMod[] =>
  mods.filter((m) => m.gen === gen && (m.ilvl == null || m.ilvl <= itemLevel) && !occ.has(m.family))
const weightOf = (pool: SolMod[]): number => pool.reduce((a, m) => a + m.weight, 0)
const targetWeight = (pool: SolMod[], t: TargetAffixSpec): number =>
  pool.filter((m) => (m.statId === t.statId || m.family === t.family) && tierMatches(m.tier, t.tier)).reduce((a, m) => a + m.weight, 0)

// —— 状态变换 ——
const withHit = (s: AbstractState, i: number, hit: TargetHit): AbstractState => {
  const th = [...s.targetHits]; th[i] = hit; return { ...s, targetHits: th }
}
type FillTier = 'low' | 'high'
const FILL_KEY: Record<'prefix' | 'suffix', Record<FillTier, 'prefixFillLow' | 'prefixFillHigh' | 'suffixFillLow' | 'suffixFillHigh'>> = {
  prefix: { low: 'prefixFillLow', high: 'prefixFillHigh' },
  suffix: { low: 'suffixFillLow', high: 'suffixFillHigh' },
}
const withFill = (s: AbstractState, gen: 'prefix' | 'suffix', tier: FillTier): AbstractState => {
  const k = FILL_KEY[gen][tier]
  return { ...s, [k]: s[k] + 1 }
}
const dropFill = (s: AbstractState, gen: 'prefix' | 'suffix', tier: FillTier): AbstractState => {
  const k = FILL_KEY[gen][tier]
  return { ...s, [k]: s[k] - 1 }
}
const asRare = (s: AbstractState): AbstractState => ({ ...s, rarity: 'rare' })
const asMagic = (s: AbstractState): AbstractState => ({ ...s, rarity: 'magic' })

/** 合并同签名转移(概率相加) */
export function mergeTransitions(ts: Transition[]): Transition[] {
  const m = new Map<string, Transition>()
  for (const t of ts) {
    const k = abstractSignature(t.next)
    const e = m.get(k)
    if (e) e.prob += t.prob
    else m.set(k, { prob: t.prob, next: t.next })
  }
  return [...m.values()]
}

/** 池聚合(带缓存):命中组合决定 family 占用与"目标词"集合,同键全局只扫一次池 */
function poolAgg(s: AbstractState, gen: 'prefix' | 'suffix', ctx: MdpContext, minFloor: number, homo: boolean): PoolAgg {
  const key = `${s.targetHits.join('')}|${gen}|${minFloor}|${homo ? 1 : 0}`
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
    const isTargetMod = ctx.targets.some((t, i) => s.targetHits[i] === 'miss' && t.gen === gen && (t.source === 'normal' || t.source === 'any') && (m.statId === t.statId || m.family === t.family) && tierMatches(m.tier, t.tier))
    if (isTargetMod) continue
    if (m.ilvl < lowThr) fillLow += m.weight
    else fillHigh += m.weight
  }
  const agg: PoolAgg = { total: weightOf(pool), targetW, fillLow, fillHigh }
  ctx.aggCache?.set(key, agg)
  return agg
}

/** 定向加一条词(某侧):命中该侧剩余目标 or 填充(分低/高档) */
function addOneWord(s: AbstractState, gen: 'prefix' | 'suffix', ctx: MdpContext, transform: (x: AbstractState) => AbstractState = (x) => x, minFloor = 0, homo = false): Transition[] {
  const use = slotUsage(s, ctx.targets)
  if ((gen === 'prefix' ? use.prefix : use.suffix) >= sideCap(s, gen)) return [] // 该侧槽满,无法加词
  const a = poolAgg(s, gen, ctx, minFloor, homo)
  if (a.total <= 0) return []
  const out: Transition[] = []
  a.targetW.forEach((w, i) => { if (w > 0) out.push({ prob: w / a.total, next: transform(withHit(s, i, 'hit')) }) })
  if (a.fillLow / a.total > 1e-9) out.push({ prob: a.fillLow / a.total, next: transform(withFill(s, gen, 'low')) })
  if (a.fillHigh / a.total > 1e-9) out.push({ prob: a.fillHigh / a.total, next: transform(withFill(s, gen, 'high')) })
  return out
}

/** 强效崇高:同侧连加两词(链式;第二词无处落=槽满/池空则退化为一词)。§5.2 数量维度 */
function addTwoWords(s: AbstractState, gen: 'prefix' | 'suffix', ctx: MdpContext, minFloor: number, homo = false): Transition[] {
  const out: Transition[] = []
  for (const f of addOneWord(s, gen, ctx, (x) => x, minFloor, homo)) {
    const second = addOneWord(f.next, gen, ctx, (x) => x, minFloor, homo)
    if (!second.length) out.push(f)
    else for (const g of second) out.push({ prob: f.prob * g.prob, next: g.next })
  }
  return mergeTransitions(out)
}

/** 加一条词落在随机侧(蜕变/富豪/增幅):命中各剩余目标 or 按侧+档位填充 */
function addOneWordAnySide(s: AbstractState, ctx: MdpContext, transform: (x: AbstractState) => AbstractState, homo = false): Transition[] {
  const use = slotUsage(s, ctx.targets)
  // 加词只落有空槽的侧(§4:槽满侧不再落词,否则填充无界、状态爆炸)
  const empty: PoolAgg = { total: 0, targetW: [], fillLow: 0, fillHigh: 0 }
  const aP = use.prefix < sideCap(s, 'prefix') ? poolAgg(s, 'prefix', ctx, 0, homo) : empty
  const aS = use.suffix < sideCap(s, 'suffix') ? poolAgg(s, 'suffix', ctx, 0, homo) : empty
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

interface DelBranch { prob: number; afterDel: AbstractState }

/** 删一条词分布(fractured 命中受保护;可限定侧 gen;低/高档填充与命中目标均匀随机) */
function deleteDistribution(s: AbstractState, ctx: MdpContext, gen?: 'prefix' | 'suffix'): DelBranch[] {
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
function whittleDelete(s: AbstractState, ctx: MdpContext): DelBranch[] {
  const cells: { n: number; make: () => AbstractState }[] = []
  for (const g of ['prefix', 'suffix'] as const) {
    const n = s[FILL_KEY[g].low]
    if (n > 0) cells.push({ n, make: () => dropFill(s, g, 'low') })
  }
  const NLow = cells.reduce((a, c) => a + c.n, 0)
  if (NLow > 0) return cells.map((c) => ({ prob: c.n / NLow, afterDel: c.make() }))
  return deleteDistribution(s, ctx) // k=0:风险删除(可能删中目标)
}

/** 分裂石:随机锁定物品上任一词缀(poe2db:"Fracture a random modifier",不可定向) */
function fractureBranches(s: AbstractState): Transition[] {
  const hits = s.targetHits.map((h, i) => (h === 'hit' ? i : -1)).filter((i) => i >= 0)
  const fills = fillOf(s, 'prefix') + fillOf(s, 'suffix')
  const N = hits.length + fills
  if (N <= 0) return []
  const out: Transition[] = hits.map((i) => ({ prob: 1 / N, next: { ...withHit(s, i, 'hit-fractured'), fractureUsed: true } }))
  // 锁中填充 → 浪费一次(占分裂槽;近似:被锁填充仍按可删词计,方向保守、不高估分裂收益)
  if (fills > 0) out.push({ prob: fills / N, next: { ...s, fractureUsed: true } })
  return out
}

const hitCount = (x: AbstractState): number => x.targetHits.filter((h) => h !== 'miss').length

/** 无预知的原始转移(lock 归一前) */
function applyRaw(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
  switch (action.kind) {
    case 'transmute':
      return mergeTransitions(addOneWordAnySide(s, ctx, asMagic))
    case 'regal':
      return mergeTransitions(action.gen ? addOneWord(s, action.gen, ctx, asRare, 0, !!action.homogenising) : addOneWordAnySide(s, ctx, asRare, !!action.homogenising))
    case 'augment':
      return mergeTransitions(addOneWordAnySide(s, ctx, (x) => x))
    case 'exalt':
      return action.greater
        ? addTwoWords(s, action.gen!, ctx, action.minFloor ?? 0, !!action.homogenising)
        : mergeTransitions(addOneWord(s, action.gen!, ctx, (x) => x, action.minFloor ?? 0, !!action.homogenising))
    case 'annul': {
      // 方向(废止定向) × 数量(大幅废止=删2,链式)
      let cur: Transition[] = deleteDistribution(s, ctx, action.gen).map((d) => ({ prob: d.prob, next: d.afterDel }))
      if (action.annulCount === 2) {
        const step: Transition[] = []
        for (const t of cur) {
          const second = deleteDistribution(t.next, ctx, action.gen)
          if (!second.length) { step.push(t); continue }
          for (const d of second) step.push({ prob: t.prob * d.prob, next: d.afterDel })
        }
        cur = step
      }
      return mergeTransitions(cur)
    }
    case 'chaos': {
      // 删除维度:随机 / 抹除定向 / 削切(删最低档);变体 minFloor 只约束加词
      const dels = action.removal === 'whittle' ? whittleDelete(s, ctx) : deleteDistribution(s, ctx, action.removal === 'prefix' || action.removal === 'suffix' ? action.removal : undefined)
      const out: Transition[] = []
      for (const d of dels) {
        const adds = mergeTransitions(addOneWordAnySide(d.afterDel, ctx, (x) => x))
        if (!adds.length) { out.push({ prob: d.prob, next: d.afterDel }); continue }
        for (const a of adds) out.push({ prob: d.prob * a.prob, next: a.next })
      }
      return mergeTransitions(out)
    }
    case 'fracture':
      return fractureBranches(s)
    case 'alchemy': {
      // Normal 或 Magic → rare 且补到共 4 词(poe2db 0.5);定向(炼金之兆)= 指定侧拉满(先填该侧到上限)
      const use0 = slotUsage(s, ctx.targets)
      const need = Math.max(0, 4 - (use0.prefix + use0.suffix))
      let cur: Transition[] = [{ prob: 1, next: asRare(s) }]
      for (let k = 0; k < need; k++) {
        const step: Transition[] = []
        for (const t of cur) {
          let added: Transition[]
          if (action.gen) {
            const useNow = slotUsage(t.next, ctx.targets)
            const sideFree = (action.gen === 'prefix' ? useNow.prefix : useNow.suffix) < sideCap(t.next, action.gen)
            added = sideFree ? addOneWord(t.next, action.gen, ctx) : addOneWordAnySide(t.next, ctx, (x) => x)
          } else {
            added = addOneWordAnySide(t.next, ctx, (x) => x)
          }
          if (!added.length) { step.push(t); continue } // 两侧都无处落(池空/槽满)则保持
          for (const a of added) step.push({ prob: t.prob * a.prob, next: a.next })
        }
        cur = mergeTransitions(step)
      }
      return cur
    }
    default:
      return [] // essence / perfect-essence / desecrate / socket / serle / astrid → macro.ts
  }
}

/**
 * 随机通货转移分发(宏边动作返回 [],由 macro.ts 处理)。
 * lock(悉妮蔻拉的发丝)维度:预知下一通货结果、不满意就打 1 级品质清除预知重摇 →
 * 宏化为「只保留前进分支并归一」(exalt/chaos=命中新目标,fracture=锁中目标);
 * 期望预知轮数 = 1/P(前进) 回填 action.lockTries 供成本计价(cost.ts:每轮发丝+品质,通货只上 1 次)。
 */
export function applyAction(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
  const raw = applyRaw(s, action, ctx)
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
