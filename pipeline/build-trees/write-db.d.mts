/** 类型声明：pipeline/build-trees/write-db.mjs（供 src/main datasync 天赋树/异界树域 import）。author: wangjie */

/** node:sqlite DatabaseSync 的最小写侧接口（运行时由 sql.js 适配器 db-writer.ts 实现同形状）。 */
export interface TreeWritableDb {
  exec(sql: string): unknown
  prepare(sql: string): { run(...params: unknown[]): { changes: number } }
}

export declare function writeTreePayloads(
  db: TreeWritableDb,
  payloads: { passive: unknown; atlas: unknown }
): number
