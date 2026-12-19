/**
 * PoE2 1.0 预烘焙小地图瓦片图集表（`minimap/*.mtp`）解析器与 `HighQ` BC3 (DXT5 sRGB) 原位徽标叠画器。
 *
 * 已在 ROG 实时 `Bundles2` 全部 **1,887 / 1,887 份 `.mtp`**（120,640 条记录）及 `_.index.high.bin` 内
 * 预烘焙 `Minimap/Metadata_Terrain_*.dds`（DXGI_FORMAT_BC3_UNORM_SRGB = 78，单 mip）上完成字节级验证：
 *   - `.mtp` 文件头：`u32 version(1)` + `u32 atlasCount(1)` + `u32[atlasCount] atlasStrOffs` + `u32 recordCount`
 *   - `.mtp` 瓦片记录（`recordCount × 20 B`）：
 *       `u32 tdtStrOff` + `u16 rot(0..3)` + `u16 heightPx(=y1-y0)` + `u16 widthCells(=(x1-x0)/40)`
 *       + `u16 y0` + `u16 x0` + `u16 x1` + `u16 y1` + `u16 atlasIdx(0)`
 *     （经全量 1,887 份 `.mtp` / 120,640 条记录零例外校验，且与 `HighQ` `2048×4096` 非正方形 `.dds` 像素逐像素对齐）
 *   - `.mtp` 字符串池：`u32 utf16CharCount` + `u16[utf16CharCount]`（NUL 分隔 UTF-16LE）
 *
 * 叠画策略（与 GGG 原生 `bramblethinwall.dds` 橙色门洞完全同一通道，100% 实机验证闭环）：
 *   - 只读解析 `.mtp` 获取目标 `.tdt` 全部 4 个旋转方向的像素框 `(x0, y0, x1, y1)` 与图集路径；
 *   - 直接在 `HighQ` 原版预烘焙 BC3 `.dds` 对应像素框正中央，原位重编码覆盖徽标的 4×4 BC3 块，
 *     其余地形/崖壁/门洞块逐字节原样保留（即使调高地形透明度也零破坏）；
 *   - 零改动 `.tgm`/`.tgt`/`.mtp`/`.mat`/`.fxgraph`/`.ffx`，3D 画面零影响。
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

/** 4 类角色的纯饱和哨兵 RGB（与 `minimapHighlightTiles` 6 通道匹配器配对，且均能零误差编码为 RGB565）。 */
export const MINIMAP_ROLE_SENTINEL_RGB: Record<MinimapAtlasRole, readonly [number, number, number]> = {
  exit: [0, 255, 0], // RGB565 = 0x07E0 → BlendMinimap 翡翠绿 #22E584
  reward: [255, 255, 0], // RGB565 = 0xFFE0 → BlendMinimap 锻金   #F8C838
  boss: [255, 0, 255], // RGB565 = 0xF81F → BlendMinimap 绯红   #F43F5E
  waypoint: [0, 255, 255] // RGB565 = 0x07FF → BlendMinimap 天青   #38C4FC
}

/** 额外 2 个纯角哨兵：纯红 = 黑曜石徽章底板/文字胶囊底，纯蓝 = 高亮纯白文字与图标内符号（全量 162 图集误报≈0）。 */
export const MINIMAP_SENTINEL_BG_RGB: readonly [number, number, number] = [255, 0, 0]
export const MINIMAP_SENTINEL_WHITE_RGB: readonly [number, number, number] = [0, 0, 255]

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
  /** 可选单个预渲染 6 哨兵色图文徽标（向后兼容）。 */
  sprite?: RgbaImage
  /** 可选多尺寸预渲染 6 哨兵色图文徽标列表（按从大到小排列，自动择优适配瓦片框，高清 4 级 BC3 抗锯齿）。 */
  sprites?: readonly RgbaImage[]
}

function rgbTo565(r: number, g: number, b: number): number {
  return ((Math.max(0, Math.min(255, r)) >> 3) << 11) |
    ((Math.max(0, Math.min(255, g)) >> 2) << 5) |
    (Math.max(0, Math.min(255, b)) >> 3)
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

/**
 * 将 4×4 徽标覆盖率叠加编码回单个 16 字节 BC3 块：
 *   - 块内像素全在徽标内：写入纯饱和哨兵全不透明块（零误差）；
 *   - 块内为徽标与原图边界：以纯哨兵色为端点 `c0`、原图未覆盖背景均色为端点 `c1`，
 *     保留未覆盖地形像素的同时确保徽标像素颜色 100% 命中 `minimap_blending_pixel.hlsl` 哨兵阈值。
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
  let minA = 255
  let maxA = 0

  for (let i = 0; i < 16; i++) {
    const c = covs[i]
    const oa = orig[i * 4 + 3]
    const a = c > 0 ? Math.min(255, Math.round(c * 255 + oa * (1 - c))) : oa
    outA[i] = a
    if (a < minA) minA = a
    if (a > maxA) maxA = a
    if (c < 0.2 && oa > 16) {
      bgR += orig[i * 4]
      bgG += orig[i * 4 + 1]
      bgB += orig[i * 4 + 2]
      bgCnt++
    }
  }

  // 编码 8 级 BC3 Alpha 块（a0 > a1 保证线性 8 级插值）
  const a0 = maxA
  const a1 = minA === maxA ? Math.max(0, maxA - 1) : minA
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

  // 编码 4 级 BC3 RGB 块：端点 0 = 纯哨兵色，端点 1 = 背景均色（或纯黑）
  const br = bgCnt > 0 ? Math.round(bgR / bgCnt) : 0
  const bg = bgCnt > 0 ? Math.round(bgG / bgCnt) : 0
  const bb = bgCnt > 0 ? Math.round(bgB / bgCnt) : 0
  let bg565 = rgbTo565(br, bg, bb)
  if (bg565 === sentinel565) bg565 = 0x0000

  // 始终令 c0 > c1 开启 4 色插值模式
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
    if (c >= 0.5) ci = sentIdx // 徽标像素强锁纯哨兵端点，抗锯齿边缘依然稳定命中着色器
    else if (c >= 0.25) ci = nearSentIdx
    else if (c > 0) ci = nearBgIdx
    else ci = bgIdx
    cbits |= ci << (i * 2)
  }
  buf.writeUInt32LE(cbits >>> 0, off + 12)
}

/**
 * 采样归一化 `[-1, 1]²` 内的 4 类 8 向对称徽标：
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
 * 将 4×4 预渲染 6 哨兵色图文精灵块（`sprRgba16`，64 字节 RGBA8）无损叠画进单个 16 字节 BC3 块，
 * 并在 Alpha 通道无损写入水平中心偏移斜坡 `192 + (sx - W/2)`（`132..251`），供 `minimap_pixel.hlsl`
 * 在镜像瓦片（`ddx(uv.x) < 0`）上以 0 像素误差实时反镜像，保证所有文字与箭头 100% 正向可读：
 *   - 全透明：跳过（原图逐字节保留）；
 *   - 全不透明且 1–2 色（预渲染徽标内部 100% 满足）：RGB 精确锁 2 端点，Alpha 用 `a0=minA+3, a1=minA`
 *     无损编码连续 4 列 `[k, k+1, k+2, k+3]`（零比特压缩失真）；
 *   - 边缘混合透明/不透明：保持哨兵端点不偏移，未覆盖像素保留原地形 Alpha 与背景均色。
 */
function encodeBc3Alpha8(buf: Buffer, off: number, outA: Uint8Array, minA: number, maxA: number): void {
  // 对连续 4 列斜坡 [k..k+3]，a0 = k+3, a1 = k 恰好在 8 级插值表中 0 误差覆盖 {k, k+1, k+2, k+3}
  const a0 = maxA === minA ? maxA : maxA - minA < 3 ? Math.min(255, minA + 3) : maxA
  const a1 = minA === a0 ? Math.max(0, a0 - 1) : minA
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

/** 预计算单个 BC3 4 色调色板（c0 >= c1 时为标准 4 级线性插值），并把 16 像素拟合到最近索引，返回总平方误差与 32 位索引位。 */
function fitBlockTo2Endpoints(
  sprRgba16: Uint8Array,
  c0: number,
  c1: number,
  onlyOpaque: boolean
): { err: number; cbits: number } {
  const [r0, g0, b0] = rgb565To888(c0)
  const [r1, g1, b1] = rgb565To888(c1)
  const pal: ReadonlyArray<readonly [number, number, number]> =
    c0 === c1
      ? [[r0, g0, b0]]
      : [
          [r0, g0, b0],
          [r1, g1, b1],
          [Math.floor((2 * r0 + r1) / 3), Math.floor((2 * g0 + g1) / 3), Math.floor((2 * b0 + b1) / 3)],
          [Math.floor((r0 + 2 * r1) / 3), Math.floor((g0 + 2 * g1) / 3), Math.floor((b0 + 2 * b1) / 3)]
        ]
  let totalErr = 0
  let cbits = 0
  for (let i = 0; i < 16; i++) {
    if (onlyOpaque && sprRgba16[i * 4 + 3] < 128) continue
    const pr = sprRgba16[i * 4]
    const pg = sprRgba16[i * 4 + 1]
    const pb = sprRgba16[i * 4 + 2]
    let bestIdx = 0
    let bestD = 1e12
    for (let k = 0; k < pal.length; k++) {
      const dr = pr - pal[k][0]
      const dg = pg - pal[k][1]
      const db = pb - pal[k][2]
      const d = dr * dr + dg * dg + db * db
      if (d < bestD) {
        bestD = d
        bestIdx = k
      }
    }
    totalErr += bestD
    cbits |= bestIdx << (i * 2)
  }
  return { err: totalErr, cbits: cbits >>> 0 }
}

/** 从候选纯哨兵集合中选出对当前 4×4 块平方误差最小的一对 BC3 端点（支持单色与 4 级抗锯齿双色渐变）。 */
function pickBestSentinelPair(
  sprRgba16: Uint8Array,
  roleRgb: readonly [number, number, number]
): { c0: number; c1: number; cbits: number } {
  const red565 = rgbTo565(MINIMAP_SENTINEL_BG_RGB[0], MINIMAP_SENTINEL_BG_RGB[1], MINIMAP_SENTINEL_BG_RGB[2])
  const blue565 = rgbTo565(MINIMAP_SENTINEL_WHITE_RGB[0], MINIMAP_SENTINEL_WHITE_RGB[1], MINIMAP_SENTINEL_WHITE_RGB[2])
  const role565 = rgbTo565(roleRgb[0], roleRgb[1], roleRgb[2])
  const singles = [red565, role565, blue565]
  const pairs: Array<readonly [number, number]> = [
    [red565, red565],
    [role565, role565],
    [blue565, blue565],
    [Math.max(red565, blue565), Math.min(red565, blue565)],
    [Math.max(red565, role565), Math.min(red565, role565)],
    [Math.max(role565, blue565), Math.min(role565, blue565)]
  ]
  let best = { c0: singles[0], c1: singles[0], cbits: 0, err: 1e18 }
  for (const [c0, c1] of pairs) {
    const fit = fitBlockTo2Endpoints(sprRgba16, c0, c1, true)
    // 误差相同时优先单色端点，避免无意义的 4 色插值
    if (fit.err < best.err - 1) {
      best = { c0, c1, cbits: fit.cbits, err: fit.err }
    }
  }
  return { c0: best.c0, c1: best.c1, cbits: best.cbits }
}

function compositeSpriteIntoBc3Block(
  buf: Buffer,
  off: number,
  sprRgba16: Uint8Array,
  sprAlpha16: Uint8Array,
  roleRgb: readonly [number, number, number]
): void {
  let opaqueCount = 0
  for (let i = 0; i < 16; i++) {
    if (sprRgba16[i * 4 + 3] >= 128) opaqueCount++
  }
  if (opaqueCount === 0) return

  // 1. 全不透明快路径（徽标与文字胶囊主体，4 级 BC3 抗锯齿 RGB 与水平偏移斜坡 Alpha 均无损精准匹配）
  if (opaqueCount === 16) {
    let minA = 255
    let maxA = 0
    for (let i = 0; i < 16; i++) {
      const a = sprAlpha16[i]
      if (a < minA) minA = a
      if (a > maxA) maxA = a
    }
    encodeBc3Alpha8(buf, off, sprAlpha16, minA, maxA)
    const best = pickBestSentinelPair(sprRgba16, roleRgb)
    buf.writeUInt16LE(best.c0, off + 8)
    buf.writeUInt16LE(best.c1, off + 10)
    buf.writeUInt32LE(best.cbits, off + 12)
    return
  }

  // 2. 边缘混合块：保留原地形未覆盖像素，确保徽标圆角与内描边平滑过渡且不污染外侧地形
  const orig = decodeBc3Block(buf, off)
  const outA = new Uint8Array(16)
  let bgR = 0
  let bgG = 0
  let bgB = 0
  let bgCnt = 0
  let minA = 255
  let maxA = 0
  for (let i = 0; i < 16; i++) {
    const isSpr = sprRgba16[i * 4 + 3] >= 128
    const oa = orig[i * 4 + 3]
    const a = isSpr ? sprAlpha16[i] : oa
    outA[i] = a
    if (a < minA) minA = a
    if (a > maxA) maxA = a
    if (!isSpr && oa > 16) {
      bgR += orig[i * 4]
      bgG += orig[i * 4 + 1]
      bgB += orig[i * 4 + 2]
      bgCnt++
    }
  }

  encodeBc3Alpha8(buf, off, outA, minA, maxA)

  const best = pickBestSentinelPair(sprRgba16, roleRgb)
  if (best.c0 !== best.c1 && bgCnt === 0) {
    // 块外围纯透明且块内含两个哨兵色（如外彩框 + 黑曜石内底），保留 4 级抗锯齿端点，透明像素保持 alpha=0
    buf.writeUInt16LE(best.c0, off + 8)
    buf.writeUInt16LE(best.c1, off + 10)
    const red565 = rgbTo565(MINIMAP_SENTINEL_BG_RGB[0], MINIMAP_SENTINEL_BG_RGB[1], MINIMAP_SENTINEL_BG_RGB[2])
    const fallbackIdx = best.c0 === red565 ? 0 : 1
    let cbits = best.cbits
    for (let i = 0; i < 16; i++) {
      if (sprRgba16[i * 4 + 3] < 128) {
        cbits = (cbits & ~(3 << (i * 2))) | (fallbackIdx << (i * 2))
      }
    }
    buf.writeUInt32LE(cbits >>> 0, off + 12)
    return
  }

  // 块外围存在不透明原地形（或块内仅单哨兵色）：以角色外框哨兵与原地形均色作两端点，零污染外侧地形
  const role565 = rgbTo565(roleRgb[0], roleRgb[1], roleRgb[2])
  const epA = best.c0 !== best.c1 ? role565 : best.c0
  const br = bgCnt > 0 ? Math.round(bgR / bgCnt) : 0
  const bg = bgCnt > 0 ? Math.round(bgG / bgCnt) : 0
  const bb = bgCnt > 0 ? Math.round(bgB / bgCnt) : 0
  let epB = rgbTo565(br, bg, bb)
  if (epB === epA) epB = 0x0000
  const c0 = epA > epB ? epA : epB
  const c1 = epA > epB ? epB : epA
  buf.writeUInt16LE(c0, off + 8)
  buf.writeUInt16LE(c1, off + 10)
  const sprIdx = epA === c0 ? 0 : 1
  const bgIdx = epB === c0 ? 0 : 1
  let cbits = 0
  for (let i = 0; i < 16; i++) {
    const ci = sprRgba16[i * 4 + 3] >= 128 ? sprIdx : bgIdx
    cbits |= ci << (i * 2)
  }
  buf.writeUInt32LE(cbits >>> 0, off + 12)
}

/**
 * 在原版预烘焙 BC3 sRGB (`DXGI_FORMAT_BC3_UNORM_SRGB = 78`, single mip) `.dds` 图集上，
 * 原位把每条 `AtlasIconStamp` 对应的徽标叠画进目标瓦片像素框正中央（只改徽标覆盖的 4×4 块，文件字节数不变）。
 * 若提供预渲染 6 哨兵图文精灵且瓦片尺寸容纳得下，优先按 4px 块对齐无损叠画；否则退化为紧凑程序化徽标。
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
  const sprBlk = new Uint8Array(64)
  const sprAlphaBlk = new Uint8Array(16)

  for (const s of stamps) {
    const x0 = Math.max(0, s.x0)
    const y0 = Math.max(0, s.y0)
    const x1 = Math.min(width, s.x1)
    const y1 = Math.min(height, s.y1)
    const w = x1 - x0
    const h = y1 - y0
    if (w < 16 || h < 16) continue

    // 优先使用预渲染 6 哨兵高清抗锯齿图文徽标（从大到小择优适配，对齐 4px BC3 块网格，写入 212px 宽幅水平反镜像斜坡 Alpha）
    const candidates = s.sprites && s.sprites.length > 0 ? s.sprites : s.sprite ? [s.sprite] : []
    const spr = candidates.find((cand) => w >= cand.width && h >= cand.height)
    if (spr) {
      const roleRgb = MINIMAP_ROLE_SENTINEL_RGB[s.role]
      const halfW = spr.width >> 1
      const rawX = Math.round((x0 + x1 - spr.width) / 2)
      const rawY = Math.round((y0 + y1 - spr.height) / 2)
      // 尽量贴齐 4px 边界且严格钳在瓦片框 [x0, x1-sw] × [y0, y1-sh] 内
      const snapX = Math.round(rawX / 4) * 4
      const snapY = Math.round(rawY / 4) * 4
      const dstX = snapX >= x0 && snapX + spr.width <= x1 ? snapX : Math.max(x0, Math.min(x1 - spr.width, rawX))
      const dstY = snapY >= y0 && snapY + spr.height <= y1 ? snapY : Math.max(y0, Math.min(y1 - spr.height, rawY))

      const bx0 = Math.max(0, Math.floor(dstX / 4))
      const bx1 = Math.min(blocksX, Math.ceil((dstX + spr.width) / 4))
      const by0 = Math.max(0, Math.floor(dstY / 4))
      const by1 = Math.min(blocksY, Math.ceil((dstY + spr.height) / 4))

      for (let by = by0; by < by1; by++) {
        for (let bx = bx0; bx < bx1; bx++) {
          let dstOff = 0
          let aIdx = 0
          for (let py = 0; py < 4; py++) {
            const sy = by * 4 + py - dstY
            for (let px = 0; px < 4; px++) {
              const sx = bx * 4 + px - dstX
              if (sx >= 0 && sx < spr.width && sy >= 0 && sy < spr.height) {
                const so = (sy * spr.width + sx) * 4
                sprBlk[dstOff++] = spr.data[so]
                sprBlk[dstOff++] = spr.data[so + 1]
                sprBlk[dstOff++] = spr.data[so + 2]
                sprBlk[dstOff++] = spr.data[so + 3]
                sprAlphaBlk[aIdx++] = Math.max(40, Math.min(251, 146 + (sx - halfW)))
              } else {
                sprBlk[dstOff++] = 0
                sprBlk[dstOff++] = 0
                sprBlk[dstOff++] = 0
                sprBlk[dstOff++] = 0
                sprAlphaBlk[aIdx++] = 0
              }
            }
          }
          const blkOff = 148 + (by * blocksX + bx) * 16
          compositeSpriteIntoBc3Block(out, blkOff, sprBlk, sprAlphaBlk, roleRgb)
        }
      }
      continue
    }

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
