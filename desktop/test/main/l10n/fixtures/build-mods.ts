/**
 * 合成 Mods.datc64 fixture：按真实列偏移放置 Name(98)/Level(26)/Domain(94)/Gen(106)/Families(110)。
 * Families 为 foreignrow 数组：行内 [u64 count][u64 varOffset]，元素 16 字节（u64 rowId + u64 tableId）。
 * author: wangjie
 */
import { MODS_COLS } from '../../../../src/main/l10n/tier-mark'

const BOUNDARY = Buffer.from([0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb])
/** 行宽覆盖 Stat1..4、Families 与 Stat1Value..4Value。 */
const ROW_LEN = 677
const STAT_OFFSETS = [30, 46, 62, 78] as const
const STAT_VALUE_OFFSETS = [126, 134, 142, 150] as const

export interface ModStatRow {
  /** Stats.datc64 的 row id。 */
  id: number
  min: number
  max: number
}

export interface ModRow {
  /** Mods.Id（offset 0）。缺省 Mod{行号+1}——各行共享词干 'Mod'，不影响旧用例分组。 */
  id?: string
  name: string
  level: number
  domain: number
  gen: number
  families: number[]
  stats?: ModStatRow[]
  /** Mods.SpawnWeight_Tags / SpawnWeight_Values 平行数组。 */
  spawnWeights?: { tag: number; weight: number }[]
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
    // foreign row NULL 哨兵；避免未填写 stat 被误读为合法 Stats row 0。
    for (const off of STAT_OFFSETS) {
      fixed.fill(0xfe, rowBase + off, rowBase + off + 16)
    }
    // Id @0
    writeU64(fixed, rowBase, intern(row.id ?? `Mod${r + 1}`))
    // Name @98
    writeU64(fixed, rowBase + 98, intern(row.name))
    // Level i32 @26
    fixed.writeInt32LE(row.level, rowBase + MODS_COLS.level)
    // Domain / Gen enumrow u32
    fixed.writeUInt32LE(row.domain, rowBase + MODS_COLS.domain)
    fixed.writeUInt32LE(row.gen, rowBase + MODS_COLS.generationType)
    // Stat1..4 foreign row（每列 16B，row id 写前 8B）。
    ;(row.stats ?? []).slice(0, 4).forEach((stat, i) => {
      writeU64(fixed, rowBase + STAT_OFFSETS[i], stat.id)
      fixed.writeInt32LE(stat.min, rowBase + STAT_VALUE_OFFSETS[i])
      fixed.writeInt32LE(stat.max, rowBase + STAT_VALUE_OFFSETS[i] + 4)
    })
    // Families array @110：先在变长区放元素，再写头。
    const famChunk = Buffer.alloc(row.families.length * 16)
    row.families.forEach((fid, i) => writeU64(famChunk, i * 16, fid))
    const famOff = cursor
    varChunks.push(famChunk)
    cursor += famChunk.length
    writeU64(fixed, rowBase + MODS_COLS.families, row.families.length) // count
    writeU64(fixed, rowBase + MODS_COLS.families + 8, famOff) // varOffset

    const spawn = row.spawnWeights ?? []
    const tagChunk = Buffer.alloc(spawn.length * 16)
    spawn.forEach((entry, i) => writeU64(tagChunk, i * 16, entry.tag))
    const tagOff = cursor
    varChunks.push(tagChunk)
    cursor += tagChunk.length
    writeU64(fixed, rowBase + MODS_COLS.spawnWeightTags, spawn.length)
    writeU64(fixed, rowBase + MODS_COLS.spawnWeightTags + 8, tagOff)

    const weightChunk = Buffer.alloc(spawn.length * 4)
    spawn.forEach((entry, i) => weightChunk.writeInt32LE(entry.weight, i * 4))
    const weightOff = cursor
    varChunks.push(weightChunk)
    cursor += weightChunk.length
    writeU64(fixed, rowBase + MODS_COLS.spawnWeightValues, spawn.length)
    writeU64(fixed, rowBase + MODS_COLS.spawnWeightValues + 8, weightOff)
  }

  return Buffer.concat([fixed, BOUNDARY, ...varChunks])
}
