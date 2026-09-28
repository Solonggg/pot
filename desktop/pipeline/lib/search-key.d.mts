/** 类型声明：pipeline/lib/search-key.mjs。author: wangjie */

export declare function normalizeForMatch(input: string): string
export declare function initials(text: string): string[]
export declare function buildSearchKey(en: string | null, cnList: (string | null)[], twList: (string | null)[]): string
export declare function fillSearchKeys(db: unknown): Record<string, number>
