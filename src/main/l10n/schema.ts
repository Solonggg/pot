/**
 * 加载裁剪版 dat schema（resources/dat-schema-slim.json）：仅含 Mods / BaseItemTypes 的
 * 字符串标量列偏移。列偏移已用真实文件逐行校准（见 datc64.ts / slim json 头注）。
 * author: wangjie
 */
import { app } from 'electron'
import { readFileSync } from 'fs'
import { join } from 'path'
import type { StringColumn } from './datc64'

interface SlimSchema {
  schemaVersion: number
  tables: Record<string, { stringColumns: StringColumn[] }>
}

/** 解析 slim schema 文件路径（区分开发 / 打包）。 */
export function slimSchemaPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'dat-schema-slim.json')
    : join(app.getAppPath(), 'resources', 'dat-schema-slim.json')
}

let cached: SlimSchema | null = null

/** 读取（缓存）slim schema。可传入显式路径便于测试。 */
export function loadSlimSchema(file?: string): SlimSchema {
  if (!file && cached) return cached
  const parsed = JSON.parse(readFileSync(file ?? slimSchemaPath(), 'utf8')) as SlimSchema
  if (!file) cached = parsed
  return parsed
}

/** 取某表某列定义（table 名小写，如 'mods' / 'baseitemtypes'）。 */
export function getColumn(schema: SlimSchema, table: string, colName: string): StringColumn {
  const t = schema.tables[table]
  if (!t) throw new Error(`slim schema 缺表：${table}`)
  const c = t.stringColumns.find((x) => x.name === colName)
  if (!c) throw new Error(`slim schema 缺列：${table}.${colName}`)
  return c
}
