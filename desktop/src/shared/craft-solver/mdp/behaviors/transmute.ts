/**
 * 蜕变石(Orb of Transmutation):普通→魔法 + 随机加 1 词(poe2db)。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { addOneWordAnySide, asMagic, mergeTransitions } from './shared'
import { TRANSMUTE_FLOORS } from '../../catalog'

export const transmute: CurrencyBehavior = {
  kind: 'transmute',
  enumerate(s: AbstractState, _ctx: EnumerateCtx): MdpAction[] {
    if (s.rarity !== 'normal') return []
    return [{ kind: 'transmute', label: '蜕变石' }]
  },
  transitions(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
    return mergeTransitions(addOneWordAnySide(s, ctx, asMagic, action.minFloor ?? 0))
  },
  costItems(action: MdpAction): MdpCostItem[] {
    const orb = TRANSMUTE_FLOORS.find((v) => v.floor === action.minFloor)?.name ?? 'Orb of Transmutation'
    return [{ currency: orb, count: 1 }]
  },
  effect(action: MdpAction) {
    return { setRarity: 'magic', added: { side: 'random', count: 1, ...(action.minFloor ? { minFloor: action.minFloor } : {}) } }
  },
}
