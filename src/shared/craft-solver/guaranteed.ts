/**
 * 保底（确定性优先）做装方案：思路来自"高价值底材应尽量 100% 做出毕业装"。
 * 不盲目拼概率，而是给每个目标分配最优获取方式，并按"风险排序"组织成一条连贯流程：
 *  1) 卡住底材物品等级，屏蔽低阶/废词，缩小词缀池；
 *  2) 完美精髓制造槽（仅 1 条）→ 分给"最难且可精髓"的目标，必出且顶阶；
 *  3) 渎灵（亡骨）→ 渎灵池较小，用于渎灵可得的目标，命中率高；
 *  4) 其余目标用"定向预兆 + 崇高/混沌"在目标侧、从更小池里 roll（替换循环）；
 *  5) 命中率最低的目标先做（失败就便宜放弃），命中后用破裂石锁定，避免后续误删；
 *  6) "重复直到命中"模型 → 给足通货即必成（保底），输出每条目标的期望次数与期望通货。
 *
 * 预兆方向（务必正确）：Sinistral=左手=前缀(prefix)，Dextral=右手=后缀(suffix)。
 * 版本兼容：通货/预兆名称集中在 GUARANTEE_CURRENCY；新增/改名只动这里。
 * author: wangjie
 */
import type { CraftItemState, CraftRouteInput, TargetAffixSpec } from './types'
import { evaluatePoolHit } from './pool'

export const GUARANTEE_CURRENCY = {
  exalt: 'Exalted Orb',
  chaos: 'Chaos Orb',
  annul: 'Orb of Annulment',
  bone: 'Abyssal Bone',
  fracture: 'Fracturing Orb',
  divine: 'Divine Orb',
  perfectEssence: 'Perfect Essence',
  // Sinistral=前缀(prefix)，Dextral=后缀(suffix)
  omenExalt: { prefix: 'Omen of Sinistral Exaltation', suffix: 'Omen of Dextral Exaltation' },
  omenChaos: { prefix: 'Omen of Sinistral Erasure', suffix: 'Omen of Dextral Erasure' },
  omenCrystal: { prefix: 'Omen of Sinistral Crystallisation', suffix: 'Omen of Dextral Crystallisation' }
}

export type GuaranteeMethod = 'essence' | 'desecrate' | 'omen-exalt' | 'omen-chaos' | 'fracture'

export interface GuaranteedStep {
  targetId: string
  targetLabel: string
  gen: 'prefix' | 'suffix'
  method: GuaranteeMethod
  currencies: string[]
  chancePerTry: number
  expectedTries: number
  formula: string
  /** 给玩家的提示（如"命中率极低，建议命中后破裂锁定"）*/
  note?: string
}

export interface GuaranteedPlan {
  steps: GuaranteedStep[]
  /** 给足通货是否必成（所有目标都有可行获取方式）*/
  guaranteed: boolean
  reachable: number
  total: number
  /** 期望通货消耗（含重试）*/
  currency: Record<string, number>
  /** 整体策略 / 无法获取的目标说明 */
  notes: string[]
}

/** 构造一件"除 exceptId 外其余目标都已就位"的稀有物，用于估算该目标在真实竞争池下的单次命中率 */
function stateWithOthers(base: CraftItemState, targets: TargetAffixSpec[], exceptId: string): CraftItemState {
  const others = targets.filter((t) => t.targetId !== exceptId).map((t) => ({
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

export function solveGuaranteedPlan(input: CraftRouteInput): GuaranteedPlan {
  const { state, targets, pools } = input
  const C = GUARANTEE_CURRENCY
  const currency: Record<string, number> = {}
  const notes: string[] = []
  const bump = (k: string, n: number): void => { currency[k] = (currency[k] ?? 0) + n }

  // 1) 每个目标：在"其余目标已就位"的竞争池下，算普通定向命中率 + 渎灵命中率 + 是否可完美精髓保证
  const info = targets.map((t) => {
    const ctx = stateWithOthers(state, targets, t.targetId)
    const norm = evaluatePoolHit(pools.normal, ctx, t)
    const des = evaluatePoolHit(pools.desecrated, ctx, t)
    const essence = pools.essence.some((e) => e.isPerfect && (e.statId === t.statId || (e.family != null && e.family === t.family)) && e.gen === t.gen)
    return { t, norm: norm.chance, normW: norm.targetWeight, normT: norm.totalWeight, des: des.chance, desW: des.targetWeight, desT: des.totalWeight, essence }
  })

  // 2) 完美精髓制造槽只有 1 个 → 分给"用它收益最大"的目标：可精髓且其它方式最难者
  const essCand = info.filter((x) => x.essence)
    .map((x) => ({ x, alt: Math.max(x.norm, x.des) }))
    .sort((a, b) => a.alt - b.alt)
  const essenceFor = essCand.length ? essCand[0].x.t.targetId : null

  // 3) 其余目标：在 渎灵 / 普通定向 中取期望次数更少者
  type Acq = { x: typeof info[number]; method: GuaranteeMethod; chance: number; w: number; tot: number }
  const acq: Acq[] = []
  let reachable = 0
  for (const x of info) {
    if (x.t.targetId === essenceFor) { reachable++; continue }
    const useDesec = x.des > x.norm && x.des > 0
    const chance = useDesec ? x.des : x.norm
    if (chance <= 0) { notes.push(`${x.t.label}：当前词缀池/物等下无法获得，需换基底、提升物等或调整目标`); continue }
    reachable++
    acq.push({ x, method: useDesec ? 'desecrate' : 'omen-exalt', chance, w: useDesec ? x.desW : x.normW, tot: useDesec ? x.desT : x.normT })
  }

  // 风险排序：命中率最低（期望次数最多）的先做，失败就便宜放弃
  acq.sort((a, b) => a.chance - b.chance)

  const steps: GuaranteedStep[] = []
  // 找到"靠 RNG 反复 roll"的最难目标 → 命中后用破裂石锁定，保护它不被后续替换循环误删
  const hardestRng = acq.find((a) => a.method === 'omen-exalt')

  for (const a of acq) {
    const { x } = a
    const tries = 1 / a.chance
    if (a.method === 'desecrate') {
      steps.push({ targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'desecrate', currencies: [C.bone], chancePerTry: a.chance, expectedTries: tries, formula: `${a.w} / ${a.tot}` })
      bump(C.bone, tries)
    } else {
      const omen = C.omenExalt[x.t.gen]
      const note = tries > 40 ? '命中率极低，命中后建议破裂锁定或直接购买成品' : undefined
      steps.push({ targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'omen-exalt', currencies: [C.exalt, omen], chancePerTry: a.chance, expectedTries: tries, formula: `${a.w} / ${a.tot}`, note })
      bump(C.exalt, tries); bump(omen, tries)
      // 失败需先剥离误加的词再重试（替换循环）
      if (tries > 1) bump(C.annul, tries - 1)
    }
    // 在最难的 RNG 目标命中后插入破裂锁定（需 ≥4 词缀，分裂随机词缀以保护已成型词）
    if (hardestRng && a === hardestRng && targets.length >= 3) {
      steps.push({ targetId: `${x.t.targetId}-lock`, targetLabel: x.t.label, gen: x.t.gen, method: 'fracture', currencies: [C.fracture], chancePerTry: 1, expectedTries: 1, formula: '锁定', note: '凑齐 ≥4 条目标词后用破裂石锁定此条，后续替换循环不会误删' })
      bump(C.fracture, 1)
    }
  }

  // 4) 完美精髓保证（确定性，排最后做；用结晶预兆把删除限制在指定侧，保护已成型词缀）
  if (essenceFor) {
    const x = info.find((i) => i.t.targetId === essenceFor)!
    const omen = C.omenCrystal[x.t.gen]
    steps.push({ targetId: essenceFor, targetLabel: x.t.label, gen: x.t.gen, method: 'essence', currencies: [C.perfectEssence, omen], chancePerTry: 1, expectedTries: 1, formula: '必出顶阶' })
    bump(C.perfectEssence, 1); bump(omen, 1)
  }

  // 5) 策略性说明
  if (reachable > 0) {
    notes.unshift(`先卡住物品等级 ${state.itemLevel} 屏蔽低阶废词；命中率低的先做，必出的（精髓）最后做。`)
    notes.push('全部命中后用神圣石校准数值到顶端。')
  }

  return { steps, guaranteed: reachable === targets.length && targets.length > 0, reachable, total: targets.length, currency, notes }
}
