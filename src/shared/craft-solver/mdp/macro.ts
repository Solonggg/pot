/**
 * 全枚举状态图 MDP —— 阶段③:确定性宏边(方法论 §7)。
 * 薄壳分发:精髓/完美精髓/亵渎/socket/serle/astrid 的确定转移搬入 behaviors/*;
 * applyMacro 只对宏边通货种类取 behavior.transitions,非宏边返回 [](由随机通货管线处理)。
 * author: wangjie
 */
import type { AbstractState } from './state'
import type { MdpAction } from './actions'
import type { MdpContext, Transition } from './transition'
import { REGISTRY } from './behaviors/registry'
import { MACRO_KINDS } from './behaviors/shared'

/** 宏边确定转移(§7):非宏边动作返回 [] */
export function applyMacro(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
  return MACRO_KINDS.has(action.kind) ? REGISTRY[action.kind].transitions(s, action, ctx) : []
}
