/** 类型声明：pipeline/lib/fx-gems.mjs（供 src/main datasync gamedetails 域 import）。author: wangjie */

export interface FetchTextResult {
  text: string
  cached: boolean
}

export interface BuildGemDetailsOptions {
  fetchText: (url: string) => Promise<FetchTextResult>
  pool: <T, R>(items: T[], worker: (item: T, idx: number) => Promise<R>) => Promise<R[]>
  onProgress?: (info: { done: number; total: number }) => void
}

export interface BuildGemDetailsResult {
  gems: unknown[]
  activeGems: unknown[]
  supportGems: unknown[]
  details: Record<string, unknown>
  iconUrls: Set<string>
  hoverUrls: Set<string>
  parseFail: Array<{ id: string; lang: string }>
  listCacheHits: number
  spiritCached: boolean
  supportCacheHits: number
  detailCacheHits: number
  detailFetches: number
}

export declare function buildGemDetails(opts: BuildGemDetailsOptions): Promise<BuildGemDetailsResult>
