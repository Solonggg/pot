/** 类型声明：pipeline/lib/fx-uniques.mjs（供 src/main datasync gamedetails 域 import）。author: wangjie */

export interface FetchTextResult {
  text: string
  cached: boolean
}

export interface BuildDetailsOptions {
  fetchText: (url: string) => Promise<FetchTextResult>
  pool: <T, R>(items: T[], worker: (item: T, idx: number) => Promise<R>) => Promise<R[]>
  log?: (msg: string) => void
  onProgress?: (info: { done: number; total: number }) => void
}

export interface BuildDetailsResult {
  details: Record<string, unknown>
  /** 暗金图标 CDN URL 集合（调用方下载并把 details[*].icon 由 URL 改写为本地文件名）。 */
  iconUrls: Set<string>
  report: {
    total: number
    ok: number
    skipped: number
    grpDist: Record<string, number>
    iconCount: number
    failCount: number
    fails: Array<Record<string, unknown>>
    fetch: { cacheHits: number; fetches: number; listCacheHits: number }
  }
}

export declare function buildUniqueDetailsData(opts: BuildDetailsOptions): Promise<BuildDetailsResult>
