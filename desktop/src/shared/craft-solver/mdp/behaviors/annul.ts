/**
 * 湮灭石(Orb of Annulment):稀有上删词。维度 = 方向(废止定向) × 数量(大幅废止=删 2,链式)。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { deleteDistribution, mergeTransitions } from './shared'
import { OMEN_ANNUL, OMEN_GREATER_ANNUL } from '../../omens'

export const annul: CurrencyBehavior = {
  kind: 'annul',
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[] {
    if (s.rarity !== 'rare' || ctx.total < 1) return []
    const acts: MdpAction[] = []
    for (const gen of [undefined, 'prefix', 'suffix'] as const) {
      if (gen && (gen === 'prefix' ? ctx.use.prefix : ctx.use.suffix) === 0) continue
      for (const two of ctx.total >= 2 ? [false, true] : [false]) {
        acts.push({ kind: 'annul', label: '湮灭石' + (gen ? '·废止' : '') + (two ? '·大幅' : ''), ...(gen ? { gen } : {}), ...(two ? { annulCount: 2 as const } : {}) })
      }
    }
    return acts
  },
  transitions(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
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
  },
  costItems(action: MdpAction): MdpCostItem[] {
    const items: MdpCostItem[] = [{ currency: 'Orb of Annulment', count: 1 }]
    if (action.gen) items.push({ currency: OMEN_ANNUL[action.gen], count: 1 })
    if (action.annulCount === 2) items.push({ currency: OMEN_GREATER_ANNUL, count: 1 })
    return items
  },
  effect(action: MdpAction) {
    return { removed: { side: action.gen ?? 'random', count: action.annulCount ?? 1 } }
  },
}
