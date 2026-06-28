/**
 * 必成（确定性优先）做装方案：高价值底材应尽量 100% 做出毕业装，不盲目拼概率。
 * 给每个目标分配最优获取方式，并按"风险排序"组织成一条连贯流程：
 *  1) 卡住底材物品等级，屏蔽低阶/废词，缩小词缀池；
 *  2) 指定 T1 用【完美崇高石】只在顶阶池中新增（命中率远高于普通崇高石）+ 定向预兆只做指定侧；
 *  3) 渎灵循环（必成一条指定渎灵词缀）：亵渎+解密 与 光明预兆+剥离石 交替循环
 *     —— 光明预兆让剥离石只移除渎灵词缀，从而保护其它已成型词缀；一般作为最后一条同侧词缀；
 *  4) 完美精髓：删一条随机+必出一条指定顶阶词缀（配结晶预兆定向保护）；
 *  5) 风险排序：不确定的（崇高拼概率）先做，必成的（渎灵循环 / 精髓）最后做；
 *  6) "重复直到命中"模型 → 给足通货即必成，输出每条目标的期望次数与期望通货。
 *
 * 预兆方向：Sinistral=左手=前缀(prefix)，Dextral=右手=后缀(suffix)。
 * 版本兼容：通货/预兆名称集中在 GUARANTEE_CURRENCY；新增/改名只动这里。
 * author: wangjie
 */
import type { CraftItemState, CraftRouteInput, TargetAffixSpec } from './types'
import { evaluatePoolHit } from './pool'

export const GUARANTEE_CURRENCY = {
  exalt: 'Exalted Orb',
  perfectExalt: 'Perfect Exalted Orb',
  chaos: 'Chaos Orb',
  annul: 'Orb of Annulment',
  bone: 'Abyssal Bone',
  divine: 'Divine Orb',
  perfectEssence: 'Perfect Essence',
  omenLight: 'Omen of Light',
  // Sinistral=前缀(prefix)，Dextral=后缀(suffix)
  omenExalt: { prefix: 'Omen of Sinistral Exaltation', suffix: 'Omen of Dextral Exaltation' },
  omenCrystal: { prefix: 'Omen of Sinistral Crystallisation', suffix: 'Omen of Dextral Crystallisation' }
}

export type GuaranteeMethod = 'essence' | 'desecrate' | 'exalt'

export interface GuaranteedStep {
  targetId: string
  targetLabel: string
  gen: 'prefix' | 'suffix'
  method: GuaranteeMethod
  currencies: string[]
  chancePerTry: number
  expectedTries: number
  formula: string
  /** 是否确定性必成（精髓 / 渎灵循环）*/
  certain: boolean
  /** 给玩家的提示 */
  note?: string
}

export interface GuaranteedPlan {
  steps: GuaranteedStep[]
  guaranteed: boolean
  reachable: number
  total: number
  currency: Record<string, number>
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

  // 顶阶池（完美崇高石只在每个 family 的顶阶=T1 中新增）
  const topPool = pools.normal.filter((m) => m.tier === 1)

  // 1) 每个目标：完美崇高(顶阶)/普通崇高 命中率 + 渎灵命中率 + 可否完美精髓
  const info = targets.map((t) => {
    const ctx = stateWithOthers(state, targets, t.targetId)
    const wantTop = (t.tier.tier ?? 1) === 1
    const exaltPool = wantTop ? topPool : pools.normal
    const ex = evaluatePoolHit(exaltPool, ctx, t)
    const des = evaluatePoolHit(pools.desecrated, ctx, t)
    const essMatch = pools.essence.find((e) => e.isPerfect && e.statId === t.statId && e.gen === t.gen)
    return { t, wantTop, exCur: wantTop ? C.perfectExalt : C.exalt, ex: ex.chance, exW: ex.targetWeight, exT: ex.totalWeight, des: des.chance, desW: des.targetWeight, desT: des.totalWeight, essence: !!essMatch, essName: essMatch ? essMatch.essenceName : null }
  })

  // 2) 完美精髓制造槽只有 1 个 → 分给"可精髓且其它方式最难"的目标
  const essCand = info.filter((x) => x.essence)
    .map((x) => ({ x, alt: Math.max(x.ex, x.des) }))
    .sort((a, b) => a.alt - b.alt)
  const essenceFor = essCand.length ? essCand[0].x.t.targetId : null

  // 3) 渎灵循环槽：一条渎灵可得且其它方式最难的目标（作为最后一条同侧词缀，必成）
  const desCand = info.filter((x) => x.t.targetId !== essenceFor && x.des > 0)
    .sort((a, b) => a.ex - b.ex)
  const desecrateFor = desCand.length ? desCand[0].t.targetId : null

  // 4) 其余目标：完美/普通崇高 + 定向预兆（拼概率，风险排序先做）
  let reachable = 0
  const rng: typeof info = []
  for (const x of info) {
    if (x.t.targetId === essenceFor || x.t.targetId === desecrateFor) { reachable++; continue }
    if (x.ex <= 0) { notes.push(`${x.t.label}：当前词缀池/物等下无法获得，需换基底、提升物等或调整目标`); continue }
    reachable++
    rng.push(x)
  }
  rng.sort((a, b) => a.ex - b.ex) // 命中率最低的先做

  const steps: GuaranteedStep[] = []
  // —— 不确定的先做 ——
  for (const x of rng) {
    const omen = C.omenExalt[x.t.gen]
    const tries = 1 / x.ex
    const note = tries > 30 ? '命中率偏低；优先用此方案锁不住的话可改精髓/渎灵或直接购买' : undefined
    steps.push({ targetId: x.t.targetId, targetLabel: x.t.label, gen: x.t.gen, method: 'exalt', currencies: [x.exCur, omen], chancePerTry: x.ex, expectedTries: tries, formula: `${x.exW} / ${x.exT}`, certain: false, note })
    bump(x.exCur, tries); bump(omen, tries)
    if (tries > 1) bump(C.annul, tries - 1) // 加错词需先剥离再重试
  }
  // —— 渎灵循环（必成，作为最后一条同侧词缀）——
  if (desecrateFor) {
    const x = info.find((i) => i.t.targetId === desecrateFor)!
    const tries = x.des > 0 ? 1 / x.des : 1
    steps.push({ targetId: desecrateFor, targetLabel: x.t.label, gen: x.t.gen, method: 'desecrate', currencies: [C.bone, C.omenLight, C.annul], chancePerTry: x.des, expectedTries: tries, formula: `${x.desW} / ${x.desT}`, certain: true, note: '亵渎+解密 与 光明预兆+剥离石 交替循环，必出指定渎灵词缀（光明预兆只移除渎灵词，不伤其它词缀）' })
    bump(C.bone, tries); bump(C.omenLight, Math.max(0, tries - 1)); bump(C.annul, Math.max(0, tries - 1))
  }
  // —— 完美精髓（必成，最后做）——
  if (essenceFor) {
    const x = info.find((i) => i.t.targetId === essenceFor)!
    const omen = C.omenCrystal[x.t.gen]
    const essName = x.essName ?? C.perfectEssence
    steps.push({ targetId: essenceFor, targetLabel: x.t.label, gen: x.t.gen, method: 'essence', currencies: [essName, omen], chancePerTry: 1, expectedTries: 1, formula: '必出顶阶', certain: true })
    bump(essName, 1); bump(omen, 1)
  }

  if (reachable > 0) {
    notes.unshift(`卡住物品等级 ${state.itemLevel} 屏蔽低阶废词；不确定的先做，必成的（渎灵循环 / 精髓）最后做。`)
    notes.push('全部命中后用神圣石校准数值到顶端。')
  }

  return { steps, guaranteed: reachable === targets.length && targets.length > 0, reachable, total: targets.length, currency, notes }
}
