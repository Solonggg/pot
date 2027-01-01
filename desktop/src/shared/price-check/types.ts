/**
 * 查价器共享类型契约（纯类型与默认值，零 Electron / React 依赖）。
 * 供 shared 解析/构造、main 官方 trade2 查价与浮窗管理、renderer 查价面板与 HUD 共用。
 * author: wangjie
 */

export type TradeSearchStatus = 'securable' | 'available' | 'onlineleague' | 'any'

export type TradeStatDomain =
  | 'explicit'
  | 'implicit'
  | 'enchant'
  | 'fractured'
  | 'desecrated'
  | 'rune'
  | 'crafted'
  | 'sanctum'
  | 'skill'
  | 'pseudo'

export type PriceItemRarity = 'normal' | 'magic' | 'rare' | 'unique' | 'currency' | 'gem' | 'divination'

export type AffinityTier = 'lesser' | 'moderate' | 'greater'

export type SpecialUniqueKey =
  | 'pale_sovereign'
  | 'from_nothing'
  | 'megalomaniac'
  | 'prism_of_belief'
  | 'controlled_metamorphosis'
  | 'against_the_darkness'
  | 'heart_of_the_well'
  | 'undying_hate'
  | 'heroic_tragedy'
  | 'the_adorned'
  | 'grand_spectrum'
  | 'flesh_crucible'
  | 'split_personality'

/** 查价器用户配置（持久化在 settings.json 的 priceCheck 字段）。 */
export interface PriceCheckConfig {
  /** 启用游戏前台全局快捷键查价（默认 true）。 */
  enabled: boolean
  /** 快捷键查价热键（默认 Ctrl+D，仅在 PoE2 或 Pot 前台时生效，不劫持其他软件快捷键）。 */
  hotkey: string
  /** 固定模式快捷键（默认 Ctrl+Alt+D，打开后不随失焦隐藏）。 */
  pinHotkey: string
  /** 默认市集挂单状态（默认 securable 一口价，去钓鱼最准）。 */
  defaultStatus: TradeSearchStatus
  /** 默认按卖家账号折叠，防压价钓鱼（默认 true）。 */
  collapseByAccount: boolean
  /** 非锁定状态下切回游戏/失焦自动隐藏浮窗（默认 true）。 */
  autoHideOnBlur: boolean
  /** 数值型词缀自动下限宽松比例（默认 15，即下限取实滚值的 85%）。 */
  relaxPct: number
  /** 记忆窗口宽高（位置按光标动态锚定，锁定或手动拖动后记忆尺寸）。 */
  size?: { width: number; height: number }
}

export const DEFAULT_PRICE_CHECK_CONFIG: PriceCheckConfig = {
  enabled: true,
  hotkey: 'Ctrl+D',
  pinHotkey: 'Ctrl+Alt+D',
  defaultStatus: 'securable',
  collapseByAccount: true,
  autoHideOnBlur: true,
  relaxPct: 15
}

export function normalizePriceCheckConfig(raw?: Partial<PriceCheckConfig> | null): PriceCheckConfig {
  const relax = typeof raw?.relaxPct === 'number' && Number.isFinite(raw.relaxPct)
    ? Math.max(0, Math.min(50, Math.round(raw.relaxPct)))
    : DEFAULT_PRICE_CHECK_CONFIG.relaxPct
  const status: TradeSearchStatus =
    raw?.defaultStatus === 'securable' ||
    raw?.defaultStatus === 'available' ||
    raw?.defaultStatus === 'onlineleague' ||
    raw?.defaultStatus === 'any'
      ? raw.defaultStatus
      : DEFAULT_PRICE_CHECK_CONFIG.defaultStatus
  return {
    enabled: raw?.enabled !== undefined ? !!raw.enabled : DEFAULT_PRICE_CHECK_CONFIG.enabled,
    hotkey: raw?.hotkey?.trim() || DEFAULT_PRICE_CHECK_CONFIG.hotkey,
    pinHotkey: raw?.pinHotkey?.trim() || DEFAULT_PRICE_CHECK_CONFIG.pinHotkey,
    defaultStatus: status,
    collapseByAccount: raw?.collapseByAccount !== undefined ? !!raw.collapseByAccount : DEFAULT_PRICE_CHECK_CONFIG.collapseByAccount,
    autoHideOnBlur: raw?.autoHideOnBlur !== undefined ? !!raw.autoHideOnBlur : DEFAULT_PRICE_CHECK_CONFIG.autoHideOnBlur,
    relaxPct: relax,
    ...(raw?.size && Number.isFinite(raw.size.width) && Number.isFinite(raw.size.height)
      ? { size: { width: Math.round(raw.size.width), height: Math.round(raw.size.height) } }
      : {})
  }
}

/** 词缀字典条目（合并 game.db + 官方 live trade2 stats + passive_node 三语）。 */
export interface PriceCheckStatCatalogEntry {
  id: string
  domain: TradeStatDomain
  textEn: string
  textTw: string | null
  textCn: string | null
  aliases?: string[]
  local?: boolean
}

/** 物品字典条目（合并 game.db trade_item + unique_detail + currency_detail + live trade2 items）。 */
export interface PriceCheckItemCatalogEntry {
  category: string
  typeEn: string
  nameEn: string | null
  typeTw: string | null
  typeCn: string | null
  nameTw: string | null
  nameCn: string | null
  isUnique: boolean
}

/** 运行时完整查价词典（由 main 组装并推送/提供给 renderer 与 parser）。 */
export interface PriceCheckCatalog {
  version: string
  syncedAt: string | null
  source: 'gamedb' | 'live'
  statCount: number
  stats: PriceCheckStatCatalogEntry[]
  items: PriceCheckItemCatalogEntry[]
}

export interface PriceCheckCatalogStatus {
  source: 'gamedb' | 'live'
  syncedAt: string | null
  statCount: number
  itemCount: number
  syncing: boolean
  error: string | null
}

/** 单条解析后的物品词缀。 */
export interface ParsedPriceMod {
  uid: string
  rawText: string
  displayText: string
  domain: TradeStatDomain
  statId: string | null
  statTextEn: string | null
  statTextTw: string | null
  statTextCn: string | null
  matched: boolean
  values: number[]
  rollValue: number | null
  rollRange: [number, number] | null
  tier: number | null
  gen: 'prefix' | 'suffix' | null
  negated?: boolean
  /** 苍白王谕亲和品阶（低阶/中阶/高阶）。 */
  affinityTier?: AffinityTier
  /** 永恒珠宝种子词条（不朽之恨 / 英雄的悲歌），种子值默认不设下限，支持一键精确种子查询。 */
  isSeedMod?: boolean
  defaultSelected: boolean
  defaultMin?: number
  defaultMax?: number
}

/** 特殊物品的一键快捷筛选预设（如苍白王谕：全部亲和 / 高阶+中阶 / 仅高阶；永恒珠宝：精确种子 / 仅征服者）。 */
export interface PriceCheckQuickPreset {
  id: string
  label: { cn: string; tw: string; en: string }
  modUids: string[]
  /** 为 true 时将命中词缀的 min/max 设为精确实滚值（如永恒珠宝精确种子）。 */
  exactValues?: boolean
}

export interface ParsedCombatMetrics {
  pdps?: number
  edps?: number
  dps?: number
  crit?: number
  aps?: number
  armour?: number
  evasion?: number
  es?: number
  ward?: number
  block?: number
  spirit?: number
}

/** 解析后的 PoE2 剪贴板物品全量结构。 */
export interface ParsedPriceItem {
  ok: boolean
  error?: string
  rawText: string
  sourceLang: 'en' | 'tw' | 'cn'
  advanced: boolean
  itemClassRaw: string
  tradeCategory: string | null
  rarity: PriceItemRarity
  nameRaw: string
  baseTypeRaw: string
  nameEn: string | null
  baseTypeEn: string | null
  displayName: { en: string; cn: string; tw: string }
  displayBase: { en: string; cn: string; tw: string }
  itemLevel: number | null
  areaLevel: number | null
  quality: number | null
  gemLevel: number | null
  gemSockets: number | null
  runeSockets: number | null
  stackSize: number | null
  waystoneTier: number | null
  waystoneRevives: number | null
  waystoneIir: number | null
  waystonePackSize: number | null
  waystoneRareMonsters: number | null
  waystoneMagicMonsters: number | null
  unidentified: boolean
  unidentifiedTier: number | null
  corrupted: boolean
  twiceCorrupted: boolean
  sanctified: boolean
  mirrored: boolean
  fractured: boolean
  desecrated: boolean
  mutated: boolean
  combat: ParsedCombatMetrics
  mods: ParsedPriceMod[]
  pseudoMods: ParsedPriceMod[]
  specialUniqueKey: SpecialUniqueKey | null
  quickPresets: PriceCheckQuickPreset[]
  defaultUseBaseType: boolean
  defaultCorruptedFilter: 'any' | 'true' | 'false'
  defaultIlvlMin: number | null
}

/** 单条词缀的交互筛选状态。 */
export interface PriceCheckModFilter {
  uid: string
  statId: string
  enabled: boolean
  min?: number
  max?: number
}

/** 装备基础数值筛选开关（武器 DPS / 防具三防 / 精魂）。 */
export interface PriceCheckEquipmentFilter {
  pdps?: { enabled: boolean; min?: number }
  edps?: { enabled: boolean; min?: number }
  dps?: { enabled: boolean; min?: number }
  crit?: { enabled: boolean; min?: number }
  aps?: { enabled: boolean; min?: number }
  ar?: { enabled: boolean; min?: number }
  ev?: { enabled: boolean; min?: number }
  es?: { enabled: boolean; min?: number }
  block?: { enabled: boolean; min?: number }
  spirit?: { enabled: boolean; min?: number }
  runeSockets?: { enabled: boolean; min?: number }
}

/** 用户在查价器内调整后的查询筛选态（发送给 main 构造官方 trade2 POST）。 */
export interface PriceCheckQueryInput {
  league: string
  status: TradeSearchStatus
  collapse: boolean
  rarity: PriceItemRarity
  nameEn: string | null
  baseTypeEn: string | null
  useBaseType: boolean
  tradeCategory: string | null
  ilvlMin?: number
  qualityMin?: number
  gemLevelMin?: number
  gemSocketsMin?: number
  areaLevelMin?: number
  waystoneTierMin?: number
  waystoneRevivesMin?: number
  unidentified?: boolean
  unidentifiedTierMin?: number
  corrupted: 'any' | 'true' | 'false'
  sanctified: 'any' | 'true' | 'false'
  twiceCorrupted: 'any' | 'true' | 'false'
  fractured: 'any' | 'true' | 'false'
  mutated: 'any' | 'true' | 'false'
  mirrored: 'any' | 'true' | 'false'
  equipment?: PriceCheckEquipmentFilter
  stats: PriceCheckModFilter[]
}

/** 本地 poe.ninja 即时参考行情（0ms，通货/暗金基础参考）。 */
export interface PriceCheckLocalEstimate {
  kind: 'currency' | 'unique'
  matchedName: string
  baseType?: string
  priceEx: number
  priceDiv: number | null
  trend7d: number | null
  quantity: number | null
  syncedAt: string | null
  /** 变体词缀决定价格的高波动暗金（如苍白王谕/妄想症/信仰棱镜等），标明参考价仅为底价。 */
  isVariableUnique: boolean
}

/** 官方 trade2 单条挂单。 */
export interface PriceCheckListing {
  id: string
  amount: number
  currency: string
  priceEx: number | null
  priceDiv: number | null
  account: string
  indexedAt: string
  buyoutType: string
  fee: number | null
  ilvl: number | null
  corrupted: boolean
  sanctified: boolean
  mutated: boolean
  modLines: string[]
}

/** 官方 trade2 查价结果。 */
export interface PriceCheckSearchResult {
  ok: boolean
  total: number
  searchId: string | null
  webUrl: string
  listings: PriceCheckListing[]
  medianEx: number | null
  medianDiv: number | null
  minEx: number | null
  minDiv: number | null
  p25Ex: number | null
  p75Ex: number | null
  divinePriceEx: number
  cached: boolean
  fetchedAt: string
  rateLimitNote?: string
  error?: string
}

/** 查价历史条目（内存态，供主窗口快速回看）。 */
export interface PriceCheckHistoryEntry {
  id: string
  scannedAt: string
  rawText: string
  displayName: string
  displayBase: string
  rarity: PriceItemRarity
  medianEx: number | null
  medianDiv: number | null
  total: number | null
}

/** 查价浮窗状态快照（main 广播给 ?mode=price-check 浮窗与主窗口）。 */
export interface PriceCheckOverlaySnapshot {
  open: boolean
  pinned: boolean
  lang: 'cn' | 'tw' | 'en'
  league: string
  divinePriceEx: number
  chaosPriceEx: number
  config: PriceCheckConfig
  hotkeyActive: boolean
  catalogStatus: PriceCheckCatalogStatus
  rawText: string | null
  scannedAt: string | null
  scanSeq: number
  scanError: string | null
}
