/**
 * 完美精髓(Perfect Essence):稀有上命中锚定目标 + 工艺 +1 + 移 1 随机词
 * (简化:配结晶预兆定向删除、移一填充,§7.1)。宏边确定转移(prob=1)。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import { craftedCap } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CostItemsCtx, CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { essenceCoversTarget, MDP_CURRENCY, removeOneFill, setHitById, targetById } from './shared'
import { OMEN_CRYSTAL } from '../../omens'

export const perfectEssence: CurrencyBehavior = {
  kind: 'perfect-essence',
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[] {
    if (s.rarity !== 'rare') return []
    if (ctx.total < 1 || s.craftedCount >= craftedCap(s)) return []
    const acts: MdpAction[] = []
    for (const t of ctx.missing) if (essenceCoversTarget(ctx.pools.essence, t, true)) acts.push({ kind: 'perfect-essence', label: '完美精髓', gen: t.gen, targetId: t.targetId })
    return acts
  },
  transitions(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
    const n = { ...setHitById(removeOneFill(s), ctx, action.targetId), craftedCount: s.craftedCount + 1 }
    return [{ prob: 1, next: n }]
  },
  costItems(action: MdpAction, ctx: CostItemsCtx): MdpCostItem[] {
    const t = targetById(ctx.targets, action.targetId)
    const ess = t ? ctx.pools.essence.find((e) => e.isPerfect === true && e.gen === t.gen && (e.statId === t.statId || e.family === t.family)) : undefined
    const items: MdpCostItem[] = [{ currency: ess?.essenceName ?? MDP_CURRENCY['perfect-essence'], count: 1 }]
    // 完美精髓删 1 随机词,宏边简化为"配结晶预兆定向删除、保护成型词"(macro §7.1) → 预兆计价
    if (t) items.push({ currency: OMEN_CRYSTAL[t.gen], count: 1 })
    return items
  },
  effect(action: MdpAction) {
    return {
      added: { side: action.gen!, count: 1, ...(action.targetId ? { guaranteedTargetId: action.targetId } : {}) },
      removed: { side: 'random' as const, count: 1 },
      slots: ['crafted'],
    }
  },
}
