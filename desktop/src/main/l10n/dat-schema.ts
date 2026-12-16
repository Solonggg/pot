/**
 * 运行时 .datc64 schema 加载器（消费 shared/data/dat-schema.json，热更新优先读 userData/dat-schema.json）。
 * author: wangjie
 */
import { app } from 'electron'
import { existsSync, readFileSync } from 'fs'
import { join, resolve } from 'path'
import {
  resolveDatColumn,
  validateDatTableCanary,
  type DatSchemaFile,
  type DatTableLike
} from '@shared/datc64/schema-reader'

export type { DatSchemaFile, DatTableLike }
import { sharedPath } from '../lib/paths'

let cached: DatSchemaFile | null = null

function candidatePaths(): string[] {
  const paths: string[] = []
  try {
    if (app && typeof app.getPath === 'function') {
      paths.push(join(app.getPath('userData'), 'dat-schema.json'))
      paths.push(sharedPath('data', 'dat-schema.json'))
    }
  } catch {
    // 非 Electron 测试环境忽略 app.getPath 异常
  }
  paths.push(resolve(__dirname, '../../../../shared/data/dat-schema.json'))
  paths.push(resolve(process.cwd(), '../shared/data/dat-schema.json'))
  paths.push(resolve(process.cwd(), 'shared/data/dat-schema.json'))
  return paths
}

/** 加载生效中的 dat-schema.json（热更新副本优先，回退随包副本）。 */
export function loadDatSchema(): DatSchemaFile | null {
  if (cached) return cached
  for (const p of candidatePaths()) {
    try {
      if (!existsSync(p)) continue
      const parsed = JSON.parse(readFileSync(p, 'utf8')) as DatSchemaFile
      if (parsed && typeof parsed === 'object' && parsed.tables) {
        cached = parsed
        return cached
      }
    } catch {
      // 损坏的热更新文件忽略，继续回退到随包文件
    }
  }
  return null
}

/** 热更新写入新 dat-schema.json 后调用，令下次读取生效。 */
export function invalidateDatSchemaCache(): void {
  cached = null
}

/** 解析表列偏移：优先取传入/已加载 schema，缺省退回编译期已知偏移。 */
export function schemaColOffset(
  tableName: string,
  colName: string,
  fallback: number,
  schema: DatSchemaFile | null = loadDatSchema()
): number {
  if (!schema) return fallback
  try {
    return resolveDatColumn(schema, tableName, colName).offset
  } catch {
    return fallback
  }
}

/** 运行时金丝雀断言：若客户端版本更新导致行宽或列偏移漂移，在写回前立即抛错中止。 */
export function assertDatTableCanary(
  tableName: string,
  table: DatTableLike,
  schema: DatSchemaFile
): void {
  const res = validateDatTableCanary(tableName, table, schema)
  if (!res.ok) {
    throw new Error(`数据表结构校验失败（${tableName}）：${res.reason ?? '未知异常'}`)
  }
}
