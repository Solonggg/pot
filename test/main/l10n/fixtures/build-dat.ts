/**
 * 合成 datc64 fixture 构造器（测试用）。
 * 生成 [u32 rowCount][固定区][0xBB*8][变长区] 结构，支持指定行数、行宽与若干字符串列。
 * 变长区偏移基准 = 分界标记起始（首个字符串置于偏移 8，前 8 字节为分界本身之外的占位）。
 * author: wangjie
 */

const BOUNDARY = Buffer.from([0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb])

export interface SynthColumn {
  /** 行内字节偏移（u64 字符串引用）。 */
  offset: number
  /** 每行的值（长度 = rowCount）。 */
  values: string[]
}

export interface SynthNumberColumn {
  offset: number
  /** i32 值。 */
  values: number[]
}

/**
 * 构造合成 datc64。
 * @param rowCount 行数
 * @param rowLen 行宽（字节，需容纳所有列偏移）
 * @param strCols 字符串列
 * @param numCols i32 数值列（可选，用于 Level/Domain 等）
 */
export function buildDat(
  rowCount: number,
  rowLen: number,
  strCols: SynthColumn[],
  numCols: SynthNumberColumn[] = []
): Buffer {
  const fixed = Buffer.alloc(4 + rowCount * rowLen)
  fixed.writeUInt32LE(rowCount, 0)

  // 变长区偏移基准 = 分界标记起始（8 个 0xBB）。分界本身占偏移 0..7，真实字符串从偏移 8 起。
  // 故这里字符串直接追加在 BOUNDARY 之后，cursor 从 8 计（不额外占位）。
  const varChunks: Buffer[] = []
  let cursor = 8
  const pool = new Map<string, number>()
  const intern = (s: string): number => {
    let off = pool.get(s)
    if (off === undefined) {
      const enc = Buffer.concat([Buffer.from(s, 'utf16le'), Buffer.from([0, 0])])
      off = cursor
      pool.set(s, off)
      varChunks.push(enc)
      cursor += enc.length
    }
    return off
  }

  for (let r = 0; r < rowCount; r++) {
    const rowBase = 4 + r * rowLen
    for (const c of strCols) {
      const off = intern(c.values[r] ?? '')
      fixed.writeUInt32LE(off >>> 0, rowBase + c.offset)
      fixed.writeUInt32LE(Math.floor(off / 0x1_0000_0000), rowBase + c.offset + 4)
    }
    for (const c of numCols) {
      fixed.writeInt32LE(c.values[r] ?? 0, rowBase + c.offset)
    }
  }

  return Buffer.concat([fixed, BOUNDARY, ...varChunks])
}
