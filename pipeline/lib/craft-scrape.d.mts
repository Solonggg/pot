/** 类型声明：pipeline/lib/craft-scrape.mjs（供 src/main 运行时 craft 域 import）。author: wangjie */

export declare const BASES: string[]
export declare const CLS_OVERRIDE: Record<string, string>
export declare const VARIANTS: string[]
export declare function extractAllPools(html: string): Array<{ cls: string; key: string; mods: unknown[] }>
export declare function cleanStr(s: string): string
export declare function normKey(s: string): string

export interface AggregateCraftOptions {
  targets: string[]
  fetchPage: (page: string) => Promise<string | null>
  statId: (textEn: string) => string | null
  onPage?: (info: { done: number; total: number; base: string }) => void
  log?: (msg: string) => void
}

export interface AggregateCraftResult {
  /** craft.json 同形状 classes 对象（writeCraftDb 入参 craftObj.classes）。 */
  classes: Record<string, unknown>
  classCounts: Record<string, { normal: number; desecrated: number; corrupted: number; essence: number; socketable: number }>
  statTotal: number
  statLinked: number
  unmappedClasses: string[]
}

export declare function aggregateCraftClasses(opts: AggregateCraftOptions): Promise<AggregateCraftResult>
