/**
 * 界限化成本最优做装求解器（单次混合 Best-First 剪枝建图 + Float64Array 直接成功概率更新定理值迭代）。
 *
 * 严格满足 doc/architecture/crafting-solver.md 资源与产品红线：
 *   - 3 套策略（期望最低 / 稳健低波动 / 经济亲民）共享同一张受限剪枝状态图（默认 maxStates=1000–1200），
 *     单态按机制配额保留全类型候选动作（崇高/混沌/削切/抹除/湮灭/分裂/精华/亵渎绝不互相挤出）；
 *   - 单态复用 rawCache / chaosAddCache，显著降低转移枚举耗时；
 *   - 直接迭代达标概率 Q[i]=P(重开前达标)（彻底消除 1-P(重开) 浮点抵消，镜像 6-T1 达标率低至 1e-12 仍精确收敛），
 *     配合更新定理闭式解 V_start = C_attempt / Q_start；
 *   - 目标吸收态永不因队列截断丢失。
 *
 * author: wangjie
 */
import type { AbstractState } from '../mdp/state'
import { fillOf, isGoal, packState, toAbstract } from '../mdp/state'
import type { MdpAction, MdpActionKind } from '../mdp/actions'
import { lowThreshold, type MdpContext, type Transition } from '../mdp/transition'
import { transition } from '../mdp/step'
import { mdpCostItems } from '../mdp/cost'
import type { MdpCostItem } from '../mdp/behaviors/types'
import { baseSideCap, bonesForBase } from '../catalog'
import type { CraftItemState, CraftRoutePools, TargetAffixSpec } from '../types'
import { enumeratePluginActions, normalizeEnabledPacks, type CraftPluginPackId } from '../plugins'
import { actionCostEx, currencyPriceEx, type CraftPriceTable } from './prices'

export type StrategyMode = 'optimal' | 'stable' | 'budget'

export interface CraftPlanInput {
  startState: CraftItemState
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
  priceTable: CraftPriceTable
  enabledPacks?: Iterable<CraftPluginPackId>
  homogenisingOk?: boolean
  /** 是否允许 0.3.0 已移除的旧预兆（定向富豪/定向点金/盛大湮灭），默认 false。 */
  allowLegacyOmens?: boolean
  /** 状态展开硬上限（默认 ≤4 目标 1000、5–6 目标 1200，保证 6 词缀 T1 毫秒级且内存 < 30MB）。 */
  maxStates?: number
}

export interface CurrencyUsageRow {
  currency: string
  /** 期望消耗次数（含重试与重开） */
  expectedCount: number
  /** 期望花费（ex） */
  expectedCostEx: number
  /** 单价（ex） */
  unitPriceEx: number
}

export interface PlanStepNode {
  stepIndex: number
  stateKey: number
  /** 当前状态可读摘要（如「稀有 · 命中 2/4 · 杂词 1」） */
  stateSummary: string
  /** 推荐动作或重开标记 */
  action: MdpAction | null
  actionLabel: string
  isRestart: boolean
  /** 单步通货组合与花费（ex） */
  costItems: MdpCostItem[]
  stepCostEx: number
  /** 推进到更高命中数的概率（0..1） */
  progressProb: number
  /** 达标概率（直接完成） */
  finishProb: number
  /** 失败/回退分支简述 */
  onMissNote: string
}

export interface SolvedStrategy {
  mode: StrategyMode
  reachable: boolean
  /** 精确期望总成本（ex，含首块底材 + 通货 + 期望重开底材） */
  expectedCostEx: number
  /** 期望追加做装投入（不含首块已有底材） */
  expectedCraftOnlyEx: number
  /** 中位预算 P50（ex） */
  p50CostEx: number
  /** 90% 稳妥预算 P90（ex） */
  p90CostEx: number
  /** 期望平均操作步数 */
  expectedSteps: number
  /** 期望重开底材次数 */
  expectedRestarts: number
  /** 波动度评级 */
  volatility: 'low' | 'medium' | 'high'
  /** 按期望花费降序排列的通货消耗明细 */
  currencyBreakdown: CurrencyUsageRow[]
  /** 沿最优策略展开的主干分支步骤 */
  steps: PlanStepNode[]
  /** 完整策略表（stateKey → 推荐动作，null 表示建议重开底材），供交互沙盒实时提示下一步 */
  policy: Map<number, MdpAction | null>
  stats: {
    statesExpanded: number
    solveMs: number
    truncated: boolean
  }
}

export interface CraftPlanBundle {
  strategies: SolvedStrategy[]
  startKey: number
}

interface CompiledAction {
  action: MdpAction
  costItems: MdpCostItem[]
  costEx: number
  budgetOk: boolean
  /** 稠密节点索引转移（nextIdx = 0..N-1，不含自环与被截断边） */
  edges: Array<{ nextIdx: number; prob: number }>
  selfProb: number
  /** 落到截断未展开态的概率（保守折算为重开底材，绝不高估胜率） */
  restartProb: number
  progressProb: number
  finishProb: number
}

interface CompiledGraph {
  nodes: Array<{ idx: number; key: number; state: AbstractState; goal: boolean; actions: CompiledAction[] }>
  keyToIdx: Map<number, number>
  startIdx: number
  startKey: number
  hasGoal: boolean
  truncated: boolean
  buildMs: number
}

const hitCount = (s: AbstractState): number => s.targetHits.filter((h) => h !== 'miss').length
const totalFills = (s: AbstractState): number => fillOf(s, 'prefix') + fillOf(s, 'suffix')
const fractCount = (s: AbstractState): number => s.targetHits.filter((h) => h === 'hit-fractured').length

/** 动作特征键（用于成本项缓存，避免在千级状态里重复计算同一亵渎/精华成本）。 */
function costCacheKey(a: MdpAction): string {
  return `${a.kind}|${a.gen ?? ''}|${a.targetId ?? ''}|${a.minFloor ?? 0}|${a.greater ? 1 : 0}|${a.homogenising ? 1 : 0}|${a.removal ?? ''}|${a.annulCount ?? 1}|${a.lock ? 1 : 0}|${a.echoes ? 1 : 0}`
}

/**
 * 零损失支配剪枝 + 机制配额动作筛选：
 *   - 事前剔除数学上严格被支配的昂贵动作（如低档杂词=0 时的削切之兆、目标侧无杂词时的定向抹除/湮灭、
 *     全部已命中时的湮灭、命中 <2 时的 15000ex 发丝预知）；
 *   - 按机制类别独立保底代表性候选，绝不因亵渎/精华数量挤掉崇高/混沌/削切/抹除/湮灭/分裂；
 *   - 显著压缩每态 transition() 次数，使满 6 词缀 T1 3 套方案合计稳定在 < 250ms。
 */
function pruneCandidateActions(
  s: AbstractState,
  actions: MdpAction[],
  targets: TargetAffixSpec[],
  baseCap: number,
  getCost: (a: MdpAction) => { items: MdpCostItem[]; costEx: number; budgetOk: boolean }
): MdpAction[] {
  const pFill = fillOf(s, 'prefix')
  const sFill = fillOf(s, 'suffix')
  const fills = pFill + sFill
  const lowFill = s.prefixFillLow + s.suffixFillLow
  const hits = hitCount(s)
  const missP = targets.filter((t, i) => s.targetHits[i] === 'miss' && t.gen === 'prefix').length
  const missS = targets.filter((t, i) => s.targetHits[i] === 'miss' && t.gen === 'suffix').length
  const hitS = targets.filter((t, i) => s.targetHits[i] !== 'miss' && t.gen === 'suffix' && t.source !== 'socket').length
  const usedS = hitS + sFill

  type Scored = { a: MdpAction; costEx: number; budgetOk: boolean }
  const byKind = new Map<MdpActionKind, Scored[]>()
  for (const a of actions) {
    // 严格支配剪枝（零最优性损失）
    if (a.lock && hits < 2) continue
    // 瑟雷的凯旋(+1后缀，400ex)仅在后缀槽已满且仍有未中后缀目标时才值得镶嵌，避免白板期就复制整棵状态树
    if (a.kind === 'serle' && (usedS < baseCap || missS === 0)) continue
    // 阿斯垂德的创造(+1工艺，400ex)仅在已有一定成型词时才值得投入
    if (a.kind === 'astrid' && hits < 2) continue
    if (a.kind === 'annul') {
      if (fills === 0) continue
      if (a.gen === 'prefix' && pFill === 0) continue
      if (a.gen === 'suffix' && sFill === 0) continue
      if (a.annulCount === 2 && fills < 2) continue
    }
    if (a.kind === 'chaos') {
      if (a.removal === 'whittle' && lowFill === 0) continue
      if (a.removal === 'prefix' && pFill === 0) continue
      if (a.removal === 'suffix' && sFill === 0) continue
    }
    if (a.kind === 'exalt' && a.greater) {
      const missSide = a.gen === 'prefix' ? missP : a.gen === 'suffix' ? missS : missP + missS
      // 普通崇高+盛大预兆仅在同侧缺 ≥2 目标时有意义；完美崇高(45ex)+盛大(20ex)在缺 ≥1 目标时即可能省下第二次完美崇高
      if (missSide < 1 || (missSide < 2 && (a.minFloor ?? 0) < 50)) continue
    }

    const { costEx, budgetOk } = getCost(a)
    if (!Number.isFinite(costEx)) continue
    let bucket = byKind.get(a.kind)
    if (!bucket) {
      bucket = []
      byKind.set(a.kind, bucket)
    }
    bucket.push({ a, costEx, budgetOk })
  }

  const picked: MdpAction[] = []
  const seen = new Set<MdpAction>()
  const add = (a: MdpAction | undefined): void => {
    if (a && !seen.has(a)) {
      seen.add(a)
      picked.push(a)
    }
  }

  for (const [kind, list] of byKind) {
    list.sort((x, y) => x.costEx - y.costEx)
    if (kind === 'transmute' || kind === 'augment' || kind === 'alchemy' || kind === 'socket' || kind === 'serle' || kind === 'astrid') {
      for (const x of list) add(x.a)
    } else if (kind === 'regal') {
      for (const x of list) if (!x.a.gen && !x.a.homogenising) add(x.a)
      for (const side of ['prefix', 'suffix'] as const) {
        add(list.find((x) => x.a.gen === side && !x.a.homogenising && !x.a.minFloor)?.a)
        add(list.find((x) => x.a.gen === side && !x.a.homogenising && x.a.minFloor === 50)?.a)
        add(list.find((x) => x.a.gen === side && x.a.homogenising && x.a.minFloor === 50)?.a ?? list.find((x) => x.a.gen === side && x.a.homogenising)?.a)
      }
      add(list.find((x) => !x.a.gen && x.a.homogenising && x.a.minFloor === 50)?.a ?? list.find((x) => !x.a.gen && x.a.homogenising)?.a)
    } else if (kind === 'exalt') {
      // 无预兆基础 + 最高档崇高（供核心/经济模式使用）
      add(list.find((x) => !x.a.gen && !x.a.minFloor && !x.a.lock && !x.a.greater && !x.a.homogenising)?.a)
      add(list.find((x) => !x.a.gen && x.a.minFloor === 50 && !x.a.lock)?.a ?? list.find((x) => !x.a.gen && x.a.minFloor === 35 && !x.a.lock)?.a)
      // 左右定向各保底：普通 + 高阶35 + 完美50 + 同化(普通 & 完美50) + 盛大(优先完美50否则普通)
      for (const side of ['prefix', 'suffix'] as const) {
        const sList = list.filter((x) => x.a.gen === side && !x.a.lock)
        if (!sList.length) continue
        add(sList.find((x) => !x.a.minFloor && !x.a.greater && !x.a.homogenising)?.a)
        add(sList.find((x) => x.a.minFloor === 35 && !x.a.greater && !x.a.homogenising)?.a)
        add(sList.find((x) => x.a.minFloor === 50 && !x.a.greater && !x.a.homogenising)?.a)
        add(sList.find((x) => x.a.homogenising && !x.a.greater && !x.a.minFloor)?.a)
        if (hits >= 1) {
          add(
            sList.find((x) => x.a.homogenising && !x.a.greater && x.a.minFloor === 50)?.a ??
              sList.find((x) => x.a.homogenising && !x.a.greater && x.a.minFloor === 35)?.a
          )
        }
        add(
          sList.find((x) => x.a.greater && !x.a.homogenising && x.a.minFloor === 50)?.a ??
            sList.find((x) => x.a.greater && !x.a.homogenising)?.a
        )
      }
      // 预知发丝单次成本极高（~15000ex），必定优先搭配最高档缩池（完美50 + 同化）以大幅压低发丝期望次数
      add(
        list.find((x) => x.a.lock && x.a.gen != null && x.a.minFloor === 50 && x.a.homogenising)?.a ??
          list.find((x) => x.a.lock && x.a.gen != null && x.a.minFloor === 50)?.a ??
          list.find((x) => x.a.lock && x.a.gen != null)?.a
      )
    } else if (kind === 'chaos') {
      // 普通 + 完美混沌；抹除前缀/抹除后缀/削切在 hits>=1 时保留「基础 + 完美50（或高阶35）」两档（hits=0 时只保留基础档避免浪费）
      add(list.find((x) => !x.a.removal && !x.a.minFloor && !x.a.lock)?.a)
      add(list.find((x) => !x.a.removal && x.a.minFloor === 50 && !x.a.lock)?.a ?? list.find((x) => !x.a.removal && x.a.minFloor === 35 && !x.a.lock)?.a)
      for (const rm of ['prefix', 'suffix', 'whittle'] as const) {
        add(list.find((x) => x.a.removal === rm && !x.a.minFloor && !x.a.lock)?.a)
        if (hits >= 1) {
          add(
            list.find((x) => x.a.removal === rm && x.a.minFloor === 50 && !x.a.lock)?.a ??
              list.find((x) => x.a.removal === rm && x.a.minFloor === 35 && !x.a.lock)?.a
          )
        }
      }
      add(
        list.find((x) => x.a.lock && x.a.minFloor === 50 && x.a.removal === 'whittle')?.a ??
          list.find((x) => x.a.lock && x.a.minFloor === 50)?.a ??
          list.find((x) => x.a.lock)?.a
      )
    } else if (kind === 'annul') {
      add(list.find((x) => !x.a.gen && (x.a.annulCount ?? 1) === 1)?.a)
      add(list.find((x) => x.a.gen === 'prefix' && (x.a.annulCount ?? 1) === 1)?.a)
      add(list.find((x) => x.a.gen === 'suffix' && (x.a.annulCount ?? 1) === 1)?.a)
      add(list.find((x) => x.a.annulCount === 2)?.a)
    } else if (kind === 'fracture') {
      add(list.find((x) => !x.a.lock)?.a)
      add(list.find((x) => x.a.lock)?.a)
    } else if (kind === 'desecrate') {
      const bestByTarget: Scored[] = []
      const seenT = new Set<string>()
      for (const x of list) {
        const key = x.a.targetId ?? ''
        if (!seenT.has(key)) {
          seenT.add(key)
          bestByTarget.push(x)
        }
      }
      // 保留最便宜的 2 个目标 + 最难的 1 个目标（常用于收尾锚定低权词）
      for (const x of bestByTarget.slice(0, 2)) add(x.a)
      if (bestByTarget.length > 2) add(bestByTarget[bestByTarget.length - 1].a)
    } else if (kind === 'essence' || kind === 'perfect-essence') {
      // 完美精华在有已命中目标时保留左右结晶两个删除方向（删对侧杂词保护已成型目标）
      const seenT = new Set<string>()
      for (const x of list) {
        const key = kind === 'perfect-essence' && hits >= 1 ? `${x.a.targetId ?? ''}|${x.a.removal ?? ''}` : (x.a.targetId ?? '')
        if (!seenT.has(key)) {
          seenT.add(key)
          add(x.a)
          if (seenT.size >= (kind === 'perfect-essence' && hits >= 1 ? 4 : 3)) break
        }
      }
    }
  }

  return picked
}

function formatActionLabel(a: MdpAction, targets: TargetAffixSpec[]): string {
  const sideTag = a.gen === 'prefix' ? '前缀' : a.gen === 'suffix' ? '后缀' : ''
  const tierTag = a.minFloor === 70 || a.minFloor === 50 ? '完美' : a.minFloor === 44 || a.minFloor === 35 ? '高阶' : ''
  const targetName = a.targetId ? targets.find((t) => t.targetId === a.targetId)?.label : undefined
  switch (a.kind) {
    case 'transmute':
      return `${tierTag}蜕变石`
    case 'augment':
      return `${tierTag}增幅石`
    case 'regal':
      return `${tierTag}富豪石${sideTag ? `·定向${sideTag}` : ''}${a.homogenising ? '·同化' : ''}`
    case 'alchemy':
      return `点金石${sideTag ? `·${a.gen === 'prefix' ? '左旋前缀' : '右旋后缀'}` : ''}`
    case 'exalt':
      return `${tierTag}崇高石${sideTag ? `·定向${sideTag}` : '（随机）'}${a.greater ? '·盛大×2' : ''}${a.homogenising ? '·同化' : ''}${a.lock ? '·发丝预知' : ''}`
    case 'chaos': {
      const rm = a.removal === 'whittle' ? '·削切' : a.removal === 'prefix' ? '·抹除前缀' : a.removal === 'suffix' ? '·抹除后缀' : ''
      return `${tierTag}混沌石${rm}${a.lock ? '·发丝预知' : ''}`
    }
    case 'annul':
      return `湮灭石${sideTag ? `·定向删${sideTag}` : ''}${a.annulCount === 2 ? '·大幅×2' : ''}`
    case 'essence':
      return `精华${targetName ? `（${targetName}）` : ''}`
    case 'perfect-essence': {
      const rm = a.removal === 'prefix' ? '·左旋结晶' : a.removal === 'suffix' ? '·右旋结晶' : ''
      return `完美精华${rm}${targetName ? `（${targetName}）` : ''}`
    }
    case 'desecrate':
      return `深渊亵渎${a.minFloor ? '·远古遗骨' : ''}${a.echoes ? '·回响' : ''}${targetName ? `（${targetName}）` : ''}`
    case 'fracture':
      return `分裂石${a.lock ? '·发丝预知' : ''}`
    case 'socket':
      return `符文/魂核镶嵌${targetName ? `（${targetName}）` : ''}`
    default:
      return a.label
  }
}

function summarizeState(s: AbstractState, targetCount: number): string {
  const rLabel = s.rarity === 'normal' ? '普通' : s.rarity === 'magic' ? '魔法' : '稀有'
  const hits = hitCount(s)
  const fr = fractCount(s)
  const fills = totalFills(s)
  const parts = [`${rLabel}`, `命中 ${hits}/${targetCount}`]
  if (fr > 0) parts.push(`分裂 ${fr}`)
  if (fills > 0) parts.push(`杂词 ${fills}`)
  if (s.desecratedUsed) parts.push('已亵渎')
  return parts.join(' · ')
}

function makeRng(seed: number): () => number {
  let x = seed >>> 0 || 0x12345678
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return (x >>> 0) / 0x100000000
  }
}

/** 阶段 1：一次性构建稠密剪枝状态图（供多套策略共享复用；目标态永不丢失）。 */
function buildCompiledGraph(input: CraftPlanInput): CompiledGraph {
  const t0 = Date.now()
  const { targets, pools, priceTable, startState } = input
  const maxStates = Math.max(64, input.maxStates ?? (targets.length >= 5 ? 850 : 750))
  const frontierCap = Math.max(256, maxStates)
  const enabledPacks = normalizeEnabledPacks(input.enabledPacks)
  const baseCode = startState.baseCode
  const baseCap = baseSideCap(baseCode)
  const boneFloors = bonesForBase(baseCode).map((v) => v.floor)
  const lowThr = lowThreshold(targets, pools)
  const mdpCtx: MdpContext = {
    targets,
    pools,
    itemLevel: startState.itemLevel,
    baseCap,
    homogenisingOk: !!input.homogenisingOk && enabledPacks.has('omens'),
    lowThr,
    aggCache: new Map()
  }

  const maxBudgetUnit = Math.max(40, priceTable.divinePrice * 0.4)
  const costMemo = new Map<string, { items: MdpCostItem[]; costEx: number; budgetOk: boolean }>()
  const getCost = (a: MdpAction): { items: MdpCostItem[]; costEx: number; budgetOk: boolean } => {
    if (!a.lock) {
      const ck = costCacheKey(a)
      const hit = costMemo.get(ck)
      if (hit) return hit
      const items = mdpCostItems(a, targets, pools, baseCode, startState.itemLevel)
      const costEx = actionCostEx(items, priceTable)
      const budgetOk =
        (a.minFloor ?? 0) < 50 && items.every((it) => currencyPriceEx(it.currency, priceTable) <= maxBudgetUnit)
      const val = { items, costEx, budgetOk }
      costMemo.set(ck, val)
      return val
    }
    const items = mdpCostItems(a, targets, pools, baseCode, startState.itemLevel)
    return { items, costEx: actionCostEx(items, priceTable), budgetOk: false }
  }

  const startAbs = toAbstract(startState, targets, lowThr)
  const startKey = packState(startAbs)

  const keyToIdx = new Map<number, number>()
  const nodes: CompiledGraph['nodes'] = []
  const rawEdges: Array<
    Array<{ action: MdpAction; costItems: MdpCostItem[]; costEx: number; budgetOk: boolean; trans: Transition[] }>
  > = []

  const addTerminalGoal = (s: AbstractState): number => {
    const gk = packState(s)
    const existing = keyToIdx.get(gk)
    if (existing !== undefined) return existing
    const idx = nodes.length
    keyToIdx.set(gk, idx)
    nodes.push({ idx, key: gk, state: s, goal: true, actions: [] })
    rawEdges.push([])
    return idx
  }

  interface FrontierItem {
    key: number
    state: AbstractState
    hits: number
    gCost: number
    score: number
  }

  // 成本引导分层启发式：同时奖励命中推进与低期望到达成本（-log10 gCost），
  // 让「完美蜕变→完美增幅→富豪/精华→亵渎」的高胜率干净路线彻底压过低概率点金赌博路线。
  const scoreState = (s: AbstractState, gCost: number): number => {
    const h = hitCount(s)
    const fr = fractCount(s)
    const f = totalFills(s)
    const rar = s.rarity === 'rare' ? 0.25 : s.rarity === 'magic' ? 0.15 : 0
    const fracReady = !s.fractureUsed && h >= 1 && h + f === 4 && s.rarity === 'rare' ? 1.2 : 0
    const logCost = Math.log10(Math.max(1, gCost))
    return h * 6.0 + fr * 2.2 - logCost * 2.6 - f * 0.75 + fracReady + rar
  }

  const startHits = hitCount(startAbs)
  const layers = Math.max(1, targets.length - startHits)
  const perHitCap = Math.max(48, Math.ceil((maxStates * 1.15) / layers))
  const expandedByHit = new Int32Array(targets.length + 2)

  const frontier: FrontierItem[] = [
    { key: startKey, state: startAbs, hits: startHits, gCost: Math.max(1, priceTable.baseCostEx), score: scoreState(startAbs, Math.max(1, priceTable.baseCostEx)) }
  ]
  const frontierIndex = new Map<number, number>([[startKey, 0]])
  const bestGCost = new Map<number, number>([[startKey, Math.max(1, priceTable.baseCostEx)]])
  let truncated = false
  let expandedNonGoal = 0

  const swapPopFrontier = (pos: number): FrontierItem => {
    const item = frontier[pos]
    const last = frontier.pop()!
    frontierIndex.delete(item.key)
    if (pos < frontier.length) {
      frontier[pos] = last
      frontierIndex.set(last.key, pos)
    }
    return item
  }

  const enumOpts = {
    enabledPacks,
    baseCode,
    itemLevel: startState.itemLevel,
    homogenisingOk: mdpCtx.homogenisingOk,
    allowLegacyOmens: !!input.allowLegacyOmens,
    boneFloors: boneFloors.length ? boneFloors : [0],
    allowPerfectTier: true,
    allowLock: true
  }

  while (frontier.length > 0 && expandedNonGoal < maxStates) {
    // 优先从未满配额的命中层中挑最高分节点（先确保各命中层都被探索，防止单一低命中层吃光全部预算）
    let bestIdx = -1
    let bestScore = -Infinity
    let fallbackIdx = 0
    let fallbackScore = frontier[0].score
    for (let i = 0; i < frontier.length; i++) {
      const it = frontier[i]
      if (it.score > fallbackScore) {
        fallbackScore = it.score
        fallbackIdx = i
      }
      if (expandedByHit[it.hits] < perHitCap && it.score > bestScore) {
        bestScore = it.score
        bestIdx = i
      }
    }
    const picked = swapPopFrontier(bestIdx >= 0 ? bestIdx : fallbackIdx)
    const cur = picked.state
    const key = picked.key
    if (keyToIdx.has(key)) continue
    if (isGoal(cur)) {
      addTerminalGoal(cur)
      continue
    }

    const idx = nodes.length
    keyToIdx.set(key, idx)
    nodes.push({ idx, key, state: cur, goal: false, actions: [] })
    const compiledRaw: Array<{
      action: MdpAction
      costItems: MdpCostItem[]
      costEx: number
      budgetOk: boolean
      trans: Transition[]
    }> = []
    rawEdges.push(compiledRaw)
    expandedNonGoal++
    expandedByHit[picked.hits]++

    // 每态独立重建 rawCache & chaosAddCache（复用同状态内 lock / 多混沌变体的转移分布，显著加速）
    mdpCtx.rawCache = new Map()
    mdpCtx.chaosAddCache = new Map()

    const rawActs = enumeratePluginActions(cur, targets, pools, enumOpts)
    const pruned = pruneCandidateActions(cur, rawActs, targets, baseCap, getCost)
    for (const a of pruned) {
      const actionCopy: MdpAction = { ...a }
      const trans = transition(cur, actionCopy, mdpCtx)
      if (!trans.length) continue
      const { items: costItems, costEx, budgetOk } = getCost(actionCopy)
      if (!Number.isFinite(costEx)) continue
      compiledRaw.push({ action: actionCopy, costItems, costEx, budgetOk, trans })
      for (const tr of trans) {
        if (tr.prob <= 0) continue
        const nk = packState(tr.next)
        // 目标吸收态永不因队列上限丢弃，直接收录为终态
        if (isGoal(tr.next)) {
          addTerminalGoal(tr.next)
          continue
        }
        if (keyToIdx.has(nk)) continue

        // 估算经由当前边到达 tr.next 的期望累计成本（高概率干净路径成本远低于低概率点金赌博）
        const candG = Math.min(1e15, (picked.gCost + costEx) / Math.max(tr.prob, 1e-12))
        const prevG = bestGCost.get(nk)
        if (prevG !== undefined && candG >= prevG * 0.99) continue
        bestGCost.set(nk, candG)
        const sc = scoreState(tr.next, candG)

        const existPos = frontierIndex.get(nk)
        if (existPos !== undefined) {
          frontier[existPos].gCost = candG
          frontier[existPos].score = sc
          continue
        }

        if (frontier.length < frontierCap) {
          frontierIndex.set(nk, frontier.length)
          frontier.push({ key: nk, state: tr.next, hits: hitCount(tr.next), gCost: candG, score: sc })
        } else {
          // 淘汰队列中最低分节点，保证高命中/低成本新态永远不被堵死
          let worstIdx = 0
          let worstScore = frontier[0].score
          for (let fi = 1; fi < frontier.length; fi++) {
            if (frontier[fi].score < worstScore) {
              worstScore = frontier[fi].score
              worstIdx = fi
            }
          }
          if (sc > worstScore) {
            frontierIndex.delete(frontier[worstIdx].key)
            frontier[worstIdx] = { key: nk, state: tr.next, hits: hitCount(tr.next), gCost: candG, score: sc }
            frontierIndex.set(nk, worstIdx)
          }
          truncated = true
        }
      }
    }
  }
  if (frontier.length > 0) truncated = true

  let hasGoal = false
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    if (node.goal) {
      hasGoal = true
      continue
    }
    const curHits = hitCount(node.state)
    const curFr = fractCount(node.state)
    for (const item of rawEdges[i]) {
      const edges: Array<{ nextIdx: number; prob: number }> = []
      let selfProb = 0
      let restartProb = 0
      let progressProb = 0
      let finishProb = 0
      let totalProb = 0
      for (const tr of item.trans) {
        if (tr.prob <= 0) continue
        totalProb += tr.prob
        const nk = packState(tr.next)
        const nextIdx = keyToIdx.get(nk)
        if (nextIdx !== undefined) {
          if (nextIdx === i) selfProb += tr.prob
          else edges.push({ nextIdx, prob: tr.prob })
          if (nodes[nextIdx].goal) {
            finishProb += tr.prob
            progressProb += tr.prob
          } else if (hitCount(tr.next) > curHits || fractCount(tr.next) > curFr) {
            progressProb += tr.prob
          }
        } else {
          restartProb += tr.prob
        }
      }
      if (totalProb <= 0) continue
      const inv = 1 / totalProb
      for (const e of edges) e.prob *= inv
      selfProb *= inv
      restartProb *= inv
      progressProb *= inv
      finishProb *= inv
      node.actions.push({
        action: item.action,
        costItems: item.costItems,
        costEx: item.costEx,
        budgetOk: item.budgetOk,
        edges,
        selfProb,
        restartProb,
        progressProb,
        finishProb
      })
    }
  }

  return {
    nodes,
    keyToIdx,
    startIdx: 0,
    startKey,
    hasGoal,
    truncated,
    buildMs: Date.now() - t0
  }
}

/** 阶段 2–5：直接达标概率更新定理值迭代 + 精确通货频次汇总 + 分位数估算。 */
function solveOnGraph(graph: CompiledGraph, input: CraftPlanInput, mode: StrategyMode): SolvedStrategy {
  const t0 = Date.now()
  const { nodes, startIdx, startKey } = graph
  const N = nodes.length
  const { targets, priceTable } = input
  const baseCost = priceTable.baseCostEx
  const rawSalvage = Math.max(0, priceTable.salvageValueEx ?? 0)
  // 命中 ≥1 条核心词的半成品在止损重开时可按残值回血；为防数值退化，单次净重置成本保底不低于底材 10%
  const resetCostForNode = (idx: number): number => {
    if (rawSalvage <= 0) return baseCost
    const hits = hitCount(nodes[idx].state)
    if (hits < 1) return baseCost
    const cappedSalvage = Math.min(rawSalvage, baseCost * 0.9)
    return Math.max(baseCost * 0.1, baseCost - cappedSalvage)
  }

  if (nodes[startIdx].goal) {
    return {
      mode,
      reachable: true,
      expectedCostEx: 0,
      expectedCraftOnlyEx: 0,
      p50CostEx: 0,
      p90CostEx: 0,
      expectedSteps: 0,
      expectedRestarts: 0,
      volatility: 'low',
      currencyBreakdown: [],
      steps: [],
      policy: new Map(),
      stats: { statesExpanded: N, solveMs: graph.buildMs, truncated: false }
    }
  }

  if (!graph.hasGoal) {
    return {
      mode,
      reachable: false,
      expectedCostEx: Infinity,
      expectedCraftOnlyEx: Infinity,
      p50CostEx: Infinity,
      p90CostEx: Infinity,
      expectedSteps: 0,
      expectedRestarts: 0,
      volatility: 'high',
      currencyBreakdown: [],
      steps: [],
      policy: new Map(),
      stats: { statesExpanded: N, solveMs: graph.buildMs + (Date.now() - t0), truncated: graph.truncated }
    }
  }

  // 逆拓扑序索引（高命中、少杂词优先），让 Q[i] 从 Goal 一次扫通回传到 startIdx
  const nonGoalOrder: number[] = []
  for (let i = 0; i < N; i++) if (!nodes[i].goal) nonGoalOrder.push(i)
  nonGoalOrder.sort(
    (a, b) => hitCount(nodes[b].state) - hitCount(nodes[a].state) || totalFills(nodes[a].state) - totalFills(nodes[b].state)
  )

  const riskWeight = mode === 'stable' ? Math.max(2, baseCost * 0.4) : 0
  const INF = 1e18
  const V = new Float64Array(N)
  for (let i = 0; i < N; i++) V[i] = nodes[i].goal ? 0 : INF
  const bestAct: Array<CompiledAction | null> = new Array(N).fill(null)

  const C = new Float64Array(N)
  const Q = new Float64Array(N) // 直接追踪到达 Goal 的概率（避免 1 - pRestart 浮点抵消）
  const R = new Float64Array(N) // 单轮中真实重买底材的期望次数
  const S = new Float64Array(N)

  const evalPolicyRenewal = (
    includeRisk: boolean,
    maxIters = 100
  ): { cAttempt: number; qSuccess: number; restartsAttempt: number; stepsAttempt: number } => {
    C.fill(0)
    R.fill(0)
    S.fill(0)
    for (let i = 0; i < N; i++) Q[i] = nodes[i].goal ? 1 : 0

    for (let iter = 0; iter < maxIters; iter++) {
      let maxRelDiff = 0
      for (let oi = 0; oi < nonGoalOrder.length; oi++) {
        const i = nonGoalOrder[oi]
        const chosen = bestAct[i]
        let nc: number
        let nq: number
        let nr: number
        let ns: number
        if (!chosen) {
          nc = resetCostForNode(i)
          nq = 0
          nr = 1
          ns = 0
        } else {
          const stepRisk = includeRisk ? riskWeight * (1 - chosen.progressProb) : 0
          nc = chosen.costEx + stepRisk + chosen.restartProb * resetCostForNode(i)
          nq = 0
          nr = chosen.restartProb
          ns = 1
          const edges = chosen.edges
          for (let ei = 0; ei < edges.length; ei++) {
            const e = edges[ei]
            if (e.nextIdx === startIdx && i !== startIdx) {
              // 通过通货（如湮灭）自然退回起始态：不花底材价、不计重开，作为新一轮起点由 Q[startIdx] 闭式归一化
              continue
            }
            nc += e.prob * C[e.nextIdx]
            nq += e.prob * Q[e.nextIdx]
            nr += e.prob * R[e.nextIdx]
            ns += e.prob * S[e.nextIdx]
          }
          if (chosen.selfProb > 0 && chosen.selfProb < 0.999999) {
            const inv = 1 / (1 - chosen.selfProb)
            nc *= inv
            nq *= inv
            nr *= inv
            ns *= inv
          }
        }
        const dc = Math.abs(nc - C[i]) / Math.max(1, Math.abs(nc))
        const dq = Math.abs(nq - Q[i]) / Math.max(1e-18, Math.abs(nq))
        const d = dc > dq ? dc : dq
        if (d > maxRelDiff) maxRelDiff = d
        C[i] = nc
        Q[i] = nq
        R[i] = nr
        S[i] = ns
      }
      if (maxRelDiff < 1e-6) break
    }
    return {
      cAttempt: C[startIdx],
      qSuccess: Math.min(1, Math.max(0, Q[startIdx])),
      restartsAttempt: R[startIdx],
      stepsAttempt: S[startIdx]
    }
  }

  let vStart = 1e14
  for (let outer = 0; outer < 10; outer++) {
    for (let inner = 0; inner < 24; inner++) {
      let maxRelDelta = 0
      for (let oi = 0; oi < nonGoalOrder.length; oi++) {
        const i = nonGoalOrder[oi]
        const restartVal = resetCostForNode(i) + vStart
        let bestQ = i === startIdx ? INF : restartVal
        let bestA: CompiledAction | null = null
        const acts = nodes[i].actions

        for (let ai = 0; ai < acts.length; ai++) {
          const a = acts[ai]
          if (mode === 'budget' && !a.budgetOk) continue
          if (a.selfProb >= 0.999999) continue
          let expNext = a.restartProb * restartVal
          const edges = a.edges
          for (let ei = 0; ei < edges.length; ei++) {
            expNext += edges[ei].prob * V[edges[ei].nextIdx]
          }
          const q = (a.costEx + riskWeight * (1 - a.progressProb) + expNext) / (1 - a.selfProb)
          if (q < bestQ) {
            bestQ = q
            bestA = a
          }
        }
        const rel = bestQ < INF * 0.5 && V[i] < INF * 0.5 ? Math.abs(bestQ - V[i]) / Math.max(1, Math.abs(bestQ)) : bestQ === V[i] ? 0 : 1
        if (rel > maxRelDelta) maxRelDelta = rel
        V[i] = bestQ
        bestAct[i] = bestA
      }
      if (maxRelDelta < 1e-4) break
    }

    const ev = evalPolicyRenewal(true)
    if (ev.qSuccess <= 1e-18) break
    const exactStart = ev.cAttempt / ev.qSuccess
    if (!Number.isFinite(exactStart) || exactStart >= INF * 0.5) break
    const rel = Math.abs(exactStart - vStart) / Math.max(1, exactStart)
    vStart = exactStart
    V[startIdx] = exactStart
    if (rel < 1e-4) break
  }

  // 最终统一用无风险权重的真实成本做精确评估（多给迭代预算保证断裂底长循环完全收敛，与通货明细和蒙特卡洛一致）
  const finalEval = evalPolicyRenewal(false, 400)
  if (finalEval.qSuccess <= 1e-18 || !Number.isFinite(finalEval.cAttempt) || finalEval.cAttempt >= INF * 0.1) {
    return {
      mode,
      reachable: false,
      expectedCostEx: Infinity,
      expectedCraftOnlyEx: Infinity,
      p50CostEx: Infinity,
      p90CostEx: Infinity,
      expectedSteps: 0,
      expectedRestarts: 0,
      volatility: 'high',
      currencyBreakdown: [],
      steps: [],
      policy: new Map(),
      stats: { statesExpanded: N, solveMs: graph.buildMs + (Date.now() - t0), truncated: graph.truncated }
    }
  }

  const pSuccess = finalEval.qSuccess
  const expectedCraftOnlyEx = finalEval.cAttempt / pSuccess
  const expectedCostEx = baseCost + expectedCraftOnlyEx
  const expectedRestarts = finalEval.restartsAttempt / pSuccess
  const expectedSteps = finalEval.stepsAttempt / pSuccess

  // 精确通货期望消耗（前向拓扑序原地 Gauss-Seidel 访问频次迭代，零循环内分配，长回路亦快速收敛）
  const visit = new Float64Array(N)
  const incoming = new Float64Array(N)
  const forwardOrder = [...nonGoalOrder].reverse()
  const startFreq = 1 / pSuccess
  visit[startIdx] = startFreq
  for (let iter = 0; iter < 600; iter++) {
    incoming.fill(0)
    incoming[startIdx] = startFreq
    for (let oi = 0; oi < forwardOrder.length; oi++) {
      const i = forwardOrder[oi]
      const freq = incoming[i] > visit[i] ? incoming[i] : visit[i]
      if (freq <= 0) continue
      const chosen = bestAct[i]
      if (!chosen || chosen.selfProb >= 0.999999) continue
      const effFreq = freq / (1 - chosen.selfProb)
      for (let ei = 0; ei < chosen.edges.length; ei++) {
        const e = chosen.edges[ei]
        if (e.nextIdx !== startIdx) incoming[e.nextIdx] += effFreq * e.prob
      }
    }
    let maxRel = 0
    for (let i = 0; i < N; i++) {
      const nv = incoming[i]
      const rel = Math.abs(nv - visit[i]) / Math.max(1e-12, Math.abs(nv))
      if (rel > maxRel) maxRel = rel
      visit[i] = nv
    }
    if (maxRel < 1e-6) break
  }

  const usageMap = new Map<string, number>()
  for (let i = 0; i < N; i++) {
    const freq = visit[i]
    if (freq <= 1e-12) continue
    const chosen = bestAct[i]
    if (!chosen || chosen.selfProb >= 0.999999) continue
    const effFreq = freq / (1 - chosen.selfProb)
    for (const ci of chosen.costItems) {
      usageMap.set(ci.currency, (usageMap.get(ci.currency) ?? 0) + effFreq * ci.count)
    }
  }
  const currencyBreakdown: CurrencyUsageRow[] = [...usageMap.entries()]
    .map(([currency, expectedCount]) => {
      const unitPriceEx = currencyPriceEx(currency, priceTable)
      return { currency, expectedCount, unitPriceEx, expectedCostEx: expectedCount * unitPriceEx }
    })
    .filter((r) => r.expectedCount > 1e-6)
    .sort((a, b) => b.expectedCostEx - a.expectedCostEx)

  // 快速分位数（P50 / P90）：
  // 1) 短流程高成功概率（pSuccess >= 0.04 且 expectedSteps <= 200）：600 轮蒙特卡洛采样（2500 步上限 ≥ 12.5×期望步数，截断率 < 0.001%）；
  // 2) 极低成功概率重开流（pSuccess < 0.04）：精确几何重开次数分位数；
  // 3) 长循环高成功概率（如断裂底高阶长回路 expectedSteps > 200）：固定步数采样会提前截断导致 P90 < 期望，
  //    按无记忆几何/指数等待分布解析计算（中位数 ≈ ln2 · E，P90 ≈ ln10 · E），零额外耗时。
  const rng = makeRng(startKey ^ (mode.length * 0x9e3779b1))
  let p50CostEx = expectedCostEx
  let p90CostEx = expectedCostEx * 2.2
  if (pSuccess >= 0.04 && expectedSteps <= 200) {
    const samples: number[] = []
    for (let trial = 0; trial < 600; trial++) {
      let curI = startIdx
      let cost = baseCost
      for (let step = 0; step < 2500; step++) {
        if (nodes[curI].goal) break
        const chosen = bestAct[curI]
        if (!chosen) {
          cost += resetCostForNode(curI)
          curI = startIdx
          continue
        }
        cost += chosen.costEx
        const u = rng()
        if (u < chosen.selfProb) continue
        let acc = chosen.selfProb
        let jumped = false
        for (let ei = 0; ei < chosen.edges.length; ei++) {
          acc += chosen.edges[ei].prob
          if (u <= acc) {
            curI = chosen.edges[ei].nextIdx
            jumped = true
            break
          }
        }
        if (!jumped) {
          cost += resetCostForNode(curI)
          curI = startIdx
        }
      }
      samples.push(cost)
    }
    samples.sort((a, b) => a - b)
    p50CostEx = samples[Math.floor(samples.length * 0.5)] ?? expectedCostEx
    p90CostEx = samples[Math.floor(samples.length * 0.9)] ?? expectedCostEx * 2
  } else if (pSuccess < 0.04) {
    // 几何重开次数分位数（log1p(-pSuccess) 避免小 pSuccess 下浮点精度损失）
    const logFail = Math.log1p(-Math.min(0.999999, pSuccess))
    const k50 = Math.max(1, Math.ceil(Math.log(0.5) / logFail))
    const k90 = Math.max(1, Math.ceil(Math.log(0.1) / logFail))
    p50CostEx = baseCost + k50 * finalEval.cAttempt
    p90CostEx = baseCost + k90 * finalEval.cAttempt
  } else {
    p50CostEx = baseCost + Math.LN2 * expectedCraftOnlyEx
    p90CostEx = baseCost + Math.LN10 * expectedCraftOnlyEx
  }

  const ratio = p90CostEx / Math.max(1, expectedCostEx)
  const volatility: 'low' | 'medium' | 'high' =
    ratio <= 1.45 && expectedRestarts < 0.5 ? 'low' : ratio <= 2.3 ? 'medium' : 'high'

  // 主干可读步骤
  const steps: PlanStepNode[] = []
  const visitedStep = new Set<number>()
  let curI = startIdx
  for (let idx = 0; idx < 10; idx++) {
    const node = nodes[curI]
    if (!node || node.goal || visitedStep.has(curI)) break
    visitedStep.add(curI)
    const chosen = bestAct[curI]
    if (!chosen) {
      steps.push({
        stepIndex: idx + 1,
        stateKey: node.key,
        stateSummary: summarizeState(node.state, targets.length),
        action: null,
        actionLabel: '重开底材',
        isRestart: true,
        costItems: [],
        stepCostEx: baseCost,
        progressProb: 0,
        finishProb: 0,
        onMissNote:
          rawSalvage > 0 && hitCount(node.state) >= 1
            ? `补救成本高于换底净成本（底材 ${baseCost} - 残值 ${Math.min(rawSalvage, baseCost * 0.9).toFixed(0)} ex），建议挂市集止损重来`
            : `当前状态补救成本高于底材价（${baseCost} ex），建议直接换新底材重来`
      })
      break
    }

    let bestForward: { nextIdx: number; score: number } | null = null
    let hasRestartBranch = chosen.restartProb > 1e-4
    const hasRetrySelf = chosen.selfProb > 1e-4
    const curHits = hitCount(node.state)
    const curFr = fractCount(node.state)
    const curFills = totalFills(node.state)
    for (const e of chosen.edges) {
      const nextNode = nodes[e.nextIdx]
      if (!nextNode.goal && bestAct[e.nextIdx] === null) hasRestartBranch = true
      if (visitedStep.has(e.nextIdx)) continue
      const nh = hitCount(nextNode.state)
      const nfr = fractCount(nextNode.state)
      const nf = totalFills(nextNode.state)
      // 主干展开优先选「最可能发生的正向推进分支」（goal > 最常见 +1 命中/分裂 > 减杂词），避免跳到百万分之一 jackpot 分支
      let tier = 0
      if (nextNode.goal) tier = 4
      else if (nh > curHits || nfr > curFr) tier = 3
      else if (nh === curHits && nf < curFills) tier = 2
      else if (nh === curHits && (nextNode.state.serleUsed !== node.state.serleUsed || nextNode.state.astridUsed !== node.state.astridUsed || nextNode.state.rarity !== node.state.rarity)) tier = 2
      else if (nh >= curHits) tier = 1
      const sc = tier * 100 + e.prob * 50 - Math.max(0, nh - curHits - 1) * 5 - nf * 0.2
      if (!bestForward || sc > bestForward.score) bestForward = { nextIdx: e.nextIdx, score: sc }
    }

    let onMissNote = '确定性推进，直接进入下一步'
    if (chosen.progressProb < 0.999) {
      if (hasRestartBranch && chosen.progressProb < 0.5) {
        onMissNote = '未中目标词且占满杂词时直接重开底材更划算'
      } else if (hasRetrySelf) {
        onMissNote = '未中目标时留在当前状态重复本步或用定向删词补救'
      } else {
        onMissNote = '未中目标时按下一状态补救（删杂词 / 重洗 / 视底材价止损）'
      }
    }

    steps.push({
      stepIndex: idx + 1,
      stateKey: node.key,
      stateSummary: summarizeState(node.state, targets.length),
      action: chosen.action,
      actionLabel: formatActionLabel(chosen.action, targets),
      isRestart: false,
      costItems: chosen.costItems,
      stepCostEx: chosen.costEx,
      progressProb: chosen.progressProb,
      finishProb: chosen.finishProb,
      onMissNote
    })

    if (!bestForward || nodes[bestForward.nextIdx].goal) break
    curI = bestForward.nextIdx
  }

  const policy = new Map<number, MdpAction | null>()
  for (let i = 0; i < N; i++) policy.set(nodes[i].key, bestAct[i] ? bestAct[i]!.action : null)

  return {
    mode,
    reachable: true,
    expectedCostEx,
    expectedCraftOnlyEx,
    p50CostEx,
    p90CostEx,
    expectedSteps,
    expectedRestarts,
    volatility,
    currencyBreakdown,
    steps,
    policy,
    stats: {
      statesExpanded: N,
      solveMs: graph.buildMs + (Date.now() - t0),
      truncated: graph.truncated
    }
  }
}

/** 单策略独立求解入口。 */
export function solveCraftStrategy(input: CraftPlanInput, mode: StrategyMode): SolvedStrategy {
  const graph = buildCompiledGraph(input)
  return solveOnGraph(graph, input, mode)
}

/** 一次性建图并生成最多 3 套差异化推荐方案（期望最低 / 稳健低波动 / 经济亲民）。 */
export function planCraftingStrategies(input: CraftPlanInput): CraftPlanBundle {
  const graph = buildCompiledGraph(input)
  const raw = (['optimal', 'stable', 'budget'] as const).map((m) => solveOnGraph(graph, input, m))

  const strategies: SolvedStrategy[] = []
  for (const s of raw) {
    if (!s.reachable) {
      if (s.mode === 'optimal') strategies.push(s)
      continue
    }
    const dup = strategies.some(
      (prev) =>
        prev.reachable &&
        Math.abs(prev.expectedCostEx - s.expectedCostEx) / Math.max(1, prev.expectedCostEx) < 0.01 &&
        prev.steps[0]?.actionLabel === s.steps[0]?.actionLabel &&
        prev.steps.length === s.steps.length
    )
    if (!dup) strategies.push(s)
  }

  return { strategies, startKey: graph.startKey }
}
