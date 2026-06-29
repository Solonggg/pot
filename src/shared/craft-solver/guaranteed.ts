/**
 * 必成（确定性优先）做装方案 v2：高价值底材应尽量 100% 做出毕业装，不盲目拼概率。
 * 决策模型（详见 doc/specs/20260629做装推荐决策模型/design.md，已过两轮子agent评审 v2.1）：
 *  - 锚定方式：socket 镶嵌 / 完美精髓 / 普通精髓(蓝→金,仅不限T阶) / 亵渎 / 分裂锁定 / 崇高RNG。
 *  - 槽位硬约束：制造槽×1、亵渎槽×1、分裂×1；前后缀≤3（亵渎/镶嵌不占位）。
 *  - 分配：对「制造槽 × 亵渎槽 × 分裂」三维做小范围穷举，取「可达数最大→总期望最小」，
 *    避免两步独立贪心抢槽把 desecrated-only 目标挤进 RNG。
 *  - desecrated-only 硬约束（结构判据：词在 normal 裸池不存在、仅在亵渎池）→ 必须占亵渎槽。
 *  - 分裂锚与亵渎槽耦合：亵渎槽空闲时分裂用垫词(1/3)并占用该槽；亵渎槽已被占用则分裂无垫词(1/4)，二者可共存。
 *  - 风险排序输出：分裂锚(弃材最重)→RNG(p_ex升序)→亵渎→精髓/镶嵌。
 *
 * 预兆方向：Sinistral=左手=前缀(prefix)，Dextral=右手=后缀(suffix)。
 * 神圣石(0.5)：在词缀数值范围内均匀重 roll，不动 tier/词缀种类。
 * author: wangjie（v2 by craft-sim algo pass）
 */
import type { CraftItemState, CraftRouteInput, TargetAffixSpec } from './types'
import type { SolEssence, SolSocket } from './index'
import { evaluatePoolHit } from './pool'

export const GUARANTEE_CURRENCY = {
  exalt: 'Exalted Orb',
  perfectExalt: 'Perfect Exalted Orb',
  chaos: 'Chaos Orb',
  annul: 'Orb of Annulment',
  bone: 'Abyssal Bone',
  divine: 'Divine Orb',
  perfectEssence: 'Perfect Essence',
  fracture: 'Fracturing Orb',
  fracturedBase: 'Fractured Base (with target mod)',
  omenLight: 'Omen of Light',
  // Sinistral=前缀(prefix)，Dextral=后缀(suffix)
  omenExalt: { prefix: 'Omen of Sinistral Exaltation', suffix: 'Omen of Dextral Exaltation' },
  omenCrystal: { prefix: 'Omen of Sinistral Crystallisation', suffix: 'Omen of Dextral Crystallisation' }
}

/** 分裂锚启用阈值：仅当崇高单次命中率低于此值（拼概率代价大）才考虑用分裂锁定 */
const FRACTURE_EX_THRESHOLD = 0.05
const LOW_HIT_TRIES = 1 / FRACTURE_EX_THRESHOLD // 命中率偏低提示阈值，与分裂触发线对齐

export type GuaranteeMethod = 'essence' | 'normal-essence' | 'desecrate' | 'fracture' | 'socket' | 'exalt'

export interface BuyAdvice {
  kind: 'product' | 'base'
  confidence: 'heuristic'
  reason: string
}

export interface GuaranteedStep {
  targetId: string
  targetLabel: string
  gen: 'prefix' | 'suffix'
  method: GuaranteeMethod
  currencies: string[]
  chancePerTry: number
  expectedTries: number
  formula: string
  /** 是否确定性必成（精髓 / 渎灵循环 / 镶嵌）；分裂/崇高为拼概率 */
  certain: boolean
  note?: string
}

export interface GuaranteedPlan {
  steps: GuaranteedStep[]
  guaranteed: boolean
  reachable: number
  total: number
  currency: Record<string, number>
  notes: string[]
  /** 启发式「该买别做」提示（不接物价，仅按词缀难度提示，绝不进 steps） */
  buyAdvice?: BuyAdvice
}

/** 构造一件"除 exceptId 外其余目标都已就位"的稀有物，用于估算该目标在真实竞争池下的单次命中率。
 *  注意：socket 来源目标不占前后缀位，跳过，避免污染竞争池。 */
function stateWithOthers(base: CraftItemState, targets: TargetAffixSpec[], exceptId: string): CraftItemState {
  const others = targets
    .filter((t) => t.targetId !== exceptId && t.source !== 'socket')
    .map((t) => ({
      instanceId: `g-${t.targetId}`, statId: t.statId, family: t.family, gen: t.gen,
      tier: t.tier.tier ?? 1, ilvl: base.itemLevel, weight: null, source: 'normal' as const,
      fractured: false, crafted: false, corrupted: false, label: t.label
    }))
  return {
    ...base, rarity: 'rare', corrupted: false,
    prefix: others.filter((o) => o.gen === 'prefix'),
    suffix: others.filter((o) => o.gen === 'suffix'),
    sockets: [], craftedUsed: false, desecratedUsed: false
  }
}

interface TInfo {
  t: TargetAffixSpec
  wantTop: boolean
  exCur: string
  p_ex: number; exW: number; exT: number
  p_des: number; desW: number; desT: number
  inNormalPool: boolean
  perfectEss: SolEssence | null
  normalEss: SolEssence | null
  socket: SolSocket | null
  /** 结构性 desecrated-only：normal 裸池里根本没有这条词、只在亵渎池 → 只能靠亵渎 */
  desecOnly: boolean
  /** 可作分裂锚：normal 池里有(能 roll 出)、无精髓/亵渎、且崇高命中率极低 */
  fractureViable: boolean
}

function structurallyInPool(mods: { statId: string | null; family: string; gen: 'prefix' | 'suffix'; ilvl: number }[], t: TargetAffixSpec, itemLevel: number): boolean {
  return mods.some((m) => (m.statId === t.statId || m.family === t.family) && m.gen === t.gen && m.ilvl <= itemLevel)
}

function buildInfo(input: CraftRouteInput): TInfo[] {
  const { state, targets, pools } = input
  const topPool = pools.normal.filter((m) => m.tier === 1)
  return targets.map((t) => {
    const ctx = stateWithOthers(state, targets, t.targetId)
    // 仅当目标"要求 T1"才缩到顶阶池；any 目标用全池，避免 p_ex 估计扭曲（评审 I1）
    const wantTop = t.tier.mode !== 'any' && (t.tier.tier ?? 0) === 1
    const exaltPool = wantTop ? topPool : pools.normal
    const ex = evaluatePoolHit(exaltPool, ctx, t)
    const des = evaluatePoolHit(pools.desecrated, ctx, t)
    // 结构性裸池判据（不带竞争状态），用于 desecOnly / fractureViable（评审 I2）
    const inNormalPool = structurallyInPool(pools.normal, t, state.itemLevel)
    const inDesecPool = structurallyInPool(pools.desecrated, t, state.itemLevel)
    const perfectEss = pools.essence.find(
      (e) => e.isPerfect && (e.statId === t.statId || (e.family != null && e.family === t.family)) && e.gen === t.gen
    ) ?? null
    const normalEss = t.tier.mode === 'any'
      ? (pools.essence.find((e) => !e.isPerfect && (e.statId === t.statId || (e.family != null && e.family === t.family)) && e.gen === t.gen) ?? null)
      : null
    const socket = pools.socket.find((s) => s.statId === t.statId) ?? null
    const desecOnly = !inNormalPool && inDesecPool
    const fractureViable = inNormalPool && !perfectEss && !normalEss && !inDesecPool && ex.chance > 0 && ex.chance < FRACTURE_EX_THRESHOLD
    return {
      t, wantTop, exCur: wantTop ? GUARANTEE_CURRENCY.perfectExalt : GUARANTEE_CURRENCY.exalt,
      p_ex: ex.chance, exW: ex.targetWeight, exT: ex.totalWeight,
      p_des: des.chance, desW: des.targetWeight, desT: des.totalWeight,
      inNormalPool, perfectEss, normalEss, socket, desecOnly, fractureViable
    }
  })
}

interface Allocation {
  assign: Map<string, GuaranteeMethod>
  reachable: number
  cost: number
  /** 分裂是否用了亵渎垫词（亵渎槽空闲时为 true=1/3，被占用时 false=1/4） */
  decoy: boolean
}

/** 单目标单方法的期望尝试次数（有限值；exalt 仅在 p_ex>0 时被分配）。 */
function methodTries(x: TInfo, m: GuaranteeMethod, decoy: boolean): number {
  switch (m) {
    case 'essence':
    case 'normal-essence':
    case 'socket':
      return 1
    case 'desecrate':
      return x.p_des > 0 ? 1 / x.p_des : 1
    case 'fracture':
      return decoy ? 3 : 4 // 带垫词 1/3，无垫词 1/4
    case 'exalt':
      return x.p_ex > 0 ? 1 / x.p_ex : Number.MAX_SAFE_INTEGER
  }
}

/** 评估一种「制造槽 craftX × 亵渎槽 desecX × 分裂 fracX」组合。返回 null 表示组合非法（同一目标抢两槽）。 */
function evaluateCombo(info: TInfo[], craftX: TInfo | null, desecX: TInfo | null, fracX: TInfo | null): Allocation | null {
  const chosen = [craftX, desecX, fracX].filter((x): x is TInfo => x != null).map((x) => x.t.targetId)
  if (new Set(chosen).size !== chosen.length) return null // 同一目标不能同时占两个槽
  const decoy = fracX != null && desecX == null // 亵渎槽空闲时分裂才能用垫词

  const assign = new Map<string, GuaranteeMethod>()
  if (craftX) assign.set(craftX.t.targetId, craftX.perfectEss ? 'essence' : 'normal-essence')
  if (desecX) assign.set(desecX.t.targetId, 'desecrate')
  if (fracX) assign.set(fracX.t.targetId, 'fracture')
  for (const x of info) if (!assign.has(x.t.targetId) && x.socket) assign.set(x.t.targetId, 'socket')

  let reachable = 0
  let cost = 0
  for (const x of info) {
    const m = assign.get(x.t.targetId)
    if (m) { reachable++; cost += methodTries(x, m, decoy); continue }
    if (x.desecOnly) continue // 结构 desecrated-only 没拿到亵渎槽 → 不可达
    if (x.p_ex > 0) { assign.set(x.t.targetId, 'exalt'); reachable++; cost += 1 / x.p_ex; continue }
    // 无任何途径 → 不可达
  }
  return { assign, reachable, cost, decoy }
}

function allocate(info: TInfo[]): Allocation {
  // 候选列表 null 排首位 → 平局时倾向"少用稀缺槽"（评审 N4 的隐式 tie-break，显式钉死）
  const craftedCands: (TInfo | null)[] = [null, ...info.filter((x) => x.perfectEss || x.normalEss)]
  const desecCands: (TInfo | null)[] = [null, ...info.filter((x) => x.p_des > 0)]
  const fracCands: (TInfo | null)[] = [null, ...info.filter((x) => x.fractureViable)]

  let best: Allocation | null = null
  for (const craftX of craftedCands) {
    for (const desecX of desecCands) {
      for (const fracX of fracCands) {
        const a = evaluateCombo(info, craftX, desecX, fracX)
        if (!a) continue
        if (!best || a.reachable > best.reachable || (a.reachable === best.reachable && a.cost < best.cost)) best = a
      }
    }
  }
  return best ?? { assign: new Map(), reachable: 0, cost: 0, decoy: false }
}

export function solveGuaranteedPlan(input: CraftRouteInput): GuaranteedPlan {
  const { state, targets } = input
  const C = GUARANTEE_CURRENCY
  const currency: Record<string, number> = {}
  const notes: string[] = []
  const bump = (k: string, n: number): void => { currency[k] = (currency[k] ?? 0) + n }

  if (!targets.length) {
    return { steps: [], guaranteed: false, reachable: 0, total: 0, currency, notes: ['未选择目标词缀'] }
  }
  if (state.corrupted) {
    return { steps: [], guaranteed: false, reachable: 0, total: targets.length, currency, notes: ['物品已腐化，无法继续做装'] }
  }

  const info = buildInfo(input)
  const { assign, reachable, decoy } = allocate(info)

  for (const x of info) {
    if (!assign.has(x.t.targetId)) {
      notes.push(`${x.t.label}：当前词缀池/物等下无法获得，需换基底、提升物等或调整目标`)
    }
  }

  const pick = (m: GuaranteeMethod): TInfo[] => info.filter((x) => assign.get(x.t.targetId) === m)
  const fractures = pick('fracture')
  const exalts = pick('exalt').sort((a, b) => a.p_ex - b.p_ex) // 风险前置：命中率最低的先做
  const desecs = pick('desecrate')
  const perfectEssences = pick('essence')
  const normalEssences = pick('normal-essence')
  const sockets = pick('socket')

  const steps: GuaranteedStep[] = []

  // —— 1) 分裂锚（锁错=弃整个底材，最重失败，排最前）——
  for (const x of fractures) {
    const tries = methodTries(x, 'fracture', decoy)
    const currencies = decoy ? [C.fracture, C.fracturedBase, C.bone] : [C.fracture, C.fracturedBase]
    steps.push({
      targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'fracture',
      currencies, chancePerTry: 1 / tries, expectedTries: tries,
      formula: decoy ? '1/3（亵渎垫词把可分裂候选保持在 3 条）' : '1/4（亵渎槽已占用，分裂无垫词）', certain: false,
      note: decoy
        ? '先 roll/买出带目标词的底材 → 亵渎补一条不可分裂垫词凑满4 → 分裂石锁定（约 1/3）。锁错需弃材重来，故排最前。'
        : '亵渎槽已被 desecrated-only 词占用，分裂无垫词、命中率约 1/4；锁错需弃材重来，故排最前。'
    })
    bump(C.fracture, tries); bump(C.fracturedBase, tries)
    if (decoy) bump(C.bone, tries) // 每次弃材重来都要重新亵渎补垫词（评审 I3）
  }

  // —— 2) 崇高 RNG（按命中率升序，最不确定先做）——
  for (const x of exalts) {
    const omen = C.omenExalt[x.t.gen]
    const tries = 1 / x.p_ex
    const note = tries > LOW_HIT_TRIES ? '命中率偏低；做不出来可改精髓/亵渎/分裂锚或直接购买（见买别做提示）' : undefined
    steps.push({
      targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'exalt',
      currencies: [x.exCur, omen], chancePerTry: x.p_ex, expectedTries: tries,
      formula: `${x.exW} / ${x.exT}`, certain: false, note
    })
    bump(x.exCur, tries); bump(omen, tries)
    if (tries > 1) bump(C.annul, tries - 1) // 加错词需剥离重试
  }

  // —— 3) 亵渎循环（缩池必成，靠后）——
  for (const x of desecs) {
    const tries = x.p_des > 0 ? 1 / x.p_des : 1
    steps.push({
      targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'desecrate',
      currencies: [C.bone, C.omenLight, C.annul], chancePerTry: x.p_des, expectedTries: tries,
      formula: `${x.desW} / ${x.desT}`, certain: true,
      note: x.desecOnly
        ? '该词只能通过亵渎产出，必须占用亵渎槽。亵渎+解密 与 光明预兆+剥离石 交替循环必成（光明预兆只移除渎灵词）。'
        : '亵渎+解密 与 光明预兆+剥离石 交替循环必出指定渎灵词（光明预兆只移除渎灵词，不伤其它词缀）。'
    })
    bump(C.bone, tries); bump(C.omenLight, Math.max(0, tries - 1)); bump(C.annul, Math.max(0, tries - 1))
  }

  // —— 4) 完美精髓（1 次必成顶阶，配结晶预兆定向保护）——
  for (const x of perfectEssences) {
    const omen = C.omenCrystal[x.t.gen]
    const essName = x.perfectEss?.essenceName ?? C.perfectEssence
    steps.push({
      targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'essence',
      currencies: [essName, omen], chancePerTry: 1, expectedTries: 1, formula: '必出顶阶', certain: true,
      note: `完美精髓保证顶阶词缀；配${x.t.gen === 'prefix' ? '左' : '右'}结晶预兆只删${x.t.gen === 'prefix' ? '前' : '后'}缀，保护已成型词缀。`
    })
    bump(essName, 1); bump(omen, 1)
  }

  // —— 5) 普通精髓（蓝→金，1 次必出现；仅不限 T 阶目标）——
  for (const x of normalEssences) {
    const essName = x.normalEss?.essenceName ?? '普通精髓'
    steps.push({
      targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'normal-essence',
      currencies: [essName], chancePerTry: 1, expectedTries: 1, formula: '必出（不保证 T 阶）', certain: true,
      note: '普通精髓在魔法装上必出该词缀并升为稀有（不保证 T 阶），比完美精髓便宜。'
    })
    bump(essName, 1)
  }

  // —— 6) 镶嵌（符文/魂核，确定性，不占前后缀位）——
  for (const x of sockets) {
    const name = x.socket?.name ?? '符文/魂核'
    steps.push({
      targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'socket',
      currencies: [name], chancePerTry: 1, expectedTries: 1, formula: '镶嵌必成', certain: true,
      note: '符文/魂核镶嵌确定性添加，不占前后缀位。'
    })
    bump(name, 1)
  }

  // —— 买别做（启发式提示，独立字段，绝不进 steps）——
  // 注：normal-essence 视为弱锚（只锚 1 条、不保 T），故"仅普通精髓+崇高"仍可触发买建议（设计 §6.3）。
  // baseCode 按展示名启发式匹配（'Ring'/'Belt'），接入结构化 itemClass 后可更稳。
  let buyAdvice: BuyAdvice | undefined
  const commodity = /ring|belt|戒指|腰带/i.test(state.baseCode)
  const strongAnchor = fractures.length + desecs.length + perfectEssences.length + sockets.length
  if (commodity && targets.length >= 2 && strongAnchor === 0 && exalts.length >= 2) {
    buyAdvice = {
      kind: 'product', confidence: 'heuristic',
      reason: '该基底（戒指/腰带）确定性锚少（仅 1 制造槽），其余只能崇高拼概率，而市场带齐这些词的成品供给大——通常直接买成品比自己做更划算。未接入物价，仅按词缀难度提示。'
    }
  }

  if (reachable > 0) {
    notes.unshift('卡住物品等级屏蔽低阶废词；风险排序：分裂锚→崇高RNG→亵渎→精髓（不确定的先做，早失败弃材代价小）。')
    notes.push('全部命中后用神圣石在数值范围内微调到理想值（0.5 神圣石仍为范围内均匀重 roll，不改 tier）。')
  }

  return {
    steps,
    guaranteed: reachable === targets.length && targets.length > 0,
    reachable,
    total: targets.length,
    currency,
    notes,
    buyAdvice
  }
}
