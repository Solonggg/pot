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
      if (!essenceCoversTarget(ctx.pools.essence, t, true)) continue
      const sideOpen = t.gen === 'prefix' ? ctx.openPrefix : ctx.openSuffix
      const otherGen: 'prefix' | 'suffix' = t.gen === 'prefix' ? 'suffix' : 'prefix'
      // 目标侧已满时，必须使用目标侧结晶预兆删除该侧杂词腾槽，不可删对侧（避免越过单侧槽上限）
      if (!sideOpen) {
        if (fillOf(s, t.gen) >= 1) {
          acts.push({ kind: 'perfect-essence', label: '完美精髓', gen: t.gen, removal: t.gen, targetId: t.targetId })
        }
        continue
      }
      // 目标侧有空槽时：左右两翼只要有杂词均可搭配左旋/右旋结晶预兆定向删除（保护另一侧成型词）
      if (fillOf(s, otherGen) >= 1) {
        acts.push({ kind: 'perfect-essence', label: '完美精髓', gen: t.gen, removal: otherGen, targetId: t.targetId })
      }
      if (fillOf(s, t.gen) >= 1) {
        acts.push({ kind: 'perfect-essence', label: '完美精髓', gen: t.gen, removal: t.gen, targetId: t.targetId })
      }
    }
    return acts
  },
  transitions(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
    const t = targetById(ctx.targets, action.targetId)
    const use = slotUsage(s, ctx.targets)
    const baseCap = ctx.baseCap ?? 3
    const mustRemoveOnTargetSide = t && (t.gen === 'prefix' ? use.prefix >= sideCap(s, 'prefix', baseCap) : use.suffix >= sideCap(s, 'suffix', baseCap))
    const rmSide: 'prefix' | 'suffix' | undefined = mustRemoveOnTargetSide
      ? t!.gen
      : action.removal === 'prefix' || action.removal === 'suffix'
        ? action.removal
        : undefined
    const afterDel = removeOneFill(s, rmSide)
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
    // 完美精髓/腐化精髓/1.0.0 探险合金均可配左旋/右旋结晶之兆定向删指定侧（默认回落目标侧保持向后兼容）
    const rmSide = action.removal === 'prefix' || action.removal === 'suffix' ? action.removal : t?.gen
    if (rmSide) items.push({ currency: OMEN_CRYSTAL[rmSide], count: 1 })
    return items
  },
  effect(action: MdpAction) {
    const rmSide: 'prefix' | 'suffix' | 'random' =
      action.removal === 'prefix' || action.removal === 'suffix' ? action.removal : 'random'
    return {
      added: { side: action.gen!, count: 1, ...(action.targetId ? { guaranteedTargetId: action.targetId } : {}) },
      removed: { side: rmSide, count: 1 },
      slots: ['crafted'],
    }
  },
}
