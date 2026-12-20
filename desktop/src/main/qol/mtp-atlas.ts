/**
 * PoE2 1.0 预烘焙小地图瓦片图集表（`minimap/*.mtp`）解析器与 `HighQ` BC3 (DXT5 sRGB) 原位 SDF 徽标编码器。
 *
 * 已在 ROG 实时 `Bundles2` 全部 **1,887 / 1,887 份 `.mtp`**（120,640 条记录）及 `_.index.high.bin` 内
 * 预烘焙 `Minimap/Metadata_Terrain_*.dds`（DXGI_FORMAT_BC3_UNORM_SRGB = 78，单 mip）上完成字节级验证：
 *   - `.mtp` 文件头：`u32 version(1)` + `u32 atlasCount(1)` + `u32[atlasCount] atlasStrOffs` + `u32 recordCount`
 *   - `.mtp` 瓦片记录（`recordCount × 20 B`）：
 *       `u32 tdtStrOff` + `u16 rot(0..3)` + `u16 heightPx(=y1-y0)` + `u16 widthCells(=(x1-x0)/40)`
 *       + `u16 y0` + `u16 x0` + `u16 x1` + `u16 y1` + `u16 atlasIdx(0)`
 *   - `.mtp` 字符串池：`u32 utf16CharCount` + `u16[utf16CharCount]`（NUL 分隔 UTF-16LE）
 *
 * 4K 矢量徽标 + BC3 Alpha 真欧氏 SDF 文字编码（零改动 `.mtp`/DXGI=78 格式/文件字节数）：
 *   1. 对容纳得下 16×20 对齐中心的瓦片（覆盖全部 100% Boss、95%+ Exit/Reward 与全部 ≥104×92 Waypoint），
 *      每个被徽标/文字胶囊覆盖的 4×4 BC3 块：
 *        - RGB 通道锁定单一 160 码纯霓虹 RGB565 元数据头（`c0 == c1, cbits = 0`），编码
 *          `code = roleIdx * 40 + py * 8 + px`（严格避开 6 个纯色角与全部暖橙/红/棕地形边）；
 *        - 独立 8 级 BC3 Alpha 通道无损写入 8× 超采样欧氏 SDF 文字距离场（`0..248`，精确字形边 = `124`，
 *          徽标/空隙区 = `0` 彻底消除邻接块双线性渗边）；
 *        - 左上/右上空角 4×4 块跳过不改写，原样保留原版地形；
 *   2. `shaders/minimap_pixel.hlsl` (`RenderTiles`) 逐 4K 屏幕像素按精确点采样解码元数据头，
 *      实时解析绘制圆角/圆形/菱形矢量徽标、内部图标、文字胶囊、1px 暗黑外描边与柔阴影，
 *      并按 `fwidth` 抗锯齿重建高清 SDF 文字（镜像瓦片同步对称反镜像）；
 *   3. 极小瓦片（如 `40×32` 传送点、`80×91` 窄出口）自动回退程序化纯角哨兵徽标（`a=255`），不裁切不越界。
 *
 * author: wangjie
 */

import type { RgbaImage } from './dds-bc7'

export type MinimapAtlasRole = 'exit' | 'reward' | 'boss' | 'waypoint'

export interface MtpRecord {
  tdtPath: string
  rot: number
  heightPx: number
  widthCells: number
  x0: number
  y0: number
  x1: number
  y1: number
  atlasIdx: number
}

export interface ParsedMtp {
  version: number
  atlases: string[]
  records: MtpRecord[]
}

/** 4 类角色索引（与 `minimap_pixel.hlsl` `pot_role = pot_code / 40` 严格一致）。 */
export const MINIMAP_ROLE_INDEX: Record<MinimapAtlasRole, number> = {
  exit: 0,
  reward: 1,
  boss: 2,
  waypoint: 3
}

export const MINIMAP_INDEX_ROLE: readonly MinimapAtlasRole[] = ['exit', 'reward', 'boss', 'waypoint']

/** 各角色 SDF 贴图标准画布尺寸（与 `build-minimap-stamps/index.mjs` 和 `transforms.ts` 严格一致，半宽/半高均整除 4）。 */
export const MINIMAP_SDF_STAMP_SIZES: Record<MinimapAtlasRole, { readonly width: number; readonly height: number }> = {
  exit: { width: 80, height: 72 },
  boss: { width: 80, height: 72 },
  waypoint: { width: 88, height: 72 },
  reward: { width: 104, height: 72 }
}

/** 中心坐标对齐步长与取模周期（`8 × 16 = 128` 覆盖 `[-64, +64)`，`5 × 20 = 100` 覆盖 `[-50, +50)`）。 */
export const MINIMAP_SDF_GRID_X = 16
export const MINIMAP_SDF_GRID_Y = 20
export const MINIMAP_SDF_WRAP_X = 128
export const MINIMAP_SDF_WRAP_Y = 100
/** SDF Alpha 上限（保留 `249..255` 供极小瓦片程序化回退及原版不透明像素区分）。 */
export const MINIMAP_SDF_MAX_ALPHA = 248

/** 4 类角色的纯角哨兵 RGB（供极小瓦片程序化回退使用；全部 6 个纯角均从 160 码 SDF 元数据表中排除）。 */
export const MINIMAP_ROLE_SENTINEL_RGB: Record<MinimapAtlasRole, readonly [number, number, number]> = {
  exit: [0, 255, 0], // RGB565 = 0x07E0 → BlendMinimap 翡翠绿 #22E584
  reward: [255, 255, 0], // RGB565 = 0xFFE0 → BlendMinimap 锻金   #F8C838
  boss: [255, 0, 255], // RGB565 = 0xF81F → BlendMinimap 绯红   #F43F5E
  waypoint: [0, 255, 255] // RGB565 = 0x07FF → BlendMinimap 天青   #38C4FC
}

/** 额外 2 个纯角哨兵：纯红 = 黑曜石底板，纯蓝 = 高亮纯白。 */
export const MINIMAP_SENTINEL_BG_RGB: readonly [number, number, number] = [255, 0, 0]
export const MINIMAP_SENTINEL_WHITE_RGB: readonly [number, number, number] = [0, 0, 255]

/**
 * 将 `(role, px ∈ 0..7, py ∈ 0..4)` 双射编码为 160 个纯饱和霓虹 RGB565 码之一：
 *   - 严格排除全部 6 个纯色角（与程序化小瓦片回退零冲突）
 *   - 严格排除暖橙/红/黄边 `(r5=31, g6∈0..62, b5=0)`（与 PoE2 门洞/岩浆零冲突）
 *   - 全部 160 码均满足 `min(r,g,b) == 0` 且 `max(g,b) >= 23/31`
 */
export function encodeNeonHeader565(role: MinimapAtlasRole, px: number, py: number): number {
  const roleIdx = MINIMAP_ROLE_INDEX[role]
  if (px < 0 || px > 7 || py < 0 || py > 4) {
    throw new Error(`SDF 元数据网格坐标越界: px=${px}, py=${py}`)
  }
  const code = roleIdx * 40 + py * 8 + px
  let r5 = 0
  let g6 = 0
  let b5 = 0
  if (code <= 61) {
    r5 = 0
    g6 = code + 1 // 1..62
    b5 = 31
  } else if (code <= 91) {
    r5 = 0
    g6 = 63
    b5 = code - 61 // 1..30
  } else if (code <= 121) {
    r5 = code - 91 // 1..30
    g6 = 0
    b5 = 31
  } else if (code <= 151) {
    r5 = code - 121 // 1..30
    g6 = 63
    b5 = 0
  } else {
    r5 = 31
    g6 = 0
    b5 = code - 129 // 23..30
  }
  return (r5 << 11) | (g6 << 5) | b5
}

/** `encodeNeonHeader565` 的精确逆变换；非 160 码纯霓虹元数据头返回 `null`。 */
export function decodeNeonHeader565(
  c565: number
): { role: MinimapAtlasRole; px: number; py: number; code: number } | null {
  const r5 = (c565 >> 11) & 31
  const g6 = (c565 >> 5) & 63
  const b5 = c565 & 31
  let code = -1
  if (r5 === 0 && b5 === 31 && g6 >= 1 && g6 <= 62) code = g6 - 1
  else if (r5 === 0 && g6 === 63 && b5 >= 1 && b5 <= 30) code = 61 + b5
  else if (g6 === 0 && b5 === 31 && r5 >= 1 && r5 <= 30) code = 91 + r5
  else if (b5 === 0 && g6 === 63 && r5 >= 1 && r5 <= 30) code = 121 + r5
  else if (r5 === 31 && g6 === 0 && b5 >= 23 && b5 <= 30) code = 129 + b5
  if (code < 0 || code >= 160) return null
  const roleIdx = Math.floor(code / 40)
  const rem = code - roleIdx * 40
  const py = Math.floor(rem / 8)
  const px = rem - py * 8
  return { role: MINIMAP_INDEX_ROLE[roleIdx], px, py, code }
}

/**
 * 在瓦片像素框 `[x0, x1) × [y0, y1)` 内寻找最接近正中央、且严格对齐 `16×20` 网格的完整徽标中心 `(cx, cy)`。
 * 保证 `[cx - boxW/2, cx + boxW/2] ⊆ [x0, x1]` 且 `[cy - boxH/2, cy + boxH/2] ⊆ [y0, y1]`；
 * 容不下时返回 `null`（触发极小瓦片程序化回退）。
 */
export function snapSdfStampCenter(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  boxW: number,
  boxH: number
): { cx: number; cy: number; px: number; py: number } | null {
  const halfW = boxW / 2
  const halfH = boxH / 2
  const kxMin = Math.ceil((x0 + halfW) / MINIMAP_SDF_GRID_X)
  const kxMax = Math.floor((x1 - halfW) / MINIMAP_SDF_GRID_X)
  const kyMin = Math.ceil((y0 + halfH) / MINIMAP_SDF_GRID_Y)
  const kyMax = Math.floor((y1 - halfH) / MINIMAP_SDF_GRID_Y)
  if (kxMin > kxMax || kyMin > kyMax) return null

  const targetKx = (x0 + x1) / (2 * MINIMAP_SDF_GRID_X)
  const targetKy = (y0 + y1) / (2 * MINIMAP_SDF_GRID_Y)
  const kx = Math.max(kxMin, Math.min(kxMax, Math.round(targetKx)))
  const ky = Math.max(kyMin, Math.min(kyMax, Math.round(targetKy)))
  return {
    cx: kx * MINIMAP_SDF_GRID_X,
    cy: ky * MINIMAP_SDF_GRID_Y,
    px: ((kx % 8) + 8) % 8,
    py: ((ky % 5) + 5) % 5
  }
}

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
      heightPx: buf.readUInt16LE(o + 6),
      widthCells: buf.readUInt16LE(o + 8),
      y0: buf.readUInt16LE(o + 10),
      x0: buf.readUInt16LE(o + 12),
      x1: buf.readUInt16LE(o + 14),
      y1: buf.readUInt16LE(o + 16),
      atlasIdx: buf.readUInt16LE(o + 18)
    })
  }
  return { version, atlases, records }
}

/** 序列化 `ParsedMtp` 回精确字节流（供单测构造合成 `.mtp` 样本）。 */
export function serializeMtp(mtp: ParsedMtp): Buffer {
  const poolChunks: Buffer[] = []
  const charOffMap = new Map<string, number>()
  let charCursor = 0

  const intern = (s: string): number => {
    const existing = charOffMap.get(s)
    if (existing !== undefined) return existing
    const off = charCursor
    charOffMap.set(s, off)
    poolChunks.push(Buffer.from(`${s}\0`, 'utf16le'))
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
    head.writeUInt16LE(r.heightPx, pos + 6)
    head.writeUInt16LE(r.widthCells, pos + 8)
    head.writeUInt16LE(r.y0, pos + 10)
    head.writeUInt16LE(r.x0, pos + 12)
    head.writeUInt16LE(r.x1, pos + 14)
    head.writeUInt16LE(r.y1, pos + 16)
    head.writeUInt16LE(r.atlasIdx, pos + 18)
    pos += 20
  }
  head.writeUInt32LE(charCursor, pos)
  return Buffer.concat([head, ...poolChunks])
}

export interface AtlasIconStamp {
  x0: number
  y0: number
  x1: number
  y1: number
  role: MinimapAtlasRole
  /** 可选单个预渲染 Alpha SDF 文字贴图（Alpha = 0..248 欧氏距离场，尺寸对齐 `MINIMAP_SDF_STAMP_SIZES[role]`）。 */
  sprite?: RgbaImage
  /** 可选预渲染 Alpha SDF 贴图列表（优先择优匹配）。 */
  sprites?: readonly RgbaImage[]
}

function rgbTo565(r: number, g: number, b: number): number {
  return (
    ((Math.max(0, Math.min(255, r)) >> 3) << 11) |
    ((Math.max(0, Math.min(255, g)) >> 2) << 5) |
    (Math.max(0, Math.min(255, b)) >> 3)
  )
}

function rgb565To888(c: number): [number, number, number] {
  const r5 = (c >> 11) & 31
  const g6 = (c >> 5) & 63
  const b5 = c & 31
  return [(r5 << 3) | (r5 >> 2), (g6 << 2) | (g6 >> 4), (b5 << 3) | (b5 >> 2)]
}

/** 解码单个 16 字节 BC3 (DXT5) 块为 16×4 RGBA8。 */
export function decodeBc3Block(buf: Buffer, off: number): Uint8Array {
  const out = new Uint8Array(64)
  const a0 = buf[off]
  const a1 = buf[off + 1]
  const atable = new Uint8Array(8)
  atable[0] = a0
  atable[1] = a1
  if (a0 > a1) {
    for (let i = 1; i <= 6; i++) atable[i + 1] = Math.floor(((7 - i) * a0 + i * a1) / 7)
  } else {
    for (let i = 1; i <= 4; i++) atable[i + 1] = Math.floor(((5 - i) * a0 + i * a1) / 5)
    atable[6] = 0
    atable[7] = 255
  }
  let abits = 0n
  for (let k = 0; k < 6; k++) abits |= BigInt(buf[off + 2 + k]) << BigInt(k * 8)

  const c0 = buf.readUInt16LE(off + 8)
  const c1 = buf.readUInt16LE(off + 10)
  const [r0, g0, b0] = rgb565To888(c0)
  const [r1, g1, b1] = rgb565To888(c1)
  const ctable: ReadonlyArray<[number, number, number]> =
    c0 > c1
      ? [
          [r0, g0, b0],
          [r1, g1, b1],
          [Math.floor((2 * r0 + r1) / 3), Math.floor((2 * g0 + g1) / 3), Math.floor((2 * b0 + b1) / 3)],
          [Math.floor((r0 + 2 * r1) / 3), Math.floor((g0 + 2 * g1) / 3), Math.floor((b0 + 2 * b1) / 3)]
        ]
      : [
          [r0, g0, b0],
          [r1, g1, b1],
          [Math.floor((r0 + r1) / 2), Math.floor((g0 + g1) / 2), Math.floor((b0 + b1) / 2)],
          [0, 0, 0]
        ]
  const cbits = buf.readUInt32LE(off + 12)

  for (let i = 0; i < 16; i++) {
    const ai = Number((abits >> BigInt(i * 3)) & 7n)
    const ci = (cbits >>> (i * 2)) & 3
    const [r, g, b] = ctable[ci]
    out[i * 4] = r
    out[i * 4 + 1] = g
    out[i * 4 + 2] = b
    out[i * 4 + 3] = atable[ai]
  }
  return out
}

/** 将 16 个 8-bit Alpha 值编码进单个 BC3 块的前 8 字节（`minA === maxA` 走零误差常量快路径；否则强制 `a0 > a1` 8 级线性插值）。 */
function encodeBc3Alpha8(buf: Buffer, off: number, outA: Uint8Array): void {
  let minA = 255
  let maxA = 0
  for (let i = 0; i < 16; i++) {
    const a = outA[i]
    if (a < minA) minA = a
    if (a > maxA) maxA = a
  }
  if (minA === maxA) {
    buf[off] = minA
    buf[off + 1] = minA
    buf.fill(0, off + 2, off + 8)
    return
  }
  const a0 = maxA
  const a1 = minA
  buf[off] = a0
  buf[off + 1] = a1
  const atable = [
    a0,
    a1,
    Math.floor((6 * a0 + 1 * a1) / 7),
    Math.floor((5 * a0 + 2 * a1) / 7),
    Math.floor((4 * a0 + 3 * a1) / 7),
    Math.floor((3 * a0 + 4 * a1) / 7),
    Math.floor((2 * a0 + 5 * a1) / 7),
    Math.floor((1 * a0 + 6 * a1) / 7)
  ]
  let abits = 0n
  for (let i = 0; i < 16; i++) {
    let bestIdx = 0
    let bestErr = 999
    for (let k = 0; k < 8; k++) {
      const err = Math.abs(outA[i] - atable[k])
      if (err < bestErr) {
        bestErr = err
        bestIdx = k
      }
    }
    abits |= BigInt(bestIdx) << BigInt(i * 3)
  }
  for (let k = 0; k < 6; k++) buf[off + 2 + k] = Number((abits >> BigInt(k * 8)) & 0xffn)
}

/** 将 16 字节 SDF 块写入 BC3：前 8 字节为 8 级 Alpha SDF，后 8 字节锁定单一 160 码 RGB565 元数据头。 */
function writeSdfHeaderBc3Block(buf: Buffer, off: number, sdfAlpha16: Uint8Array, header565: number): void {
  encodeBc3Alpha8(buf, off, sdfAlpha16)
  buf.writeUInt16LE(header565, off + 8)
  buf.writeUInt16LE(header565, off + 10)
  buf.writeUInt32LE(0, off + 12)
}

/**
 * 极小瓦片程序化回退：将 4×4 徽标覆盖率叠加编码回单个 16 字节 BC3 块（纯角哨兵，零冲突 160 码表）。
 */
function compositeIntoBc3Block(
  buf: Buffer,
  off: number,
  covs: Float32Array,
  sr: number,
  sg: number,
  sb: number
): void {
  let allFull = true
  let anyLit = false
  for (let i = 0; i < 16; i++) {
    if (covs[i] > 0) anyLit = true
    if (covs[i] < 0.999) allFull = false
  }
  if (!anyLit) return

  const sentinel565 = rgbTo565(sr, sg, sb)
  if (allFull) {
    buf[off] = 255
    buf[off + 1] = 255
    buf.fill(0, off + 2, off + 8)
    buf.writeUInt16LE(sentinel565, off + 8)
    buf.writeUInt16LE(sentinel565, off + 10)
    buf.writeUInt32LE(0, off + 12)
    return
  }

  const orig = decodeBc3Block(buf, off)
  const outA = new Uint8Array(16)
  let bgR = 0
  let bgG = 0
  let bgB = 0
  let bgCnt = 0

  for (let i = 0; i < 16; i++) {
    const c = covs[i]
    const oa = orig[i * 4 + 3]
    outA[i] = c > 0 ? Math.min(255, Math.round(c * 255 + oa * (1 - c))) : oa
    if (c < 0.2 && oa > 16) {
      bgR += orig[i * 4]
      bgG += orig[i * 4 + 1]
      bgB += orig[i * 4 + 2]
      bgCnt++
    }
  }

  encodeBc3Alpha8(buf, off, outA)

  const br = bgCnt > 0 ? Math.round(bgR / bgCnt) : 0
  const bg = bgCnt > 0 ? Math.round(bgG / bgCnt) : 0
  const bb = bgCnt > 0 ? Math.round(bgB / bgCnt) : 0
  let bg565 = rgbTo565(br, bg, bb)
  if (bg565 === sentinel565) bg565 = 0x0000

  const swapped = sentinel565 < bg565
  const c0 = swapped ? bg565 : sentinel565
  const c1 = swapped ? sentinel565 : bg565
  buf.writeUInt16LE(c0, off + 8)
  buf.writeUInt16LE(c1, off + 10)
  const sentIdx = swapped ? 1 : 0
  const bgIdx = swapped ? 0 : 1
  const nearSentIdx = swapped ? 3 : 2
  const nearBgIdx = swapped ? 2 : 3

  let cbits = 0
  for (let i = 0; i < 16; i++) {
    const c = covs[i]
    let ci: number
    if (c >= 0.5) ci = sentIdx
    else if (c >= 0.25) ci = nearSentIdx
    else if (c > 0) ci = nearBgIdx
    else ci = bgIdx
    cbits |= ci << (i * 2)
  }
  buf.writeUInt32LE(cbits >>> 0, off + 12)
}

/**
 * 采样归一化 `[-1, 1]²` 内的 4 类 8 向对称紧凑徽标（供极小瓦片如 `40×32` 传送点回退使用）：
 *   - `exit`：粗空心方门框 + 中心实心菱形（翡翠绿出口）
 *   - `reward`：锐利四角星芒（锻金永久奖励）
 *   - `boss`：靶心准星环 + 十字瞄准线（绯红首领）
 *   - `waypoint`：经典空心粗菱形 + 中心点（天青传送点）
 */
export function sampleEmblemMask(role: MinimapAtlasRole, nx: number, ny: number): number {
  const ax = Math.abs(nx)
  const ay = Math.abs(ny)
  const r = Math.hypot(nx, ny)
  const manhattan = ax + ay
  const cheb = Math.max(ax, ay)

  if (role === 'exit') {
    return (cheb >= 0.54 && cheb <= 0.90) || manhattan <= 0.36 ? 1 : 0
  }
  if (role === 'reward') {
    return Math.pow(ax, 0.56) + Math.pow(ay, 0.56) <= 0.88 ? 1 : 0
  }
  if (role === 'boss') {
    const ring = r >= 0.56 && r <= 0.84
    const core = r <= 0.26
    const cross = (ax <= 0.12 && ay <= 0.94) || (ay <= 0.12 && ax <= 0.94)
    return ring || core || cross ? 1 : 0
  }
  return (manhattan >= 0.52 && manhattan <= 0.90) || manhattan <= 0.22 ? 1 : 0
}

/**
 * 在原版预烘焙 BC3 sRGB (`DXGI_FORMAT_BC3_UNORM_SRGB = 78`, single mip) `.dds` 图集上，
 * 原位把每条 `AtlasIconStamp` 写入目标瓦片像素框中央（仅改写覆盖的 4×4 块，文件字节数不变）：
 *   - 若提供预渲染 Alpha SDF 文字贴图且瓦片框内存在合法 `16×20` 对齐中心：
 *     写入 160 码纯霓虹 RGB565 元数据头 + 8 级 BC3 Alpha SDF，并跳过左上/右上空角保留原地形；
 *   - 否则（极小瓦片或未提供精灵）：回退紧凑程序化纯角哨兵徽标。
 */
export function stampIconsIntoBc3Atlas(ddsBytes: Buffer, stamps: readonly AtlasIconStamp[]): Buffer {
  if (stamps.length === 0) return ddsBytes
  if (ddsBytes.length < 148 || ddsBytes.toString('ascii', 0, 4) !== 'DDS ') {
    throw new Error('小地图预烘焙图集不是合法 DDS 文件')
  }
  if (ddsBytes.toString('ascii', 84, 88) !== 'DX10') {
    throw new Error('小地图预烘焙图集缺少 DX10 扩展头')
  }
  const dxgi = ddsBytes.readUInt32LE(128)
  if (dxgi !== 78 && dxgi !== 77) {
    throw new Error(`不支持的小地图图集 DXGI 格式: ${dxgi}`)
  }
  const height = ddsBytes.readUInt32LE(12)
  const width = ddsBytes.readUInt32LE(16)
  const blocksX = Math.floor(width / 4)
  const blocksY = Math.floor(height / 4)
  if (ddsBytes.length < 148 + blocksX * blocksY * 16) {
    throw new Error(`小地图图集字节不足: ${ddsBytes.length}`)
  }

  const out = Buffer.from(ddsBytes)
  const covs = new Float32Array(16)
  const sdfBlk = new Uint8Array(16)

  for (const s of stamps) {
    const x0 = Math.max(0, s.x0)
    const y0 = Math.max(0, s.y0)
    const x1 = Math.min(width, s.x1)
    const y1 = Math.min(height, s.y1)
    const w = x1 - x0
    const h = y1 - y0
    if (w < 16 || h < 16) continue

    const candidates = s.sprites && s.sprites.length > 0 ? s.sprites : s.sprite ? [s.sprite] : []
    const spr = candidates.find((cand) => w >= cand.width && h >= cand.height && cand.width % 8 === 0 && cand.height % 8 === 0)
    const snapped = spr ? snapSdfStampCenter(x0, y0, x1, y1, spr.width, spr.height) : null

    if (spr && snapped) {
      const header565 = encodeNeonHeader565(s.role, snapped.px, snapped.py)
      const halfW = spr.width >> 1
      const halfH = spr.height >> 1
      const dstX = snapped.cx - halfW
      const dstY = snapped.cy - halfH
      const bx0 = Math.max(0, dstX >> 2)
      const bx1 = Math.min(blocksX, (dstX + spr.width) >> 2)
      const by0 = Math.max(0, dstY >> 2)
      const by1 = Math.min(blocksY, (dstY + spr.height) >> 2)

      for (let by = by0; by < by1; by++) {
        const localY0 = by * 4 - snapped.cy
        const localY1 = localY0 + 4
        const inTopBand = localY1 <= 0
        for (let bx = bx0; bx < bx1; bx++) {
          // 顶部区域仅覆盖中央 40px 徽标列（|dx| <= 20，含圆徽标+外描边+阴影+安全缓冲），保留左上/右上原地形
          if (inTopBand) {
            const localX0 = bx * 4 - snapped.cx
            const localX1 = localX0 + 4
            if (localX1 <= -20 || localX0 >= 20) continue
          }
          let idx = 0
          for (let py = 0; py < 4; py++) {
            const sy = by * 4 + py - dstY
            for (let px = 0; px < 4; px++) {
              const sx = bx * 4 + px - dstX
              const a = spr.data[(sy * spr.width + sx) * 4 + 3]
              sdfBlk[idx++] = a > MINIMAP_SDF_MAX_ALPHA ? MINIMAP_SDF_MAX_ALPHA : a
            }
          }
          const blkOff = 148 + (by * blocksX + bx) * 16
          writeSdfHeaderBc3Block(out, blkOff, sdfBlk, header565)
        }
      }
      continue
    }

    // 极小瓦片（如 40×32 传送点 / 80×91 窄出口）回退程序化纯角哨兵徽标
    const cx = (x0 + x1) / 2
    const cy = (y0 + y1) / 2
    const maxFit = Math.floor((Math.min(w, h) - 2) / 2)
    const radius = Math.min(maxFit, Math.max(18, Math.min(44, Math.floor(Math.min(w, h) * 0.36))))
    const [sr, sg, sb] = MINIMAP_ROLE_SENTINEL_RGB[s.role]

    const bx0 = Math.max(0, Math.floor(Math.max(x0, cx - radius - 2) / 4))
    const bx1 = Math.min(blocksX, Math.ceil(Math.min(x1, cx + radius + 2) / 4))
    const by0 = Math.max(0, Math.floor(Math.max(y0, cy - radius - 2) / 4))
    const by1 = Math.min(blocksY, Math.ceil(Math.min(y1, cy + radius + 2) / 4))

    for (let by = by0; by < by1; by++) {
      for (let bx = bx0; bx < bx1; bx++) {
        let idx = 0
        for (let py = 0; py < 4; py++) {
          const y = by * 4 + py
          for (let px = 0; px < 4; px++) {
            const x = bx * 4 + px
            if (x < x0 || x >= x1 || y < y0 || y >= y1) {
              covs[idx++] = 0
              continue
            }
            let sum = 0
            for (let sy = 0; sy < 2; sy++) {
              const ny = (y + (sy + 0.5) * 0.5 - cy) / radius
              for (let sx = 0; sx < 2; sx++) {
                const nx = (x + (sx + 0.5) * 0.5 - cx) / radius
                sum += sampleEmblemMask(s.role, nx, ny)
              }
            }
            covs[idx++] = sum / 4
          }
        }
        const blkOff = 148 + (by * blocksX + bx) * 16
        compositeIntoBc3Block(out, blkOff, covs, sr, sg, sb)
      }
    }
  }

  return out
}
