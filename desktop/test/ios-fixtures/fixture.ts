/**
 * iOS 比对样例导出辅助：写样例文件、读 poe2scout 原始返回、取源文件里未导出的函数。
 * 样例格式 { cases: [{ name, input, output }] }，name 首个空格前为函数名。
 * author: wangjie
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import initSqlJs from 'sql.js'
import type { FunctionDeclaration } from 'typescript'

export const EXPORT = process.env.POT_EXPORT_IOS_FIXTURES === '1'

const SRC = resolve(__dirname, '../../src')
export const SCOUT_DIR = resolve(__dirname, '../../../shared/fixtures/poe2scout')
const OUT_DIR = resolve(__dirname, '../../../shared/fixtures/ios')

export type SqlValue = string | number | Uint8Array | null

/** 只读打开 shared/data/game.db，返回按 SQL 取行的函数 */
export async function openDb(): Promise<(sql: string) => SqlValue[][]> {
  const SQL = await initSqlJs({ wasmBinary: readFileSync(resolve(__dirname, '../../resources/sql-wasm.wasm')) })
  const db = new SQL.Database(readFileSync(resolve(__dirname, '../../../shared/data/game.db')))
  return (sql) => db.exec(sql)[0]?.values ?? []
}

export interface Case {
  name: string
  input: unknown
  output: unknown
}

/** 写 shared/fixtures/ios/<group>.json（缩进 1 空格，键按插入序） */
export function writeFixture(group: string, cases: Case[]): void {
  mkdirSync(OUT_DIR, { recursive: true })
  writeFileSync(resolve(OUT_DIR, `${group}.json`), JSON.stringify({ cases }, null, 1) + '\n')
}

/**
 * electron 桩（测试文件里 vi.mock('electron', async () => (await import('./fixture')).electronMock())）：
 * app 指向桌面工程目录（读仓库 shared/data/game.db），userData 指向不存在的临时路径（不读写工作副本）。
 */
const handlers = new Map<string, () => unknown>()
export function electronMock(): unknown {
  return {
    app: {
      isPackaged: false,
      getAppPath: () => resolve(__dirname, '../..'),
      getPath: (k: string) => (k === 'userData' ? resolve(tmpdir(), 'pot-ios-fixtures-userdata') : tmpdir())
    },
    ipcMain: { handle: (channel: string, fn: () => unknown) => handlers.set(channel, fn), on: () => undefined }
  }
}

/** 调用桌面 gamefiles / prices 的真实 IPC handler，返回渲染层拿到的数据 */
export async function ipc<T>(channel: string): Promise<T> {
  if (!handlers.size) {
    ;(await import('@main/gamefiles/index')).registerGamefilesIpc()
    ;(await import('@main/prices/index')).registerPricesIpc()
  }
  return (await handlers.get(channel)!()) as T
}

/** 读 shared/fixtures/poe2scout/<file>；不存在返回 null */
export function readScout<T>(file: string): T | null {
  const p = resolve(SCOUT_DIR, file)
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as T) : null
}

/**
 * 取源文件里未导出的顶层函数：按名截取原文，转成 JS 后注入依赖求值。
 * 调用的仍是桌面源码本身，源码改动后重跑导出即生效。只在导出用例里调用，不影响平时 npm test。
 */
export async function privateFns<T>(file: string, names: string[], deps: Record<string, unknown> = {}): Promise<T> {
  const ts = (await import('typescript')).default
  const path = resolve(SRC, file)
  const sf = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX)
  const found = sf.statements.filter(
    (s): s is FunctionDeclaration => ts.isFunctionDeclaration(s) && !!s.name && names.includes(s.name.text)
  )
  const missing = names.filter((n) => !found.some((f) => f.name!.text === n))
  if (missing.length) throw new Error(`${file} 找不到函数：${missing.join(', ')}`)
  const js = ts.transpileModule(found.map((f) => f.getText(sf)).join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 }
  }).outputText
  return new Function(...Object.keys(deps), `${js}\nreturn { ${names.join(', ')} }`)(...Object.values(deps)) as T
}
