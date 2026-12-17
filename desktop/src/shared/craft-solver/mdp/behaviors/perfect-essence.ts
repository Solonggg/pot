/**
 * 完美精髓(Perfect Essence):稀有上命中锚定目标 + 工艺 +1 + 移 1 随机词
 * (简化:配结晶预兆定向删除、移一填充,§7.1)。宏边确定转移(prob=1)。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import { craftedCap, fillOf, sideCap, slotUsage } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CostItemsCtx, CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { essenceCoversTarget, MDP_CURRENCY, removeOneFill, setHitById, targetById } from './shared'
import { modMatchesTarget, tierMatches } from '../../state'
import { OMEN_CRYSTAL } from '../../omens'

export const perfectEssence: CurrencyBehavior = {
  kind: 'perfect-essence',
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[] {
    if (s.rarity !== 'rare') return []
    const totalFills = fillOf(s, 'prefix') + fillOf(s, 'suffix')
    if (ctx.total < 1 || totalFills < 1 || s.craftedCount >= craftedCap(s)) return []
    const acts: MdpAction[] = []
    for (const t of ctx.missing) {
      const sideOpen = t.gen === 'prefix' ? ctx.openPrefix : ctx.openSuffix
      // 目标侧已满时，必须有该侧杂词可供结晶预兆删掉腾槽，避免越过单侧槽上限
      if (!sideOpen && fillOf(s, t.gen) < 1) continue
      if (essenceCoversTarget(ctx.pools.essence, t, true)) {
        acts.push({ kind: 'perfect-essence', label: '完美精髓', gen: t.gen, targetId: t.targetId })
      }
    }
    return acts
  },
  transitions(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
    const t = targetById(ctx.targets, action.targetId)
    const use = slotUsage(s, ctx.targets)
    const baseCap = ctx.baseCap ?? 3
    const mustRemoveOnTargetSide = t && (t.gen === 'prefix' ? use.prefix >= sideCap(s, 'prefix', baseCap) : use.suffix >= sideCap(s, 'suffix', baseCap))
    const afterDel = removeOneFill(s, mustRemoveOnTargetSide ? t!.gen : undefined)
    const n = { ...setHitById(afterDel, ctx, action.targetId), craftedCount: s.craftedCount + 1 }
    return [{ prob: 1, next: n }]
  },
  costItems(action: MdpAction, ctx: CostItemsCtx): MdpCostItem[] {
    const t = targetById(ctx.targets, action.targetId)
    const ess = t
      ? ctx.pools.essence.find(
          (e) =>
            e.isPerfect === true &&
            e.gen === t.gen &&
            modMatchesTarget(e, t) &&
            (e.tier == null || tierMatches(e.tier, t.tier))
        )
      : undefined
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
