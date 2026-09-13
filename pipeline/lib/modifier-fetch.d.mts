/** 类型声明：pipeline/lib/modifier-fetch.mjs（供 src/main 运行时同步 import）。author: wangjie */

export declare const UA: string
export declare const EN_BASE: string
export declare const TW_BASE: string
export declare const ENDPOINTS: string[]

/** 五端点 EN+TW 原始 JSON（键 en_<ep> / tw_<ep>）。 */
export type ModifierRaw = Record<string, unknown>

export interface FetchModifierOptions {
  fetchImpl?: typeof fetch
  ua?: string
  onEndpoint?: (info: { ep: string; lang: 'en' | 'tw'; done: number; total: number }) => void
}

export declare function fetchModifierEndpoints(opts?: FetchModifierOptions): Promise<ModifierRaw>

/** 官方联盟行（trade2 /data/leagues 透视结果）。 */
export interface LeagueRow {
  id: string
  realm: string
  text: string
}

export declare function fetchLeagues(opts?: { fetchImpl?: typeof fetch; ua?: string }): Promise<LeagueRow[]>
