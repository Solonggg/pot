/**
 * craft-solver 模块出口（barrel）：汇总并重导出各子模块公共 API
 * （状态分析 state / 词缀池 pool / 动作扩展 propagators / 路线搜索 search /
 *  可行性 feasibility / 必成方案 guaranteed），并定义求解器输入用的精简词缀类型。
 * 活跃入口：solveCraftRoutes（候选路线）与 solveGuaranteedPlan（必成方案）。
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
export { analyzeTargets, makeUnknownAffix, stateSignature, tierMatches } from './state'
export { eligibleMods, evaluatePoolHit, occupiedFamilies, revealHitChance, targetWeightForTier, type PoolHit } from './pool'
export type {
  CraftRoute,
  CraftRouteInput,
  CraftRouteOptions,
  CraftRouteResult,
  CraftRouteStep
} from './types'
export { propagateCraftActions } from './propagators'
export { expectedVisits, type MarkovStep } from './markov'
export { OMEN_HOMOGENISING } from './omens'
export { EXALT_VARIANTS, EXALT_FLOORS, PERFECT_EXALT_MIN_LEVEL, BONE_VARIANTS, BONE_FLOORS, bonesForBase, bonePartFor, boneLichOk, type BonePart, type BoneVariant } from './catalog'
// craft_currency 注入入口（game.db → solver 唯一数据源）：main 无 solver 调用不 init，
// renderer 引导序 init 一次，mdp.worker 每次求解前用 Request.rows init。
export { initCraftCurrencies, craftCurrencyRows } from './currencies'
export type { CraftCurrencyRow } from '@shared/gamedb/types'
export { solveCraftRoutes } from './search'
export { craftFeasibility, type CraftFeasibility } from './feasibility'
export { solveGuaranteedPlan, GUARANTEE_CURRENCY, type GuaranteedPlan, type GuaranteedStep, type GuaranteeMethod, type BuyAdvice } from './guaranteed'
// 全枚举状态图 MDP(craft-mdp):方法论 doc/specs/20260701全枚举状态图求解器
export { solveMdp, type MdpSolution, type Node as MdpNode } from './mdp/solve'
export { extractPlan, extractTopPlans, type MdpPlan, type MdpPlanStep } from './mdp/plan'
export type { StructuredEffect } from './mdp/behaviors/types'
export { toAbstract, abstractSignature, packState, isGoal, type AbstractState } from './mdp/state'
export { enumerateActions, MDP_CURRENCY, type MdpAction, type MdpActionKind } from './mdp/actions'
export { mdpCostItems, type MdpCostItem } from './mdp/cost'
export { transition } from './mdp/step'
export { type MdpContext, type Transition } from './mdp/transition'

export type Gen = 'prefix' | 'suffix'

export interface SolMod { statId: string | null; family: string; gen: Gen; tier: number; ilvl: number; weight: number; tags?: string[]; /** 词缀名(亵渎专属词识别 Ulaman's/Amanamu's/Kurgal's 用) */ name?: string }
export interface SolEssence { statId: string | null; gen: Gen; essenceName: string; isPerfect: boolean; removes: boolean; family?: string | null }
export interface SolSocket { statId: string | null; name: string }
