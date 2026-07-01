/**
 * MDP 转移统一分发:宏边动作(精髓/亵渎)走 macro,随机通货走 transition。
 * author: wangjie
 */
import type { AbstractState } from './state'
import type { MdpAction } from './actions'
import { applyAction, type MdpContext, type Transition } from './transition'
import { applyMacro } from './macro'

/** 单动作转移:宏边优先,否则随机通货 */
export function transition(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
  const m = applyMacro(s, action, ctx)
  return m.length ? m : applyAction(s, action, ctx)
}
