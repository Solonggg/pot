/**
 * 声明式货币 catalog（design §6.1）：崇高石变体的缩池阈值从 craft-data/orbs.json 的
 * `min_mod_level` 字段派生（单一事实来源，与 poe2wiki/poe2db 官方核对数据一致），
 * propagators/guaranteed 读取而非各自硬编码（消除重复魔数）。
 * author: wangjie
 */
import orbsData from '../craft-data/orbs.json'

/**
 * 崇高石变体的 min_mod_level（高阶池下限：只在 required_ilvl ≥ 此值的高阶词缀池新增）。
 * 来源：craft-data 崇高变体的 min_mod_level（Exalted=0 / Greater=35 / Perfect=50，poe2wiki 确证）。
 */
export const EXALT_VARIANTS = (orbsData.currencies as Array<{ name_en: string; min_mod_level?: number }>)
  .filter((c) => c.name_en.endsWith('Exalted Orb'))
  .map((c) => ({ name: c.name_en, minModLevel: c.min_mod_level ?? 0 }))
  .sort((a, b) => a.minModLevel - b.minModLevel)

/** 完美崇高 min_mod_level（= EXALT_VARIANTS 中 Perfect 变体），guaranteed 缩池用 */
export const PERFECT_EXALT_MIN_LEVEL = EXALT_VARIANTS.find((v) => v.name === 'Perfect Exalted Orb')!.minModLevel

/** 带 floor 的高阶崇高变体（供 propagators 缩池），排除基础 Exalted（minModLevel=0 不缩池） */
export const EXALT_FLOORS: { name: string; floor: number }[] = EXALT_VARIANTS
  .filter((v) => v.minModLevel > 0)
  .map((v) => ({ name: v.name, floor: v.minModLevel }))

/** 混沌石变体（Greater/Perfect Chaos Orb，min_mod_level 只约束加词；poe2db 核实 35/50），同源派生 */
export const CHAOS_FLOORS: { name: string; floor: number }[] = (orbsData.currencies as Array<{ name_en: string; min_mod_level?: number }>)
  .filter((c) => c.name_en.endsWith('Chaos Orb') && (c.min_mod_level ?? 0) > 0)
  .map((c) => ({ name: c.name_en, floor: c.min_mod_level! }))
  .sort((a, b) => a.floor - b.floor)
