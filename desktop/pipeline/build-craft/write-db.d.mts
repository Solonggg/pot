/** 类型声明：pipeline/build-craft/write-db.mjs（供 src/main datasync craft 域 import writeCraftDb）。author: wangjie */

/** node:sqlite DatabaseSync 的最小写侧接口（运行时由 sql.js 适配器 db-writer.ts 实现同形状，含 all）。 */
export interface CraftWritableDb {
  exec(sql: string): unknown
  prepare(sql: string): {
    run(...params: unknown[]): { changes: number }
    get(...params: unknown[]): Record<string, unknown> | undefined
    all(...params: unknown[]): Record<string, unknown>[]
  }
}

/** 附加数据（modifier_weight/exclusion/tag 三表源）：weights/tags=craft-scrape 聚合 poe2db；exclusions=本地互斥知识。 */
export interface CraftAux {
  weights: Record<string, Record<string, Record<string, number[]>>>
  exclusions: string[][]
  tags: { byStat?: Record<string, string[]>; byFamily?: Record<string, string[]> }
  /** 英文词缀文本 → poe2db 简中原文；给了就用它写 modifier.text_cn */
  textCn?: Record<string, string>
  /** 词缀池三语标题（modifier_pool 源）；没给时只按池名写英文 */
  pools?: { pool: string; sort: number; en: string; cn: string | null; tw: string | null }[]
}

export interface WriteCraftStat {
  classes: number
  mod: number
  essence: number
  socketable: number
  familyLabel: number
  weight: number
  exclusion: number
  tag: number
  modTotal: number
  modCn: number
  modTw: number
  essName: number
  essNameResolved: number
  cnPct: number
  twPct: number
}

export declare function writeCraftDb(
  db: CraftWritableDb,
  craftObj: { version?: string; builtAt?: string; classes?: Record<string, unknown> },
  aux: CraftAux
): WriteCraftStat

export declare const CRAFT_GROUPS: Array<{ group: string; codes: string[] }>
export declare const CLASS_LABELS: Record<string, [string, string]>
export declare const FAMILY_LABEL_OVERRIDE: Record<string, { cn: string; tw: string }>
export declare function normWeightKey(s: string): string
export declare function numUpperBound(textEn: string): number
