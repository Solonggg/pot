/** 类型声明：pipeline/build-items/write-db.mjs（供 src/main datasync 物品图鉴域 import）。author: wangjie */

/** node:sqlite DatabaseSync 的最小写侧接口（运行时由 sql.js 适配器 db-writer.ts 实现同形状）。 */
export interface ItemWritableDb {
  exec(sql: string): unknown
  prepare(sql: string): { run(...params: unknown[]): { changes: number } }
}

export declare function writeItemDetails(db: ItemWritableDb, items: Record<string, unknown>): number
