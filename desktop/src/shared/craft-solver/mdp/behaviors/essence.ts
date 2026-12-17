/**
 * 精髓(Essence,Lesser/Essence/Greater):魔法→稀有 + 保证词命中锚定目标,工艺词缀计数 +1(0.5 上限规则)。
 * 宏边确定转移(prob=1)。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import { craftedCap } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CostItemsCtx, CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { essenceCoversTarget, MDP_CURRENCY, setHitById, targetById } from './shared'
import { modMatchesTarget, tierMatches } from '../../state'

export const essence: CurrencyBehavior = {
  kind: 'essence',
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[] {
    if (s.rarity !== 'magic') return []
    // 0.5 工艺词缀上限(补丁:"only have 1 crafted modifier at a time";Astrid 提到 2)
    if (s.craftedCount >= craftedCap(s)) return []
    const acts: MdpAction[] = []
    for (const t of ctx.missing) if (essenceCoversTarget(ctx.pools.essence, t, false)) acts.push({ kind: 'essence', label: '精髓', gen: t.gen, targetId: t.targetId })
    return acts
  },
  transitions(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
    const n = { ...setHitById(s, ctx, action.targetId), rarity: 'rare' as const, craftedCount: s.craftedCount + 1 }
    return [{ prob: 1, next: n }]
  },
  costItems(action: MdpAction, ctx: CostItemsCtx): MdpCostItem[] {
    const t = targetById(ctx.targets, action.targetId)
    const ess = t
      ? ctx.pools.essence.find(
          (e) =>
            e.isPerfect === false &&
            e.gen === t.gen &&
            modMatchesTarget(e, t) &&
            (e.tier == null || tierMatches(e.tier, t.tier))
        )
      : undefined
    return [{ currency: ess?.essenceName ?? MDP_CURRENCY.essence, count: 1 }]
  },
  effect(action: MdpAction) {
    return { setRarity: 'rare' as const, added: { side: action.gen!, count: 1, ...(action.targetId ? { guaranteedTargetId: action.targetId } : {}) }, slots: ['crafted'] }
  },
}
