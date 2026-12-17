/**
 * 通货单步规则 —— 随机通货转移(方法论 §6 / §7A)。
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
import { modMatchesTarget, tierMatches } from '../state'
import { REGISTRY } from './behaviors/registry'
import { foldLock, MACRO_KINDS } from './behaviors/shared'

export interface MdpContext {
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
  itemLevel: number
  /** 基底单侧最大词缀数（默认 3，珠宝/石板=2，药剂/圣物=1） */
  baseCap?: number
  /** 同化预兆可用(需有锚点词,§5.2) */
  homogenisingOk?: boolean
  /** 填充分层阈值 = 全部目标的最低需求 ilvl(§7A;调用方预计算) */
  lowThr?: number
  /** 池聚合缓存(数字键=命中组合×侧×minFloor×同化;BFS 每状态×每动作重复扫池是热点,聚合只依赖这四元) */
  aggCache?: Map<number, PoolAgg>
  /**
   * 原始分布缓存(数字键=动作除 lock 外的全部维度)。lock(预知)变体的原始分布与非 lock 完全相同
   * (foldLock 只做后处理),缓存省一半 exalt/chaos/fracture 转移计算。
   * 仅在单个状态生命周期内有效——调用方每换状态必须重建!
   */
  rawCache?: Map<number, Transition[]>
  /**
   * 混沌加词分布缓存(数字键=packState(删除后状态)×minFloor)。同状态下不同删除变体(随机/
   * 抹除/削切)的删除分支高度重叠,加词分布只依赖删除后状态与档位。生命周期同 rawCache(单状态)。
   */
  chaosAddCache?: Map<number, Transition[]>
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
      if (m.gen === t.gen && modMatchesTarget(m, t) && tierMatches(m.tier, t.tier)) thr = Math.min(thr, m.ilvl)
    }
  }
  return Number.isFinite(thr) ? thr : 0
}

/**
 * 随机通货转移分发(宏边动作返回 [],由 macro.ts 处理)。
 * 随机通货按 kind 取 behavior.transitions 得原始分布,再施加预知(lock)折叠。
 */
const LOCKABLE_KIND: Record<string, number | undefined> = { exalt: 1, chaos: 2, fracture: 3 } // 有 lock 变体的通货(见各 behavior enumerate)
const GEN_N: Record<string, number> = { prefix: 1, suffix: 2 }
const REMOVAL_N: Record<string, number> = { prefix: 1, suffix: 2, whittle: 3 }

export function applyAction(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
  if (MACRO_KINDS.has(action.kind)) return []
  const kindN = LOCKABLE_KIND[action.kind]
  const cache = kindN != null ? ctx.rawCache : undefined
  let raw: Transition[] | undefined
  let key = 0
  if (cache) {
    // 数字键(热路径,893k 次调用拼字符串本身就是可观开销):kind×gen×minFloor×greater/homog/echoes×removal
    key = ((((kindN! * 4 + (action.gen ? GEN_N[action.gen] : 0)) * 64 + (action.minFloor ?? 0)) * 8 + (action.greater ? 4 : 0) + (action.homogenising ? 2 : 0) + (action.echoes ? 1 : 0)) * 4) + (action.removal ? REMOVAL_N[action.removal] : 0)
    raw = cache.get(key)
  }
  if (!raw) {
    raw = REGISTRY[action.kind].transitions(s, action, ctx)
    cache?.set(key, raw)
  }
  return foldLock(s, action, raw)
}

/** 合并同签名转移(概率相加)——共性助手,保留导出兼容 */
export { mergeTransitions } from './behaviors/shared'
