/**
 * 增幅石(Orb of Augmentation):魔法且仅 1 词时补对侧随机加 1 词(poe2db)。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CurrencyBehavior, EnumerateCtx } from './types'
import { addOneWordAnySide, mergeTransitions } from './shared'

export const augment: CurrencyBehavior = {
  kind: 'augment',
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[] {
    if (s.rarity !== 'magic') return []
    if (ctx.total < 2) return [{ kind: 'augment', label: '增幅石' }]
    return []
  },
  transitions(s: AbstractState, _a: MdpAction, ctx: MdpContext): Transition[] {
    return mergeTransitions(addOneWordAnySide(s, ctx, (x) => x))
  },
  costItems() {
    return [{ currency: 'Orb of Augmentation', count: 1 }]
  },
  effect() {
    return { added: { side: 'random', count: 1 } }
  },
}
