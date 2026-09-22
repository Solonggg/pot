/**
 * 运行时写库通道端到端单测（应用内数据同步 · 第一阶段 §5b）：
 * 造小 sqlite 库字节（sql.js 现造）→ withWritableDb 内 DROP/重建/回灌一张表 → export 落 userData 副本 →
 * 重开验证行数；并验证 mutator 抛错不落盘、成功后 datasync-meta 记录 bundledFingerprint。
 * electron.app 桩到临时目录（getAppPath→含 resources/sql-wasm.wasm 的临时 APP_ROOT，种子 game.db 放在其上一级 shared/data）。
 * author: wangjie
 */
import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import initSqlJs from 'sql.js'

/** sql.js Database 的最小方法集（@types/sql.js 缺 run/export，本地补声明用于建种子/校验）。 */
interface RawDb {
  run(sql: string): void
  exec(sql: string): { values: unknown[][] }[]
  export(): Uint8Array
  close(): void
}

const WASM = readFileSync(join(process.cwd(), 'resources/sql-wasm.wasm'))
const REPO_ROOT = mkdtempSync(join(tmpdir(), 'pot-ds-repo-'))
const APP_ROOT = join(REPO_ROOT, 'desktop')
const USER_DATA = mkdtempSync(join(tmpdir(), 'pot-ds-user-'))
mkdirSync(join(APP_ROOT, 'resources'), { recursive: true })
mkdirSync(join(REPO_ROOT, 'shared/data'), { recursive: true })
writeFileSync(join(APP_ROOT, 'resources/sql-wasm.wasm'), WASM)

// 种子打包库：一张 t 表 2 行（模拟含其它域的现库；同步只应重建目标表）
{
  const SQL = await initSqlJs({ wasmBinary: WASM })
  const seed = new SQL.Database() as unknown as RawDb
  seed.run("CREATE TABLE t(id INTEGER, name TEXT); INSERT INTO t VALUES (1,'a'),(2,'b')")
  seed.run("CREATE TABLE keep(x INTEGER); INSERT INTO keep VALUES (7)")
  writeFileSync(join(REPO_ROOT, 'shared/data/game.db'), Buffer.from(seed.export()))
  seed.close()
}

vi.mock('electron', () => ({
  app: { getPath: (k: string) => (k === 'userData' ? USER_DATA : USER_DATA), getAppPath: () => APP_ROOT }
}))

const { withWritableDb } = await import('@main/datasync/db-writer')

const workPath = join(USER_DATA, 'game.db')
const metaFile = join(USER_DATA, 'datasync-meta.json')

async function countTable(bytes: Buffer, table: string): Promise<number> {
  const SQL = await initSqlJs({ wasmBinary: WASM })
  const db = new SQL.Database(bytes) as unknown as RawDb
  const r = db.exec(`SELECT COUNT(*) FROM ${table}`)
  db.close()
  return Number(r[0].values[0][0])
}

describe('withWritableDb', () => {
  it('mutator 抛错不落盘（磁盘副本保持不存在）', async () => {
    rmSync(workPath, { force: true })
    rmSync(metaFile, { force: true })
    await expect(
      withWritableDb(() => {
        throw new Error('boom')
      })
    ).rejects.toThrow('boom')
    expect(existsSync(workPath)).toBe(false)
  })

  it('DROP/重建/回灌一张表 → 落 userData 副本，行数正确，其它表保留', async () => {
    rmSync(workPath, { force: true })
    rmSync(metaFile, { force: true })
    await withWritableDb((db) => {
      db.exec('DROP TABLE IF EXISTS t')
      db.exec('CREATE TABLE t(id INTEGER, name TEXT)')
      const ins = db.prepare('INSERT INTO t VALUES (?,?)')
      expect(ins.run(1, 'x').changes).toBe(1)
      ins.run(2, 'y')
      ins.run(3, 'z')
      // get() 读回聚合
      const row = db.prepare('SELECT COUNT(*) c FROM t').get()
      expect(row?.c).toBe(3)
    })
    expect(existsSync(workPath)).toBe(true)
    const bytes = readFileSync(workPath)
    expect(await countTable(bytes, 't')).toBe(3)
    // 种子库其它表（keep）未被重建，保留
    expect(await countTable(bytes, 'keep')).toBe(1)
  })

  it('成功后 datasync-meta 记录 bundledFingerprint', async () => {
    expect(existsSync(metaFile)).toBe(true)
    const meta = JSON.parse(readFileSync(metaFile, 'utf8'))
    expect(meta.bundledFingerprint).toBeTruthy()
    expect(typeof meta.bundledFingerprint.size).toBe('number')
    expect(typeof meta.bundledFingerprint.mtimeMs).toBe('number')
  })
})
