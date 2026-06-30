/**
 * 定向预兆方向的单一事实来源（single source of truth）。
 * 历史上 prefix/suffix ↔ Sinistral/Dextral 的映射在 propagators 与 guaranteed 各写一遍并发生漂移，
 * 导致两套求解器对同一目标给出相反的预兆建议。此处统一定义，杜绝再次分叉。
 *
 * 已查证（PoE2 官方机制）：Sinistral = 左 = 前缀(prefix)，Dextral = 右 = 后缀(suffix)。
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

/** 该侧定向预兆对应的「手别」文案（前缀=左手 Sinistral，后缀=右手 Dextral） */
export const OMEN_HAND: Record<Gen, string> = { prefix: '左', suffix: '右' }

/** 同化预兆：崇高石只新增与现有词缀「同 tag」的词，缩小词池、提高命中(design §2.7) */
export const OMEN_HOMOGENISING = 'Omen of Homogenising Exaltation'
