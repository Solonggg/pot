import type { Rarity } from '../craft-model'
import type { Method, SolMod, SolverInput, SolverTarget } from './index'

export type MatrixInput = SolverInput & {
  existingAffixes?: PlannedAffix[]
}

export type AffixSource = 'existing' | 'target' | 'filler' | 'essence' | 'crafted' | 'desecrated' | 'socket' | 'unknown'

export interface PlannedAffix {
  id: string
  statId: string | null
  family: string | null
  gen: 'prefix' | 'suffix'
  tier?: number
  ilvl?: number
  weight?: number
  source: AffixSource
  fractured?: boolean
  crafted?: boolean
  desecrated?: boolean
  target?: boolean
}

export interface CraftState {
  rarity: Rarity
  prefix: PlannedAffix[]
  suffix: PlannedAffix[]
  sockets: PlannedAffix[]
  craftedUsed: boolean
  desecratedUsed: boolean
  corrupted: boolean
  quality: number
  maxPrefix: number
  maxSuffix: number
}

export interface CraftEdge {
  action: string
  actionGroup?: string[]
  method: Method
  targetLabel: string
  chance: number
  currency: Record<string, number>
  next: CraftState
  deterministic: boolean
  noteKey: string
  gen?: 'prefix' | 'suffix'
  weight?: number
  warnings: string[]
  reasons: string[]
}

export interface SearchNode {
  state: CraftState
  edges: CraftEdge[]
  successRate: number
  currency: Record<string, number>
  warnings: string[]
}

export interface MatrixSearchOptions {
  topN?: number
  maxDepth?: number
  beamWidth?: number
}

export interface TargetMatch {
  target: SolverTarget
  mod: SolMod | null
}
