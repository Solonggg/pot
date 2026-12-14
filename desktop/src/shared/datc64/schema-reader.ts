/**
 * Schema 驱动的 .datc64 列偏移解析器与运行时金丝雀校验器：
 *   - 消费 shared/data/dat-schema.json（单一真相源，可随 GitHub Manifest 热更新）；
 *   - 兼容 poe-tool-dev/dat-schema 社区 schema.min.json 的 PoE2 64 位列宽推导，供 patch-radar 自动比对偏移漂移；
 *   - 在解析/改写客户端 .datc64 前做金丝雀断言（rowLen 边界、变长区字符串指针范围、可读 UTF-16LE 与锚点键），
 *     大版本客户端改表时立即明确报错，绝不静默写出损坏字节。
 * author: wangjie
 */

export type DatColType =
  | 'string'
  | 'bool'
  | 'i16'
  | 'u16'
  | 'i32'
  | 'u32'
  | 'f32'
  | 'i64'
  | 'u64'
  | 'enumrow'
  | 'row'
  | 'foreignrow'
  | 'array:i32'
  | 'array:foreignrow'
  | 'array:string'

export interface DatSchemaColumn {
  offset: number
  type: DatColType
  localized?: boolean
}

export interface DatSchemaCanary {
  stringCol?: string
  anchors?: string[]
  allowEmpty?: boolean
}

export interface DatSchemaTable {
  path: string
  minRows?: number
  canary?: DatSchemaCanary
  columns: Record<string, DatSchemaColumn>
}

export interface DatSchemaFile {
  schemaVersion: number
  gameVersion: string
  note?: string
  tables: Record<string, DatSchemaTable>
}

/** 最小解析表视图（与 main/l10n/datc64.ts 的 DatTable 同形）。 */
export interface DatTableLike {
  buffer: Buffer
  rowCount: number
  rowLen: number
  fixedStart: number
  varBase: number
}

/** PoE2 64 位 .datc64 各列类型固定区字节宽度。 */
export function datColWidth(type: string, isArray = false): number {
  if (isArray || type.startsWith('array:')) return 16
  switch (type) {
    case 'bool':
      return 1
    case 'i16':
    case 'u16':
      return 2
    case 'i32':
    case 'u32':
    case 'f32':
    case 'enumrow':
      return 4
    case 'i64':
    case 'u64':
    case 'string':
    case 'row':
      return 8
    case 'foreignrow':
      return 16
    default:
      return 8
  }
}

/** 按表名与列名解析列定义；缺失时抛出明确错误。 */
export function resolveDatColumn(schema: DatSchemaFile, tableName: string, colName: string): DatSchemaColumn {
  const table = schema.tables[tableName]
  if (!table) throw new Error(`dat-schema 缺少表定义：${tableName}`)
  const col = table.columns[colName]
  if (!col) throw new Error(`dat-schema 表 ${tableName} 缺少列定义：${colName}`)
  return col
}

/**
 * 社区 poe-tool-dev/dat-schema（schema.min.json）单表列定义 → 计算各具名列的 PoE2 64 位偏移与总行宽。
 * 供 patch-radar 对比 Pot 实测偏移与社区最新 schema 的偏移变化。
 */
export interface CommunitySchemaColumn {
  name: string | null
  type: string
  array?: boolean
}
export interface CommunitySchemaTable {
  name: string
  validFor?: number
  columns: CommunitySchemaColumn[]
}

export function computeCommunityOffsets(table: CommunitySchemaTable): {
  rowLen: number
  columns: Record<string, { offset: number; type: string }>
} {
  let offset = 0
  const columns: Record<string, { offset: number; type: string }> = {}
  for (const col of table.columns) {
    const type = col.array ? `array:${col.type}` : col.type
    if (col.name) columns[col.name] = { offset, type }
    offset += datColWidth(col.type, !!col.array)
  }
  return { rowLen: offset, columns }
}

/** 读取指定行的变长区字符串（附边界安全检查，越界返回 null）。 */
function safeReadVarString(t: DatTableLike, row: number, colOffset: number): string | null {
  const at = t.fixedStart + row * t.rowLen + colOffset
  if (at < t.fixedStart || at + 8 > t.varBase) return null
  const lo = t.buffer.readUInt32LE(at)
  const hi = t.buffer.readUInt32LE(at + 4)
  if (hi !== 0) return null
  const start = t.varBase + lo
  if (lo < 8 || start >= t.buffer.length) return null
  let end = start
  const limit = Math.min(t.buffer.length, start + 2048)
  while (end + 1 < limit) {
    if (t.buffer[end] === 0 && t.buffer[end + 1] === 0) {
      return t.buffer.toString('utf16le', start, end)
    }
    end += 2
  }
  return null
}

/** 字符串是否符合可读游戏标识符/文本（拒绝含异常控制字符的错位读取）。 */
function isPlausibleDatString(str: string): boolean {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i)
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) return false
    if (code === 0xfffd) return false
  }
  return true
}

export interface CanaryResult {
  ok: boolean
  reason?: string
}

/**
 * 对已解析的 .datc64 表执行金丝雀校验：
 *   1. 行数不低于 minRows；
 *   2. rowLen 足以覆盖 schema 声明的最大列偏移+宽度；
 *   3. 抽样前 32 行检查 canary.stringCol 指针均落在合法变长区且解码为可读 UTF-16LE；
 *   4. 若声明 anchors，则全表至少命中一条包含锚点子串的行。
 */
export function validateDatTableCanary(tableName: string, t: DatTableLike, schema: DatSchemaFile): CanaryResult {
  const def = schema.tables[tableName]
  if (!def) return { ok: false, reason: `dat-schema 缺少表定义：${tableName}` }

  if (def.minRows && t.rowCount < def.minRows) {
    return { ok: false, reason: `${tableName} 行数 ${t.rowCount} 低于最低预期 ${def.minRows}` }
  }

  for (const [colName, col] of Object.entries(def.columns)) {
    const end = col.offset + datColWidth(col.type)
    if (t.rowCount > 0 && end > t.rowLen) {
      return {
        ok: false,
        reason: `${tableName}.${colName} 偏移(${col.offset}+${datColWidth(col.type)}) 超出实际 rowLen(${t.rowLen})，客户端表结构可能已更新`
      }
    }
  }

  const canary = def.canary
  if (!canary?.stringCol || t.rowCount === 0) return { ok: true }
  const strCol = def.columns[canary.stringCol]
  if (!strCol) return { ok: false, reason: `${tableName} 金丝雀列 ${canary.stringCol} 未在 columns 中声明` }

  const sampleN = Math.min(t.rowCount, 32)
  let nonEmpty = 0
  for (let r = 0; r < sampleN; r++) {
    const val = safeReadVarString(t, r, strCol.offset)
    if (val === null || !isPlausibleDatString(val)) {
      return {
        ok: false,
        reason: `${tableName}.${canary.stringCol} 第 ${r} 行字符串指针异常（offset=${strCol.offset}），疑似客户端版本更新导致列偏移变化`
      }
    }
    if (val.length > 0) nonEmpty++
  }
  if (!canary.allowEmpty && nonEmpty === 0) {
    return { ok: false, reason: `${tableName}.${canary.stringCol} 前 ${sampleN} 行全为空字符串，疑似偏移错位` }
  }

  if (canary.anchors?.length) {
    const remaining = new Set(canary.anchors)
    for (let r = 0; r < t.rowCount && remaining.size > 0; r++) {
      const val = safeReadVarString(t, r, strCol.offset)
      if (!val) continue
      for (const anchor of remaining) {
        if (val.includes(anchor)) remaining.delete(anchor)
      }
    }
    if (remaining.size > 0) {
      return {
        ok: false,
        reason: `${tableName}.${canary.stringCol} 未命中预期锚点 [${[...remaining].join(', ')}]，疑似列偏移或数据语义变更`
      }
    }
  }

  return { ok: true }
}
