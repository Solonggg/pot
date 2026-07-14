/** 类型声明：pipeline/build-modifier/write-db.mjs（供 src/main 运行时同步 import writeModifierDb）。author: wangjie */

import type { ModifierJson } from '../lib/modifier-transform.d.mts'

/** node:sqlite DatabaseSync 的最小写侧接口（运行时由 sql.js 适配器 db-writer.ts 实现同形状）。 */
export interface WritableDbLike {
  exec(sql: string): unknown
  prepare(sql: string): {
    run(...params: unknown[]): { changes: number }
    get(...params: unknown[]): Record<string, unknown> | undefined
  }
}

export interface WriteModifierStat {
  statGroups: number
  statBase: number
  statTags: number
  items: number
  currencies: number
  filters: number
  filterOptions: number
  leagues: number
  alias: number
  effects: number
}

export declare function writeModifierDb(
  db: WritableDbLike,
  modifierObj: ModifierJson,
  craftCurrencyNames?: Record<string, { cn: string; tw: string }>,
  craftCurrencyEffects?: Record<string, { en: string | null; cn: string | null; tw: string | null; source: string }>,
  opts?: { createSchema?: boolean }
): WriteModifierStat

export declare const EXTRA_CUR_MANUAL: Record<string, { cn: string; tw: string }>
