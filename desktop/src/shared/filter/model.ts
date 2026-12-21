/**
 * 物品过滤器：跨进程类型与常量。
 * 需求：doc/requirements/20260927-item-filter.md；调研：doc/research/game/item-filter.md
 *
 * 一批过滤器（剧情阶段 / 异界升级 / 异界后期 / 速刷）共用同一套规则和顺序，每份只存每条规则的档位。
 * 标签颜色、字号、小地图图标、光柱由档位统一决定，玩家只改档位、过滤条件和语音。
 * author: wangjie
 */
import type { TriText } from '../atlas-marks'

export type { TriText }

/** 价值档位：S 顶级 · A 稀有 · B 高价 · C 中价 · D 常用 · E 普通。 */
export type Tier = 'S' | 'A' | 'B' | 'C' | 'D' | 'E'
export const TIERS: Tier[] = ['S', 'A', 'B', 'C', 'D', 'E']

/**
 * 单元格：普通规则为档位 / dim 弱化 / hide 隐藏；分档组规则为显示下限（该档及以上显示，其余隐藏）/ hide；
 * off 表示该份过滤器不写这条规则（物品继续往下匹配）。
 */
export type Cell = Tier | 'dim' | 'hide' | 'off'

/** 一批过滤器的四份。 */
export type ProfileId = 'story' | 'early' | 'late' | 'speed'
export const PROFILES: ProfileId[] = ['story', 'early', 'late', 'speed']
/** 写进游戏目录的文件名（不含扩展名），游戏内下拉与 /itemfilter 命令都用它。 */
export const PROFILE_FILE: Record<ProfileId, string> = {
  story: 'Pot-剧情阶段',
  early: 'Pot-异界升级',
  late: 'Pot-异界后期',
  speed: 'Pot-速刷'
}

/** 规则分组（界面分段与小地图图标形状）。 */
export type SectionId = 'quest' | 'currency' | 'league' | 'gems' | 'maps' | 'uniques' | 'gear' | 'other' | 'leveling' | 'rest'
export const SECTIONS: SectionId[] = ['quest', 'currency', 'league', 'gems', 'maps', 'uniques', 'gear', 'other', 'leveling', 'rest']

/** 比较符（游戏语法原样）。 */
export type Op = '=' | '!=' | '<' | '<=' | '>' | '>='
export const OPS: Op[] = ['>=', '>', '=', '!=', '<', '<=']

/** 可用过滤条件；syntax 为游戏过滤器关键字。 */
export type CondKey =
  | 'class'
  | 'base'
  | 'rarity'
  | 'itemLevel'
  | 'areaLevel'
  | 'dropLevel'
  | 'stack'
  | 'quality'
  | 'sockets'
  | 'waystoneTier'
  | 'gemLevel'
  | 'unidTier'
  | 'mods'
  | 'width'
  | 'height'
  | 'armour'
  | 'evasion'
  | 'energyShield'
  | 'ward'
  | 'defencePercentile'
  | 'identified'
  | 'corrupted'
  | 'twiceCorrupted'
  | 'vaalUnique'
  | 'mirrored'
  | 'enchanted'

export type CondKind = 'list' | 'num' | 'bool'
export const COND_META: Record<CondKey, { kind: CondKind; syntax: string; min?: number; max?: number; def: number | boolean }> = {
  class: { kind: 'list', syntax: 'Class', def: 0 },
  base: { kind: 'list', syntax: 'BaseType', def: 0 },
  rarity: { kind: 'list', syntax: 'Rarity', def: 0 },
  itemLevel: { kind: 'num', syntax: 'ItemLevel', min: 1, max: 100, def: 82 },
  areaLevel: { kind: 'num', syntax: 'AreaLevel', min: 1, max: 100, def: 65 },
  dropLevel: { kind: 'num', syntax: 'DropLevel', min: 1, max: 100, def: 75 },
  stack: { kind: 'num', syntax: 'StackSize', min: 1, max: 50000, def: 2 },
  quality: { kind: 'num', syntax: 'Quality', min: 0, max: 30, def: 20 },
  sockets: { kind: 'num', syntax: 'Sockets', min: 0, max: 6, def: 2 },
  waystoneTier: { kind: 'num', syntax: 'WaystoneTier', min: 1, max: 16, def: 15 },
  gemLevel: { kind: 'num', syntax: 'GemLevel', min: 1, max: 21, def: 19 },
  unidTier: { kind: 'num', syntax: 'UnidentifiedItemTier', min: 1, max: 5, def: 4 },
  mods: { kind: 'list', syntax: 'HasExplicitMod', def: 0 },
  width: { kind: 'num', syntax: 'Width', min: 1, max: 4, def: 1 },
  height: { kind: 'num', syntax: 'Height', min: 1, max: 4, def: 1 },
  armour: { kind: 'num', syntax: 'BaseArmour', min: 0, max: 5000, def: 1 },
  evasion: { kind: 'num', syntax: 'BaseEvasion', min: 0, max: 5000, def: 1 },
  energyShield: { kind: 'num', syntax: 'BaseEnergyShield', min: 0, max: 5000, def: 1 },
  ward: { kind: 'num', syntax: 'BaseWard', min: 0, max: 5000, def: 1 },
  defencePercentile: { kind: 'num', syntax: 'BaseDefencePercentile', min: 0, max: 100, def: 80 },
  identified: { kind: 'bool', syntax: 'Identified', def: true },
  corrupted: { kind: 'bool', syntax: 'Corrupted', def: false },
  twiceCorrupted: { kind: 'bool', syntax: 'TwiceCorrupted', def: true },
  vaalUnique: { kind: 'bool', syntax: 'IsVaalUnique', def: true },
  mirrored: { kind: 'bool', syntax: 'Mirrored', def: false },
  enchanted: { kind: 'bool', syntax: 'AnyEnchantment', def: true }
}
export const COND_KEYS = Object.keys(COND_META) as CondKey[]

/**
 * 过滤条件。list：values 为英文名（class/base 按全名匹配，base 设 partial 时按名称包含匹配）；
 * mods 另带 count（至少命中几条）。num：op + value。bool：value 为真假。
 */
export interface ListCond {
  key: 'class' | 'base' | 'rarity'
  values: string[]
  partial?: boolean
}
export type Cond =
  | ListCond
  | { key: 'mods'; values: string[]; count: number }
  | { key: Exclude<CondKey, 'class' | 'base' | 'rarity' | 'mods' | BoolKey>; op: Op; value: number }
  | { key: BoolKey; value: boolean }
export type BoolKey = 'identified' | 'corrupted' | 'twiceCorrupted' | 'vaalUnique' | 'mirrored' | 'enchanted'
export type NumKey = Exclude<CondKey, 'class' | 'base' | 'rarity' | 'mods' | BoolKey>

export const RARITIES = ['Normal', 'Magic', 'Rare', 'Unique'] as const

/** 普通规则：条件 + 四份档位。分档组规则：同一类物品按价值预先分档，每份只选显示下限。 */
export interface Rule {
  id: string
  section: SectionId
  name: TriText
  /** 行图标：物品英文名（从 game.db 取图标），或直接给出图标路径（含 /）。 */
  icon: string
  conds: Cond[]
  cells: [Cell, Cell, Cell, Cell]
  /** 分档组：各档包含的物品英文名。 */
  groups?: Partial<Record<Tier, string[]>>
  /** 语音包里的候选文件名（不含扩展名），按顺序取第一个存在的。 */
  voice?: string[]
}

/** 玩家对某条规则的修改（只存改过的部分）。 */
export interface RuleOverride {
  cells?: Cell[]
  conds?: Cond[]
  /** 分档组：物品英文名 → 改后的档位（hide 表示总是隐藏）。 */
  items?: Record<string, Tier | 'hide'>
  /** 由「按实时物价重排」自动写入的物品键清单；玩家手动修改某项时会将其移出，避免后续重排把自动项误判为手动项而锁死。 */
  autoItemKeys?: string[]
  /** auto：按物品名和规则候选自动匹配；none：不播放；builtin：游戏内置提示音；其余为语音包文件名。 */
  voice?: string
}

/** settings.itemFilter：玩家的过滤器配置。 */
export interface ItemFilterConfig {
  /** 语音包目录名（游戏过滤器目录下的子目录）；null 表示只用内置提示音；未选过时自动选匹配最多的语音包。 */
  voicePack?: string | null
  rules: Record<string, RuleOverride>
}

export const DEFAULT_ITEM_FILTER: ItemFilterConfig = { rules: {} }

export function normalizeItemFilter(c: Partial<ItemFilterConfig> | undefined): ItemFilterConfig {
  return { voicePack: c?.voicePack, rules: c?.rules ?? {} }
}

/** 档位样式（Pot 统一设计，不开放自定义）。 */
export interface TierStyle {
  text: [number, number, number] | null
  border: [number, number, number, number]
  bg: [number, number, number, number]
  font: number
  /** 小地图图标：大小（0 大 · 1 中 · 2 小）与颜色；null 为无图标。 */
  icon: [0 | 1 | 2, string] | null
  /** 光柱颜色与是否只在掉落时出现。 */
  beam: [string, boolean] | null
  /** 语音音量与找不到语音文件时的内置提示音编号；null 为不播放。 */
  sound: [number, number] | null
}

export const TIER_STYLE: Record<Tier | 'dim', TierStyle> = {
  S: { text: [255, 236, 43], border: [255, 236, 43, 255], bg: [217, 4, 31, 255], font: 45, icon: [0, 'Red'], beam: ['Red', false], sound: [300, 6] },
  A: { text: [255, 255, 255], border: [255, 255, 255, 255], bg: [218, 8, 98, 255], font: 42, icon: [0, 'Pink'], beam: ['Pink', false], sound: [300, 1] },
  B: { text: [255, 255, 255], border: [135, 28, 226, 255], bg: [135, 28, 226, 255], font: 40, icon: [1, 'Purple'], beam: ['Purple', false], sound: [250, 2] },
  C: { text: [255, 255, 255], border: [198, 91, 57, 255], bg: [198, 91, 57, 255], font: 38, icon: [1, 'Orange'], beam: ['Orange', true], sound: [200, 3] },
  D: { text: [255, 255, 255], border: [43, 154, 111, 255], bg: [43, 154, 111, 255], font: 36, icon: [2, 'Green'], beam: null, sound: null },
  E: { text: null, border: [74, 63, 44, 255], bg: [12, 10, 8, 230], font: 32, icon: null, beam: null, sound: null },
  dim: { text: null, border: [0, 0, 0, 0], bg: [0, 0, 0, 120], font: 26, icon: null, beam: null, sound: null }
}

/** 小地图图标形状按分组固定。 */
export const SECTION_SHAPE: Record<SectionId, string> = {
  quest: 'Pentagon',
  currency: 'Star',
  league: 'Circle',
  gems: 'Triangle',
  maps: 'Square',
  uniques: 'Hexagon',
  gear: 'Diamond',
  other: 'Raindrop',
  leveling: 'Diamond',
  rest: 'Raindrop'
}

/** 游戏过滤器的物品类别（Class 条件的取值）与中文名。 */
/** partial：已知能加载的过滤器里只以名称包含方式出现过，生成时不写 ==。 */
export const FILTER_CLASSES: Record<string, { cn: string; tw: string; partial?: true }> = {
  'Quest Items': { cn: '任务物品', tw: '任務物品' },
  'Instance Local Items': { cn: '区域物品', tw: '區域物品' },
  'Stackable Currency': { cn: '可堆叠通货', tw: '可堆疊通貨' },
  Incubators: { cn: '培育器', tw: '培育器' },
  Wombgifts: { cn: '胎赠', tw: '胎贈' },
  Omen: { cn: '预兆', tw: '預兆' },
  Augment: { cn: '符文 · 灵核 · 神像', tw: '符文 · 靈核 · 神像' },
  Tablet: { cn: '碑牌', tw: '碑牌', partial: true },
  Waystones: { cn: '换界石', tw: '換界石' },
  'Map Fragments': { cn: '地图碎片', tw: '地圖碎片', partial: true },
  'Pinnacle Keys': { cn: '巅峰钥匙', tw: '巔峰鑰匙' },
  'Vault Keys': { cn: '保险库钥匙', tw: '保險庫鑰匙' },
  'Expedition Logbook': { cn: '探险日志', tw: '探險日誌' },
  'Trial Coins': { cn: '试炼硬币', tw: '試煉硬幣' },
  'Inscribed Ultimatum': { cn: '贪婪战书', tw: '銘刻最後通牒' },
  Coin: { cn: '硬币', tw: '硬幣' },
  'Fishing Rods': { cn: '鱼竿', tw: '魚竿' },
  'Skill Gems': { cn: '技能宝石', tw: '技能寶石' },
  'Support Gems': { cn: '辅助宝石', tw: '輔助寶石' },
  'Uncut Skill Gems': { cn: '未切割技能宝石', tw: '未切割技能寶石' },
  'Uncut Support Gems': { cn: '未切割辅助宝石', tw: '未切割輔助寶石' },
  'Uncut Spirit Gems': { cn: '未切割精魂宝石', tw: '未切割精魂寶石' },
  Jewels: { cn: '珠宝', tw: '珠寶' },
  Charms: { cn: '咒符', tw: '護符' },
  'Life Flasks': { cn: '生命药剂', tw: '生命藥劑' },
  'Mana Flasks': { cn: '魔力药剂', tw: '魔力藥劑' },
  Relics: { cn: '遗物', tw: '聖物', partial: true },
  'Transcendent Arm': { cn: '超凡手臂', tw: '超凡手臂' },
  'Transcendent Leg': { cn: '超凡腿部', tw: '超凡腿部' },
  Amulets: { cn: '项链', tw: '項鍊' },
  Rings: { cn: '戒指', tw: '戒指' },
  Belts: { cn: '腰带', tw: '腰帶' },
  'Body Armours': { cn: '胸甲', tw: '胸甲' },
  Boots: { cn: '鞋子', tw: '鞋子' },
  Gloves: { cn: '手套', tw: '手套' },
  Helmets: { cn: '头盔', tw: '頭部' },
  'Tower Shields': { cn: '塔盾', tw: '塔盾' },
  'Crest Shields': { cn: '纹章盾', tw: '紋章盾' },
  Targes: { cn: '圆盾', tw: '圓盾' },
  Bucklers: { cn: '轻盾', tw: '輕盾' },
  Foci: { cn: '法器', tw: '法器' },
  Bows: { cn: '弓', tw: '弓' },
  Crossbows: { cn: '战弩', tw: '十字弓' },
  Quivers: { cn: '箭袋', tw: '箭袋' },
  Claws: { cn: '爪', tw: '爪' },
  Daggers: { cn: '匕首', tw: '匕首' },
  Flails: { cn: '链枷', tw: '鏈錘' },
  Spears: { cn: '战矛', tw: '長矛' },
  Quarterstaves: { cn: '节杖', tw: '細杖' },
  Staves: { cn: '长杖', tw: '長杖' },
  Wands: { cn: '法杖', tw: '法杖' },
  Sceptres: { cn: '权杖', tw: '權杖' },
  Talismans: { cn: '魔符', tw: '魔符' },
  Traps: { cn: '陷阱', tw: '陷阱' },
  'One Hand Swords': { cn: '单手剑', tw: '單手劍' },
  'Two Hand Swords': { cn: '双手剑', tw: '雙手劍' },
  'One Hand Axes': { cn: '单手斧', tw: '單手斧' },
  'Two Hand Axes': { cn: '双手斧', tw: '雙手斧' },
  'One Hand Maces': { cn: '单手锤', tw: '單手錘' },
  'Two Hand Maces': { cn: '双手锤', tw: '雙手錘' }
}

export const RARITY_NAME: Record<string, { cn: string; tw: string }> = {
  Normal: { cn: '普通', tw: '普通' },
  Magic: { cn: '魔法', tw: '魔法' },
  Rare: { cn: '稀有', tw: '稀有' },
  Unique: { cn: '传奇', tw: '傳奇' }
}

/** 物品名目录（main 从 game.db 读出，renderer 用来显示中文名和图标）。 */
export interface FilterCatalogItem {
  en: string
  cn: string
  tw: string
  icon: string
  /** 市场简中别名（用于语音包兜底匹配，可能与 name_cn 不同）。 */
  marketCn?: string
}

/** 过滤器静态校验告警。 */
export interface FilterValidationWarning {
  ruleId: string
  code: 'empty-list-cond' | 'unknown-class' | 'empty-conds'
  detail?: string
}

/** 预览 .filter 返回结构。 */
export interface FilterPreviewResult {
  profile: ProfileId
  file: string
  text: string
  lines: number
  blocks: number
  warnings: FilterValidationWarning[]
}

/** 按实时物价重排分档组单项变更。 */
export interface FilterPriceChange {
  ruleId: string
  item: string
  from: Tier | 'hide'
  to: Tier
  priceEx: number
}

/** 按实时物价重排返回结果。 */
export interface FilterRebalanceResult {
  ok: boolean
  error?: 'no-prices' | string
  league?: string
  syncedAt?: string
  divinePrice?: number
  pricedCount?: number
  skippedManual?: number
  changes?: FilterPriceChange[]
  nextConfig?: ItemFilterConfig
}

/** 过滤器目录状态。 */
export interface ItemFilterStatus {
  /** 游戏过滤器目录（我的文档/My Games/Path of Exile 2）。 */
  dir: string
  dirExists: boolean
  /** 目录下的语音包（含 .mp3 的子目录）与各自的文件名（不含扩展名）。 */
  packs: { name: string; files: string[] }[]
  /** 每份过滤器文件：none 未写入 · current 与当前配置一致 · stale 与当前配置不一致。 */
  files: { profile: ProfileId; file: string; state: 'none' | 'current' | 'stale' }[]
}

export interface ItemFilterApplyResult {
  ok: boolean
  error?: string
}
