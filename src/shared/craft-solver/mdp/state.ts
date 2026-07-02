/**
 * 全枚举状态图 MDP —— 阶段①:目标抽象状态(方法论 doc/specs/20260701全枚举状态图求解器 §4)。
 *
 * 把具体 CraftItemState 投影成「目标向量 + 填充计数」抽象签名:
 * 现有 stateSignature 区分每条具体词(statId/tier/source…)→ 状态爆炸,不能跑 MDP;
 * 抽象状态只保留「每个目标是否命中 + 各侧填充数 + 槽/稀有度」→ 状态压到目标命中组合级(§4.4)。
 *
 * 阶段①范围:目标向量 + 填充计数 + 元状态。填充的 ilvl 分层(削切手筋,§7A)预留、阶段后补。
 * 近似 A(§4.3):tier 不达标的同 family 词计为普通填充,不单独记「堵目标 family」。
 * author: wangjie
 */
import type { CraftAffixInstance, CraftItemState, TargetAffixSpec } from '../types'
import { targetSatisfiedBy } from '../state'

export type TargetHit = 'miss' | 'hit' | 'hit-fractured'

export interface AbstractState {
  rarity: 'normal' | 'magic' | 'rare'
  corrupted: boolean
  // 注:PoE2 无"制造槽"概念(poe2db 核实 2026-07):精髓加的是普通词缀、无次数限制,
  // 普通精髓天然一次性(仅 magic→rare)、完美精髓可对 rare 反复使用 → 不进状态。
  /** 亵渎槽(遗骨揭示,全局 1;Omen of Putrefaction 例外暂不建模) */
  desecratedUsed: boolean
  /** 分裂槽(分裂石锁定 1 条,全局 1) */
  fractureUsed: boolean
  /** 每个目标的命中状态,与输入 targets 同序 */
  targetHits: TargetHit[]
  /** 前缀填充(非目标)词数 */
  prefixFill: number
  /** 后缀填充(非目标)词数 */
  suffixFill: number
}

const isTargetWordOnSide = (affix: CraftAffixInstance, gen: 'prefix' | 'suffix', targets: TargetAffixSpec[]): boolean =>
  targets.some((t) => t.gen === gen && targetSatisfiedBy(affix, t))

/** 具体状态 → 目标抽象状态(§4.2:目标向量 + 填充计数) */
export function toAbstract(state: CraftItemState, targets: TargetAffixSpec[]): AbstractState {
  const all = [...state.prefix, ...state.suffix, ...state.sockets]
  const targetHits: TargetHit[] = targets.map((t) => {
    const hit = all.find((a) => targetSatisfiedBy(a, t))
    if (!hit) return 'miss'
    return hit.fractured ? 'hit-fractured' : 'hit'
  })
  const prefixFill = state.prefix.filter((a) => !isTargetWordOnSide(a, 'prefix', targets)).length
  const suffixFill = state.suffix.filter((a) => !isTargetWordOnSide(a, 'suffix', targets)).length
  return {
    rarity: state.rarity,
    corrupted: state.corrupted,
    desecratedUsed: state.desecratedUsed,
    fractureUsed: all.some((a) => a.fractured),
    targetHits,
    prefixFill,
    suffixFill,
  }
}

const HIT_CODE: Record<TargetHit, string> = { miss: '0', hit: '1', 'hit-fractured': 'F' }

/** 抽象状态 → 可哈希签名(等价状态同签名,供去重;§3 无损处理) */
export function abstractSignature(s: AbstractState): string {
  return [
    s.rarity[0], // n/m/r
    s.corrupted ? 'V' : '-',
    s.desecratedUsed ? 'D' : '-',
    s.fractureUsed ? 'X' : '-',
    s.targetHits.map((h) => HIT_CODE[h]).join(''),
    `P${s.prefixFill}`,
    `S${s.suffixFill}`,
  ].join('|')
}

/** 目标是否全部命中(达标) → 吸收态(§9:V=0) */
export function isGoal(s: AbstractState): boolean {
  return s.targetHits.every((h) => h !== 'miss')
}

/** 已占用的前/后缀槽数(命中目标 + 填充);稀有物上限 3/3 */
export function slotUsage(s: AbstractState, targets: TargetAffixSpec[]): { prefix: number; suffix: number } {
  let prefix = s.prefixFill
  let suffix = s.suffixFill
  s.targetHits.forEach((h, i) => {
    if (h === 'miss') return
    if (targets[i].source === 'socket') return // 符文/魂核孔不占前后缀槽
    if (targets[i].gen === 'prefix') prefix++
    else suffix++
  })
  return { prefix, suffix }
}
