/**
 * 保底（确定性优先）做装方案：思路来自"高价值底材应尽量 100% 做出毕业装"。
 * 不再盲目拼概率，而是给每个目标分配最优获取方式：
 *  - 完美精髓保证（制造槽，仅 1 条，分给最难的可精髓目标，配结晶预兆保护）；
 *  - 其余目标在"普通定向预兆崇高/混沌循环"与"亵渎循环"中取期望次数更少者；
 *  - 用定向预兆只在目标侧、从更小的词缀池里 roll，最大化单次命中率；
 *  - 用"重复直到命中"模型 → 给足通货即必成（保底），输出每条目标的期望次数与期望通货。
 * 风险排序：把命中率低（期望次数多）的目标排在前面先做，确定性保证排最后。
 *
 * 版本兼容：通货/预兆名称集中在 CURRENCY 常量；新增/改名只动这里。后续可迁到数据目录。
 * author: wangjie
 */
import type { CraftItemState, CraftRouteInput, TargetAffixSpec } from './types'
import { evaluatePoolHit } from './pool'

export const GUARANTEE_CURRENCY = {
  exalt: 'Exalted Orb',
  chaos: 'Chaos Orb',
  bone: 'Abyssal Bone',
  perfectEssence: 'Perfect Essence',
  omenExalt: { prefix: 'Omen of Dextral Exaltation', suffix: 'Omen of Sinistral Exaltation' },
  omenChaos: { prefix: 'Omen of Dextral Erasure', suffix: 'Omen of Sinistral Erasure' },
  omenCrystal: { prefix: 'Omen of Sinistral Crystallisation', suffix: 'Omen of Dextral Crystallisation' }
}

export type GuaranteeMethod = 'essence' | 'desecrate' | 'omen-exalt' | 'omen-chaos'

export interface GuaranteedStep {
  targetId: string
  targetLabel: string
  gen: 'prefix' | 'suffix'
  method: GuaranteeMethod
  currencies: string[]
  chancePerTry: number
  expectedTries: number
  formula: string
}

export interface GuaranteedPlan {
  steps: GuaranteedStep[]
  /** 给足通货是否必成（所有目标都有可行获取方式）*/
  guaranteed: boolean
  reachable: number
  total: number
  /** 期望通货消耗（含重试）*/
  currency: Record<string, number>
  /** 无法获取的目标原因 */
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

  // 1) 每个目标：在"其余目标已就位"的竞争池下，算普通定向命中率 + 亵渎命中率 + 是否有完美精髓
  const info = targets.map((t) => {
    const ctx = stateWithOthers(state, targets, t.targetId)
    const norm = evaluatePoolHit(pools.normal, ctx, t)
    const des = evaluatePoolHit(pools.desecrated, ctx, t)
    const essence = pools.essence.some((e) => e.isPerfect && (e.statId === t.statId || (e.family != null && e.family === t.family)) && e.gen === t.gen)
    return { t, norm: norm.chance, normW: norm.targetWeight, normT: norm.totalWeight, des: des.chance, desW: des.targetWeight, desT: des.totalWeight, essence }
  })

  // 2) 完美精髓制造槽只有 1 个 → 分给"最难且可精髓"的目标（普通命中率最低者）
  const essCand = info.filter((x) => x.essence).sort((a, b) => a.norm - b.norm)
  const essenceFor = essCand.length ? essCand[0].t.targetId : null

  const steps: GuaranteedStep[] = []
  let reachable = 0

  // 3) 其余目标：在 普通定向 / 亵渎 中取期望次数更少者；命中率低的排前面（风险排序）
  const rest = info.filter((x) => x.t.targetId !== essenceFor)
  rest.sort((a, b) => Math.max(a.norm, a.des) - Math.max(b.norm, b.des)) // 最难的先做
  for (const x of rest) {
    const useDesec = x.des > x.norm && x.des > 0
    const chance = useDesec ? x.des : x.norm
    if (chance <= 0) { notes.push(`${x.t.label}：当前词缀池/物等下无法获得，需换来源或调整目标`); continue }
    reachable++
    const tries = 1 / chance
    if (useDesec) {
      steps.push({ targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'desecrate', currencies: [C.bone], chancePerTry: chance, expectedTries: tries, formula: `${x.desW} / ${x.desT}` })
      bump(C.bone, tries)
    } else {
      // 有空位优先崇高定向；满位则混沌定向抹除重洗（替换循环）
      const omen = C.omenExalt[x.t.gen]
      steps.push({ targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'omen-exalt', currencies: [C.exalt, omen], chancePerTry: chance, expectedTries: tries, formula: `${x.normW} / ${x.normT}` })
      bump(C.exalt, tries); bump(omen, tries)
    }
  }

  // 4) 完美精髓保证（确定性，排最后做，先用对侧填充 + 结晶预兆保护已成型词缀）
  if (essenceFor) {
    const x = info.find((i) => i.t.targetId === essenceFor)!
    reachable++
    const omen = C.omenCrystal[x.t.gen]
    steps.push({ targetId: essenceFor, targetLabel: x.t.label, gen: x.t.gen, method: 'essence', currencies: [C.perfectEssence, omen], chancePerTry: 1, expectedTries: 1, formula: '1' })
    bump(C.perfectEssence, 1); bump(omen, 1)
  }

  return { steps, guaranteed: reachable === targets.length && targets.length > 0, reachable, total: targets.length, currency, notes }
}
