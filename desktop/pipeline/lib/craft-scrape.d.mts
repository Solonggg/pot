/** 类型声明：pipeline/lib/craft-scrape.mjs（供 src/main 运行时 craft 域 import）。author: wangjie */

export declare const BASES: string[]
export declare const CLS_OVERRIDE: Record<string, string>
export declare const VARIANTS: string[]
export declare function extractAllPools(html: string): Array<{ cls: string; key: string; mods: unknown[] }>
export declare function cleanStr(s: string): string
export declare function poolTitles(html: string): Record<string, string>
export declare function normKey(s: string): string
export declare function canonicalCraftStatId(id: string | null, classCode?: string): string | null
export declare function createCraftStatResolver(statRows: Array<{ id: string; text_en: string }>): (textEn: string, classCode?: string) => string | null
export declare function alignPageText(usBlocks: Array<{ key: string; mods: unknown[] }>, locBlocks: Array<{ key: string; mods: unknown[] }>, into: Map<string, string>): number

export interface AggregateCraftOptions {
  targets: string[]
  fetchPage: (page: string) => Promise<string | null>
  /** 抓同名 poe2db 简中页；给了才产出 textCn */
  fetchPageCn?: (page: string) => Promise<string | null>
  /** 抓同名 poe2db 繁中页；给了才补池名繁中 */
  fetchPageTw?: (page: string) => Promise<string | null>
  statId: (textEn: string, classCode?: string) => string | null
  onPage?: (info: { done: number; total: number; base: string }) => void
  log?: (msg: string) => void
}

export interface AggregateCraftResult {
  /** craft.json 同形状 classes 对象（writeCraftDb 入参 craftObj.classes）。 */
  classes: Record<string, unknown>
  classCounts: Record<string, { normal: number; desecrated: number; corrupted: number; essence: number; socketable: number; extra: number }>
  statTotal: number
  statLinked: number
  unmappedClasses: string[]
  /** 词条 tag（poe2db 逐条 fossil_no 聚合）：byFamily=family(join'+')→tag 并集；byStat=bare 数字 hash→tag 并集。 */
  tags: { byStat: Record<string, string[]>; byFamily: Record<string, string[]> }
  /** 真实权重（poe2db 变体页维度 DropChance）：{ 变体基底: { gen: { 归一化模板: [T1w,T2w,...] } } }。 */
  weights: Record<string, Record<string, Record<string, number[]>>>
  /** 英文词缀文本 → poe2db 简中原文（按池块与下标对齐） */
  textCn: Record<string, string>
  /** 页面上出现过的词缀池及三语标题，按页面顺序 */
  pools: CraftPoolTitle[]
}

export interface CraftPoolTitle {
  pool: string
  sort: number
  en: string
  cn: string | null
  tw: string | null
}

export declare function aggregateCraftClasses(opts: AggregateCraftOptions): Promise<AggregateCraftResult>
