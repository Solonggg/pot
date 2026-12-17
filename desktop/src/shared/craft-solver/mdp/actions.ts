/**
 * 通货单步规则 —— 动作枚举(方法论 §5)。
 * 薄壳分发:MdpAction/MdpActionKind 类型定义在此(公共 API),枚举逐 behavior 调 enumerate 拼接。
 * 各通货的合法动作变体(含预兆正交维度笛卡尔积)搬入 behaviors/*;本文件只做上下文预算 + 遍历。
 *
 * 遍历序(behaviors/registry REGISTRY_ORDER)与旧实现逐条枚举序一致:各 behavior 自身按稀有度/
 * 槽位/工艺上限/亵渎槽/池覆盖门控,扁平遍历即产出 normal=transmute,alchemy / magic=augment,regal,
 * alchemy,essence / rare=exalt,chaos,annul,perfect-essence,desecrate,fracture / 镶嵌类殿后。
 * author: wangjie
 */
import type { AbstractState } from './state'
import { sideCap, slotUsage } from './state'
import type { CraftRoutePools, TargetAffixSpec } from '../types'
import type { EnumerateCtx } from './behaviors/types'
import { REGISTRY_ORDER } from './behaviors/registry'

export type MdpActionKind =
  | 'transmute'
  | 'alchemy'
  | 'augment'
  | 'regal'
  | 'exalt'
  | 'chaos'
  | 'annul'
  | 'essence'
  | 'perfect-essence'
  | 'desecrate'
  | 'socket'
  | 'fracture'
  | 'serle'
  | 'astrid'

export interface MdpAction {
  kind: MdpActionKind
  label: string
  /** 加词方向维度(崇高/富豪/点金定向)或宏边锚定目标所在侧 */
  gen?: 'prefix' | 'suffix'
  /** 宏边(精髓/亵渎/镶嵌)锚定的目标 id */
  targetId?: string
  /** 崇高/混沌变体的 min_mod_level 缩池下限(基础=0 / Greater=35 / Perfect=50,只约束加词) */
  minFloor?: number
  /** 强效崇高预兆(数量维度):一次加 2 词 */
  greater?: boolean
  /** 同化维度:只加 tag 与现有词有交集的词(崇高=均匀喜悦 / 富豪=均匀加冕) */
  homogenising?: boolean
  /** 混沌删除维度:定向删(抹除) / whittle=削切(删 modifier level 最低词) */
  removal?: 'prefix' | 'suffix' | 'whittle'
  /** 湮灭数量维度:2=大幅废止之兆(一次删 2) */
  annulCount?: 2
  /** 预知维度(悉妮蔻拉的发丝):预知结果、只在前进时才消耗通货,失败打品质重置 */
  lock?: boolean
  /** lock 变体的期望预知轮数(=1/前进概率,transition 计算后回填,cost 计价用) */
  lockTries?: number
  /** 亵渎重掷维度(深渊回响之兆):揭示选项可重掷一次 */
  echoes?: boolean
}

/**
 * 枚举抽象状态下的全部合法动作(§5;不含转移)。goal / 腐化 → 无动作(吸收态)。
 * boneFloors = 该物品类目可用的遗骨档 min_mod_level（[0]=仅 Preserved / [0,40]=Preserved+Ancient），
 * 由调用方从 bonesForBase(baseCode) 派生传入（AbstractState 不含 baseCode）。
 */
export function enumerateActions(
  s: AbstractState,
  targets: TargetAffixSpec[],
  pools: CraftRoutePools,
  homogenisingOk = false,
  boneFloors: number[] = [0],
  baseCap = 3
): MdpAction[] {
  if (s.corrupted) return []
  const missing = targets.filter((_, i) => s.targetHits[i] === 'miss')
  if (missing.length === 0) return []

  const use = slotUsage(s, targets)
  const ctx: EnumerateCtx = {
    targets, pools, homogenisingOk, boneFloors, baseCap, missing, use,
    openPrefix: use.prefix < sideCap(s, 'prefix', baseCap),
    openSuffix: use.suffix < sideCap(s, 'suffix', baseCap),
    total: use.prefix + use.suffix,
    missGen: new Set(missing.map((t) => t.gen)),
    anchored: s.targetHits.some((h) => h !== 'miss'), // 同化需要锚点(§4.3-A 忽略填充 tag)
  }
  const acts: MdpAction[] = []
  for (const b of REGISTRY_ORDER) acts.push(...b.enumerate(s, ctx))
  return acts
}

/** MDP 动作 → 对应通货英文名(供成本兜底;精确组合计价见各 behavior.costItems) */
export { MDP_CURRENCY } from './behaviors/shared'
