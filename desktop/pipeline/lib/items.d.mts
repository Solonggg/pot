/** 类型声明：pipeline/lib/items.mjs（供 src/main datasync 物品图鉴域 import）。author: wangjie */

export interface FetchTextResult {
  text: string
  cached: boolean
}

/** UI 大类分组 → poe2db 分类 slug 列表。 */
export declare const CLASS_GROUPS: Record<string, string[]>
/** 合法 group 值域。 */
export declare const GROUPS: string[]

export declare function parseItemPage(
  html: string
): Map<string, { name: string; icon?: string; lines: unknown[] }>

export interface BuildItemDetailsOptions {
  fetchText: (url: string) => Promise<FetchTextResult>
  pool: <T, R>(items: T[], worker: (item: T, idx: number) => Promise<R>) => Promise<R[]>
  onProgress?: (info: { done: number; total: number; cls: string }) => void
  log?: (msg: string) => void
}

/** 单物品条目：结构化键 + 三语 tooltip（{name, lines}）。icon 在本模块内为 CDN URL。 */
export interface ItemEntry {
  cls: string
  group: string
  icon?: string
  en: { name: string; lines: unknown[] }
  cn?: { name: string; lines: unknown[] }
  tw?: { name: string; lines: unknown[] }
}

export interface BuildItemDetailsResult {
  items: Record<string, ItemEntry>
  iconUrls: Set<string>
  emptyClasses: string[]
  fetchErrors: Array<{ cls: string; lang: string; msg: string }>
  /** parsed = 物品区解析数（去重前），expected = 页面标注的「/N」 */
  perClass: Array<{ cls: string; group: string; count: number; label?: string; parsed: number; expected: number | null }>
  crossClassDup: number
  cnJoined: number
  twJoined: number
  /** 详情补抓统计（列表页零行物品逐详情页补 popup）。 */
  backfill: { attempted: number; filled: number; stillEmpty: number; failSample: string[] }
  listCacheHits: number
  listFetches: number
}

export declare function buildItemDetails(opts: BuildItemDetailsOptions): Promise<BuildItemDetailsResult>
