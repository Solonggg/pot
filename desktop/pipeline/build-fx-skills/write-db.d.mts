/** 类型声明：pipeline/build-fx-skills/write-db.mjs（供 src/main datasync gamedetails 域 import）。author: wangjie */

/** node:sqlite DatabaseSync 的最小写侧接口（运行时由 sql.js 适配器 db-writer.ts 实现同形状）。 */
export interface FxWritableDb {
  exec(sql: string): unknown
  prepare(sql: string): { run(...params: unknown[]): { changes: number } }
}

export interface WriteDetailOptions {
  skipSearchKeys?: boolean
}

export declare function writeFxSkills(db: FxWritableDb, skills: unknown[]): number
export declare function writeFxGemDetails(
  db: FxWritableDb,
  details: Record<string, unknown>,
  colorByGem?: Record<string, string>,
  opts?: WriteDetailOptions
): number
export declare function writeCurrencyDetails(
  db: FxWritableDb,
  details: Record<string, unknown>,
  opts?: WriteDetailOptions
): number
export declare function writeUniqueDetails(
  db: FxWritableDb,
  details: Record<string, unknown>,
  opts?: WriteDetailOptions
): number
