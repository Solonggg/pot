/**
 * 阿斯垂德的创造(Astrid's Creativity):镶嵌使工艺词缀上限 1→2,限 1。确定转移(prob=1)。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import { craftedCap } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { essenceCoversTarget, MDP_CURRENCY } from './shared'

export const astrid: CurrencyBehavior = {
  kind: 'astrid',
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[] {
    if (s.astridUsed || s.craftedCount < craftedCap(s)) return []
    if (!ctx.missing.some((t) => essenceCoversTarget(ctx.pools.essence, t, true) || (s.rarity === 'magic' && essenceCoversTarget(ctx.pools.essence, t, false)))) return []
    return [{ kind: 'astrid', label: '阿斯垂德的创造(工艺+1)' }]
  },
  transitions(s: AbstractState, _a: MdpAction, _ctx: MdpContext): Transition[] {
    return [{ prob: 1, next: { ...s, astridUsed: true } }]
  },
  costItems(): MdpCostItem[] {
    return [{ currency: "Astrid's Creativity", count: 1 }, { currency: MDP_CURRENCY.socket, count: 1 }]
  },
  effect() {
    return { slots: ['capCrafted'] }
  },
}
