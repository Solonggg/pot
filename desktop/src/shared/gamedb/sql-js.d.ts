/**
 * sql.js 最小类型声明（无官方 @types/sql.js）。仅覆盖本项目用到的只读 API：
 * initSqlJs({wasmBinary}) → SqlJsStatic；new Database(bytes) → exec / close。
 * author: wangjie
 */
declare module 'sql.js' {
  type SqlValue = string | number | Uint8Array | null
  interface QueryExecResult {
    columns: string[]
    values: SqlValue[][]
  }
  interface Database {
    exec(sql: string): QueryExecResult[]
    close(): void
  }
  interface SqlJsStatic {
    Database: new (data?: ArrayLike<number> | Buffer | null) => Database
  }
  interface InitSqlJsConfig {
    wasmBinary?: ArrayLike<number> | Buffer
    locateFile?: (file: string) => string
  }
  export default function initSqlJs(config?: InitSqlJsConfig): Promise<SqlJsStatic>
}
