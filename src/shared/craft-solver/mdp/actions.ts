/**
 * 全枚举状态图 MDP —— 阶段②(前半):动作枚举(方法论 §5)。
 * 在抽象状态上枚举【全部合法动作】(canApply 抽象版:据稀有度/槽位/制造槽/亵渎槽/池覆盖判定),
 * 只生成合法动作、不含转移(概率结果 = 阶段②后半)。§5.2 的预兆叠加维度先不展开(单动作)。
 * author: wangjie
 */
import type { AbstractState } from './state'
import { slotUsage } from './state'
import type { CraftRoutePools, TargetAffixSpec } from '../types'
import { tierMatches } from '../state'
import type { SolEssence, SolMod } from '../index'

export type MdpActionKind =
  | 'transmute'
  | 'alchemy'
  | 'augment'
  | 'regal'
  | 'exalt'
  | 'chaos'
  | 'annul'
  | 'essence'
  | 'perfect-essence'
  | 'desecrate'

export interface MdpAction {
  kind: MdpActionKind
  label: string
  /** 定向动作(崇高)的侧;非定向省略 */
  gen?: 'prefix' | 'suffix'
}

/** 稀有物前/后缀各 3 槽 */
const SIDE_CAP = 3

const essenceCovers = (essences: SolEssence[], missing: TargetAffixSpec[], perfect: boolean): boolean =>
  essences.some((e) => e.isPerfect === perfect && missing.some((t) => e.gen === t.gen && (e.statId === t.statId || e.family === t.family)))

const desecrateCovers = (mods: SolMod[], missing: TargetAffixSpec[]): boolean =>
  mods.some((m) => missing.some((t) => m.gen === t.gen && (m.statId === t.statId || m.family === t.family) && tierMatches(m.tier, t.tier)))

/** 枚举抽象状态下的全部合法动作(§5;不含转移)。goal / 腐化 → 无动作(吸收态) */
export function enumerateActions(s: AbstractState, targets: TargetAffixSpec[], pools: CraftRoutePools): MdpAction[] {
  if (s.corrupted) return []
  const missing = targets.filter((_, i) => s.targetHits[i] === 'miss')
  if (missing.length === 0) return []

  const use = slotUsage(s, targets)
  const openPrefix = use.prefix < SIDE_CAP
  const openSuffix = use.suffix < SIDE_CAP
  const total = use.prefix + use.suffix
  const missGen = new Set(missing.map((t) => t.gen))
  const acts: MdpAction[] = []

  if (s.rarity === 'normal') {
    acts.push({ kind: 'transmute', label: '蜕变石' })
    // 点金石(alchemy)一步加 4 词=多词联合分布,阶段② 先用 蜕变→富豪 链覆盖;alchemy 待后续
  } else if (s.rarity === 'magic') {
    if (total < 2) acts.push({ kind: 'augment', label: '增幅石' })
    acts.push({ kind: 'regal', label: '富豪石' })
    if (!s.craftedUsed && essenceCovers(pools.essence, missing, false)) acts.push({ kind: 'essence', label: '精髓' })
  } else {
    // rare
    if (openPrefix && missGen.has('prefix')) acts.push({ kind: 'exalt', label: '崇高石', gen: 'prefix' })
    if (openSuffix && missGen.has('suffix')) acts.push({ kind: 'exalt', label: '崇高石', gen: 'suffix' })
    if (total >= 1) acts.push({ kind: 'chaos', label: '混沌石' })
    if (total >= 1) acts.push({ kind: 'annul', label: '湮灭石' })
    if (!s.craftedUsed && total >= 1 && essenceCovers(pools.essence, missing, true)) acts.push({ kind: 'perfect-essence', label: '完美精髓' })
    if (!s.desecratedUsed && (openPrefix || openSuffix) && desecrateCovers(pools.desecrated, missing)) acts.push({ kind: 'desecrate', label: '遗骨亵渎' })
  }
  return acts
}
