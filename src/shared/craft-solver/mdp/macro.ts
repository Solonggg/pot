/**
 * 全枚举状态图 MDP —— 阶段③:确定性宏边(方法论 §7)。
 * 精髓/亵渎的必成子过程折成一条 prob=1 的确定边(§7.1/7.2):
 *  - 精髓 essence:魔法→稀有 + 保证词命中锚定目标 + 占制造槽;
 *  - 完美精髓 perfect-essence:稀有上命中锚定目标 + 占制造槽 + 移 1 随机词(简化:配结晶预兆保护成型词、移一填充);
 *  - 亵渎 desecrate:揭示锚定难词命中 + 占亵渎槽。
 * 发辫(§7.3 保护性宏边)、削切(§7A 部分折叠边)待后续。
 * author: wangjie
 */
import type { AbstractState } from './state'
import type { MdpAction } from './actions'
import type { MdpContext, Transition } from './transition'

const setHitById = (s: AbstractState, ctx: MdpContext, targetId?: string): AbstractState => {
  const i = ctx.targets.findIndex((t) => t.targetId === targetId)
  if (i < 0) return s
  const th = [...s.targetHits]
  th[i] = 'hit'
  return { ...s, targetHits: th }
}

/** 移一随机词(简化:优先移一填充,无填充则不移;配保护预兆的近似,§7.1) */
const removeOneFill = (s: AbstractState): AbstractState =>
  s.suffixFill > 0 ? { ...s, suffixFill: s.suffixFill - 1 } : s.prefixFill > 0 ? { ...s, prefixFill: s.prefixFill - 1 } : s

/** 宏边确定转移(§7):非宏边动作返回 [] */
export function applyMacro(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
  switch (action.kind) {
    case 'essence': {
      // PoE2 精髓加普通词缀、无次数限制(poe2db 核实):magic→rare,天然一次性,不占任何"槽"
      const n = { ...setHitById(s, ctx, action.targetId), rarity: 'rare' as const }
      return [{ prob: 1, next: n }]
    }
    case 'perfect-essence': {
      const n = setHitById(removeOneFill(s), ctx, action.targetId)
      return [{ prob: 1, next: n }]
    }
    case 'desecrate': {
      const n = { ...setHitById(s, ctx, action.targetId), desecratedUsed: true }
      return [{ prob: 1, next: n }]
    }
    case 'socket': {
      // 符文/魂核镶嵌:确定命中,不占前后缀/制造/亵渎槽(§ socket 独立孔)
      return [{ prob: 1, next: setHitById(s, ctx, action.targetId) }]
    }
    default:
      return []
  }
}
