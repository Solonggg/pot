/**
 * 声明式货币 catalog（design §6.1）：把货币的元数据抽成单一事实来源，
 * 新版本调参只动这里，propagators/guaranteed 读取而非各自硬编码（消除重复魔数）。
 * author: wangjie
 */

/**
 * 崇高石变体的 min_mod_level（高阶池下限：只在 required_ilvl ≥ 此值的高阶词缀池新增）。
 * 已确认(currency_configs.json @ POE2-PathOfCrafting)：Perfect=50；测试 fixture 的 75 是夹具非机制真值(design §13)。
 */
export const EXALT_VARIANTS = [
  { name: 'Exalted Orb', minModLevel: 0 },
  { name: 'Greater Exalted Orb', minModLevel: 35 },
  { name: 'Perfect Exalted Orb', minModLevel: 50 }
] as const

/** 完美崇高 min_mod_level（= EXALT_VARIANTS 中 Perfect 变体），guaranteed 缩池用 */
export const PERFECT_EXALT_MIN_LEVEL = EXALT_VARIANTS.find((v) => v.name === 'Perfect Exalted Orb')!.minModLevel

/** 带 floor 的高阶崇高变体（供 propagators 缩池），排除基础 Exalted（minModLevel=0 不缩池） */
export const EXALT_FLOORS: { name: string; floor: number }[] = EXALT_VARIANTS
  .filter((v) => v.minModLevel > 0)
  .map((v) => ({ name: v.name, floor: v.minModLevel }))
