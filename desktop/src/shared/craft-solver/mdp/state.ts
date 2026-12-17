/**
 * 通货单步规则 —— 目标抽象状态（见 doc/architecture/crafting-solver.md）。
 *
 * 把具体 CraftItemState 投影成「目标向量 + 填充计数」抽象签名:
 * 现有 stateSignature 区分每条具体词(statId/tier/source…)→ 状态爆炸,不能跑 MDP;
 * 抽象状态只保留「每个目标是否命中 + 各侧填充数 + 槽/稀有度」→ 状态压到目标命中组合级(§4.4)。
 *
 * 填充按 ilvl 分层(§7A 削切手筋):低档 = ilvl < 全部目标的最低需求 ilvl(削切的安全牺牲位),
 * 高档 = 可能与目标并列的卡位词。近似 A(§4.3):tier 不达标的同 family 词计为普通填充。
 *
 * 工艺词缀(0.5 补丁:"items can only have 1 crafted modifier at a time"):精髓保证词计入
 * craftedCount,默认上限 1,镶嵌 Astrid's Creativity(阿斯垂德的创造)后为 2;
 * Serle's Triumph(瑟雷的凯旋)使后缀上限 3→4。两者均 Limited to 1。
 * author: wangjie
 */
import type { CraftAffixInstance, CraftItemState, TargetAffixSpec } from '../types'
import { targetSatisfiedBy } from '../state'

export type TargetHit = 'miss' | 'hit' | 'hit-fractured'

export interface AbstractState {
  rarity: 'normal' | 'magic' | 'rare'
  corrupted: boolean
  /** 工艺词缀数(精髓保证词;0.5 上限 1,Astrid 后 2) */
  craftedCount: number
  /** Astrid's Creativity 已镶(工艺上限 +1) */
  astridUsed: boolean
  /** Serle's Triumph 已镶(后缀槽上限 +1) */
  serleUsed: boolean
  /** 亵渎槽(遗骨揭示,全局 1;Omen of Putrefaction 例外暂不建模) */
  desecratedUsed: boolean
  /** 分裂槽(分裂石锁定 1 条,全局 1) */
  fractureUsed: boolean
  /** 每个目标的命中状态,与输入 targets 同序 */
  targetHits: TargetHit[]
  /** 前缀填充:低档(ilvl < 目标最低需求,削切可安全牺牲) / 高档(卡位) */
  prefixFillLow: number
  prefixFillHigh: number
  /** 后缀填充:低档 / 高档 */
  suffixFillLow: number
  suffixFillHigh: number
}

const isTargetWordOnSide = (affix: CraftAffixInstance, gen: 'prefix' | 'suffix', targets: TargetAffixSpec[]): boolean =>
  targets.some((t) => t.gen === gen && targetSatisfiedBy(affix, t))

/**
 * 具体状态 → 目标抽象状态(§4.2:目标向量 + 填充分层计数)。
 * lowThr = 削切分层阈值(全部目标的最低需求 ilvl,由 ctx 预计算);
 * 填充 ilvl 未知(null)按高档算(保守:不把未知词当安全牺牲位)。
 */
export function toAbstract(state: CraftItemState, targets: TargetAffixSpec[], lowThr = 0): AbstractState {
  const all = [...state.prefix, ...state.suffix, ...state.sockets]
  const targetHits: TargetHit[] = targets.map((t) => {
    const hit = all.find((a) => targetSatisfiedBy(a, t))
    if (!hit) return 'miss'
    return hit.fractured ? 'hit-fractured' : 'hit'
  })
  let pLow = 0, pHigh = 0, sLow = 0, sHigh = 0
  for (const gen of ['prefix', 'suffix'] as const) {
    for (const a of state[gen]) {
      if (isTargetWordOnSide(a, gen, targets)) continue
      const low = a.ilvl != null && a.ilvl < lowThr
      if (gen === 'prefix') low ? pLow++ : pHigh++
      else low ? sLow++ : sHigh++
    }
  }
  const crafted = all.filter((a) => a.crafted).length || (state.craftedUsed ? 1 : 0)
  const astridUsed = state.sockets.some((a) => a.statId === '__astrid__' || /astrid/i.test(a.label))
  const serleUsed = state.sockets.some((a) => a.statId === '__serle__' || /serle/i.test(a.label))
  return {
    rarity: state.rarity,
    corrupted: state.corrupted,
    craftedCount: crafted,
    astridUsed,
    serleUsed,
    desecratedUsed: state.desecratedUsed,
    fractureUsed: all.some((a) => a.fractured),
    targetHits,
    prefixFillLow: pLow,
    prefixFillHigh: pHigh,
    suffixFillLow: sLow,
    suffixFillHigh: sHigh,
  }
}

const HIT_CODE: Record<TargetHit, string> = { miss: '0', hit: '1', 'hit-fractured': 'F' }

const HIT_NUM: Record<TargetHit, number> = { miss: 0, hit: 1, 'hit-fractured': 2 }
const RARITY_NUM: Record<AbstractState['rarity'], number> = { normal: 0, magic: 1, rare: 2 }

/**
 * 抽象状态 → 53-bit 安全整数(混合进制打包,等价状态同值/异状态异值,供 BFS 去重取代长签名字符串)。
 * 各字段依进制乘加组合:值恒小于其进制 → 混合进制数是双射 → 打包唯一(与 abstractSignature 同一划分)。
 * 超 32 位不能用位运算符,故用乘加;字段进制乘积 ≈ 3·2·4·2·2·2·2·3^12·8^4 ≈ 2^40 < 2^53。
 * targets 每目标进制 3(miss/hit/fractured),UI 实际最多 6 目标;>12 位宽不足直接抛错。
 */
export function packState(s: AbstractState): number {
  if (s.targetHits.length > 12) throw new Error(`packState: targetHits ${s.targetHits.length} 超过 12 目标上限`)
  let acc = RARITY_NUM[s.rarity]
  acc = acc * 2 + (s.corrupted ? 1 : 0)
  acc = acc * 4 + s.craftedCount
  acc = acc * 2 + (s.astridUsed ? 1 : 0)
  acc = acc * 2 + (s.serleUsed ? 1 : 0)
  acc = acc * 2 + (s.desecratedUsed ? 1 : 0)
  acc = acc * 2 + (s.fractureUsed ? 1 : 0)
  for (const h of s.targetHits) acc = acc * 3 + HIT_NUM[h]
  acc = acc * 8 + s.prefixFillLow
  acc = acc * 8 + s.prefixFillHigh
  acc = acc * 8 + s.suffixFillLow
  acc = acc * 8 + s.suffixFillHigh
  return acc
}

/** 抽象状态 → 可哈希签名(等价状态同签名,供去重;§3 无损处理) */
export function abstractSignature(s: AbstractState): string {
  return [
    s.rarity[0], // n/m/r
    s.corrupted ? 'V' : '-',
    `C${s.craftedCount}${s.astridUsed ? 'a' : ''}${s.serleUsed ? 's' : ''}`,
    s.desecratedUsed ? 'D' : '-',
    s.fractureUsed ? 'X' : '-',
    s.targetHits.map((h) => HIT_CODE[h]).join(''),
    `P${s.prefixFillLow}.${s.prefixFillHigh}`,
    `S${s.suffixFillLow}.${s.suffixFillHigh}`,
  ].join('|')
}

/** 目标是否全部命中(达标) → 吸收态(§9:V=0) */
export function isGoal(s: AbstractState): boolean {
  return s.targetHits.every((h) => h !== 'miss')
}

/** 某侧填充总数(低档+高档) */
export const fillOf = (s: AbstractState, gen: 'prefix' | 'suffix'): number =>
  gen === 'prefix' ? s.prefixFillLow + s.prefixFillHigh : s.suffixFillLow + s.suffixFillHigh

/** 该侧槽上限:默认前缀 baseCap / 后缀 baseCap + Serle's Triumph(+1)（珠宝/石板 baseCap=2，常规装备=3） */
export const sideCap = (s: AbstractState, gen: 'prefix' | 'suffix', baseCap = 3): number =>
  gen === 'suffix' && s.serleUsed ? baseCap + 1 : baseCap

/** 工艺词缀上限:默认 1,Astrid's Creativity 后 2 */
export const craftedCap = (s: AbstractState): number => (s.astridUsed ? 2 : 1)

/** 已占用的前/后缀槽数(命中目标 + 填充) */
export function slotUsage(s: AbstractState, targets: TargetAffixSpec[]): { prefix: number; suffix: number } {
  let prefix = fillOf(s, 'prefix')
  let suffix = fillOf(s, 'suffix')
  s.targetHits.forEach((h, i) => {
    if (h === 'miss') return
    if (targets[i].source === 'socket') return // 符文/魂核孔不占前后缀槽
    if (targets[i].gen === 'prefix') prefix++
    else suffix++
  })
  return { prefix, suffix }
}
