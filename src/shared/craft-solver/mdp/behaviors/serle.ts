/**
 * 瑟雷的凯旋(Serle's Triumph):镶嵌使后缀槽上限 3→4,限 1、不可取出。确定转移(prob=1)。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { MDP_CURRENCY } from './shared'

export const serle: CurrencyBehavior = {
  kind: 'serle',
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[] {
    if (s.serleUsed || !ctx.missGen.has('suffix')) return []
    return [{ kind: 'serle', label: '瑟雷的凯旋(+1后缀)' }]
  },
  transitions(s: AbstractState, _a: MdpAction, _ctx: MdpContext): Transition[] {
    return [{ prob: 1, next: { ...s, serleUsed: true } }]
  },
  costItems(): MdpCostItem[] {
    return [{ currency: "Serle's Triumph", count: 1 }, { currency: MDP_CURRENCY.socket, count: 1 }]
  },
  effect() {
    return { slots: ['capSuffix'] }
  },
}
