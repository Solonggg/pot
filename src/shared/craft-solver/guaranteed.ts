/**
 * 必成（确定性优先）做装方案 v2：高价值底材应尽量 100% 做出毕业装，不盲目拼概率。
 * 决策模型（当前契约由 test/shared/craft-solver/craft-guaranteed-v2.test.ts 固化）：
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
 * author: wangjie（v2 算法评审自早期蒙特卡洛引擎 craft-sim，该引擎已移除）
 */
import type { CraftItemState, CraftRouteInput, TargetAffixSpec } from './types'
import type { SolEssence, SolSocket } from './index'
import { evaluatePoolHit, revealHitChance } from './pool'
import { expectedVisits, type MarkovStep } from './markov'
import { OMEN_CRYSTAL, OMEN_EXALT, OMEN_HAND } from './omens'
import { PERFECT_EXALT_MIN_LEVEL, bonesForBase } from './catalog'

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
  // 方向映射统一来自 ./omens（Sinistral=前缀, Dextral=后缀），避免与 propagators 漂移。
  // getter 惰性读 live-binding：OMEN_* 由 initCraftCurrencies 注入后才有值，不能在此求值期快照。
  get omenExalt(): Record<'prefix' | 'suffix', string> { return OMEN_EXALT },
  get omenCrystal(): Record<'prefix' | 'suffix', string> { return OMEN_CRYSTAL }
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
  /** 数据/机制可信度：real=机制被测试钉死且用真实权重；community=社区逆向估算(如亵渎揭示)；heuristic=启发式 */
  confidence: 'real' | 'community' | 'heuristic'
  /** 概率数值存疑（如完美崇高 min_mod_level 50/75 未定，§5/§6.7）→ UI 不展示绝对期望，只给相对难度+估算标签 */
  estimatedOdds?: boolean
  note?: string
}

export interface GuaranteedPlan {
  steps: GuaranteedStep[]
  guaranteed: boolean
  reachable: number
  total: number
  currency: Record<string, number>
  /** 估算步（estimatedOdds，基于存疑 min_mod_level 的天文期望）的通货 → 成本不可信，UI 不计入精确总价、只标"含估算"（§6.7） */
  estimatedCurrency: Record<string, number>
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
  /** 可作亵渎锚：结构专属词，或「无精髓 + 崇高命中率极低」的难词(亵渎揭示3选1+剥离循环必出，确定性优于分裂弃材)。
   *  易词(崇高几次就出)不动用稀缺亵渎槽——遗骨稀有+灵魂之井跑图，只锚真难关键词(毕业装思路) */
  desecViable: boolean
  /** 该目标选用的具体遗骨名(Preserved/Ancient × 部位)：Ancient 档缩池更优时取 Ancient，供步骤/计价显示 */
  boneName: string
}

function structurallyInPool(mods: { statId: string | null; family: string; gen: 'prefix' | 'suffix'; ilvl: number }[], t: TargetAffixSpec, itemLevel: number): boolean {
  return mods.some((m) => (m.statId === t.statId || m.family === t.family) && m.gen === t.gen && m.ilvl <= itemLevel)
}

// 完美崇高石 min_mod_level（PERFECT_EXALT_MIN_LEVEL 来自 catalog）：进池的是 required_ilvl≥阈值的
// 「所有 tier」(目标权重仍只算目标 tier)，分母含 ilvl≥阈值的所有高阶 tier，命中率接近真实完美崇高。
function buildInfo(input: CraftRouteInput): TInfo[] {
  const { state, targets, pools } = input
  const flooredPool = pools.normal.filter((m) => m.ilvl >= PERFECT_EXALT_MIN_LEVEL)
  // 该物品类目可用遗骨档（Preserved floor=0 / Ancient floor=40，珠宝/地图石仅 Preserved）
  const bones = bonesForBase(state.baseCode)
  return targets.map((t) => {
    const ctx = stateWithOthers(state, targets, t.targetId)
    // 目标要求 T1 → 用完美崇高 min_mod_level 缩池(分母含 ilvl≥50 的所有 tier)；any 目标用全池避免扭曲
    const wantTop = t.tier.mode !== 'any' && (t.tier.tier ?? 0) === 1
    const exaltPool = wantTop ? flooredPool : pools.normal
    const ex = evaluatePoolHit(exaltPool, ctx, t)
    // 亵渎揭示池 = 该侧 normal 池 + 专属池：Well of Souls 揭示候选含 normal 词(权威机制 + 参考实现 desecration.py
    // _get_targeted_modifier 从全 normal 池抽，均证实)。这让亵渎成为任何 normal 难词的确定性锚(揭示3选1+剥离循环必出)。
    // 逐档取命中最优者：Ancient 保底 mod level≥40 缩掉低阶普通词，对高阶目标命中更高。
    let des = evaluatePoolHit([...pools.normal, ...pools.desecrated].filter((m) => m.ilvl >= (bones[0]?.floor ?? 0)), ctx, t)
    let boneName = bones[0]?.name ?? 'Preserved Jawbone'
    for (const bone of bones.slice(1)) {
      const h = evaluatePoolHit([...pools.normal, ...pools.desecrated].filter((m) => m.ilvl >= bone.floor), ctx, t)
      if (h.chance > des.chance) { des = h; boneName = bone.name }
    }
    // 结构性裸池判据（不带竞争状态），用于 desecOnly / fractureViable（评审 I2）
    const inNormalPool = structurallyInPool(pools.normal, t, state.itemLevel)
    const inDesecPool = structurallyInPool(pools.desecrated, t, state.itemLevel)
    const perfectEss = pools.essence.find(
      (e) => e.isPerfect && (e.statId === t.statId || (e.family != null && e.family === t.family)) && e.gen === t.gen
    ) ?? null
    const normalEss = t.tier.mode === 'any'
      ? (pools.essence.find((e) => !e.isPerfect && (e.statId === t.statId || (e.family != null && e.family === t.family)) && e.gen === t.gen) ?? null)
      : null
    // 镶嵌严格隔离：符文/魂核是独立符文孔的固定词条(数值远低于 explicit T1，仅共享 statId)，
    // 只能满足「明确要求镶嵌(source==='socket')」的目标，不能冒充 explicit 前后缀 T1 的必成(评审-机制 §1)。
    const socket = t.source === 'socket' ? (pools.socket.find((s) => s.statId === t.statId) ?? null) : null
    const desecOnly = !inNormalPool && inDesecPool
    const fractureViable = inNormalPool && !perfectEss && !normalEss && !inDesecPool && ex.chance > 0 && ex.chance < FRACTURE_EX_THRESHOLD
    // 亵渎锚：专属词(必须)，或无精髓的崇高难词(亵渎确定性必出，值得稀缺亵渎槽)。易词(崇高命中≥阈值)不亵渎。
    const desecViable = desecOnly || (inNormalPool && !perfectEss && !normalEss && ex.chance > 0 && ex.chance < FRACTURE_EX_THRESHOLD)
    return {
      t, wantTop, exCur: wantTop ? GUARANTEE_CURRENCY.perfectExalt : GUARANTEE_CURRENCY.exalt,
      p_ex: ex.chance, exW: ex.targetWeight, exT: ex.totalWeight,
      p_des: des.chance, desW: des.targetWeight, desT: des.totalWeight,
      inNormalPool, perfectEss, normalEss, socket, desecOnly, fractureViable, desecViable, boneName
    }
  })
}

interface Allocation {
  assign: Map<string, GuaranteeMethod>
  reachable: number
  cost: number
  /** 走高次崇高 RNG(>LOW_HIT_TRIES 次，实战不可接受、非必成)的目标数；allocate 优先最小化它(让确定槽锚难词) */
  hardRng: number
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
      // 灵魂之井每次揭示 3 条候选玩家选 1，命中率用 revealHitChance(单抽,3) 而非单抽
      return x.p_des > 0 ? 1 / revealHitChance(x.p_des) : 1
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
  let hardRng = 0
  for (const x of info) {
    const m = assign.get(x.t.targetId)
    if (m) { reachable++; cost += methodTries(x, m, decoy); continue }
    if (x.desecOnly) continue // 结构 desecrated-only 没拿到亵渎槽 → 不可达
    if (x.p_ex > 0) {
      assign.set(x.t.targetId, 'exalt'); reachable++
      const tries = 1 / x.p_ex
      cost += tries
      if (tries > LOW_HIT_TRIES) hardRng++ // 高次崇高=非必成，记数供 allocate 优先规避
      continue
    }
    // 无任何途径 → 不可达
  }
  return { assign, reachable, cost, hardRng, decoy }
}

function allocate(info: TInfo[]): Allocation {
  // 候选列表 null 排首位 → 平局时倾向"少用稀缺槽"（评审 N4 的隐式 tie-break，显式钉死）
  const craftedCands: (TInfo | null)[] = [null, ...info.filter((x) => x.perfectEss || x.normalEss)]
  const desecCands: (TInfo | null)[] = [null, ...info.filter((x) => x.desecViable)]
  const fracCands: (TInfo | null)[] = [null, ...info.filter((x) => x.fractureViable)]

  let best: Allocation | null = null
  for (const craftX of craftedCands) {
    for (const desecX of desecCands) {
      for (const fracX of fracCands) {
        const a = evaluateCombo(info, craftX, desecX, fracX)
        if (!a) continue
        // 优先级：可达数最大 → 高次崇高(非必成)数最小(让确定槽锚难词，亵渎确定性优于崇高 RNG) → 期望次数最小
        if (!best || a.reachable > best.reachable
          || (a.reachable === best.reachable && a.hardRng < best.hardRng)
          || (a.reachable === best.reachable && a.hardRng === best.hardRng && a.cost < best.cost)) best = a
      }
    }
  }
  return best ?? { assign: new Map(), reachable: 0, cost: 0, hardRng: 0, decoy: false }
}

export function solveGuaranteedPlan(input: CraftRouteInput): GuaranteedPlan {
  const { state, targets } = input
  const C = GUARANTEE_CURRENCY
  const currency: Record<string, number> = {}
  const estimatedCurrency: Record<string, number> = {}
  const notes: string[] = []
  const bump = (k: string, n: number): void => { currency[k] = (currency[k] ?? 0) + n }
  const bumpEst = (k: string, n: number): void => { estimatedCurrency[k] = (estimatedCurrency[k] ?? 0) + n }

  if (!targets.length) {
    return { steps: [], guaranteed: false, reachable: 0, total: 0, currency, estimatedCurrency, notes: ['未选择目标词缀'] }
  }
  if (state.corrupted) {
    return { steps: [], guaranteed: false, reachable: 0, total: targets.length, currency, estimatedCurrency, notes: ['物品已腐化，无法继续做装'] }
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
    // 底材打头：这一步是「以已带该词的分裂底材为起点」，不是对当前物品直接砸破裂石(避免误读)
    const currencies = decoy ? [C.fracturedBase, C.bone, C.fracture] : [C.fracturedBase, C.fracture]
    steps.push({
      targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'fracture',
      currencies, chancePerTry: 1 / tries, expectedTries: tries,
      formula: decoy ? '1/3（亵渎垫词把可分裂候选保持在 3 条）' : '1/4（亵渎槽已占用，分裂无垫词）', certain: false, confidence: 'real',
      note: decoy
        ? '先 roll/买出带目标词的底材 → 亵渎补一条不可分裂垫词凑满4 → 分裂石锁定（约 1/3）。锁错需弃材重来，故排最前。'
        : '亵渎槽已被 desecrated-only 词占用，分裂无垫词、命中率约 1/4；锁错需弃材重来，故排最前。'
    })
  }

  // —— 2) 崇高 RNG（按命中率升序，最不确定先做）——
  for (const x of exalts) {
    const omen = C.omenExalt[x.t.gen]
    const tries = 1 / x.p_ex
    const note = tries > LOW_HIT_TRIES ? '命中率偏低；做不出来可改精髓/亵渎/分裂锚或直接购买（见买别做提示）' : undefined
    steps.push({
      targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'exalt',
      currencies: [x.exCur, omen], chancePerTry: x.p_ex, expectedTries: tries,
      formula: `${x.exW} / ${x.exT}`, certain: false, confidence: 'real',
      // 完美崇高(wantTop)用存疑 min_mod_level 缩池 → 绝对概率不可信，标记为估算
      estimatedOdds: x.wantTop, note
    })
  }

  // —— 3) 亵渎循环（灵魂之井揭示3选1缩池必成，靠后）——
  for (const x of desecs) {
    // 灵魂之井每次揭示 3 条候选玩家选 1 → 命中率 ≈ 1-(1-单抽)³，远高于单抽（design §2.6）
    const pReveal = revealHitChance(x.p_des)
    const tries = pReveal > 0 ? 1 / pReveal : 1
    steps.push({
      targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'desecrate',
      currencies: [x.boneName, C.omenLight, C.annul], chancePerTry: pReveal, expectedTries: tries,
      formula: `揭示3选1 ≈ 1-(1-${x.desW}/${x.desT})³`, certain: true, confidence: 'community',
      note: x.desecOnly
        ? '该词只能通过亵渎产出，必须占用亵渎槽。灵魂之井每次揭示3条候选玩家选1（命中率为社区逆向估算），配光明预兆+剥离石交替循环必成。'
        : '灵魂之井每次揭示3条候选玩家选1（命中率为社区逆向估算，官方未公开揭示算法），配光明预兆+剥离石只移除渎灵词，循环必出指定渎灵词。'
    })
  }

  // —— 4) 完美精髓（1 次必成顶阶，配结晶预兆定向保护）——
  for (const x of perfectEssences) {
    const omen = C.omenCrystal[x.t.gen]
    const essName = x.perfectEss?.essenceName ?? C.perfectEssence
    steps.push({
      targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'essence',
      currencies: [essName, omen], chancePerTry: 1, expectedTries: 1, formula: '必出顶阶', certain: true, confidence: 'real',
      note: `完美精髓在稀有装上删1条随机词缀+保证该顶阶词条（数值仍在范围内随机，可后续神圣石微调）；配${OMEN_HAND[x.t.gen]}结晶预兆把删除定向到${x.t.gen === 'prefix' ? '前' : '后'}缀，保护已成型词缀。`
    })
  }

  // —— 5) 普通精髓（蓝→金，1 次必出现；仅不限 T 阶目标）——
  for (const x of normalEssences) {
    const essName = x.normalEss?.essenceName ?? '普通精髓'
    steps.push({
      targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'normal-essence',
      currencies: [essName], chancePerTry: 1, expectedTries: 1, formula: '必出（不保证 T 阶）', certain: true, confidence: 'real',
      note: '普通精髓只能用于魔法装：升为稀有并保证该词缀出现（不保证 T 阶），比完美精髓便宜。'
    })
  }

  // —— 6) 镶嵌（符文/魂核，确定性，不占前后缀位）——
  for (const x of sockets) {
    const name = x.socket?.name ?? '符文/魂核'
    steps.push({
      targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'socket',
      currencies: [name], chancePerTry: 1, expectedTries: 1, formula: '镶嵌必成', certain: true, confidence: 'real',
      note: '符文/魂核镶嵌确定性添加，不占前后缀位。'
    })
  }

  // —— markov 误删惩罚：把风险序步骤链解成每步期望执行次数，再据此累加通货（design §6.4 / §11.4 #1）——
  // 退化边仅给崇高 RNG：加错词后湮灭剥离会随机删同侧词，可能误删已成型的更早崇高目标 → 退回重做，期望随之升高。
  // 分裂锚为 fractured、免疫剥离 → 不被误删；精髓/亵渎为确定性且排在崇高之后 → 不受退化影响。
  const chain: MarkovStep[] = steps.map((s, i) => {
    if (s.method !== 'exalt') return { successProb: s.chancePerTry }
    let prior = 0
    let last = -1
    for (let j = 0; j < i; j++) if (steps[j].method === 'exalt' && steps[j].gen === s.gen) { prior++; last = j }
    return prior > 0 ? { successProb: s.chancePerTry, degradeTo: last, degradeProb: prior / (prior + 1) } : { successProb: s.chancePerTry }
  })
  const visits = expectedVisits(chain)
  steps.forEach((s, i) => { s.expectedTries = visits[i] })
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]
    const t = visits[i]
    // 估算步(完美崇高,存疑 min_level→天文期望)的通货进 estimatedCurrency，不污染精确总价
    const put = s.estimatedOdds ? bumpEst : bump
    switch (s.method) {
      case 'fracture': s.currencies.forEach((c) => bump(c, t)); break
      case 'exalt': put(s.currencies[0], t); put(s.currencies[1], t); if (t > 1) put(C.annul, t - 1); break
      case 'desecrate': bump(s.currencies[0], t); bump(C.omenLight, Math.max(0, t - 1)); bump(C.annul, Math.max(0, t - 1)); break
      case 'essence': bump(s.currencies[0], 1); bump(s.currencies[1], 1); break
      case 'normal-essence': case 'socket': bump(s.currencies[0], 1); break
    }
  }

  // —— 买别做（启发式提示，独立字段，绝不进 steps）——
  let buyAdvice: BuyAdvice | undefined
  const highRngTargets = exalts.filter((x) => 1 / x.p_ex > LOW_HIT_TRIES).length // 期望次数超阈值的崇高 RNG 目标
  const unreachable = targets.length - reachable // 无任何途径的目标
  const strongAnchor = fractures.length + desecs.length + perfectEssences.length + sockets.length + normalEssences.length
  const commodity = /ring|belt|戒指|腰带/i.test(state.baseCode)
  // 难度判据(任何基底)：高风险锚 = 高次崇高 RNG + 分裂(锁错弃整材) + 不可达；累计 ≥2 或有不可达 → 该买
  // (长杖 6T1 这类「分裂锚最难词 + 多条高次崇高」最该提示，评审三方一致)
  const riskyCount = highRngTargets + fractures.length + unreachable
  const tooHard = riskyCount >= 2 || unreachable > 0
  // 商品供给判据：戒指/腰带这类高供给基底 + 无强确定锚 + 多个崇高目标 → 市场成品多，买更划算(保留 §6.3 原意)
  const commoditySupply = commodity && strongAnchor === 0 && exalts.length >= 2
  if (targets.length >= 2 && (tooHard || commoditySupply)) {
    buyAdvice = {
      kind: commodity ? 'product' : 'base', confidence: 'heuristic',
      reason: tooHard
        ? `有 ${riskyCount} 条目标只能靠高次崇高 RNG / 分裂锚(锁错弃材) / 无确定途径（确定性锚位有限：制造槽×1、亵渎槽×1，精髓还受同组+稀有度门槛约束），期望成本高、尾部风险大——直接买成品 / 买已带难词(分裂锁定)的底材更划算。未接入物价，仅按词缀难度提示。`
        : `该基底（戒指/腰带）确定性锚少（仅 1 制造槽），其余只能崇高拼概率，而市场带齐这些词的成品供给大——通常直接买成品比自己做更划算。未接入物价，仅按词缀难度提示。`
    }
  }

  // 高次崇高 RNG 步骤(期望超阈值)：实战不可接受、几何分布尾部风险大，不算"必成"；低次拼概率仍算"给足通货可成"
  const hardRng = steps.filter((s) => !s.certain && s.expectedTries > LOW_HIT_TRIES)
  const isGuaranteed = reachable === targets.length && targets.length > 0 && hardRng.length === 0
  if (reachable > 0) {
    notes.unshift(isGuaranteed
      ? '给足通货可成：每个目标都有确定性或低次拼概率途径。风险排序：分裂锚→崇高RNG→亵渎→精髓（不确定的先做，早失败弃材代价小）。'
      : `⚠ 非确定性必成：有 ${hardRng.length} 条目标只能靠高次崇高 RNG(期望>${LOW_HIT_TRIES}次)，「期望次数」只是平均值、运气差会显著超出，且崇高填槽需配湮灭剥离（可能误删已成型词）。高难目标请优先参考「该买别做」。`)
    notes.push('全部命中后用神圣石在数值范围内微调到理想值（0.5 神圣石仍为范围内均匀重 roll，不改 tier）。')
  }

  return {
    steps,
    // 真·必成 = 每个目标达成 且 无高次崇高 RNG 步骤(低次拼概率仍算"给足通货可成")
    guaranteed: isGuaranteed,
    reachable,
    total: targets.length,
    currency,
    estimatedCurrency,
    notes,
    buyAdvice
  }
}
