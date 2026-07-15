/**
 * 分裂石(Fracturing Orb):≥4 词、有已命中(非裂界)目标、未分裂时随机锁定 1 条词缀
 * (poe2db:"Fracture a random modifier",不可定向)。lock 变体 = 预知只在锁中目标时才用。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { fractureBranches, lockItems } from './shared'

export const fracture: CurrencyBehavior = {
  kind: 'fracture',
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[] {
    if (s.rarity !== 'rare') return []
    if (s.fractureUsed || ctx.total < 4 || !s.targetHits.some((h) => h === 'hit')) return []
    return [false, true].map((lock) => ({ kind: 'fracture' as const, label: '分裂石' + (lock ? '·预知' : ''), ...(lock ? { lock: true } : {}) }))
  },
  transitions(s: AbstractState, _a: MdpAction, ctx: MdpContext): Transition[] {
    return fractureBranches(s, ctx.targets)
  },
  costItems(action: MdpAction): MdpCostItem[] {
    return [{ currency: 'Fracturing Orb', count: 1 }, ...lockItems(action)]
  },
  effect() {
    return { slots: ['fracture'] }
  },
}
