/**
 * 符文/魂核镶嵌(Artificer's Orb + 符文):确定命中符文/魂核目标,不占前后缀/亵渎槽(独立孔)。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CostItemsCtx, CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { MDP_CURRENCY, setHitById, socketCoversTarget, targetById } from './shared'

export const socket: CurrencyBehavior = {
  kind: 'socket',
  enumerate(_s: AbstractState, ctx: EnumerateCtx): MdpAction[] {
    // 镶嵌类不限稀有度:符文/魂核目标
    const acts: MdpAction[] = []
    for (const t of ctx.missing) if (t.source === 'socket' && socketCoversTarget(ctx.pools.socket, t)) acts.push({ kind: 'socket', label: '符文/魂核', gen: t.gen, targetId: t.targetId })
    return acts
  },
  transitions(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
    return [{ prob: 1, next: setHitById(s, ctx, action.targetId) }]
  },
  costItems(action: MdpAction, ctx: CostItemsCtx): MdpCostItem[] {
    const t = targetById(ctx.targets, action.targetId)
    const rune = t ? ctx.pools.socket.find((sk) => sk.statId === t.statId) : undefined
    const items: MdpCostItem[] = [{ currency: MDP_CURRENCY.socket, count: 1 }] // Artificer's Orb 开孔
    if (rune) items.push({ currency: rune.name, count: 1 })
    return items
  },
  effect(action: MdpAction) {
    return { added: { side: action.gen!, count: 1, ...(action.targetId ? { guaranteedTargetId: action.targetId } : {}) }, slots: ['socket'] }
  },
}
