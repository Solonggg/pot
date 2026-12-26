/**
 * GameData 内存结构：sql.js 读 game.db 组装的运行时数据（词库域 + 做装域）。
 * 词库六区块保持旧 modifier.json 紧凑行形状（stats/items 紧凑行、statGroups/filters/currencies/leagues 对象），
 * 消费方（searchStats / mods.ts / items.ts）零改动。
 * craft 区块为 CraftClass[]（CraftMod 增 textCn/textTw）+ 社区数据 Map/Record。
 * author: wangjie
 */
import type { ModStatRow } from '../modifier'
import type { AtlasMarksData } from '../atlas-marks'
import type { AtlasNavCatalog } from '../atlas-nav'
import type { BuildsCatalog } from '../builds/types'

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
  /** 搜索串（三语、繁简互转与拼音首字母，已归一化；见 pipeline/lib/search-key.mjs） */
  searchKey: string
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

/** 除基础、渎灵、腐化外的其余词缀池（起源之树、探险符文、液化情感等，只进词缀库），按 poe2db 页面顺序 */
export interface CraftExtraPool {
  pool: string
  /** poe2db 页面三语标题，缺译为 null */
  title: { en: string; cn: string | null; tw: string | null }
  prefix: CraftMod[]
  suffix: CraftMod[]
  implicit: CraftMod[]
}

export interface CraftClass {
  code: string
  /** 组内展示序（craft_class.group_code + sort） */
  group: string
  label: { en: string; cn: string; tw: string }
  /** Schema v5 item_class 扩展元数据（旧 v4 库可缺省，读侧优雅回退） */
  craftable?: boolean
  tradeCategory?: string | null
  bonePart?: string | null
  rareCap?: number | null
  clsSlug?: string | null
  prefix: CraftMod[]
  suffix: CraftMod[]
  desecrated: { prefix: CraftMod[]; suffix: CraftMod[] }
  corrupted: CraftMod[]
  essence: EssenceMod[]
  socketable: SocketMod[]
  extra: CraftExtraPool[]
}

/** 家族标题人工覆盖（family → cn/tw） */
export type CraftFamilyLabels = Record<string, { cn: string; tw: string }>
/** 通货英文名 → 三语（合并 modifier/craft-data/manual） */
export type CraftCurrencyAlias = Record<string, { cn: string | null; tw: string | null }>
/** 通货英文名 → 游戏内表述三语（item_currency_detail.tt JSON 的 mod 行派生，poe2db 游戏内 tooltip 原文） */
export type CraftCurrencyEffects = Record<string, { en: string | null; cn: string | null; tw: string | null }>
/** 通货英文名 → 图标相对路径（poe2db 本地 icon 优先、官方 CDN market_image 回退） */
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
  /** 通货英文名 → 图标相对路径（poe2db 优先/CDN 回退；做装方案通货图标用） */
  currencyImages: CraftCurrencyImages
  /** 物品英文名 → 搜索串（item.search_key；同名多行合并去重） */
  itemSearchKeys: Record<string, string>
}

/** 运行时全量游戏数据（main 组装、IPC 传给 renderer） */
export interface GameData {
  modifier: ModifierData
  craft: CraftData
  /** 异界标记：可标记词缀池 + 岛屿传言（game.db atlas_mark_affix / expedition_rumour） */
  atlasMarks: AtlasMarksData
  /** 异界导航目录：PoE2 1.0 征服者招募兵种 + 玩家藏身处奖励三语词典 */
  atlasNav: AtlasNavCatalog
  /** 热门 Build：原型母版 + Standard/Season 双轨条目 + 预连接宝石与暗金元信息（Schema v6） */
  builds: BuildsCatalog
  meta: Record<string, string>
}
