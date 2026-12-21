/**
 * 通货单步规则 —— 动作成本分解(方法论 §6.3:边权 = 实时物价 × 期望使用量)。
 * 薄壳分发:各通货的「具体通货×期望数量」清单(含变体/预兆/精髓/骨头/预知等)搬入 behaviors/*;
 * 本文件按 kind 取 behavior.costItems,供 UI 按 poe.ninja 实时价求和与"该步要买什么"展示。
 * author: wangjie
 */
import type { MdpAction } from './actions'
import type { CraftRoutePools, TargetAffixSpec } from '../types'
import { REGISTRY } from './behaviors/registry'
import type { MdpCostItem } from './behaviors/types'

export type { MdpCostItem } from './behaviors/types'

/** MDP 动作 → 具体通货×期望数量清单(物价缺失由调用方兜底) */
export function mdpCostItems(
  action: MdpAction,
  targets: TargetAffixSpec[],
  pools: CraftRoutePools,
  baseCode: string,
  itemLevel?: number
): MdpCostItem[] {
  return REGISTRY[action.kind].costItems(action, { targets, pools, baseCode, itemLevel })
}
