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
