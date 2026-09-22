/**
 * 蜕变石(Orb of Transmutation):普通→魔法 + 随机加 1 词(poe2db)。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CurrencyBehavior, EnumerateCtx } from './types'
import { addOneWordAnySide, asMagic, mergeTransitions } from './shared'

export const transmute: CurrencyBehavior = {
  kind: 'transmute',
  enumerate(s: AbstractState, _ctx: EnumerateCtx): MdpAction[] {
    if (s.rarity !== 'normal') return []
    return [{ kind: 'transmute', label: '蜕变石' }]
  },
  transitions(s: AbstractState, _a: MdpAction, ctx: MdpContext): Transition[] {
    return mergeTransitions(addOneWordAnySide(s, ctx, asMagic))
  },
  costItems() {
    return [{ currency: 'Orb of Transmutation', count: 1 }]
  },
  effect() {
    return { setRarity: 'magic', added: { side: 'random', count: 1 } }
  },
}
