/**
 * 全枚举状态图 MDP —— 阶段②(后半):随机通货转移(方法论 §6 / §7A)。
 * 薄壳分发:各随机通货的转移分布搬入 behaviors/*(池聚合/加删词/填充分层等共性在 behaviors/shared.ts);
 * 本文件保留 MdpContext/Transition/PoolAgg 类型、填充分层阈值 lowThreshold 与 applyAction 分发入口。
 *
 * applyAction:宏边通货(精髓/亵渎/镶嵌)返回 [](由 macro.ts 处理),随机通货按 kind 取 behavior.transitions,
 * 再统一施加预知(lock)折叠(悉妮蔻拉的发丝:只保留前进分支并归一,期望轮数回填 action.lockTries)。
 * author: wangjie
 */
import type { AbstractState } from './state'
import type { MdpAction } from './actions'
import type { CraftRoutePools, TargetAffixSpec } from '../types'
import { tierMatches } from '../state'
import { REGISTRY } from './behaviors/registry'
import { foldLock, MACRO_KINDS } from './behaviors/shared'

export interface MdpContext {
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
  itemLevel: number
  /** 同化预兆可用(需有锚点词,§5.2) */
  homogenisingOk?: boolean
  /** 填充分层阈值 = 全部目标的最低需求 ilvl(§7A;solve 预计算) */
  lowThr?: number
  /** 池聚合缓存(键=命中组合×侧×minFloor×同化;BFS 每状态×每动作重复扫池是热点,聚合只依赖这四元) */
  aggCache?: Map<string, PoolAgg>
}

/** 某侧池在给定命中组合下的聚合量:总权重 / 各目标命中权重 / 填充低高档权重 */
export interface PoolAgg {
  total: number
  /** 与 targets 同序;非本侧/已命中目标为 0 */
  targetW: number[]
  fillLow: number
  fillHigh: number
}

export interface Transition {
  prob: number
  next: AbstractState
}

/** 全部目标的最低需求 ilvl(满足 tier 约束的池内词最小 ilvl;削切分层阈值) */
export function lowThreshold(targets: TargetAffixSpec[], pools: CraftRoutePools): number {
  let thr = Infinity
  for (const t of targets) {
    for (const m of [...pools.normal, ...pools.desecrated]) {
      if (m.gen === t.gen && (m.statId === t.statId || m.family === t.family) && tierMatches(m.tier, t.tier)) thr = Math.min(thr, m.ilvl)
    }
  }
  return Number.isFinite(thr) ? thr : 0
}

/**
 * 随机通货转移分发(宏边动作返回 [],由 macro.ts 处理)。
 * 随机通货按 kind 取 behavior.transitions 得原始分布,再施加预知(lock)折叠。
 */
export function applyAction(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
  if (MACRO_KINDS.has(action.kind)) return []
  return foldLock(s, action, REGISTRY[action.kind].transitions(s, action, ctx))
}

/** 合并同签名转移(概率相加)——共性助手,保留导出兼容 */
export { mergeTransitions } from './behaviors/shared'
