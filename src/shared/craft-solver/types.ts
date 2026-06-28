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
