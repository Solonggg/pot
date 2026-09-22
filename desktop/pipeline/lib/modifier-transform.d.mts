/** 类型声明：pipeline/lib/modifier-transform.mjs（供 src/main 运行时同步 import）。author: wangjie */

export declare const TAG_RULES: Array<[string, RegExp]>
export declare function semanticTags(textEn: string): string[]

/** poe2db 三语词典项（EN 显示名 → 三语）。 */
export interface DictEntry {
  cn: string | null
  tw: string | null
}

export interface TransformOptions {
  cn?: (text: string | null) => string | null
  dictName?: Map<string, DictEntry>
  dictType?: Map<string, DictEntry>
  version?: string
}

/** modifier.json 同形状对象（writeModifierDb 入参）。 */
export interface ModifierJson {
  version: string
  statGroups: Array<{ id: string; en: string; tw: string | null; cn: string | null }>
  stats: unknown[][]
  filters: unknown[]
  currencies: unknown[]
  items: unknown[][]
  leagues: Array<{ id: string; realm: string; text: string }>
}

export interface TransformStats {
  version: string
  statTotal: number
  statTwHit: number
  itemTotal: number
  itemAligned: number
  filterTotal: number
  staticTotal: number
  unalignedCats: Array<{ category: string; en: number; tw: number }>
  missingSample: Array<{ id: string; text_en: string }>
  leagues: string[]
}

export declare function transformModifier(
  raw: Record<string, unknown>,
  options?: TransformOptions
): { modifierJson: ModifierJson; terms: Array<{ en: string; tw: string | null; cn: string | null }>; stats: TransformStats }
