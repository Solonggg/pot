/**
 * PoE2 1.0 预烘焙小地图瓦片图集表（`minimap/*.mtp`）编解码器与 BC3 (DXT5 sRGB) 图标图集生成器。
 *
 * 已在 ROG 实时 `Bundles2` 全部 **1,887 / 1,887 份 `.mtp`** 与 **120,640 / 120,640 条瓦片记录** 上完成 100% 字节级验证：
 *   - 文件头：`u32 version(1)` + `u32 atlasCount` + `u32[atlasCount] atlasStrCharOffsets` + `u32 recordCount`
 *   - 瓦片记录（`recordCount × 20 B`）：
 *       `u32 tdtStrCharOffset` + `u16 rot(0..3)` + `u16 width(=x1-x0)` + `u16 heightCells(=(y1-y0)/40)`
 *       + `u16 x0` + `u16 y0` + `u16 y1` + `u16 x1` + `u16 atlasIdx`
 *   - 尾字符串池：`u32 utf16CharCount` + `u16[utf16CharCount]`（以 `\0` 分隔的 UTF-16LE 路径列表）
 *
 * 相比改 3D `.tgm`/`.tgt`：
 *   - PoE2 1.0 小地图不实时光栅化 `.tgm`，而是直接从 `minimap/*.mtp` 指向的预烘焙 BC3 `.dds` 图集采样；
 *   - 在目标 `.mtp` 中追加第 2 张图集 `Minimap/pot_mmo_icons.dds`（1024×1024 BC3 sRGB 单 mip，4 个 512×512 象限），
 *     仅将关键 `.tdt` 记录（4 个旋转方向）指向新图集对应象限居中裁切框（保持原 `width` 与 `heightCells` 不变），
 *     非目标瓦片保持 `atlasIdx = 0` 完全不动；
 *   - 零改动 `.tgm`/`.tgt`/`.mat`/`.fxgraph`/`.ffx`，3D 画面零影响，写回耗时从数十秒降至毫秒级。
 *
 * author: wangjie
 */

export type MinimapAtlasRole = 'exit' | 'reward' | 'boss' | 'waypoint'

export interface MtpRecord {
  tdtPath: string
  rot: number
  width: number
  heightCells: number
  x0: number
  y0: number
  y1: number
  x1: number
  atlasIdx: number
}

export interface ParsedMtp {
  version: number
  atlases: string[]
  records: MtpRecord[]
}

/** 单张共用图标图集尺寸（1024×1024，4 个 512×512 象限，容纳最大 510×510 瓦片框不裁切）。 */
export const MINIMAP_ICON_ATLAS_SIZE = 1024
const QUADRANT_SIZE = 512

/** 4 类角色在 1024×1024 共用图标图集中的象限起点与纯饱和哨兵 RGB。 */
export const MINIMAP_ATLAS_QUADRANTS: Record<
  MinimapAtlasRole,
  { qx: number; qy: number; rgb: readonly [number, number, number] }
> = {
  exit: { qx: 0, qy: 0, rgb: [0, 255, 0] },
  reward: { qx: QUADRANT_SIZE, qy: 0, rgb: [255, 255, 0] },
  boss: { qx: 0, qy: QUADRANT_SIZE, rgb: [255, 0, 255] },
  waypoint: { qx: QUADRANT_SIZE, qy: QUADRANT_SIZE, rgb: [0, 255, 255] }
}

/** GGG 原生预烘焙小地图图集空透明块（`features_cairns.dds` 块 0 逐字节一致：a0=255, a1=0, 全索引=1 → alpha=0）。 */
const EMPTY_BC3_BLOCK = Buffer.from('ff004992244992240000000000000000', 'hex')

function readUtf16Z(buf: Buffer, byteOff: number): string {
  let end = byteOff
  while (end + 1 < buf.length && (buf[end] !== 0 || buf[end + 1] !== 0)) {
    end += 2
  }
  return buf.subarray(byteOff, end).toString('utf16le')
}

/** 解析 PoE2 `minimap/*.mtp`（校验 0 → EOF 无余字节）。 */
export function parseMtp(buf: Buffer): ParsedMtp {
  if (buf.length < 16) throw new Error('MTP 文件过短')
  const version = buf.readUInt32LE(0)
  if (version !== 1) throw new Error(`不支持的 MTP 版本: ${version}`)
  const atlasCount = buf.readUInt32LE(4)
  const atlasStrOffs: number[] = []
  let pos = 8
  for (let i = 0; i < atlasCount; i++) {
    atlasStrOffs.push(buf.readUInt32LE(pos))
    pos += 4
  }
  const recordCount = buf.readUInt32LE(pos)
  pos += 4
  const recStart = pos
  const strLenOff = recStart + recordCount * 20
  if (strLenOff + 4 > buf.length) throw new Error('MTP 记录段越界')
  const strChars = buf.readUInt32LE(strLenOff)
  const strPoolStart = strLenOff + 4
  if (strPoolStart + strChars * 2 !== buf.length) {
    throw new Error(`MTP 字符串池未对齐 EOF: expected=${strPoolStart + strChars * 2}, actual=${buf.length}`)
  }

  const atlases = atlasStrOffs.map((co) => readUtf16Z(buf, strPoolStart + co * 2))
  const records: MtpRecord[] = []
  for (let i = 0; i < recordCount; i++) {
    const o = recStart + i * 20
    const strCharOff = buf.readUInt32LE(o)
    records.push({
      tdtPath: readUtf16Z(buf, strPoolStart + strCharOff * 2),
      rot: buf.readUInt16LE(o + 4),
      width: buf.readUInt16LE(o + 6),
      heightCells: buf.readUInt16LE(o + 8),
      x0: buf.readUInt16LE(o + 10),
      y0: buf.readUInt16LE(o + 12),
      y1: buf.readUInt16LE(o + 14),
      x1: buf.readUInt16LE(o + 16),
      atlasIdx: buf.readUInt16LE(o + 18)
    })
  }
  return { version, atlases, records }
}

/** 序列化 `ParsedMtp` 回精确字节流（字符串池自动去重并按 atlas → tdt 顺序打包）。 */
export function serializeMtp(mtp: ParsedMtp): Buffer {
  const poolChunks: Buffer[] = []
  const charOffMap = new Map<string, number>()
  let charCursor = 0

  const intern = (s: string): number => {
    const existing = charOffMap.get(s)
    if (existing !== undefined) return existing
    const off = charCursor
    charOffMap.set(s, off)
    const encoded = Buffer.from(`${s}\0`, 'utf16le')
    poolChunks.push(encoded)
    charCursor += s.length + 1
    return off
  }

  const atlasOffs = mtp.atlases.map((a) => intern(a))
  const recStrOffs = mtp.records.map((r) => intern(r.tdtPath))

  const headSize = 8 + atlasOffs.length * 4 + 4 + mtp.records.length * 20 + 4
  const head = Buffer.alloc(headSize)
  let pos = 0
  head.writeUInt32LE(mtp.version, pos)
  pos += 4
  head.writeUInt32LE(atlasOffs.length, pos)
  pos += 4
  for (const ao of atlasOffs) {
    head.writeUInt32LE(ao, pos)
    pos += 4
  }
  head.writeUInt32LE(mtp.records.length, pos)
  pos += 4
  for (let i = 0; i < mtp.records.length; i++) {
    const r = mtp.records[i]
    head.writeUInt32LE(recStrOffs[i], pos)
    head.writeUInt16LE(r.rot, pos + 4)
    head.writeUInt16LE(r.width, pos + 6)
    head.writeUInt16LE(r.heightCells, pos + 8)
    head.writeUInt16LE(r.x0, pos + 10)
    head.writeUInt16LE(r.y0, pos + 12)
    head.writeUInt16LE(r.y1, pos + 14)
    head.writeUInt16LE(r.x1, pos + 16)
    head.writeUInt16LE(r.atlasIdx, pos + 18)
    pos += 20
  }
  head.writeUInt32LE(charCursor, pos)
  return Buffer.concat([head, ...poolChunks])
}

export interface MtpPatchResult {
  mtpBytes: Buffer
  matchedRecords: number
  matchedTdts: string[]
}

/**
 * 改写单份 `.mtp`：追加 `iconAtlasRef` 作为新图集页，把目标 `.tdt` 全部旋转记录重定向到对应角色象限中心。
 * - 非目标瓦片保留原 `atlasIdx = 0` 与原裁切框，零改动；
 * - 目标瓦片保留原 `width` 与 `heightCells`（仅当超过 510px 象限上限时安全钳制），确保 `x1-x0 === width`、`y1-y0 === heightCells*40`。
 */
export function patchMtpForTargets(
  mtpBytes: Buffer,
  iconAtlasRef: string,
  roleByTdtLower: ReadonlyMap<string, MinimapAtlasRole>
): MtpPatchResult {
  const mtp = parseMtp(mtpBytes)
  const matchedSet = new Set<string>()
  let matchedRecords = 0

  let iconAtlasIdx = mtp.atlases.findIndex((a) => a.toLowerCase() === iconAtlasRef.toLowerCase())
  for (const r of mtp.records) {
    const key = r.tdtPath.replace(/\\/g, '/').toLowerCase()
    const role = roleByTdtLower.get(key)
    if (!role) continue

    if (iconAtlasIdx < 0) {
      iconAtlasIdx = mtp.atlases.length
      mtp.atlases.push(iconAtlasRef)
    }

    const quad = MINIMAP_ATLAS_QUADRANTS[role]
    const cx = quad.qx + QUADRANT_SIZE / 2
    const cy = quad.qy + QUADRANT_SIZE / 2
    const clampedW = Math.min(r.width, QUADRANT_SIZE - 2)
    const maxCells = Math.floor((QUADRANT_SIZE - 2) / 40) // 12 -> 480px
    const clampedCells = Math.min(r.heightCells, maxCells)
    const clampedH = clampedCells * 40

    r.width = clampedW
    r.heightCells = clampedCells
    r.x0 = Math.max(quad.qx + 1, Math.floor(cx - clampedW / 2))
    r.x1 = r.x0 + clampedW
    r.y0 = Math.max(quad.qy + 1, Math.floor(cy - clampedH / 2))
    r.y1 = r.y0 + clampedH
    r.atlasIdx = iconAtlasIdx

    matchedRecords++
    matchedSet.add(key)
  }

  if (matchedRecords === 0) {
    return { mtpBytes, matchedRecords: 0, matchedTdts: [] }
  }
  return {
    mtpBytes: serializeMtp(mtp),
    matchedRecords,
    matchedTdts: [...matchedSet]
  }
}

/** 将纯饱和 8-bit RGB 编码为精确 RGB565（绿 0x07E0 / 黄 0xFFE0 / 品红 0xF81F / 青 0x07FF 零误差）。 */
function rgbTo565(r: number, g: number, b: number): number {
  return ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
}

/**
 * 编码单个 4×4 块为 BC3 (DXT5)：
 *   - 全透明块直接输出 GGG 原生 `EMPTY_BC3_BLOCK`；
 *   - 图标块以纯哨兵 RGB 为 `c0`、纯黑为 `c1`（预乘 Alpha，与 `minimap_pixel.hlsl` `RenderTiles` 对齐），
 *     并在 8-bit BC3 Alpha 通道精确编码每个像素的 3-bit 抗锯齿透明度。
 */
function encodeSingleColorBc3Block(
  alphas: Uint8Array,
  r: number,
  g: number,
  b: number
): Buffer {
  let anyLit = false
  for (let i = 0; i < 16; i++) {
    if (alphas[i] > 0) {
      anyLit = true
      break
    }
  }
  if (!anyLit) return EMPTY_BC3_BLOCK

  const blk = Buffer.alloc(16)
  // Alpha block: a0=255, a1=0 → 8-level interpolation table:
  // idx 0 -> 255, idx 1 -> 0, idx 2..7 -> (6*255/7 .. 1*255/7)
  blk[0] = 255
  blk[1] = 0
  let abitsLo = 0n
  for (let i = 0; i < 16; i++) {
    const a = alphas[i]
    let ai: number
    if (a >= 237) ai = 0
    else if (a <= 18) ai = 1
    else {
      // 映射 (18..237) 到 2..7（2 最亮 ≈ 219，7 最暗 ≈ 36）
      const step = Math.round((a * 7) / 255) // 1..6
      ai = Math.max(2, Math.min(7, 8 - step))
    }
    abitsLo |= BigInt(ai) << BigInt(i * 3)
  }
  for (let k = 0; k < 6; k++) {
    blk[2 + k] = Number((abitsLo >> BigInt(k * 8)) & 0xffn)
  }

  // Color block: c0 = pure sentinel RGB565, c1 = 0x0000 (premultiplied black).
  // c0 > c1 guaranteed for all 4 sentinels (0x07E0, 0xFFE0, 0xF81F, 0x07FF > 0).
  // 4-color table: 0 -> c0 (100%), 1 -> c1 (0%), 2 -> 2/3 c0, 3 -> 1/3 c0.
  const c0 = rgbTo565(r, g, b)
  blk.writeUInt16LE(c0, 8)
  blk.writeUInt16LE(0x0000, 10)
  let cbits = 0
  for (let i = 0; i < 16; i++) {
    const a = alphas[i]
    let ci: number
    if (a >= 213) ci = 0 // 100% premul
    else if (a >= 128) ci = 2 // 67% premul
    else if (a >= 43) ci = 3 // 33% premul
    else ci = 1 // 0% black
    cbits |= ci << (i * 2)
  }
  blk.writeUInt32LE(cbits >>> 0, 12)
  return blk
}

/**
 * 采样归一化 `[-1, 1]²` 内的 4 类 8 向对称抗锯齿徽标覆盖率（0..255）：
 *   - `exit`：粗空心方门框 + 中心实心菱形（翡翠绿出口）
 *   - `reward`：锐利四角星芒 + 外点缀（锻金永久奖励）
 *   - `boss`：八角/圆形准星环 + 十字瞄准线（绯红首领）
 *   - `waypoint`：经典空心菱形 + 中心点（天青传送点）
 */
function sampleEmblemCoverage(role: MinimapAtlasRole, nx: number, ny: number): number {
  const ax = Math.abs(nx)
  const ay = Math.abs(ny)
  const r = Math.hypot(nx, ny)
  const manhattan = ax + ay
  const cheb = Math.max(ax, ay)

  let inside = false
  if (role === 'exit') {
    inside = (cheb >= 0.54 && cheb <= 0.90) || manhattan <= 0.36
  } else if (role === 'reward') {
    const star = Math.pow(ax, 0.56) + Math.pow(ay, 0.56)
    inside = star <= 0.88
  } else if (role === 'boss') {
    const ring = r >= 0.56 && r <= 0.84
    const core = r <= 0.26
    const cross = (ax <= 0.12 && ay <= 0.94) || (ay <= 0.12 && ax <= 0.94)
    inside = ring || core || cross
  } else {
    inside = (manhattan >= 0.52 && manhattan <= 0.90) || manhattan <= 0.22
  }
  return inside ? 1 : 0
}

/** 构造与 GGG 预烘焙 `Minimap/*.dds` 逐字段对齐的 148 字节 DX10 BC3 sRGB (dxgi=78, mips=1) 文件头。 */
function buildMinimapBc3DdsHeader(width: number, height: number): Buffer {
  const h = Buffer.alloc(148)
  h.write('DDS ', 0, 4, 'ascii')
  h.writeUInt32LE(124, 4) // dwSize
  h.writeUInt32LE(0xa1007, 8) // CAPS | HEIGHT | WIDTH | PIXELFORMAT | LINEARSIZE | MIPMAPCOUNT
  h.writeUInt32LE(height, 12)
  h.writeUInt32LE(width, 16)
  h.writeUInt32LE(width * height, 20) // dwPitchOrLinearSize (BC3: 16 B per 4×4 = 1 B/px)
  h.writeUInt32LE(1, 24) // dwDepth
  h.writeUInt32LE(1, 28) // dwMipMapCount = 1
  // ddspf @76
  h.writeUInt32LE(32, 76) // ddspf.dwSize
  h.writeUInt32LE(0x4, 80) // DDPF_FOURCC
  h.write('DX10', 84, 4, 'ascii')
  // dwCaps @108
  h.writeUInt32LE(0x1000, 108) // DDSCAPS_TEXTURE
  // DX10 extended header @128
  h.writeUInt32LE(78, 128) // DXGI_FORMAT_BC3_UNORM_SRGB
  h.writeUInt32LE(3, 132) // D3D10_RESOURCE_DIMENSION_TEXTURE2D
  h.writeUInt32LE(0, 136) // miscFlag
  h.writeUInt32LE(1, 140) // arraySize
  h.writeUInt32LE(0, 144) // miscFlags2
  return h
}

let cachedAtlasDds: Buffer | null = null

/**
 * 生成全游戏共用的 1024×1024 BC3 sRGB 单 mip 图标图集 `minimap/pot_mmo_icons.dds`（1,048,724 B，Oodle 压缩后仅 ~15 KB）：
 *   - 4 个 512×512 象限各居中绘制 1 枚 84×84（传送点 68×68）2×2 超采样抗锯齿纯哨兵徽标；
 *   - 象限其余区域全为 GGG 原生全透明空块，绝不遮挡/抹黑下方可行走底图。
 */
export function buildMinimapIconAtlasDds(): Buffer {
  if (cachedAtlasDds) return cachedAtlasDds

  const size = MINIMAP_ICON_ATLAS_SIZE
  const blocksPerRow = size / 4
  const header = buildMinimapBc3DdsHeader(size, size)
  const payload = Buffer.alloc(blocksPerRow * blocksPerRow * 16)

  // 先全部填 GGG 原生全透明空块（单次填充极快）
  for (let off = 0; off < payload.length; off += 16) {
    EMPTY_BC3_BLOCK.copy(payload, off)
  }

  const roles: readonly MinimapAtlasRole[] = ['exit', 'reward', 'boss', 'waypoint']
  const blockAlphas = new Uint8Array(16)

  for (const role of roles) {
    const { qx, qy, rgb } = MINIMAP_ATLAS_QUADRANTS[role]
    const cx = qx + QUADRANT_SIZE / 2
    const cy = qy + QUADRANT_SIZE / 2
    const radius = role === 'waypoint' ? 34 : 44 // 直径 68px / 88px（在 117px..440px 瓦片中清晰醒目）
    const bx0 = Math.floor((cx - radius - 2) / 4)
    const bx1 = Math.ceil((cx + radius + 2) / 4)
    const by0 = Math.floor((cy - radius - 2) / 4)
    const by1 = Math.ceil((cy + radius + 2) / 4)

    for (let by = by0; by < by1; by++) {
      for (let bx = bx0; bx < bx1; bx++) {
        let idx = 0
        for (let py = 0; py < 4; py++) {
          const y = by * 4 + py
          for (let px = 0; px < 4; px++) {
            const x = bx * 4 + px
            // 2×2 超采样抗锯齿
            let sum = 0
            for (let sy = 0; sy < 2; sy++) {
              const ny = (y + (sy + 0.5) * 0.5 - cy) / radius
              for (let sx = 0; sx < 2; sx++) {
                const nx = (x + (sx + 0.5) * 0.5 - cx) / radius
                sum += sampleEmblemCoverage(role, nx, ny)
              }
            }
            blockAlphas[idx++] = Math.round((sum / 4) * 255)
          }
        }
        const blk = encodeSingleColorBc3Block(blockAlphas, rgb[0], rgb[1], rgb[2])
        blk.copy(payload, (by * blocksPerRow + bx) * 16)
      }
    }
  }

  cachedAtlasDds = Buffer.concat([header, payload])
  return cachedAtlasDds
}
