/**
 * 定向预兆方向的单一事实来源（single source of truth）。
 * 从 craft-data/omens.json 的 `direction` 字段派生（prefix=Sinistral=前缀，suffix=Dextral=后缀），
 * 与 poe2wiki/poe2db 官方核对数据一致；避免历史上 propagators 与 guaranteed 各写一遍发生漂移。
 *
 * 已查证（PoE2 官方机制）：Sinistral = 左 = 前缀(prefix)，Dextral = 右 = 后缀(suffix)。
 * author: wangjie
 */
import omensData from '../craft-data/omens.json'

type Gen = 'prefix' | 'suffix'
const omens = omensData.currencies as Array<{ name_en: string; direction?: string }>

/** 按预兆种类（Exaltation/Crystallisation…）取该系的左右手预兆英文名 */
const pair = (kind: string): Record<Gen, string> => {
  const p = omens.find((c) => c.direction === 'prefix' && c.name_en.endsWith(kind))
  const s = omens.find((c) => c.direction === 'suffix' && c.name_en.endsWith(kind))
  if (!p || !s) throw new Error(`craft-data omens 缺 ${kind} 的定向预兆`)
  return { prefix: p.name_en, suffix: s.name_en }
}

/** 崇高石定向预兆：只在指定一侧按权重新增词缀 */
export const OMEN_EXALT: Record<Gen, string> = pair('Exaltation')

/** 结晶（完美精髓配套）定向预兆：只删除指定一侧的词缀，保护另一侧 */
export const OMEN_CRYSTAL: Record<Gen, string> = pair('Crystallisation')

/** 该侧定向预兆对应的「手别」文案（前缀=左手 Sinistral，后缀=右手 Dextral） */
export const OMEN_HAND: Record<Gen, string> = { prefix: '左', suffix: '右' }

/** 同化预兆：崇高石只新增与现有词缀「同 tag」的词，缩小词池、提高命中(design §2.7) */
export const OMEN_HOMOGENISING = omens.find((c) => c.name_en === 'Omen of Homogenising Exaltation')!.name_en

// —— 2026-07 预兆全集接入（poe2db 逐条核实，三语名在 omens.json）——
/** 混沌石删词定向（抹除）：只删指定一侧 */
export const OMEN_ERASE: Record<Gen, string> = pair('Erasure')
/** 湮灭定向（废止）：只删指定一侧 */
export const OMEN_ANNUL: Record<Gen, string> = pair('Annulment')
/** 富豪定向（加冕）：只加指定一侧 */
export const OMEN_CROWN: Record<Gen, string> = pair('Coronation')
/** 点金定向（炼金）：指定一侧词缀数拉满 */
export const OMEN_ALCH: Record<Gen, string> = pair('Alchemy')
/** 亵渎定向（死灵术）：亵渎只加指定一侧 */
export const OMEN_NECRO: Record<Gen, string> = pair('Necromancy')
/** 单个预兆名：从 omens.json 校验存在后导出（防数据漂移，名字以 craft-data 为单一事实来源） */
const one = (name: string): string => {
  const c = omens.find((x) => x.name_en === name)
  if (!c) throw new Error(`craft-data omens 缺 ${name}`)
  return c.name_en
}
/** 盛大提升之兆：崇高一次加 2 词 */
export const OMEN_GREATER_EXALT = one('Omen of Greater Exaltation')
/** 削切之兆：混沌石删除改为「删 modifier level 最低的词」 */
export const OMEN_WHITTLE = one('Omen of Whittling')
/** 大幅废止之兆：湮灭一次删 2 条 */
export const OMEN_GREATER_ANNUL = one('Omen of Greater Annulment')
/** 均匀加冕之兆：富豪只加与现有词同 tag 的词 */
export const OMEN_HOMO_CROWN = one('Omen of Homogenising Coronation')
/** 深渊回响之兆：亵渎揭示选项可重掷一次 */
export const OMEN_ECHOES = one('Omen of Abyssal Echoes')
/** 亵渎保证专属词预兆：Ulaman=领主 / Amanamu=诸侯 / Kurgal=黑血者（仅武器/饰品） */
export const OMEN_LICH: Record<string, string> = {
  "Ulaman's": one('Omen of the Sovereign'),
  "Amanamu's": one('Omen of the Liege'),
  "Kurgal's": one('Omen of the Blackblooded'),
}
