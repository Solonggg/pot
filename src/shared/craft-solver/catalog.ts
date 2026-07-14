/**
 * 声明式货币 catalog（design §6.1）：崇高石变体的缩池阈值从 game.db craft_currency 的
 * `min_mod_level` 列派生（单一事实来源，与 poe2wiki/poe2db 官方核对数据一致），
 * propagators/guaranteed 读取而非各自硬编码（消除重复魔数）。
 * 数据经 initCraftCurrencies(rows) 注入后由 initCatalog 算出；未 init 访问导出常量即抛错。
 * author: wangjie
 */
import type { CraftCurrencyRow } from '@shared/gamedb/types'
import { uninitProxy } from './uninit'

export interface ExaltVariant { name: string; minModLevel: number }

/**
 * 崇高石变体的 min_mod_level（高阶池下限：只在 required_ilvl ≥ 此值的高阶词缀池新增）。
 * 来源：craft_currency 崇高变体的 min_mod_level（Exalted=0 / Greater=35 / Perfect=50，poe2wiki 确证）。
 */
export let EXALT_VARIANTS: ExaltVariant[] = uninitProxy<ExaltVariant[]>('EXALT_VARIANTS')

/** 完美崇高 min_mod_level（= EXALT_VARIANTS 中 Perfect 变体），guaranteed 缩池用 */
export let PERFECT_EXALT_MIN_LEVEL = 0

/** 带 floor 的高阶崇高变体（供 propagators 缩池），排除基础 Exalted（minModLevel=0 不缩池） */
export let EXALT_FLOORS: { name: string; floor: number }[] = uninitProxy<{ name: string; floor: number }[]>('EXALT_FLOORS')

/** 混沌石变体（Greater/Perfect Chaos Orb，min_mod_level 只约束加词；poe2db 核实 35/50），同源派生 */
export let CHAOS_FLOORS: { name: string; floor: number }[] = uninitProxy<{ name: string; floor: number }[]>('CHAOS_FLOORS')

// —— 深渊遗骨（亵渎）缩池 ——
// Ancient 档遗骨保底「最低词缀等级 40」(poe2db property `data-keyword="BetterCurrencyMinimumLevel"`=40)：
// 灵魂之井揭示时只从 mod.ilvl≥40 的池抽，剔除大量低阶普通词、提高揭示出高阶词的概率。
// 与 EXALT_FLOORS 同构：floor 从 bones.json 的 min_mod_level 派生（单一事实来源），Preserved 视 floor=0。

/** 骨骼部位（poe2db：jawbone=武器/箭袋 rib=护甲 collarbone=首饰 cranium=珠宝 vertebrae=地图石） */
export type BonePart = 'jawbone' | 'rib' | 'collarbone' | 'cranium' | 'vertebrae'

// 物品类目 code → 骨骼部位（propagators/guaranteed/mdp cost 共用，单一事实来源，消除各处重复表）
const BONE_ARMOUR = new Set(['Buckler', 'Focus', 'Shield', 'Helmet', 'Body Armour', 'Gloves', 'Boots'])
const BONE_JEWELLERY = new Set(['Amulet', 'Ring', 'Belt', 'Talisman'])
const BONE_JEWEL = new Set(['Ruby', 'Emerald', 'Sapphire', 'Diamond', 'Time-Lost Ruby', 'Time-Lost Emerald', 'Time-Lost Sapphire', 'Time-Lost Diamond'])
const BONE_MAP = new Set(['Waystone Low', 'Waystone Mid', 'Waystone Top'])

/** 物品类目 → 遗骨部位；默认武器/箭袋 = jawbone */
export function bonePartFor(baseCode: string): BonePart {
  if (BONE_ARMOUR.has(baseCode)) return 'rib'
  if (BONE_JEWELLERY.has(baseCode)) return 'collarbone'
  if (BONE_JEWEL.has(baseCode)) return 'cranium'
  if (BONE_MAP.has(baseCode)) return 'vertebrae'
  return 'jawbone'
}

/** 领主系预兆（保证专属词）只对武器/饰品亵渎生效（poe2db 原文），即部位 jawbone/collarbone */
export function boneLichOk(baseCode: string): boolean {
  const p = bonePartFor(baseCode)
  return p === 'jawbone' || p === 'collarbone'
}

export interface BoneVariant { name: string; part: BonePart; subtype: string; floor: number }

const bonePartByName = (nameEn: string): BonePart | null =>
  /Jawbone$/.test(nameEn) ? 'jawbone'
    : /Rib$/.test(nameEn) ? 'rib'
      : /Collarbone$/.test(nameEn) ? 'collarbone'
        : /Cranium$/.test(nameEn) ? 'cranium'
          : /Vertebrae$/.test(nameEn) ? 'vertebrae' : null

/** craft_currency 全部 bone 条目 → 变体（min_mod_level 缺省 0；部位由 name_en 后缀判定），单一事实来源 */
export let BONE_VARIANTS: BoneVariant[] = uninitProxy<BoneVariant[]>('BONE_VARIANTS')

/** 带 floor 的遗骨变体（Ancient 档，min_mod_level>0），与 EXALT_FLOORS/CHAOS_FLOORS 并列 */
export let BONE_FLOORS: BoneVariant[] = uninitProxy<BoneVariant[]>('BONE_FLOORS')

/** 由 initCraftCurrencies 调用：从 craft_currency 行算出崇高/混沌缩池与遗骨变体。 */
export function initCatalog(rows: CraftCurrencyRow[]): void {
  EXALT_VARIANTS = rows
    .filter((c) => c.name_en.endsWith('Exalted Orb'))
    .map((c) => ({ name: c.name_en, minModLevel: c.min_mod_level ?? 0 }))
    .sort((a, b) => a.minModLevel - b.minModLevel)
  PERFECT_EXALT_MIN_LEVEL = EXALT_VARIANTS.find((v) => v.name === 'Perfect Exalted Orb')!.minModLevel
  EXALT_FLOORS = EXALT_VARIANTS.filter((v) => v.minModLevel > 0).map((v) => ({ name: v.name, floor: v.minModLevel }))
  CHAOS_FLOORS = rows
    .filter((c) => c.name_en.endsWith('Chaos Orb') && (c.min_mod_level ?? 0) > 0)
    .map((c) => ({ name: c.name_en, floor: c.min_mod_level! }))
    .sort((a, b) => a.floor - b.floor)
  BONE_VARIANTS = rows
    .filter((c) => c.category === 'bone' && bonePartByName(c.name_en) != null)
    .map((c) => ({ name: c.name_en, part: bonePartByName(c.name_en)!, subtype: c.subtype ?? '', floor: c.min_mod_level ?? 0 }))
  BONE_FLOORS = BONE_VARIANTS.filter((v) => v.floor > 0)
}

/**
 * 某物品类目下做装模拟可用的遗骨变体，按 floor 升序（Preserved floor=0 打头，Ancient floor=40 其后）。
 * 只取 Preserved/Ancient：Gnawed 有 ilvl≤64 上限（战役期，不建模）；珠宝(Cranium)/地图石(Vertebrae) 只有 Preserved。
 */
export function bonesForBase(baseCode: string): BoneVariant[] {
  const part = bonePartFor(baseCode)
  return BONE_VARIANTS
    .filter((v) => v.part === part && (v.subtype === 'Preserved' || v.subtype === 'Ancient'))
    .sort((a, b) => a.floor - b.floor)
}
