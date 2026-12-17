/**
 * 图内小地图图标图集（`art/2dart/minimap/player.dds`，896×5760，14×90 格 64×64）原位重绘模块。
 *
 * 机制（1.0.0 Bundles2 实测验证）：
 *   - `minimapicons.datc64` 行下标 `r`（0..1243）与 `player.dds` 格子严格一一对应：
 *     `col = r % 14`，`row = Math.floor(r / 14)`，mip 0 位于 `(col * 64, row * 64)`。
 *   - 本模块用纯 TypeScript 抗锯齿 SDF 合成 4 类高对比 64×64 导航符号，预编码 mip 0..4 的 BC7 块并缓存，
 *     对命中格子直接按行块复制原位覆写，100+ 格子总耗时 < 20ms，保持文件字节数完全不变：
 *       - `exit`    ：翡翠绿高对比出口门拱 + 右向箭头（#34D399 / #ECFDF5）；
 *       - `waypoint`：天青蓝双菱形传送点/检查点信标（#38BDF8 / #E0F2FE）；
 *       - `reward`  ：锻金四角星徽章（#F5C542 / #FFF7CC），一眼区分永久属性奖励 Boss/祭坛；
 *       - `boss`    ：绯红交叉刃菱形首领标（#F87171 / #FEE2E2），用于常规章节与异界 Boss。
 *
 * author: wangjie
 */
import { downsampleMip, encodeBc7Surface, type RgbaImage } from './dds-bc7'

export const MINIMAP_ATLAS_PATH = 'art/2dart/minimap/player.dds'
export const MINIMAP_ATLAS_COLS = 14
export const MINIMAP_ATLAS_CELL = 64

export type MinimapAtlasStyle = 'exit' | 'waypoint' | 'reward' | 'boss'

export interface MinimapAtlasPatch {
  /** minimapicons.datc64 行下标（决定图集格子 col=rowIndex%14, row=floor(rowIndex/14)）。 */
  rowIndex: number
  style: MinimapAtlasStyle
}

type Rgba = readonly [number, number, number, number]

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}

/** 将前景色按 alpha 混合到目标像素（标准 Porter-Duff Source-Over）。 */
function blendPixel(buf: Uint8Array, off: number, fg: Rgba, coverage: number): void {
  const a = (fg[3] / 255) * clamp01(coverage)
  if (a <= 0.001) return
  const da = buf[off + 3] / 255
  const outA = a + da * (1 - a)
  if (outA <= 0.001) return
  buf[off] = Math.round((fg[0] * a + buf[off] * da * (1 - a)) / outA)
  buf[off + 1] = Math.round((fg[1] * a + buf[off + 1] * da * (1 - a)) / outA)
  buf[off + 2] = Math.round((fg[2] * a + buf[off + 2] * da * (1 - a)) / outA)
  buf[off + 3] = Math.round(outA * 255)
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax
  const vy = by - ay
  const wx = px - ax
  const wy = py - ay
  const c1 = wx * vx + wy * vy
  if (c1 <= 0) return Math.hypot(px - ax, py - ay)
  const c2 = vx * vx + vy * vy
  if (c2 <= c1) return Math.hypot(px - bx, py - by)
  const t = c1 / c2
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy))
}

function sdRoundedBox(px: number, py: number, bx: number, by: number, r: number): number {
  const qx = Math.abs(px) - bx + r
  const qy = Math.abs(py) - by + r
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

function sdDiamond(px: number, py: number, r: number): number {
  return (Math.abs(px) + Math.abs(py) - r) * Math.SQRT1_2
}

function sdFourStar(px: number, py: number, outerR: number, sharpness = 0.56): number {
  const ax = Math.abs(px)
  const ay = Math.abs(py)
  const d = Math.pow(Math.pow(ax + 1e-4, sharpness) + Math.pow(ay + 1e-4, sharpness), 1 / sharpness)
  return (d - outerR) * 0.65
}

/** 合成单个 64×64 高对比暗底导航符号（RGBA8）。 */
export function renderMinimapSprite(style: MinimapAtlasStyle): RgbaImage {
  const size = MINIMAP_ATLAS_CELL
  const data = new Uint8Array(size * size * 4)
  const cx = (size - 1) / 2
  const cy = (size - 1) / 2

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x - cx
      const py = y - cy
      const off = (y * size + x) * 4

      if (style === 'exit') {
        const box = sdRoundedBox(px, py, 25, 25, 9)
        blendPixel(data, off, [52, 211, 153, 145], 1 - smoothstep(0, 5.5, box))
        blendPixel(data, off, [10, 24, 18, 242], 1 - smoothstep(-0.8, 0.9, box))
        const rim = Math.abs(box + 1.8) - 2.1
        blendPixel(data, off, [52, 211, 153, 255], 1 - smoothstep(-0.8, 0.8, rim))
        const doorFrame = Math.min(
          distToSegment(px, py, -13, -12, -13, 12),
          distToSegment(px, py, -13, -12, -3, -12),
          distToSegment(px, py, -13, 12, -3, 12)
        )
        blendPixel(data, off, [110, 231, 183, 255], 1 - smoothstep(1.9, 3.2, doorFrame))
        const arrow = Math.min(
          distToSegment(px, py, -5, 0, 12, 0),
          distToSegment(px, py, 4, -9, 13.5, 0),
          distToSegment(px, py, 4, 9, 13.5, 0)
        )
        blendPixel(data, off, [236, 253, 245, 255], 1 - smoothstep(2.4, 3.7, arrow))
      } else if (style === 'waypoint') {
        const outer = sdDiamond(px, py, 27.5)
        blendPixel(data, off, [56, 189, 248, 145], 1 - smoothstep(0, 5.0, outer))
        blendPixel(data, off, [10, 20, 32, 242], 1 - smoothstep(-0.8, 0.9, outer))
        const rim = Math.abs(outer + 1.6) - 2.2
        blendPixel(data, off, [56, 189, 248, 255], 1 - smoothstep(-0.8, 0.8, rim))
        const inner = sdDiamond(px, py, 13.5)
        blendPixel(data, off, [186, 230, 253, 255], 1 - smoothstep(-0.8, 0.8, inner))
        const core = Math.hypot(px, py) - 4.5
        blendPixel(data, off, [255, 255, 255, 255], 1 - smoothstep(-0.7, 0.8, core))
      } else if (style === 'reward') {
        const circle = Math.hypot(px, py) - 26.5
        blendPixel(data, off, [245, 197, 66, 165], 1 - smoothstep(0, 5.5, circle))
        blendPixel(data, off, [20, 16, 10, 245], 1 - smoothstep(-0.8, 0.9, circle))
        const rim = Math.abs(circle + 1.8) - 2.3
        blendPixel(data, off, [245, 197, 66, 255], 1 - smoothstep(-0.8, 0.8, rim))
        const star = sdFourStar(px, py, 19.5, 0.56)
        blendPixel(data, off, [245, 197, 66, 255], 1 - smoothstep(-0.9, 0.9, star))
        const starCore = sdFourStar(px, py, 12.0, 0.58)
        blendPixel(data, off, [255, 247, 204, 255], 1 - smoothstep(-0.9, 0.9, starCore))
      } else {
        const circle = Math.hypot(px, py) - 25.5
        blendPixel(data, off, [248, 113, 113, 155], 1 - smoothstep(0, 5.0, circle))
        blendPixel(data, off, [28, 10, 10, 244], 1 - smoothstep(-0.8, 0.9, circle))
        const rim = Math.abs(circle + 1.6) - 2.3
        blendPixel(data, off, [248, 113, 113, 255], 1 - smoothstep(-0.8, 0.8, rim))
        const cross = Math.min(
          distToSegment(px, py, -11, -11, 11, 11),
          distToSegment(px, py, -11, 11, 11, -11)
        )
        blendPixel(data, off, [254, 202, 202, 255], 1 - smoothstep(2.2, 3.5, cross))
        const core = sdDiamond(px, py, 7.5)
        blendPixel(data, off, [255, 241, 242, 255], 1 - smoothstep(-0.8, 0.8, core))
      }
    }
  }

  return { width: size, height: size, data }
}

/** 预编码 mip 0..4（64→32→16→8→4）的 BC7 块缓存，避免 100+ 格子重复编码。 */
interface EncodedSpriteMips {
  /** mips[m] 对应 64>>m 尺寸的 BC7 块数据（blockDim = 16>>m）。 */
  mips: Buffer[]
  blockDims: number[]
}

let encodedCache: Partial<Record<MinimapAtlasStyle, EncodedSpriteMips>> = {}

function getEncodedSpriteMips(style: MinimapAtlasStyle): EncodedSpriteMips {
  const hit = encodedCache[style]
  if (hit) return hit
  const mips: Buffer[] = []
  const blockDims: number[] = []
  let cur = renderMinimapSprite(style)
  for (let m = 0; m <= 4; m++) {
    mips.push(encodeBc7Surface(cur))
    blockDims.push(cur.width / 4)
    if (m < 4) cur = downsampleMip(cur)
  }
  const entry: EncodedSpriteMips = { mips, blockDims }
  encodedCache[style] = entry
  return entry
}

/**
 * 原位重绘 `art/2dart/minimap/player.dds` 中指定的图集格子（覆盖 mip 0..4，保持总字节数不变）。
 * @returns 修改后的新 Buffer；若无任何格子需修改返回 null。
 */
export function patchMinimapIconAtlas(playerDdsBuf: Buffer, patches: readonly MinimapAtlasPatch[]): Buffer | null {
  if (patches.length === 0) return null
  if (
    playerDdsBuf.length < 148 ||
    playerDdsBuf.toString('ascii', 0, 4) !== 'DDS ' ||
    playerDdsBuf.toString('ascii', 84, 88) !== 'DX10' ||
    playerDdsBuf.readUInt32LE(128) !== 98
  ) {
    throw new Error('小地图图标图集补丁：player.dds 不是合法的 DX10 BC7 文件，可能版本未适配')
  }

  const atlasH = playerDdsBuf.readUInt32LE(12)
  const atlasW = playerDdsBuf.readUInt32LE(16)
  const mipCount = Math.max(1, playerDdsBuf.readUInt32LE(28))
  const maxMip = Math.min(4, mipCount - 1)

  // 预计算图集 mip 0..maxMip 的起始偏移与块宽/块高
  const mipOffsets: number[] = []
  const mipBw: number[] = []
  const mipBh: number[] = []
  let off = 148
  let cw = atlasW
  let ch = atlasH
  for (let m = 0; m <= maxMip; m++) {
    const bw = Math.max(1, Math.ceil(cw / 4))
    const bh = Math.max(1, Math.ceil(ch / 4))
    mipOffsets.push(off)
    mipBw.push(bw)
    mipBh.push(bh)
    off += bw * bh * 16
    cw = Math.max(1, Math.floor(cw / 2))
    ch = Math.max(1, Math.floor(ch / 2))
  }
  if (off > playerDdsBuf.length) {
    throw new Error('小地图图标图集补丁：player.dds 数据截断，无法安全写回')
  }

  const out = Buffer.from(playerDdsBuf)
  const seen = new Set<number>()
  let count = 0

  for (const p of patches) {
    if (p.rowIndex < 0 || seen.has(p.rowIndex)) continue
    seen.add(p.rowIndex)
    const col = p.rowIndex % MINIMAP_ATLAS_COLS
    const row = Math.floor(p.rowIndex / MINIMAP_ATLAS_COLS)
    const sprite = getEncodedSpriteMips(p.style)

    let wroteAny = false
    for (let m = 0; m <= maxMip; m++) {
      const cellBlocks = sprite.blockDims[m]
      const startBx = col * cellBlocks
      const startBy = row * cellBlocks
      if (startBx + cellBlocks > mipBw[m] || startBy + cellBlocks > mipBh[m]) continue
      const encoded = sprite.mips[m]
      const rowBytes = cellBlocks * 16
      for (let by = 0; by < cellBlocks; by++) {
        const srcOff = by * rowBytes
        const dstOff = mipOffsets[m] + ((startBy + by) * mipBw[m] + startBx) * 16
        encoded.copy(out, dstOff, srcOff, srcOff + rowBytes)
      }
      wroteAny = true
    }
    if (wroteAny) count++
  }

  return count > 0 ? out : null
}
