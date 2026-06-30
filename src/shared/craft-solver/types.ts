import type { Gen, SolEssence, SolMod, SolSocket } from './index'
import type { Rarity } from '../craft-model'

export type TargetTierMode = 'any' | 'minimum' | 'exact'

export interface TargetTierConstraint {
  mode: TargetTierMode
  tier?: number
}

export type CraftAffixSource = 'normal' | 'essence' | 'desecrated' | 'socket' | 'unknown'
export type TargetAffixSource = CraftAffixSource | 'any'

export interface CraftAffixInstance {
  instanceId: string
  statId: string | null
  family: string | null
  gen: Gen
  tier: number | null
  ilvl: number | null
  weight: number | null
  source: CraftAffixSource
  fractured: boolean
  crafted: boolean
  corrupted: boolean
  label: string
}

export interface CraftItemState {
  baseCode: string
  itemLevel: number
  rarity: Extract<Rarity, 'normal' | 'magic' | 'rare'>
  corrupted: boolean
  prefix: CraftAffixInstance[]
  suffix: CraftAffixInstance[]
  sockets: CraftAffixInstance[]
  craftedUsed: boolean
  desecratedUsed: boolean
  /** 品质 %（可选，交互式模拟用；不影响词缀概率）*/
  quality?: number
}

export interface TargetAffixSpec {
  targetId: string
  statId: string
  family: string
  gen: Gen
  label: string
  tier: TargetTierConstraint
  source: TargetAffixSource
  required: boolean
}

export interface TargetBlockReason {
  target: TargetAffixSpec
  reason: string
}

export interface TargetAnalysis {
  satisfied: TargetAffixSpec[]
  missing: TargetAffixSpec[]
  unwanted: CraftAffixInstance[]
  blocked: TargetBlockReason[]
  proximity: number
  canExpand: boolean
}

export interface CraftRoutePools {
  normal: SolMod[]
  desecrated: SolMod[]
  essence: SolEssence[]
  socket: SolSocket[]
}

export interface CraftRouteInput {
  state: CraftItemState
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
}

export interface CraftRouteOptions {
  topN?: number
  maxDepth?: number
  beamWidth?: number
}

export interface CraftRouteStep {
  action: string
  currencies: string[]
  chance: number
  targetLabel: string
  formula: string
  explanation: string
  warnings: string[]
  /** RNG 加词步所在侧（仅崇高类加词步标注）：供 markov 误删惩罚判定同侧已成型词，缺省=非加词步不参与退化 */
  gen?: Gen
}

export interface CraftRoute {
  rank: number
  steps: CraftRouteStep[]
  successRate: number
  /** 整条路的期望操作总次数(Σ markov 期望访问数,含误删退化);不依赖物价,作排序键与难度展示 */
  expectedTries: number
  currency: Record<string, number>
  warnings: string[]
}

export interface CraftRouteResult {
  routes: CraftRoute[]
  blockedReasons: string[]
}
