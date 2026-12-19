/**
 * datc64 表解析 / 重写器（PoE2 64 位 .datc64 格式）。
 *
 * 格式（实测 F:\Steam ... \data\balance\{mods,baseitemtypes}.datc64）：
 *   [u32 rowCount][固定区: rowCount * rowLen][0xBBBBBBBBBBBBBBBB 8字节分界][变长区]
 *   - 固定区每行等宽（rowLen）；字符串列 = 行内某偏移处的 u64，指向变长区的字节偏移。
 *   - 变长区偏移的基准 = 分界标记的起始位置（即 8 个 0xBB 之前）。故变长区首个真实字符串
 *     位于偏移 8（前 8 字节即分界标记本身）。实测：row0 Id 偏移=8 → "Strength1"。
 *   - 字符串以 UTF-16LE 存储，双字节 0x0000 结尾。
 *   - 字符串按内容去重（同串复用同一偏移）。
 *   - 变长区同时承载数组 / foreignrow 数组等其他引用，故重写字符串**只能追加，不能重排**。
 *
 * rowLen 推导：不信任社区 schema 的列宽求和（Mods 后段列宽社区 schema 有 24B 漂移），
 *   一律用 (分界位置 - 4) / rowCount 从真实文件推导。Id/Name 列偏移在漂移点之前，已用
 *   真实 mods.datc64 / baseitemtypes.datc64 逐行实测校准（见 resources/dat-schema-slim.json）。
 *
 * 重写策略（append-only，保证 roundtrip 安全）：
 *   - 保留原变长区逐字节不动；
 *   - 新字符串（替换值）追加到变长区末尾，追加集合内部去重；
 *   - 仅改写被替换单元格在固定区的那个 u64 偏移；
 *   - 其余所有字节（含未改动字符串、数组、foreignrow 引用）保持原样 → 未改动语义字节级不变。
 *
 * author: wangjie
 */

/** 8 字节分界标记：0xBB 重复 8 次。 */
const BOUNDARY = Buffer.from([0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb])

/** 字符串列定义（来自 slim schema）。 */
export interface StringColumn {
  name: string
  /** 行内字节偏移。 */
  offset: number
  /** 是否本地化列（仅记录，重写逻辑不区分）。 */
  localized?: boolean
}

/** 解析出的表结构（只读视图 + 重写所需的原始 buffer 与关键位点）。 */
export interface DatTable {
  /** 原始文件字节（重写时基于此追加）。 */
  buffer: Buffer
  rowCount: number
  rowLen: number
  /** 固定区起始（=4，紧跟 rowCount）。 */
  fixedStart: number
  /** 分界标记起始位置（同时是变长区偏移基准）。 */
  varBase: number
}

/** 解析 datc64：推导 rowCount / rowLen / 分界位置。 */
export function parseDat(buffer: Buffer): DatTable {
  if (buffer.length < 12) throw new Error('datc64 文件过小，非法')
  const rowCount = buffer.readUInt32LE(0)
  const varBase = buffer.indexOf(BOUNDARY)
  if (varBase < 4) throw new Error('未找到 0xBB 分界标记')
  const fixedStart = 4
  const fixedBytes = varBase - fixedStart
  if (rowCount === 0) {
    return { buffer, rowCount, rowLen: 0, fixedStart, varBase }
  }
  if (fixedBytes % rowCount !== 0) {
    throw new Error(`固定区 ${fixedBytes} 不能被 rowCount ${rowCount} 整除，rowLen 推导失败`)
  }
  const rowLen = fixedBytes / rowCount
  return { buffer, rowCount, rowLen, fixedStart, varBase }
}

/** 读取变长区某偏移处的 UTF-16LE 字符串（不含结尾 0x0000）。 */
export function readVarString(t: DatTable, varOffset: number): string {
  const start = t.varBase + varOffset
  if (start < t.varBase || start >= t.buffer.length) {
    throw new Error(`变长区偏移越界：${varOffset}`)
  }
  let end = start
  while (end + 1 < t.buffer.length) {
    if (t.buffer[end] === 0 && t.buffer[end + 1] === 0) break
    end += 2
  }
  return t.buffer.toString('utf16le', start, end)
}

/** 读取某行某字符串列的 u64 偏移。 */
export function readCellOffset(t: DatTable, row: number, colOffset: number): number {
  const at = t.fixedStart + row * t.rowLen + colOffset
  // 变长区偏移在实测数据里均 < 4GB，用 Number 安全（<2^53）。
  const lo = t.buffer.readUInt32LE(at)
  const hi = t.buffer.readUInt32LE(at + 4)
  return hi * 0x1_0000_0000 + lo
}

/** 读取某行某字符串列的值。 */
export function readCellString(t: DatTable, row: number, col: StringColumn): string {
  return readVarString(t, readCellOffset(t, row, col.offset))
}

/**
 * 读出全表某字符串列的所有行值。
 * @returns 数组下标 = 行号。
 */
export function readColumn(t: DatTable, col: StringColumn): string[] {
  const out: string[] = new Array(t.rowCount)
  for (let r = 0; r < t.rowCount; r++) {
    out[r] = readCellString(t, r, col)
  }
  return out
}

/** 读取某行某偏移的 i32（用于 Level 等数值列）。 */
export function readInt32(t: DatTable, row: number, colOffset: number): number {
  return t.buffer.readInt32LE(t.fixedStart + row * t.rowLen + colOffset)
}

/** 读取某行某偏移的 u32（用于 enumrow 等）。 */
export function readUint32(t: DatTable, row: number, colOffset: number): number {
  return t.buffer.readUInt32LE(t.fixedStart + row * t.rowLen + colOffset)
}

/**
 * 读取 foreignrow 标量列的 row id。foreignrow 固定宽 16B：u64 rowId + u64 tableId；
 * 0xFE/0xFF 填充为 NULL。当前游戏表 row id 均在 u32 范围内，超出则按无效处理。
 */
export function readForeignRowId(t: DatTable, row: number, colOffset: number): number | null {
  const at = t.fixedStart + row * t.rowLen + colOffset
  const lo = t.buffer.readUInt32LE(at)
  const hi = t.buffer.readUInt32LE(at + 4)
  if ((lo === 0xfefefefe && hi === 0xfefefefe) || (lo === 0xffffffff && hi === 0xffffffff)) {
    return null
  }
  if (hi !== 0) return null
  return lo
}

/**
 * 读取 foreignrow 数组列的被引行 id 列表。
 * 数组头 = [u64 count][u64 varOffset]；元素为 foreignrow（16 字节：u64 rowId + u64 tableId）。
 * rowId=全 0xFF（NULL）忽略。
 */
export function readForeignRowArray(t: DatTable, row: number, colOffset: number): number[] {
  const cnt = readCellOffset(t, row, colOffset) // 复用 u64 读取（低+高）
  const varOff = readCellOffset(t, row, colOffset + 8)
  const base = t.varBase + varOff
  const ids: number[] = []
  for (let k = 0; k < cnt; k++) {
    const at = base + k * 16
    if (at + 8 > t.buffer.length) break
    const lo = t.buffer.readUInt32LE(at)
    const hi = t.buffer.readUInt32LE(at + 4)
    // NULL 哨兵（0xFEFEFEFEFEFEFEFE 等）会给出巨大值，count 通常已正确，此处仅收集。
    ids.push(hi * 0x1_0000_0000 + lo)
  }
  return ids
}

/** 读取 i32 数组列。数组头同 foreignrow 数组：[u64 count][u64 varOffset]。 */
export function readInt32Array(t: DatTable, row: number, colOffset: number): number[] {
  const cnt = readCellOffset(t, row, colOffset)
  const varOff = readCellOffset(t, row, colOffset + 8)
  const base = t.varBase + varOff
  const out: number[] = []
  for (let k = 0; k < cnt; k++) {
    const at = base + k * 4
    if (at + 4 > t.buffer.length) break
    out.push(t.buffer.readInt32LE(at))
  }
  return out
}

/** 复制出某行的固定区字节（追加新行时作模板）。 */
export function copyRow(t: DatTable, row: number): Buffer {
  const at = t.fixedStart + row * t.rowLen
  return Buffer.from(t.buffer.subarray(at, at + t.rowLen))
}

/** 在行字节里写 foreignrow 的 row id（只改前 8 字节，后 8 字节沿用模板）。 */
export function setRowForeignId(row: Buffer, colOffset: number, id: number): void {
  row.writeUInt32LE(id >>> 0, colOffset)
  row.writeUInt32LE(0, colOffset + 4)
}

/** 追加一行，返回新的 datc64 字节：行数 +1，变长区整体后移（字符串偏移相对分界标记，不受影响）。 */
export function appendRow(t: DatTable, row: Buffer): Buffer {
  if (row.length !== t.rowLen) throw new Error(`行宽不符：${row.length}（应为 ${t.rowLen}）`)
  const head = Buffer.alloc(4)
  head.writeUInt32LE(t.rowCount + 1)
  return Buffer.concat([head, t.buffer.subarray(t.fixedStart, t.varBase), row, t.buffer.subarray(t.varBase)])
}

/** 改写若干单元格的 foreignrow row id，返回新字节。 */
export function rewriteForeignIds(t: DatTable, edits: { row: number; colOffset: number; id: number }[]): Buffer {
  const out = Buffer.from(t.buffer)
  for (const e of edits) {
    if (e.row < 0 || e.row >= t.rowCount) throw new Error(`行号越界：${e.row}（rowCount=${t.rowCount}）`)
    const at = t.fixedStart + e.row * t.rowLen + e.colOffset
    out.writeUInt32LE(e.id >>> 0, at)
    out.writeUInt32LE(0, at + 4)
  }
  return out
}

/**
 * 改写若干单元格的 foreignrow 数组列（append-only：把新数组字节追加到变长区末尾，
 * 更新固定区 [u64 count][u64 varOffset]，不破坏原变长区内任何既有偏移）。
 */
export function rewriteForeignRowArrays(
  t: DatTable,
  edits: { row: number; colOffset: number; ids: readonly number[] }[]
): Buffer {
  if (edits.length === 0) return t.buffer
  const appendChunks: Buffer[] = []
  let appendCursor = t.buffer.length - t.varBase
  const fixedWrites: { at: number; count: number; varOffset: number }[] = []

  for (const e of edits) {
    if (e.row < 0 || e.row >= t.rowCount) {
      throw new Error(`行号越界：${e.row}（rowCount=${t.rowCount}）`)
    }
    const chunk = Buffer.alloc(e.ids.length * 16)
    for (let i = 0; i < e.ids.length; i++) {
      const id = e.ids[i]
      chunk.writeUInt32LE(id >>> 0, i * 16)
      chunk.writeUInt32LE(Math.floor(id / 0x1_0000_0000), i * 16 + 4)
      // 后 8 字节 tableId 置 0（与原版 datc64 一致）
    }
    const varOffset = e.ids.length > 0 ? appendCursor : 8
    if (chunk.length > 0) {
      appendChunks.push(chunk)
      appendCursor += chunk.length
    }
    fixedWrites.push({
      at: t.fixedStart + e.row * t.rowLen + e.colOffset,
      count: e.ids.length,
      varOffset
    })
  }

  const out = Buffer.concat([t.buffer, ...appendChunks])
  for (const w of fixedWrites) {
    out.writeUInt32LE(w.count >>> 0, w.at)
    out.writeUInt32LE(Math.floor(w.count / 0x1_0000_0000), w.at + 4)
    out.writeUInt32LE(w.varOffset >>> 0, w.at + 8)
    out.writeUInt32LE(Math.floor(w.varOffset / 0x1_0000_0000), w.at + 12)
  }
  return out
}

/** 单条替换：把 (row, col) 单元格的字符串改为 newValue。 */
export interface CellEdit {
  row: number
  col: StringColumn
  newValue: string
}

/** 把字符串编码为 UTF-16LE + 双字节 0 结尾。 */
function encodeVarString(s: string): Buffer {
  const body = Buffer.from(s, 'utf16le')
  return Buffer.concat([body, Buffer.from([0, 0])])
}

/**
 * 应用一批单元格替换，返回新的 datc64 字节。
 * append-only：原字节全保留，新串追加到末尾（追加集合内去重），仅改写受影响单元格的 u64。
 * 若某替换值等于原值则跳过（不产生冗余追加、不改偏移）。
 */
export function rewriteCells(t: DatTable, edits: CellEdit[]): Buffer {
  // 追加区：新串内容 → 其在文件中的绝对偏移（相对 varBase 的偏移）。
  const appended = new Map<string, number>()
  const appendChunks: Buffer[] = []
  let appendCursor = t.buffer.length - t.varBase // 追加起点相对 varBase 的偏移

  // 待写回固定区的 (绝对位置, 变长偏移) 清单。
  const fixedWrites: { at: number; varOffset: number }[] = []

  for (const e of edits) {
    if (e.row < 0 || e.row >= t.rowCount) {
      throw new Error(`行号越界：${e.row}（rowCount=${t.rowCount}）`)
    }
    const cur = readCellString(t, e.row, e.col)
    if (cur === e.newValue) continue // 无变化，跳过
    let varOffset = appended.get(e.newValue)
    if (varOffset === undefined) {
      const chunk = encodeVarString(e.newValue)
      varOffset = appendCursor
      appended.set(e.newValue, varOffset)
      appendChunks.push(chunk)
      appendCursor += chunk.length
    }
    fixedWrites.push({ at: t.fixedStart + e.row * t.rowLen + e.col.offset, varOffset })
  }

  // 组装：原字节副本 + 追加区；再在副本上改写固定区 u64。
  const out = Buffer.concat([t.buffer, ...appendChunks])
  for (const w of fixedWrites) {
    // 写 u64（小端）：低 32 位 + 高 32 位。
    out.writeUInt32LE(w.varOffset >>> 0, w.at)
    out.writeUInt32LE(Math.floor(w.varOffset / 0x1_0000_0000), w.at + 4)
  }
  return out
}
