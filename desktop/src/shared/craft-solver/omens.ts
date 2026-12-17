/**
 * 定向预兆常量（single source of truth）。
 * 行为规则在 behaviors/*.ts 手写，本文件是配套的预兆名/方向参数——机制参数随代码走，
 * 不再经 game.db 表注入；避免历史上 propagators 与 guaranteed 各写一遍发生漂移。
 *
 * 出处：poe2wiki/poe2db 官方核对——Sinistral = 左 = 前缀(prefix)，Dextral = 右 = 后缀(suffix)。
 * author: wangjie
 */

type Gen = 'prefix' | 'suffix'

/** 崇高石定向预兆：只在指定一侧按权重新增词缀 */
export const OMEN_EXALT: Record<Gen, string> = {
  prefix: 'Omen of Sinistral Exaltation',
  suffix: 'Omen of Dextral Exaltation'
}
/** 结晶（完美精髓配套）定向预兆：只删除指定一侧的词缀，保护另一侧 */
export const OMEN_CRYSTAL: Record<Gen, string> = {
  prefix: 'Omen of Sinistral Crystallisation',
  suffix: 'Omen of Dextral Crystallisation'
}
/** 同化预兆：崇高石只新增与现有词缀「同 tag」的词，缩小词池、提高命中(design §2.7) */
export const OMEN_HOMOGENISING = 'Omen of Homogenising Exaltation'
/** 混沌石删词定向（抹除）：只删指定一侧 */
export const OMEN_ERASE: Record<Gen, string> = {
  prefix: 'Omen of Sinistral Erasure',
  suffix: 'Omen of Dextral Erasure'
}
/** 湮灭定向（废止）：只删指定一侧 */
export const OMEN_ANNUL: Record<Gen, string> = {
  prefix: 'Omen of Sinistral Annulment',
  suffix: 'Omen of Dextral Annulment'
}
/** 富豪定向（加冕）：只加指定一侧 */
export const OMEN_CROWN: Record<Gen, string> = {
  prefix: 'Omen of Sinistral Coronation',
  suffix: 'Omen of Dextral Coronation'
}
/** 点金定向（炼金）：指定一侧词缀数拉满 */
export const OMEN_ALCH: Record<Gen, string> = {
  prefix: 'Omen of Sinistral Alchemy',
  suffix: 'Omen of Dextral Alchemy'
}
/** 亵渎定向（死灵术）：亵渎只加指定一侧 */
export const OMEN_NECRO: Record<Gen, string> = {
  prefix: 'Omen of Sinistral Necromancy',
  suffix: 'Omen of Dextral Necromancy'
}
/** 盛大提升之兆：崇高一次加 2 词 */
export const OMEN_GREATER_EXALT = 'Omen of Greater Exaltation'
/** 削切之兆：混沌石删除改为「删 modifier level 最低的词」 */
export const OMEN_WHITTLE = 'Omen of Whittling'
/** 大幅废止之兆：湮灭一次删 2 条 */
export const OMEN_GREATER_ANNUL = 'Omen of Greater Annulment'
/** 均匀加冕之兆：富豪只加与现有词同 tag 的词 */
export const OMEN_HOMO_CROWN = 'Omen of Homogenising Coronation'
/** 深渊回响之兆：亵渎揭示选项可重掷一次 */
export const OMEN_ECHOES = 'Omen of Abyssal Echoes'
/** 光明之兆：湮灭石只移除亵渎词缀，用于亵渎未出目标时的清洗重洗 */
export const OMEN_LIGHT = 'Omen of Light'
/** 亵渎保证专属词预兆：前缀 Ulaman's/Amanamu's/Kurgal's 与后缀 of Ulaman/of Amanamu/of Kurgal（仅武器/饰品） */
export const OMEN_LICH: Record<string, string> = {
  "Ulaman's": 'Omen of the Sovereign',
  'of Ulaman': 'Omen of the Sovereign',
  "Amanamu's": 'Omen of the Liege',
  'of Amanamu': 'Omen of the Liege',
  "Kurgal's": 'Omen of the Blackblooded',
  'of Kurgal': 'Omen of the Blackblooded'
}
