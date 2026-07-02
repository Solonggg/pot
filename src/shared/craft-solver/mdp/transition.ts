/**
 * 全枚举状态图 MDP —— 阶段②(后半):随机通货转移(方法论 §6)。
 *
 * 从抽象状态重建 pool 上下文:占用 family = 命中目标的 family(填充 family 近似忽略,§4.3-A);
 * 加词动作按「Σ剩余目标权重/池」命中各剩余目标,余下为填充/退化分支,概率和 = 1(池非空时)。
 * 覆盖:蜕变(transmute)/富豪(regal)/崇高(exalt,定向)/混沌(chaos,删1加1)/湮灭(annul,删1)。
 * 宏边(精髓/亵渎)见 macro.ts;崇高高阶/完美变体缩池(minFloor)、削切(§7A)、发辫(§7.3)待后续。
 * author: wangjie
 */
import type { AbstractState, TargetHit } from './state'
import { abstractSignature, slotUsage } from './state'
import type { MdpAction } from './actions'
import type { CraftRoutePools, TargetAffixSpec } from '../types'
import { tierMatches } from '../state'
import type { SolMod } from '../index'

export interface MdpContext {
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
  itemLevel: number
  /** 同化预兆可用(戒指底材,§5.2) */
  homogenisingOk?: boolean
}

export interface Transition {
  prob: number
  next: AbstractState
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
const withFill = (s: AbstractState, gen: 'prefix' | 'suffix'): AbstractState =>
  gen === 'prefix' ? { ...s, prefixFill: s.prefixFill + 1 } : { ...s, suffixFill: s.suffixFill + 1 }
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

/** 定向加一条词(某侧):命中该侧剩余目标 or 填充 */
function addOneWord(s: AbstractState, gen: 'prefix' | 'suffix', ctx: MdpContext, transform: (x: AbstractState) => AbstractState = (x) => x, minFloor = 0, requireTags?: Set<string>): Transition[] {
  const use = slotUsage(s, ctx.targets)
  if ((gen === 'prefix' ? use.prefix : use.suffix) >= 3) return [] // 该侧槽满,无法加词
  const occ = occupiedFamilies(s, ctx)
  let pool = sidePool(ctx.pools.normal, gen, ctx.itemLevel, occ)
  if (minFloor > 0) pool = pool.filter((m) => (m.ilvl ?? 0) >= minFloor)
  if (requireTags && requireTags.size) pool = pool.filter((m) => m.tags?.some((g) => requireTags.has(g))) // 同化:只加 tag 与锚点有交集的词
  const total = weightOf(pool)
  if (total <= 0) return []
  const out: Transition[] = []
  let hitSum = 0
  ctx.targets.forEach((t, i) => {
    if (t.gen !== gen || s.targetHits[i] !== 'miss') return
    if (t.source !== 'normal' && t.source !== 'any') return // 非 normal 目标(essence/desecrated/socket)不由普通加词命中
    const w = targetWeight(pool, t)
    if (w > 0) { const p = w / total; out.push({ prob: p, next: transform(withHit(s, i, 'hit')) }); hitSum += p }
  })
  const fillP = 1 - hitSum
  if (fillP > 1e-9) out.push({ prob: fillP, next: transform(withFill(s, gen)) })
  return out
}

/** 强效崇高:同侧连加两词(链式;第二词无处落=槽满/池空则退化为一词)。§5.2 数量维度 */
function addTwoWords(s: AbstractState, gen: 'prefix' | 'suffix', ctx: MdpContext, minFloor: number, requireTags?: Set<string>): Transition[] {
  const out: Transition[] = []
  for (const f of addOneWord(s, gen, ctx, (x) => x, minFloor, requireTags)) {
    const second = addOneWord(f.next, gen, ctx, (x) => x, minFloor, requireTags)
    if (!second.length) out.push(f)
    else for (const g of second) out.push({ prob: f.prob * g.prob, next: g.next })
  }
  return mergeTransitions(out)
}

/** 加一条词落在随机侧(蜕变/富豪):命中各剩余目标 or 按侧填充 */
function addOneWordAnySide(s: AbstractState, ctx: MdpContext, transform: (x: AbstractState) => AbstractState): Transition[] {
  const use = slotUsage(s, ctx.targets)
  const occ = occupiedFamilies(s, ctx)
  // 加词只落有空槽的侧(§4:槽满侧不再落词,否则填充无界、状态爆炸)
  const pP = use.prefix < 3 ? sidePool(ctx.pools.normal, 'prefix', ctx.itemLevel, occ) : []
  const pS = use.suffix < 3 ? sidePool(ctx.pools.normal, 'suffix', ctx.itemLevel, occ) : []
  const wP = weightOf(pP), wS = weightOf(pS)
  const total = wP + wS
  if (total <= 0) return []
  const out: Transition[] = []
  let hitWP = 0, hitWS = 0
  ctx.targets.forEach((t, i) => {
    if (s.targetHits[i] !== 'miss') return
    if (t.source !== 'normal' && t.source !== 'any') return // 非 normal 目标不由普通加词命中
    const pool = t.gen === 'prefix' ? pP : pS
    const w = targetWeight(pool, t)
    if (w > 0) {
      out.push({ prob: w / total, next: transform(withHit(s, i, 'hit')) })
      if (t.gen === 'prefix') hitWP += w; else hitWS += w
    }
  })
  const fillWP = wP - hitWP, fillWS = wS - hitWS
  if (fillWP > 1e-9) out.push({ prob: fillWP / total, next: transform(withFill(s, 'prefix')) })
  if (fillWS > 1e-9) out.push({ prob: fillWS / total, next: transform(withFill(s, 'suffix')) })
  return out
}

/** 删一条词分布(fractured 命中受保护、不可删) */
function deleteDistribution(s: AbstractState): { prob: number; afterDel: AbstractState }[] {
  const hitIdx = s.targetHits.map((h, i) => (h === 'hit' ? i : -1)).filter((i) => i >= 0)
  const N = s.prefixFill + s.suffixFill + hitIdx.length
  if (N <= 0) return []
  const out: { prob: number; afterDel: AbstractState }[] = []
  if (s.prefixFill > 0) out.push({ prob: s.prefixFill / N, afterDel: { ...s, prefixFill: s.prefixFill - 1 } })
  if (s.suffixFill > 0) out.push({ prob: s.suffixFill / N, afterDel: { ...s, suffixFill: s.suffixFill - 1 } })
  for (const i of hitIdx) out.push({ prob: 1 / N, afterDel: withHit(s, i, 'miss') })
  return out
}

/** 随机通货转移分发(宏边动作返回 [],由 macro.ts 处理) */
export function applyAction(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
  switch (action.kind) {
    case 'transmute':
      return mergeTransitions(addOneWordAnySide(s, ctx, asMagic))
    case 'regal':
      return mergeTransitions(addOneWordAnySide(s, ctx, asRare))
    case 'augment':
      return mergeTransitions(addOneWordAnySide(s, ctx, (x) => x))
    case 'exalt': {
      const tags = action.homogenising ? anchorTags(s, ctx) : undefined
      return action.greater
        ? addTwoWords(s, action.gen!, ctx, action.minFloor ?? 0, tags)
        : mergeTransitions(addOneWord(s, action.gen!, ctx, (x) => x, action.minFloor ?? 0, tags))
    }
    case 'annul':
      return mergeTransitions(deleteDistribution(s).map((d) => ({ prob: d.prob, next: d.afterDel })))
    case 'chaos': {
      const out: Transition[] = []
      for (const d of deleteDistribution(s)) for (const a of addOneWordAnySide(d.afterDel, ctx, (x) => x)) out.push({ prob: d.prob * a.prob, next: a.next })
      return mergeTransitions(out)
    }
    case 'fracture': {
      // 分裂石随机锁定物品上任一词缀(poe2db:"Fracture a random modifier",不可定向):
      // 锁中已命中目标 → hit-fractured(免疫后续删除);锁中填充 → 浪费一次(占分裂槽,
      // 近似:被锁填充仍按可删词计,方向保守、不高估分裂收益)
      const hits = s.targetHits.map((h, i) => (h === 'hit' ? i : -1)).filter((i) => i >= 0)
      const fills = s.prefixFill + s.suffixFill
      const N = hits.length + fills
      if (N <= 0) return []
      const out: Transition[] = hits.map((i) => ({ prob: 1 / N, next: { ...withHit(s, i, 'hit-fractured'), fractureUsed: true } }))
      if (fills > 0) out.push({ prob: fills / N, next: { ...s, fractureUsed: true } })
      return out
    }
    case 'alchemy': {
      // 点金石:Normal 或 Magic → rare 且补到共 4 词(poe2db 0.5)。链式逐词按池权重落侧,
      // 每词都可能直接命中目标(旧实现"固定 2+2 纯填充"系统性低估点金价值)
      const use0 = slotUsage(s, ctx.targets)
      const need = Math.max(0, 4 - (use0.prefix + use0.suffix))
      let cur: Transition[] = [{ prob: 1, next: asRare(s) }]
      for (let k = 0; k < need; k++) {
        const step: Transition[] = []
        for (const t of cur) {
          const added = addOneWordAnySide(t.next, ctx, (x) => x)
          if (!added.length) { step.push(t); continue } // 两侧都无处落(池空/槽满)则保持
          for (const a of added) step.push({ prob: t.prob * a.prob, next: a.next })
        }
        cur = mergeTransitions(step)
      }
      return cur
    }
    default:
      return [] // essence / perfect-essence / desecrate → macro.ts
  }
}
