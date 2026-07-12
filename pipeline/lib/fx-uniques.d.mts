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
  report: {
    total: number
    ok: number
    skipped: number
    failCount: number
    fails: Array<Record<string, unknown>>
    fetch: { cacheHits: number; fetches: number; listCacheHits: number }
  }
}

export declare function buildUniqueDetailsData(opts: BuildDetailsOptions): Promise<BuildDetailsResult>
