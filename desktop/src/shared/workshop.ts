/**
 * 做装工坊跨进程共享契约类型（纯类型，无 Electron / React 依赖）：
 *   - 实盘做装账本（CraftLedgerEntry）
 *   - 选品双向估价记忆（WorkshopPriceMemory）
 *   - 实操做装 HUD 会话与偏好（CraftHudPrefs / CraftHudSession）
 *   - 官方 trade2 单次限流查价返回（WorkshopTradePriceResult）
 *
 * author: wangjie
 */
import type { StartKind } from './craft-solver/workshop/profit-radar'

export type CraftLedgerOutcome = 'hit' | 'collateral' | 'stop_loss'

export interface CraftLedgerEntry {
  id: string
  createdAt: string
  itemName: string
  baseCode: string
  startKind: StartKind
  outcome: CraftLedgerOutcome
  costDiv: number
  sellDiv: number
  note?: string
}

export interface WorkshopPriceOverride {
  sellDiv?: number
  salvageDiv?: number
  baseDiv?: Partial<Record<StartKind, number>>
  updatedAt: string
}

export type WorkshopInputMode = 'kbm' | 'gamepad'

export type GamepadComboId = 'lb_rb_y' | 'lb_rb_x' | 'lt_rt_y' | 'lb_rb_a'

export interface CraftHudPrefs {
  inputMode: WorkshopInputMode
  keyboardHotkey: string
  toggleHotkey: string
  gamepadCombo: GamepadComboId
  soundAlert: boolean
  gamepadRumble: boolean
  collateralRadar: boolean
  opacity: number
  clickThrough: boolean
  bounds?: { x: number; y: number; width: number; height: number }
}

export interface WorkshopPersistedState {
  ledger: CraftLedgerEntry[]
  priceMemory: Record<string, WorkshopPriceOverride>
  hudPrefs: CraftHudPrefs
}

export const DEFAULT_CRAFT_HUD_PREFS: CraftHudPrefs = {
  inputMode: 'kbm',
  keyboardHotkey: 'Alt+C',
  toggleHotkey: 'Alt+Shift+H',
  gamepadCombo: 'lb_rb_y',
  soundAlert: true,
  gamepadRumble: true,
  collateralRadar: true,
  opacity: 0.94,
  clickThrough: false
}

export const DEFAULT_WORKSHOP_STATE: WorkshopPersistedState = {
  ledger: [],
  priceMemory: {},
  hudPrefs: { ...DEFAULT_CRAFT_HUD_PREFS }
}

export interface CraftHudTargetSummary {
  targetId: string
  statId: string
  family: string
  gen: 'prefix' | 'suffix'
  tier: number
  label: string
}

export interface CraftHudSession {
  active: boolean
  recipeName: string
  baseCode: string
  armourCat: string | null
  itemLevel: number
  divinePrice: number
  baseCostEx: number
  sellPriceEx: number
  salvageValueEx: number
  spentEx: number
  stepCount: number
  targets: CraftHudTargetSummary[]
  /** 当前方案主干第一步建议（无剪贴板物品时的默认引导） */
  defaultNextAction: string
  defaultNextMeta: string
  batchRegexEn: string
  batchRegexTw: string
}

export interface CraftHudStateSnapshot {
  open: boolean
  lang: 'cn' | 'tw' | 'en'
  prefs: CraftHudPrefs
  session: CraftHudSession | null
  lastClipboardText: string | null
  lastScanAt: string | null
}

export interface WorkshopTradePriceResult {
  ok: boolean
  medianEx?: number
  medianDiv?: number
  sampleCount?: number
  cached?: boolean
  webUrl: string
  error?: string
}
