/**
 * GameData 内存结构：sql.js 读 game.db 组装的运行时数据（词库域 + 做装域）。
 * 词库六区块保持旧 modifier.json 紧凑行形状（stats/items 紧凑行、statGroups/filters/currencies/leagues 对象），
 * 消费方（searchStats / mods.ts / items.ts / overlay）零改动。
 * craft 区块为 CraftClass[]（CraftMod 增 textCn/textTw）+ 社区数据 Map/Record。
 * author: wangjie
 */
import type { ModStatRow } from '../modifier'
import type { AtlasStrategyData } from '../atlas'

/** 词库区块类型（与旧 modifier.json 各段等价） */
export interface ModFilterOption {
  id: string
  en: string
  tw: string | null
  cn: string | null
}
export interface ModFilterDef {
  group: string
  id: string
  en: string | null
  tw: string | null
  cn: string | null
  options: ModFilterOption[] | null
}
export interface ModCurrencyDef {
  id: string
  en: string
  tw: string | null
  cn: string | null
  image: string | null
}
export interface ModLeagueDef {
  id: string
  realm: string
  text: string
}
export interface ModStatGroupDef {
  id: string
  en: string
  tw: string | null
  cn: string | null
}

/** items 紧凑行：[category, typeEn, nameEn, typeTw, typeCn, nameTw, nameCn, unique] */
export type ModItemRow = (string | number | null)[]

/** 词库区块（旧 modifier 对象同形状） */
export interface ModifierData {
  version: string
  statGroups: ModStatGroupDef[]
  /** [id, group, en, tw, cn, tags] */
  stats: ModStatRow[]
  filters: ModFilterDef[]
  currencies: ModCurrencyDef[]
  items: ModItemRow[]
  leagues: ModLeagueDef[]
}

/** 做装词缀（含构建期预翻译 textCn/textTw） */
export interface CraftMod {
  family: string
  name: string
  tier: number
  ilvl: number
  weight: number
  /** 英文文本（含数值区间，如 "+(31—33) to Dexterity"） */
  textEn: string
  /** 构建期预翻译，不可译=null 运行时回退 en */
  textCn: string | null
  textTw: string | null
  /** 关联 modifier stat id，无匹配为 null */
  statId: string | null
}

/** 精华条目：保证一个特定 mod */
export interface EssenceMod {
  gen: 'prefix' | 'suffix'
  essenceName: string
  textEn: string
  textCn: string | null
  textTw: string | null
  statId: string | null
  isPerfect: boolean
  removes: boolean
}

/** 镶嵌 enchant（符文 / 魂晶） */
export interface SocketMod {
  name: string
  textEn: string
  textCn: string | null
  textTw: string | null
  statId: string | null
}

export interface CraftClass {
  code: string
  /** 组内展示序（craft_class.group_code + sort） */
  group: string
  label: { en: string; cn: string; tw: string }
  prefix: CraftMod[]
  suffix: CraftMod[]
  desecrated: { prefix: CraftMod[]; suffix: CraftMod[] }
  corrupted: CraftMod[]
  essence: EssenceMod[]
  socketable: SocketMod[]
}

/** 家族标题人工覆盖（family → cn/tw） */
export type CraftFamilyLabels = Record<string, { cn: string; tw: string }>
/** 通货英文名 → 三语（合并 modifier/craft-data/manual） */
export type CraftCurrencyAlias = Record<string, { cn: string | null; tw: string | null }>
/** 通货英文名 → 游戏内表述三语（poe2db/poe2wiki tooltip 原文，来自 currency_effect 表） */
export type CraftCurrencyEffects = Record<string, { en: string | null; cn: string | null; tw: string | null }>
/** 通货英文名 → 官方图标相对路径（web.poecdn.com，来自 currency 表 image 列） */
export type CraftCurrencyImages = Record<string, string>
/** 真实权重：base → gen → tmplKey → [T1,T2,...] */
export type CraftWeights = Record<string, Record<string, Record<string, number[]>>>
/** 互斥组：归一化模板键的二维数组 */
export type CraftExclusions = string[][]
/** 词条 tag：byStat（trade hash）/ byFamily */
export interface CraftTags {
  byStat: Record<string, string[]>
  byFamily: Record<string, string[]>
}

/**
 * 做装通货机制参数行（game.db craft_currency 表，列一一对应）。
 * solver（catalog/omens）唯一数据源：注入后派生崇高/混沌缩池、遗骨变体、定向预兆等。
 * effect/图标等文本域不在此表（由 currency_effect/currency 表承载）。
 */
export interface CraftCurrencyRow {
  id: string
  name_en: string
  name_cn: string | null
  name_tw: string | null
  category: string
  subtype: string | null
  /** 是否确定性效果（1/0/NULL=源缺省） */
  deterministic: boolean | null
  /** 适用稀有度枚举（normal/magic/rare/unique/any），NULL=不限 */
  rarity_pre: string[] | null
  slot: string | null
  min_mod_level: number | null
  /** 定向预兆方向：prefix/suffix/homogenising，NULL=非定向 */
  direction: string | null
  since_version: string | null
  confidence: string | null
}

/** 做装区块 */
export interface CraftData {
  version: string
  classes: CraftClass[]
  weights: CraftWeights
  exclusions: CraftExclusions
  tags: CraftTags
  familyLabels: CraftFamilyLabels
  currencyAlias: CraftCurrencyAlias
  /** 通货英文名 → 游戏内表述三语（做装方案 tip 用） */
  currencyEffects: CraftCurrencyEffects
  /** 通货英文名 → 官方图标相对路径（做装方案通货图标用） */
  currencyImages: CraftCurrencyImages
}

/** 运行时全量游戏数据（main 组装、IPC 传给 renderer） */
export interface GameData {
  modifier: ModifierData
  craft: CraftData
  /** 做装通货机制参数（game.db craft_currency 表）；renderer/worker 注入 craft-solver */
  craftCurrencies: CraftCurrencyRow[]
  /** 内置异界八机制策略数据（game.db atlas_payload 表，随 GameData 一并加载） */
  atlas: AtlasStrategyData
  meta: Record<string, string>
}
