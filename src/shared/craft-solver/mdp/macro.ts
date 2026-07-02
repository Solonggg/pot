/**
 * 全枚举状态图 MDP —— 阶段③:确定性宏边(方法论 §7)。
 *  - 精髓 essence:魔法→稀有 + 保证词命中锚定目标,工艺词缀计数 +1(0.5 上限规则);
 *  - 完美精髓 perfect-essence:稀有上命中锚定目标 + 工艺 +1 + 移 1 随机词(简化:配结晶预兆定向删除、移一填充);
 *  - 亵渎 desecrate:揭示锚定难词命中 + 占亵渎槽(期望揭示轮数在 cost.ts 计价);
 *  - socket:符文/魂核镶嵌,确定命中,不占前后缀槽;
 *  - serle:镶嵌瑟雷的凯旋(Serle's Triumph),后缀槽上限 3→4,限 1、不可取出;
 *  - astrid:镶嵌阿斯垂德的创造(Astrid's Creativity),工艺词缀上限 1→2,限 1。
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

/** 移一随机词(简化:优先移一填充,低档优先;无填充则不移;配结晶预兆定向删除的近似,§7.1) */
const removeOneFill = (s: AbstractState): AbstractState => {
  for (const k of ['suffixFillLow', 'suffixFillHigh', 'prefixFillLow', 'prefixFillHigh'] as const) {
    if (s[k] > 0) return { ...s, [k]: s[k] - 1 }
  }
  return s
}

/** 宏边确定转移(§7):非宏边动作返回 [] */
export function applyMacro(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
  switch (action.kind) {
    case 'essence': {
      const n = { ...setHitById(s, ctx, action.targetId), rarity: 'rare' as const, craftedCount: s.craftedCount + 1 }
      return [{ prob: 1, next: n }]
    }
    case 'perfect-essence': {
      const n = { ...setHitById(removeOneFill(s), ctx, action.targetId), craftedCount: s.craftedCount + 1 }
      return [{ prob: 1, next: n }]
    }
    case 'desecrate': {
      const n = { ...setHitById(s, ctx, action.targetId), desecratedUsed: true }
      return [{ prob: 1, next: n }]
    }
    case 'socket':
      // 符文/魂核镶嵌:确定命中,不占前后缀/亵渎槽(§ socket 独立孔)
      return [{ prob: 1, next: setHitById(s, ctx, action.targetId) }]
    case 'serle':
      return [{ prob: 1, next: { ...s, serleUsed: true } }]
    case 'astrid':
      return [{ prob: 1, next: { ...s, astridUsed: true } }]
    default:
      return []
  }
}
