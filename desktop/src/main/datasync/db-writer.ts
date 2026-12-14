/**
 * 运行时写库通道（应用内数据同步 · 第一阶段基建）。
 * Electron 33 = Node 20，主进程无 node:sqlite——运行时写 game.db 唯一可行路径是 sql.js：
 * 读当前生效库字节 → 内存改表 → db.export() → 原子写 userData/game.db（工作副本）。
 *
 * DbWriter 适配器把 sql.js 的 Statement/Database 包成 node:sqlite DatabaseSync 的写侧子集
 * （exec / prepare().run() / prepare().get()），使 pipeline 的 writeModifierDb.mjs（为 node:sqlite 写）
 * 无改动直接跑在运行时。
 * author: wangjie
 */
import { writeFileSync, renameSync, mkdirSync, readFileSync } from 'fs'
import { dirname } from 'path'
import {
  bundledDbPath,
  workingDbPath,
  resolveEffectiveDbPath,
  fingerprintOf,
  readMeta,
  writeMeta,
  openWritableSqlJs,
  type RawSqlJsDatabase,
  type RawSqlJsStatement
} from '../gamedata/sqlite'

/** node:sqlite DatabaseSync.prepare(...) 返回值的写侧子集（run/get/all）。 */
export interface WriterStatement {
  run(...params: unknown[]): { changes: number }
  get(...params: unknown[]): Record<string, unknown> | undefined
  /** 读回全部结果行（做装 writer 的 stat 流 / alias 批量读用）。 */
  all(...params: unknown[]): Record<string, unknown>[]
}

/** node:sqlite DatabaseSync 的写侧子集（exec + prepare），由 sql.js 适配实现。 */
export interface WriterDb {
  exec(sql: string): void
  prepare(sql: string): WriterStatement
}

/** 单条预编译语句适配（复用 sql.js Statement，reset+bind+step，避免每次重新 prepare）。 */
class StmtAdapter implements WriterStatement {
  constructor(
    private readonly db: RawSqlJsDatabase,
    private readonly st: RawSqlJsStatement
  ) {}

  run(...params: unknown[]): { changes: number } {
    this.st.reset()
    this.st.bind(params)
    this.st.step() // 写语句无结果集，step 执行后即完成
    this.st.reset()
    return { changes: this.db.getRowsModified() }
  }

  get(...params: unknown[]): Record<string, unknown> | undefined {
    this.st.reset()
    this.st.bind(params)
    const has = this.st.step()
    const row = has ? this.st.getAsObject() : undefined
    this.st.reset()
    return row
  }

  all(...params: unknown[]): Record<string, unknown>[] {
    this.st.reset()
    this.st.bind(params)
    const out: Record<string, unknown>[] = []
    while (this.st.step()) out.push(this.st.getAsObject())
    this.st.reset()
    return out
  }
}

/** Database 适配：exec 透传，prepare 包成 StmtAdapter。持有已开语句以便统一释放。 */
class DbAdapter implements WriterDb {
  private readonly stmts: RawSqlJsStatement[] = []
  constructor(private readonly db: RawSqlJsDatabase) {}

  exec(sql: string): void {
    this.db.exec(sql)
  }

  prepare(sql: string): WriterStatement {
    const st = this.db.prepare(sql)
    this.stmts.push(st)
    return new StmtAdapter(this.db, st)
  }

  /** 释放全部预编译语句（export 前调用，避免 sql.js 句柄泄漏）。 */
  freeAll(): void {
    for (const st of this.stmts) {
      try {
        st.free()
      } catch {
        /* 忽略单条释放失败 */
      }
    }
    this.stmts.length = 0
  }
}

/** 在一个已开的 sql.js 原始库上构造 node:sqlite 写侧适配（供 withWritableDb 与单测复用）。 */
export function createWriterDb(raw: RawSqlJsDatabase): WriterDb & { freeAll(): void } {
  return new DbAdapter(raw)
}

/** 原子写字节（唯一 tmp + rename），避免并发碰撞或半截文件。 */
function writeBytesAtomic(file: string, bytes: Uint8Array): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  writeFileSync(tmp, bytes)
  renameSync(tmp, file)
}

/**
 * 在可写 game.db 上执行 mutator（读当前生效库字节 → sql.js 开库 → mutator 改表 →
 * export → 原子写 userData/game.db → 记录当前打包库指纹到 datasync-meta）。
 * mutator 抛错则不落盘（磁盘副本保持不变），保证原子性在文件层。
 * @param mutator 接收 node:sqlite 写侧子集接口，通常内部先 DROP+重建再回灌
 */
export async function withWritableDb(mutator: (db: WriterDb) => void | Promise<void>): Promise<void> {
  const bytes = readFileSync(resolveEffectiveDbPath())
  const raw = await openWritableSqlJs(bytes)
  const adapter = createWriterDb(raw)
  // 统一开外键约束：SQLite 默认关闭，四个同步域共此入口，悬空 FK 必须在写入时报错而非静默入库
  adapter.exec('PRAGMA foreign_keys = ON')
  let exported: Uint8Array
  try {
    await mutator(adapter)
    adapter.freeAll()
    exported = raw.export()
  } finally {
    try {
      raw.close()
    } catch {
      /* 忽略关闭失败 */
    }
  }
  // 成功导出后才落盘（mutator 抛错走 finally 关库，不到此处，磁盘副本不变）。
  writeBytesAtomic(workingDbPath(), exported)
  // 记录「生成副本时打包库的指纹」，供 openGameDb 副本守卫。
  const meta = readMeta()
  const fp = fingerprintOf(bundledDbPath())
  if (fp) meta.bundledFingerprint = fp
  writeMeta(meta)
}
