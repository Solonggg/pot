/** 类型声明：pipeline/lib/lexicon-fetch.mjs（供 src/main 运行时同步 import）。author: wangjie */

export declare const UA: string
export declare const EN_BASE: string
export declare const TW_BASE: string
export declare const ENDPOINTS: string[]

/** 五端点 EN+TW 原始 JSON（键 en_<ep> / tw_<ep>）。 */
export type LexiconRaw = Record<string, unknown>

export interface FetchLexiconOptions {
  fetchImpl?: typeof fetch
  ua?: string
  onEndpoint?: (info: { ep: string; lang: 'en' | 'tw'; done: number; total: number }) => void
}

export declare function fetchLexiconEndpoints(opts?: FetchLexiconOptions): Promise<LexiconRaw>
