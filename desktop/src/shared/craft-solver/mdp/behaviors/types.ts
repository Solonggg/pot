/**
 * 通货行为模块化：CurrencyBehavior 接口 + StructuredEffect 结构化效果 + 各阶段 ctx 类型。
 * 每个通货一个 behavior 对象(普通模块导出,函数式风格,共性走 shared.ts,不走 class 继承),
 * 把「合法动作枚举 / 转移分布 / 成本分解 / 结构化效果」四件事聚到一处,微调一个通货只改一个文件。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import type { MdpAction, MdpActionKind } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CraftRoutePools, TargetAffixSpec } from '../../types'

/** 成本清单一项:通货英文名(与 poe2scout 物价条目 Text 一致) × 期望使用数量 */
export interface MdpCostItem {
  currency: string
  /** 期望使用数量(亵渎=期望揭示轮数,预知=期望轮数,其余=1) */
  count: number
}

/**
 * 结构化效果记录(承力,非装饰):供 UI 步骤行渲染「删/加/占槽」小字,并由一致性测试对拍 transitions。
 * 具体条目与数值由「物品类型对应的词缀池」在求解期决定,这里记录的是池过滤器 —— 同一通货对不同
 * 物品类型自然给出不同条目/数值。
 */
export interface StructuredEffect {
  /** 稀有度变化(transmute/alchemy/regal/essence 蓝→金 等),无则省略 */
  setRarity?: 'magic' | 'rare'
  /** 删词:哪侧(prefix/suffix/random/whittle=削最低档)、几条 */
  removed?: { side: 'prefix' | 'suffix' | 'random' | 'whittle'; count: number }
  /** 加词:哪侧、几条、池约束(minFloor 缩池 / homogenising 同 tag / guaranteed 锁定条目) */
  added?: { side: 'prefix' | 'suffix' | 'random' | 'both'; count: number; minFloor?: number; homogenising?: boolean; guaranteedTargetId?: string }
  /** 占槽/锁定类:crafted(工艺槽)/desecrated(亵渎槽)/fracture(裂界)/socket(镶嵌)/capSuffix(Serle)/capCrafted(Astrid) */
  slots?: string[]
}

/** enumerate 阶段 ctx:调用方从抽象状态预算一次的共性量,各 behavior 直接取用不重算 */
export interface EnumerateCtx {
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
  /** 同化预兆可用(需有锚点词,§5.2) */
  homogenisingOk: boolean
  /** 该物品类目可用的遗骨档 min_mod_level(desecrate 档位维度) */
  boneFloors: number[]
  /** 基底单侧最大词缀数（默认 3，珠宝/石板=2，药剂/圣物=1） */
  baseCap?: number
  /** 未命中目标 */
  missing: TargetAffixSpec[]
  /** 已占用前/后缀槽数(命中目标 + 填充) */
  use: { prefix: number; suffix: number }
  openPrefix: boolean
  openSuffix: boolean
  /** 前+后缀总占用 */
  total: number
  /** 未命中目标覆盖的侧 */
  missGen: Set<'prefix' | 'suffix'>
  /** 有已命中目标(同化锚点前提) */
  anchored: boolean
}

/** costItems 阶段 ctx */
export interface CostItemsCtx {
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
  baseCode: string
  /** 基底物品等级（用于过滤高于物等的亵渎竞争词，未传时不过滤） */
  itemLevel?: number
}

/** 单个通货的行为契约(合法动作/转移/成本/效果四件事) */
export interface CurrencyBehavior {
  kind: MdpActionKind
  /** 该抽象状态下本通货的全部合法动作变体(含预兆正交维度笛卡尔积);不适用返回 [] */
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[]
  /** 动作的转移分布(随机通货=概率分支;确定性宏=单/多分支),预知折叠由 transition 层统一施加 */
  transitions(s: AbstractState, a: MdpAction, ctx: MdpContext): Transition[]
  /** 成本分解(通货英文名×期望数量) */
  costItems(a: MdpAction, ctx: CostItemsCtx): MdpCostItem[]
  /** 结构化效果记录 */
  effect(a: MdpAction): StructuredEffect
}
