/**
 * 合成 Mods.datc64 fixture：按真实列偏移放置 Name(98)/Level(26)/Domain(94)/Gen(106)/Families(110)。
 * Families 为 foreignrow 数组：行内 [u64 count][u64 varOffset]，元素 16 字节（u64 rowId + u64 tableId）。
 * author: wangjie
 */
import { MODS_COLS } from '../../../../src/main/l10n/tier-gold'

const BOUNDARY = Buffer.from([0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb])
/** 行宽取 >110+16 的安全值，覆盖 Families 数组头。 */
const ROW_LEN = 140

export interface ModRow {
  name: string
  level: number
  domain: number
  gen: number
  families: number[]
}

export function buildModsFixture(rows: ModRow[]): Buffer {
  const n = rows.length
  const fixed = Buffer.alloc(4 + n * ROW_LEN)
  fixed.writeUInt32LE(n, 0)

  // 分界标记占偏移 0..7，真实数据从偏移 8 起（直接追加在 BOUNDARY 之后）。
  const varChunks: Buffer[] = []
  let cursor = 8
  const strPool = new Map<string, number>()
  const intern = (s: string): number => {
    let off = strPool.get(s)
    if (off === undefined) {
      const enc = Buffer.concat([Buffer.from(s, 'utf16le'), Buffer.from([0, 0])])
      off = cursor
      strPool.set(s, off)
      varChunks.push(enc)
      cursor += enc.length
    }
    return off
  }
  const writeU64 = (buf: Buffer, at: number, v: number): void => {
    buf.writeUInt32LE(v >>> 0, at)
    buf.writeUInt32LE(Math.floor(v / 0x1_0000_0000), at + 4)
  }

  for (let r = 0; r < n; r++) {
    const rowBase = 4 + r * ROW_LEN
    const row = rows[r]
    // Name @98
    writeU64(fixed, rowBase + 98, intern(row.name))
    // Level i32 @26
    fixed.writeInt32LE(row.level, rowBase + MODS_COLS.level)
    // Domain / Gen enumrow u32
    fixed.writeUInt32LE(row.domain, rowBase + MODS_COLS.domain)
    fixed.writeUInt32LE(row.gen, rowBase + MODS_COLS.generationType)
    // Families array @110：先在变长区放元素，再写头。
    const famChunk = Buffer.alloc(row.families.length * 16)
    row.families.forEach((fid, i) => writeU64(famChunk, i * 16, fid))
    const famOff = cursor
    varChunks.push(famChunk)
    cursor += famChunk.length
    writeU64(fixed, rowBase + MODS_COLS.families, row.families.length) // count
    writeU64(fixed, rowBase + MODS_COLS.families + 8, famOff) // varOffset
  }

  return Buffer.concat([fixed, BOUNDARY, ...varChunks])
}
