/**
 * 增幅石(Orb of Augmentation):魔法且仅 1 词时补对侧随机加 1 词(poe2db)。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import { slotUsage } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { addOneWord, addOneWordAnySide, mergeTransitions } from './shared'
import { AUGMENT_FLOORS } from '../../catalog'

export const augment: CurrencyBehavior = {
  kind: 'augment',
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[] {
    if (s.rarity !== 'magic') return []
    if (ctx.total < 2) return [{ kind: 'augment', label: '增幅石' }]
    return []
  },
  transitions(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
    // 魔法物品每侧上限 1 词：已有前缀则必补后缀，已有后缀则必补前缀
    const use = slotUsage(s, ctx.targets)
    const floor = action.minFloor ?? 0
    if (use.prefix >= 1 && use.suffix === 0) return mergeTransitions(addOneWord(s, 'suffix', ctx, (x) => x, floor))
    if (use.suffix >= 1 && use.prefix === 0) return mergeTransitions(addOneWord(s, 'prefix', ctx, (x) => x, floor))
    return mergeTransitions(addOneWordAnySide(s, ctx, (x) => x, floor))
  },
  costItems(action: MdpAction): MdpCostItem[] {
    const orb = AUGMENT_FLOORS.find((v) => v.floor === action.minFloor)?.name ?? 'Orb of Augmentation'
    return [{ currency: orb, count: 1 }]
  },
  effect(action: MdpAction) {
    return { added: { side: 'random', count: 1, ...(action.minFloor ? { minFloor: action.minFloor } : {}) } }
  },
}
