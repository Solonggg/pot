/**
 * 定向预兆方向的单一事实来源（single source of truth）。
 * 从 game.db craft_currency 的 `direction` 列派生（prefix=Sinistral=前缀，suffix=Dextral=后缀），
 * 与 poe2wiki/poe2db 官方核对数据一致；避免历史上 propagators 与 guaranteed 各写一遍发生漂移。
 * 数据经 initCraftCurrencies(rows) 注入后由 initOmens 算出；未 init 访问 Record 型导出即抛错。
 *
 * 已查证（PoE2 官方机制）：Sinistral = 左 = 前缀(prefix)，Dextral = 右 = 后缀(suffix)。
 * author: wangjie
 */
import type { CraftCurrencyRow } from '@shared/gamedb/types'
import { uninitProxy } from './uninit'

type Gen = 'prefix' | 'suffix'

/** 崇高石定向预兆：只在指定一侧按权重新增词缀 */
export let OMEN_EXALT: Record<Gen, string> = uninitProxy<Record<Gen, string>>('OMEN_EXALT')
/** 结晶（完美精髓配套）定向预兆：只删除指定一侧的词缀，保护另一侧 */
export let OMEN_CRYSTAL: Record<Gen, string> = uninitProxy<Record<Gen, string>>('OMEN_CRYSTAL')
/** 该侧定向预兆对应的「手别」文案（前缀=左手 Sinistral，后缀=右手 Dextral），静态非数据派生 */
export const OMEN_HAND: Record<Gen, string> = { prefix: '左', suffix: '右' }
/** 同化预兆：崇高石只新增与现有词缀「同 tag」的词，缩小词池、提高命中(design §2.7) */
export let OMEN_HOMOGENISING = ''
/** 混沌石删词定向（抹除）：只删指定一侧 */
export let OMEN_ERASE: Record<Gen, string> = uninitProxy<Record<Gen, string>>('OMEN_ERASE')
/** 湮灭定向（废止）：只删指定一侧 */
export let OMEN_ANNUL: Record<Gen, string> = uninitProxy<Record<Gen, string>>('OMEN_ANNUL')
/** 富豪定向（加冕）：只加指定一侧 */
export let OMEN_CROWN: Record<Gen, string> = uninitProxy<Record<Gen, string>>('OMEN_CROWN')
/** 点金定向（炼金）：指定一侧词缀数拉满 */
export let OMEN_ALCH: Record<Gen, string> = uninitProxy<Record<Gen, string>>('OMEN_ALCH')
/** 亵渎定向（死灵术）：亵渎只加指定一侧 */
export let OMEN_NECRO: Record<Gen, string> = uninitProxy<Record<Gen, string>>('OMEN_NECRO')
/** 盛大提升之兆：崇高一次加 2 词 */
export let OMEN_GREATER_EXALT = ''
/** 削切之兆：混沌石删除改为「删 modifier level 最低的词」 */
export let OMEN_WHITTLE = ''
/** 大幅废止之兆：湮灭一次删 2 条 */
export let OMEN_GREATER_ANNUL = ''
/** 均匀加冕之兆：富豪只加与现有词同 tag 的词 */
export let OMEN_HOMO_CROWN = ''
/** 深渊回响之兆：亵渎揭示选项可重掷一次 */
export let OMEN_ECHOES = ''
/** 亵渎保证专属词预兆：Ulaman=领主 / Amanamu=诸侯 / Kurgal=黑血者（仅武器/饰品） */
export let OMEN_LICH: Record<string, string> = uninitProxy<Record<string, string>>('OMEN_LICH')

/** 由 initCraftCurrencies 调用：从 craft_currency 行按 direction/name_en 派生全部预兆常量。 */
export function initOmens(rows: CraftCurrencyRow[]): void {
  const omens = rows.filter((c) => c.category === 'omen')
  /** 按预兆种类（Exaltation/Crystallisation…）取该系的左右手预兆英文名 */
  const pair = (kind: string): Record<Gen, string> => {
    const p = omens.find((c) => c.direction === 'prefix' && c.name_en.endsWith(kind))
    const s = omens.find((c) => c.direction === 'suffix' && c.name_en.endsWith(kind))
    if (!p || !s) throw new Error(`craft_currency omens 缺 ${kind} 的定向预兆`)
    return { prefix: p.name_en, suffix: s.name_en }
  }
  /** 单个预兆名：校验存在后返回（防数据漂移，名字以 craft_currency 为单一事实来源） */
  const one = (name: string): string => {
    const c = omens.find((x) => x.name_en === name)
    if (!c) throw new Error(`craft_currency omens 缺 ${name}`)
    return c.name_en
  }

  OMEN_EXALT = pair('Exaltation')
  OMEN_CRYSTAL = pair('Crystallisation')
  OMEN_ERASE = pair('Erasure')
  OMEN_ANNUL = pair('Annulment')
  OMEN_CROWN = pair('Coronation')
  OMEN_ALCH = pair('Alchemy')
  OMEN_NECRO = pair('Necromancy')
  OMEN_HOMOGENISING = one('Omen of Homogenising Exaltation')
  OMEN_GREATER_EXALT = one('Omen of Greater Exaltation')
  OMEN_WHITTLE = one('Omen of Whittling')
  OMEN_GREATER_ANNUL = one('Omen of Greater Annulment')
  OMEN_HOMO_CROWN = one('Omen of Homogenising Coronation')
  OMEN_ECHOES = one('Omen of Abyssal Echoes')
  OMEN_LICH = {
    "Ulaman's": one('Omen of the Sovereign'),
    "Amanamu's": one('Omen of the Liege'),
    "Kurgal's": one('Omen of the Blackblooded')
  }
}
