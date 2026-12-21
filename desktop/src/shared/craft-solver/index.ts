/**
 * craft-solver 模块出口（barrel）：汇总并重导出当前保留的规则层与可行性分析 API
 * （状态分析 state / 词缀池 pool / 可行性 feasibility / 通货常量 catalog & omens / 单步规则 mdp）。
 * author: wangjie
 */
export type {
  CraftAffixInstance,
  CraftAffixSource,
  CraftItemState,
  CraftRoutePools,
  TargetAffixSource,
  TargetAffixSpec,
  TargetAnalysis,
  TargetBlockReason,
  TargetTierConstraint,
  TargetTierMode
} from './types'
export { analyzeTargets, familiesConflict, makeUnknownAffix, modMatchesTarget, splitFamilies, stateSignature, tierMatches } from './state'
export { eligibleMods, evaluatePoolHit, occupiedFamilies, revealHitChance, targetWeightForTier, type PoolHit } from './pool'
export type {
  CraftRoute,
  CraftRouteInput,
  CraftRouteOptions,
  CraftRouteResult,
  CraftRouteStep
} from './types'
export { OMEN_HOMOGENISING } from './omens'
// 机制参数（崇高/混沌缩池、遗骨变体、预兆名）为代码常量（catalog/omens），随行为代码走，无需注入
export {
  EXALT_VARIANTS,
  EXALT_FLOORS,
  CHAOS_FLOORS,
  TRANSMUTE_FLOORS,
  AUGMENT_FLOORS,
  REGAL_FLOORS,
  PERFECT_EXALT_MIN_LEVEL,
  BONE_VARIANTS,
  BONE_FLOORS,
  bonesForBase,
  bonePartFor,
  boneLichOk,
  isDesecratableBase,
  contemptNameFor,
  baseSideCap,
  isMagicOnlyBase,
  supportsSpecialSockets,
  type BonePart,
  type BoneVariant
} from './catalog'
export { craftFeasibility, type CraftFeasibility } from './feasibility'
// 通货单步规则（抽象状态、合法动作、单步转移、通货组合）：见 doc/architecture/crafting-solver.md
export type { StructuredEffect } from './mdp/behaviors/types'
export { toAbstract, abstractSignature, packState, isGoal, type AbstractState } from './mdp/state'
export { enumerateActions, MDP_CURRENCY, type MdpAction, type MdpActionKind } from './mdp/actions'
export { mdpCostItems, type MdpCostItem } from './mdp/cost'
export { transition } from './mdp/step'
export { type MdpContext, type Transition } from './mdp/transition'
// 可插拔赛季通货插件 + 界限化成本最优求解器 + 交互做装沙盒 + 做装工坊盈利雷达与实操引擎
export * from './plugins'
export * from './planner'
export * from './workshop'

export type Gen = 'prefix' | 'suffix'

export interface SolMod { statId: string | null; family: string; gen: Gen; tier: number; ilvl: number; weight: number; tags?: string[]; /** 词缀名(亵渎专属词识别 Ulaman's/Amanamu's/Kurgal's 用) */ name?: string }
export interface SolEssence { statId: string | null; gen: Gen; essenceName: string; isPerfect: boolean; removes: boolean; family?: string | null; /** 该精髓在普通池中对应的精确 T 阶（无对应普通词时为 null/undefined） */ tier?: number | null }
export interface SolSocket { statId: string | null; name: string }
