/**
 * 纯 TypeScript BC7 (DXGI_FORMAT_BC7_UNORM) DDS / `.dds.header` 编解码与图集原位块补丁。
 *
 * 用途：
 *   1. 战役世界地图永久奖励角标：把 108×108 RGBA PNG 编码为 PoE2 1.0 原生格式：
 *      - `.dds`（16,084 B：148 B DX10 头 + 7 级 BC7 mip 108→1）
 *      - `.dds.header`（3,932 B：28 B PoE2 前缀 + 128 B 传统 RGBA8 DDS 头 + 5 级尾部 mip 27→1）
 *   2. 图内小地图图标图集 `art/2dart/minimap/player.dds`（896×5760，14×90 格 64×64）：
 *      按行列坐标原位替换 mip 0..4 的 BC7 块，不改动其余图标，保持文件字节数完全不变。
 *
 * 压缩质量：对每个 4×4 块在 BC7 Mode 6（RGBA7777+P，4-bit 索引，适合平滑文字与抗锯齿）与
 * Mode 5（RGB777 + 独立 A8，2-bit 索引，适合彩色边界叠加透明外缘）以及高误差块回退
 * Mode 7（双子集 16 常用分割，RGBA5555+P，处理三色锐利边缘）间择优取最低 RGBA 均方误差。
 *
 * 零原生依赖：Windows / macOS 通用；PNG 解码直接用 Node 内置 `zlib.inflateSync`。
 * author: wangjie
 */
import { inflateSync } from 'zlib'

/** RGBA8 图像缓冲（width × height × 4 字节，行主序 R,G,B,A）。 */
export interface RgbaImage {
  width: number
  height: number
  data: Uint8Array
}

/** BC7 4-bit 插值权重（Khronos / DirectX BC7 标准表）。 */
const W4 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64] as const
/** BC7 2-bit 插值权重。 */
const W2 = [0, 21, 43, 64] as const

/**
 * BC7 2-subset 分割表（Khronos 规范前 16 个最常用几何分割：竖/横/斜/角/带状）。
 * 每项为 16 个像素（row*4+col）所属子集 0 或 1，以及子集 1 的锚点下标。
 */
const BC7_PART2_SUBSETS: readonly (readonly number[])[] = [
  // 0: 竖切中分
  [0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1],
  // 1: 竖切偏右 (3:1)
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
  // 2: 竖切偏左 (1:3)
  [0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1],
  // 3: 缓斜右切
  [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1],
  // 4: 缓斜左切
  [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
  // 5: 斜左偏上
  [0, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1],
  // 6: 对角线 /
  [0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1],
  // 7: 缓斜右下
  [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 1],
  // 8: 右下小角
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1],
  // 9: 左上小角
  [0, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  // 10: 下半斜切
  [0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1],
  // 11: 左下斜切
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 1],
  // 12: 右上大角
  [0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  // 13: 横切中分
  [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1],
  // 14: 横切偏下 (3:1)
  [0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  // 15: 横切偏上 (1:3)
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1]
]

/** 对应 BC7_PART2_SUBSETS[0..15] 的子集 1 锚点索引（Khronos 标准 aAnchorIndexSecondSubset）。 */
const BC7_PART2_ANCHOR: readonly number[] = [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15]

/** 128-bit 小端位流写入器。 */
class BitWriter128 {
  readonly bytes = new Uint8Array(16)
  private bitPos = 0

  write(value: number, width: number): void {
    let v = value >>> 0
    for (let i = 0; i < width; i++) {
      if (v & 1) {
        this.bytes[this.bitPos >> 3] |= 1 << (this.bitPos & 7)
      }
      this.bitPos++
      v >>>= 1
    }
  }
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v)
}

function interp(e0: number, e1: number, w: number): number {
  return ((64 - w) * e0 + w * e1 + 32) >> 6
}

/** 用主轴投影 + 2 轮最小二乘拟合给定像素集合在 4D RGBA 空间的端点 (ep0, ep1)。 */
function fitRgbaEndpoints(
  block: Uint8Array,
  pixelIndices: readonly number[],
  weights: readonly number[]
): { ep0: [number, number, number, number]; ep1: [number, number, number, number] } {
  const n = pixelIndices.length
  let mr = 0
  let mg = 0
  let mb = 0
  let ma = 0
  let minR = 255
  let minG = 255
  let minB = 255
  let minA = 255
  let maxR = 0
  let maxG = 0
  let maxB = 0
  let maxA = 0

  for (let k = 0; k < n; k++) {
    const o = pixelIndices[k] * 4
    const r = block[o]
    const g = block[o + 1]
    const b = block[o + 2]
    const a = block[o + 3]
    mr += r
    mg += g
    mb += b
    ma += a
    if (r < minR) minR = r
    if (g < minG) minG = g
    if (b < minB) minB = b
    if (a < minA) minA = a
    if (r > maxR) maxR = r
    if (g > maxG) maxG = g
    if (b > maxB) maxB = b
    if (a > maxA) maxA = a
  }
  mr /= n
  mg /= n
  mb /= n
  ma /= n

  // 退化：单色块
  if (minR === maxR && minG === maxG && minB === maxB && minA === maxA) {
    const c: [number, number, number, number] = [minR, minG, minB, minA]
    return { ep0: c, ep1: [c[0], c[1], c[2], c[3]] }
  }

  // 初始主轴：最大跨度对角线，再用幂迭代求 4D 协方差主特征向量
  let ax = maxR - minR
  let ay = maxG - minG
  let az = maxB - minB
  let aw = maxA - minA
  for (let it = 0; it < 4; it++) {
    let nx = 0
    let ny = 0
    let nz = 0
    let nw = 0
    for (let k = 0; k < n; k++) {
      const o = pixelIndices[k] * 4
      const dr = block[o] - mr
      const dg = block[o + 1] - mg
      const db = block[o + 2] - mb
      const da = block[o + 3] - ma
      const dot = dr * ax + dg * ay + db * az + da * aw
      nx += dr * dot
      ny += dg * dot
      nz += db * dot
      nw += da * dot
    }
    const len = Math.hypot(nx, ny, nz, nw)
    if (len < 1e-6) break
    ax = nx / len
    ay = ny / len
    az = nz / len
    aw = nw / len
  }

  let lo = Infinity
  let hi = -Infinity
  let loIdx = pixelIndices[0]
  let hiIdx = pixelIndices[0]
  for (let k = 0; k < n; k++) {
    const p = pixelIndices[k]
    const o = p * 4
    const proj = (block[o] - mr) * ax + (block[o + 1] - mg) * ay + (block[o + 2] - mb) * az + (block[o + 3] - ma) * aw
    if (proj < lo) {
      lo = proj
      loIdx = p
    }
    if (proj > hi) {
      hi = proj
      hiIdx = p
    }
  }

  let e0: [number, number, number, number] = [
    block[loIdx * 4],
    block[loIdx * 4 + 1],
    block[loIdx * 4 + 2],
    block[loIdx * 4 + 3]
  ]
  let e1: [number, number, number, number] = [
    block[hiIdx * 4],
    block[hiIdx * 4 + 1],
    block[hiIdx * 4 + 2],
    block[hiIdx * 4 + 3]
  ]

  // 2 轮交替最小二乘细化端点
  const maxW = weights.length - 1
  for (let iter = 0; iter < 2; iter++) {
    const dr = e1[0] - e0[0]
    const dg = e1[1] - e0[1]
    const db = e1[2] - e0[2]
    const da = e1[3] - e0[3]
    const denom = dr * dr + dg * dg + db * db + da * da
    if (denom < 1) break

    let aa = 0
    let ab = 0
    let bb = 0
    let xr0 = 0
    let xg0 = 0
    let xb0 = 0
    let xa0 = 0
    let xr1 = 0
    let xg1 = 0
    let xb1 = 0
    let xa1 = 0

    for (let k = 0; k < n; k++) {
      const o = pixelIndices[k] * 4
      const r = block[o]
      const g = block[o + 1]
      const b = block[o + 2]
      const a = block[o + 3]
      const t = ((r - e0[0]) * dr + (g - e0[1]) * dg + (b - e0[2]) * db + (a - e0[3]) * da) / denom
      const q = Math.max(0, Math.min(maxW, Math.round(t * maxW)))
      const w1 = weights[q] / 64
      const w0 = 1 - w1
      aa += w0 * w0
      ab += w0 * w1
      bb += w1 * w1
      xr0 += w0 * r
      xg0 += w0 * g
      xb0 += w0 * b
      xa0 += w0 * a
      xr1 += w1 * r
      xg1 += w1 * g
      xb1 += w1 * b
      xa1 += w1 * a
    }

    const det = aa * bb - ab * ab
    if (Math.abs(det) < 1e-4) break
    e0 = [
      clampByte((bb * xr0 - ab * xr1) / det),
      clampByte((bb * xg0 - ab * xg1) / det),
      clampByte((bb * xb0 - ab * xb1) / det),
      clampByte((bb * xa0 - ab * xa1) / det)
    ]
    e1 = [
      clampByte((-ab * xr0 + aa * xr1) / det),
      clampByte((-ab * xg0 + aa * xg1) / det),
      clampByte((-ab * xb0 + aa * xb1) / det),
      clampByte((-ab * xa0 + aa * xa1) / det)
    ]
  }

  return { ep0: e0, ep1: e1 }
}

const ALL_16: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]

/** 编码单个 4×4 块为 BC7 Mode 6（1 子集，RGBA7777+P → RGBA8888，4-bit 索引）。 */
function encodeBlockMode6(block: Uint8Array): { bytes: Uint8Array; error: number } {
  const { ep0, ep1 } = fitRgbaEndpoints(block, ALL_16, W4)

  let bestErr = Infinity
  let bestE0: [number, number, number, number] = [0, 0, 0, 0]
  let bestE1: [number, number, number, number] = [0, 0, 0, 0]
  let bestP0 = 0
  let bestP1 = 0
  const bestIdx = new Uint8Array(16)
  const tmpIdx = new Uint8Array(16)

  // 穷举 (P0, P1) ∈ {0,1}²，7-bit 量化到带 p-bit 的最近 8-bit 端点
  for (let p0 = 0; p0 <= 1; p0++) {
    const q0: [number, number, number, number] = [
      Math.max(0, Math.min(127, Math.round((ep0[0] - p0) / 2))),
      Math.max(0, Math.min(127, Math.round((ep0[1] - p0) / 2))),
      Math.max(0, Math.min(127, Math.round((ep0[2] - p0) / 2))),
      Math.max(0, Math.min(127, Math.round((ep0[3] - p0) / 2)))
    ]
    const r0 = (q0[0] << 1) | p0
    const g0 = (q0[1] << 1) | p0
    const b0 = (q0[2] << 1) | p0
    const a0 = (q0[3] << 1) | p0

    for (let p1 = 0; p1 <= 1; p1++) {
      const q1: [number, number, number, number] = [
        Math.max(0, Math.min(127, Math.round((ep1[0] - p1) / 2))),
        Math.max(0, Math.min(127, Math.round((ep1[1] - p1) / 2))),
        Math.max(0, Math.min(127, Math.round((ep1[2] - p1) / 2))),
        Math.max(0, Math.min(127, Math.round((ep1[3] - p1) / 2)))
      ]
      const r1 = (q1[0] << 1) | p1
      const g1 = (q1[1] << 1) | p1
      const b1 = (q1[2] << 1) | p1
      const a1 = (q1[3] << 1) | p1

      // 预计算 16 级调色板
      const pr = new Int16Array(16)
      const pg = new Int16Array(16)
      const pb = new Int16Array(16)
      const pa = new Int16Array(16)
      for (let i = 0; i < 16; i++) {
        const w = W4[i]
        pr[i] = interp(r0, r1, w)
        pg[i] = interp(g0, g1, w)
        pb[i] = interp(b0, b1, w)
        pa[i] = interp(a0, a1, w)
      }

      let totalErr = 0
      for (let p = 0; p < 16; p++) {
        const o = p * 4
        const r = block[o]
        const g = block[o + 1]
        const b = block[o + 2]
        const a = block[o + 3]
        let minD = Infinity
        let minI = 0
        for (let i = 0; i < 16; i++) {
          const dr = r - pr[i]
          const dg = g - pg[i]
          const db = b - pb[i]
          const da = a - pa[i]
          const d = dr * dr + dg * dg + db * db + da * da * 2 // Alpha 权重加倍保边缘锐度
          if (d < minD) {
            minD = d
            minI = i
          }
        }
        tmpIdx[p] = minI
        totalErr += minD
        if (totalErr >= bestErr) break
      }

      if (totalErr < bestErr) {
        bestErr = totalErr
        bestE0 = q0
        bestE1 = q1
        bestP0 = p0
        bestP1 = p1
        bestIdx.set(tmpIdx)
      }
    }
  }

  // 锚点像素 0 的 MSB 必须为 0（index < 8）
  if (bestIdx[0] >= 8) {
    const te = bestE0
    bestE0 = bestE1
    bestE1 = te
    const tp = bestP0
    bestP0 = bestP1
    bestP1 = tp
    for (let i = 0; i < 16; i++) bestIdx[i] = 15 - bestIdx[i]
  }

  const w = new BitWriter128()
  w.write(0b1000000, 7) // Mode 6
  w.write(bestE0[0], 7)
  w.write(bestE1[0], 7)
  w.write(bestE0[1], 7)
  w.write(bestE1[1], 7)
  w.write(bestE0[2], 7)
  w.write(bestE1[2], 7)
  w.write(bestE0[3], 7)
  w.write(bestE1[3], 7)
  w.write(bestP0, 1)
  w.write(bestP1, 1)
  w.write(bestIdx[0], 3) // 像素 0 锚点 3 bit
  for (let i = 1; i < 16; i++) w.write(bestIdx[i], 4)
  return { bytes: w.bytes, error: bestErr }
}

/** 编码单个 4×4 块为 BC7 Mode 5（1 子集，RGB777 与独立 A8 解耦，各 2-bit 索引）。 */
function encodeBlockMode5(block: Uint8Array): { bytes: Uint8Array; error: number } {
  // 分别拟合 RGB（忽略全透明像素的颜色噪声）与 Alpha
  const opaquePixels: number[] = []
  let minA = 255
  let maxA = 0
  for (let p = 0; p < 16; p++) {
    const a = block[p * 4 + 3]
    if (a < minA) minA = a
    if (a > maxA) maxA = a
    if (a > 0) opaquePixels.push(p)
  }
  const rgbPool = opaquePixels.length > 0 ? opaquePixels : ALL_16
  // 用临时不透明块拟合纯 RGB 主轴
  const rgbOnly = new Uint8Array(64)
  for (let p = 0; p < 16; p++) {
    const o = p * 4
    rgbOnly[o] = block[o]
    rgbOnly[o + 1] = block[o + 1]
    rgbOnly[o + 2] = block[o + 2]
    rgbOnly[o + 3] = 255
  }
  const { ep0, ep1 } = fitRgbaEndpoints(rgbOnly, rgbPool, W2)

  // 7-bit 量化（硬件解码 (v<<1)|(v>>6)）
  const q7 = (c: number): number => Math.max(0, Math.min(127, Math.round((c * 127) / 255)))
  const e7 = (v: number): number => (v << 1) | (v >> 6)

  let q0: [number, number, number] = [q7(ep0[0]), q7(ep0[1]), q7(ep0[2])]
  let q1: [number, number, number] = [q7(ep1[0]), q7(ep1[1]), q7(ep1[2])]
  const r0 = e7(q0[0])
  const g0 = e7(q0[1])
  const b0 = e7(q0[2])
  const r1 = e7(q1[0])
  const g1 = e7(q1[1])
  const b1 = e7(q1[2])

  const cIdx = new Uint8Array(16)
  const aIdx = new Uint8Array(16)
  let totalErr = 0

  for (let p = 0; p < 16; p++) {
    const o = p * 4
    const r = block[o]
    const g = block[o + 1]
    const b = block[o + 2]
    const a = block[o + 3]

    let bestCd = Infinity
    let bestCi = 0
    for (let i = 0; i < 4; i++) {
      const w = W2[i]
      const dr = r - interp(r0, r1, w)
      const dg = g - interp(g0, g1, w)
      const db = b - interp(b0, b1, w)
      const d = dr * dr + dg * dg + db * db
      if (d < bestCd) {
        bestCd = d
        bestCi = i
      }
    }
    cIdx[p] = bestCi

    let bestAd = Infinity
    let bestAi = 0
    for (let i = 0; i < 4; i++) {
      const da = a - interp(minA, maxA, W2[i])
      const d = da * da * 2
      if (d < bestAd) {
        bestAd = d
        bestAi = i
      }
    }
    aIdx[p] = bestAi
    totalErr += bestCd + bestAd
  }

  // 颜色锚点像素 0 必须 < 2
  if (cIdx[0] >= 2) {
    const t = q0
    q0 = q1
    q1 = t
    for (let i = 0; i < 16; i++) cIdx[i] = 3 - cIdx[i]
  }
  // Alpha 锚点像素 0 必须 < 2
  let a0 = minA
  let a1 = maxA
  if (aIdx[0] >= 2) {
    a0 = maxA
    a1 = minA
    for (let i = 0; i < 16; i++) aIdx[i] = 3 - aIdx[i]
  }

  const w = new BitWriter128()
  w.write(0b100000, 6) // Mode 5
  w.write(0, 2) // rotation = 0
  w.write(q0[0], 7)
  w.write(q1[0], 7)
  w.write(q0[1], 7)
  w.write(q1[1], 7)
  w.write(q0[2], 7)
  w.write(q1[2], 7)
  w.write(a0, 8)
  w.write(a1, 8)
  w.write(cIdx[0], 1)
  for (let i = 1; i < 16; i++) w.write(cIdx[i], 2)
  w.write(aIdx[0], 1)
  for (let i = 1; i < 16; i++) w.write(aIdx[i], 2)
  return { bytes: w.bytes, error: totalErr }
}

/** 编码单个 4×4 块为 BC7 Mode 7（双子集 16 几何分割，RGBA5555+P → RGBA6666，2-bit 索引）。 */
function encodeBlockMode7(block: Uint8Array): { bytes: Uint8Array; error: number } {
  let bestErr = Infinity
  let bestPart = 0
  const bestQ: [number, number, number, number][] = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ]
  const bestP = [0, 0, 0, 0]
  const bestIdx = new Uint8Array(16)

  const expand6 = (c5: number, p: number): number => {
    const c6 = (c5 << 1) | p
    return (c6 << 2) | (c6 >> 4)
  }
  const quant5 = (c8: number, p: number): number => {
    // 反推最近的 5-bit 值使 expand6(c5, p) 最接近 c8
    const c6 = Math.round((c8 * 63) / 255)
    return Math.max(0, Math.min(31, Math.round((c6 - p) / 2)))
  }

  for (let part = 0; part < BC7_PART2_SUBSETS.length; part++) {
    const map = BC7_PART2_SUBSETS[part]
    const sub0: number[] = []
    const sub1: number[] = []
    for (let i = 0; i < 16; i++) {
      if (map[i] === 0) sub0.push(i)
      else sub1.push(i)
    }

    const fitSubset = (
      pixels: readonly number[]
    ): {
      q0: [number, number, number, number]
      q1: [number, number, number, number]
      p0: number
      p1: number
      idx: Map<number, number>
      err: number
    } => {
      const { ep0, ep1 } = fitRgbaEndpoints(block, pixels, W2)
      let subBestErr = Infinity
      let subQ0: [number, number, number, number] = [0, 0, 0, 0]
      let subQ1: [number, number, number, number] = [0, 0, 0, 0]
      let subP0 = 0
      let subP1 = 0
      const subIdx = new Map<number, number>()
      const curIdx = new Map<number, number>()

      for (let p0 = 0; p0 <= 1; p0++) {
        const q0: [number, number, number, number] = [
          quant5(ep0[0], p0),
          quant5(ep0[1], p0),
          quant5(ep0[2], p0),
          quant5(ep0[3], p0)
        ]
        const r0 = expand6(q0[0], p0)
        const g0 = expand6(q0[1], p0)
        const b0 = expand6(q0[2], p0)
        const a0 = expand6(q0[3], p0)
        for (let p1 = 0; p1 <= 1; p1++) {
          const q1: [number, number, number, number] = [
            quant5(ep1[0], p1),
            quant5(ep1[1], p1),
            quant5(ep1[2], p1),
            quant5(ep1[3], p1)
          ]
          const r1 = expand6(q1[0], p1)
          const g1 = expand6(q1[1], p1)
          const b1 = expand6(q1[2], p1)
          const a1 = expand6(q1[3], p1)
          let e = 0
          for (let k = 0; k < pixels.length; k++) {
            const p = pixels[k]
            const o = p * 4
            const r = block[o]
            const g = block[o + 1]
            const b = block[o + 2]
            const a = block[o + 3]
            let md = Infinity
            let mi = 0
            for (let i = 0; i < 4; i++) {
              const w = W2[i]
              const dr = r - interp(r0, r1, w)
              const dg = g - interp(g0, g1, w)
              const db = b - interp(b0, b1, w)
              const da = a - interp(a0, a1, w)
              const d = dr * dr + dg * dg + db * db + da * da * 2
              if (d < md) {
                md = d
                mi = i
              }
            }
            curIdx.set(p, mi)
            e += md
            if (e >= subBestErr) break
          }
          if (e < subBestErr) {
            subBestErr = e
            subQ0 = q0
            subQ1 = q1
            subP0 = p0
            subP1 = p1
            subIdx.clear()
            for (const [k, v] of curIdx) subIdx.set(k, v)
          }
        }
      }
      return { q0: subQ0, q1: subQ1, p0: subP0, p1: subP1, idx: subIdx, err: subBestErr }
    }

    const r0 = fitSubset(sub0)
    if (r0.err >= bestErr) continue
    const r1 = fitSubset(sub1)
    const tot = r0.err + r1.err
    if (tot >= bestErr) continue

    bestErr = tot
    bestPart = part
    bestQ[0] = r0.q0
    bestQ[1] = r0.q1
    bestQ[2] = r1.q0
    bestQ[3] = r1.q1
    bestP[0] = r0.p0
    bestP[1] = r0.p1
    bestP[2] = r1.p0
    bestP[3] = r1.p1
    for (const [p, v] of r0.idx) bestIdx[p] = v
    for (const [p, v] of r1.idx) bestIdx[p] = v
  }

  // 子集 0 锚点 = 0，子集 1 锚点 = BC7_PART2_ANCHOR[bestPart]
  const map = BC7_PART2_SUBSETS[bestPart]
  const anchor1 = BC7_PART2_ANCHOR[bestPart]
  if (bestIdx[0] >= 2) {
    const tq = bestQ[0]
    bestQ[0] = bestQ[1]
    bestQ[1] = tq
    const tp = bestP[0]
    bestP[0] = bestP[1]
    bestP[1] = tp
    for (let i = 0; i < 16; i++) if (map[i] === 0) bestIdx[i] = 3 - bestIdx[i]
  }
  if (bestIdx[anchor1] >= 2) {
    const tq = bestQ[2]
    bestQ[2] = bestQ[3]
    bestQ[3] = tq
    const tp = bestP[2]
    bestP[2] = bestP[3]
    bestP[3] = tp
    for (let i = 0; i < 16; i++) if (map[i] === 1) bestIdx[i] = 3 - bestIdx[i]
  }

  const w = new BitWriter128()
  w.write(0b10000000, 8) // Mode 7
  w.write(bestPart, 6)
  for (let ch = 0; ch < 4; ch++) {
    for (let e = 0; e < 4; e++) w.write(bestQ[e][ch], 5)
  }
  for (let e = 0; e < 4; e++) w.write(bestP[e], 1)
  for (let i = 0; i < 16; i++) {
    w.write(bestIdx[i], i === 0 || i === anchor1 ? 1 : 2)
  }
  return { bytes: w.bytes, error: bestErr }
}

/** 编码单个 4×4 RGBA8 块为 16 字节 BC7 数据（Mode 6 / Mode 5 / 高误差块 Mode 7 自动择优）。 */
export function encodeBc7Block(block: Uint8Array): Uint8Array {
  let best = encodeBlockMode6(block)
  if (best.error === 0) return best.bytes

  // 仅当存在明显误差时尝试 Mode 5（独立 Alpha）和 Mode 7（双子集分割），兼顾画质与速度
  if (best.error > 180) {
    const m5 = encodeBlockMode5(block)
    if (m5.error < best.error) best = m5
  }
  if (best.error > 1200) {
    const m7 = encodeBlockMode7(block)
    if (m7.error < best.error) best = m7
  }
  return best.bytes
}

/** 将整幅 RGBA8 图像编码为 BC7 块序列（行主序 4×4 块，边缘不足 4 像素时 clamp 补齐）。 */
export function encodeBc7Surface(img: RgbaImage): Buffer {
  const bw = Math.max(1, Math.ceil(img.width / 4))
  const bh = Math.max(1, Math.ceil(img.height / 4))
  const out = Buffer.alloc(bw * bh * 16)
  const block = new Uint8Array(64)
  let outOff = 0

  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      let bo = 0
      for (let py = 0; py < 4; py++) {
        const y = Math.min(img.height - 1, by * 4 + py)
        for (let px = 0; px < 4; px++) {
          const x = Math.min(img.width - 1, bx * 4 + px)
          const so = (y * img.width + x) * 4
          block[bo++] = img.data[so]
          block[bo++] = img.data[so + 1]
          block[bo++] = img.data[so + 2]
          block[bo++] = img.data[so + 3]
        }
      }
      const enc = encodeBc7Block(block)
      out.set(enc, outOff)
      outOff += 16
    }
  }
  return out
}

/**
 * 预乘 Alpha 盒式滤波降采样 2×（用于生成 mipmap 链，避免透明外缘混入黑色暗边）。
 * 尺寸向下取整且至少为 1（与 DirectX / PoE2 mip 链 108→54→27→13→6→3→1 完全一致）。
 */
export function downsampleMip(src: RgbaImage): RgbaImage {
  const nw = Math.max(1, Math.floor(src.width / 2))
  const nh = Math.max(1, Math.floor(src.height / 2))
  const dst = new Uint8Array(nw * nh * 4)

  for (let y = 0; y < nh; y++) {
    const sy0 = Math.min(src.height - 1, y * 2)
    const sy1 = Math.min(src.height - 1, y * 2 + 1)
    for (let x = 0; x < nw; x++) {
      const sx0 = Math.min(src.width - 1, x * 2)
      const sx1 = Math.min(src.width - 1, x * 2 + 1)
      const coords = [
        (sy0 * src.width + sx0) * 4,
        (sy0 * src.width + sx1) * 4,
        (sy1 * src.width + sx0) * 4,
        (sy1 * src.width + sx1) * 4
      ]
      let pr = 0
      let pg = 0
      let pb = 0
      let sa = 0
      for (let i = 0; i < 4; i++) {
        const o = coords[i]
        const a = src.data[o + 3]
        pr += src.data[o] * a
        pg += src.data[o + 1] * a
        pb += src.data[o + 2] * a
        sa += a
      }
      const doff = (y * nw + x) * 4
      const avgA = Math.round(sa / 4)
      dst[doff + 3] = avgA
      if (sa > 0) {
        dst[doff] = clampByte(pr / sa)
        dst[doff + 1] = clampByte(pg / sa)
        dst[doff + 2] = clampByte(pb / sa)
      }
    }
  }
  return { width: nw, height: nh, data: dst }
}

/** 生成完整 mipmap 链（从 level 0 到 1×1）。 */
export function buildMipChain(base: RgbaImage): RgbaImage[] {
  const mips: RgbaImage[] = [base]
  let cur = base
  while (cur.width > 1 || cur.height > 1) {
    cur = downsampleMip(cur)
    mips.push(cur)
  }
  return mips
}

/**
 * 构建 PoE2 原生 2D UI 贴图对（`.dds` + `.dds.header`）。
 * 108×108 贴图实测字节完全对齐 PoE2 1.0 `worldmapcontentbossupgrade.dds(.header)`：
 *   - `.dds`        = 16,084 B（148 B DX10 BC7 头 + 7 级 mip 108→1）
 *   - `.dds.header` =  3,932 B（28 B PoE2 前缀 + 128 B RGBA8 传统头 + mip 2..6 共 5 级非压缩 RGBA8）
 */
export function encodePoe2WorldMapDds(base: RgbaImage, tailStartOverride?: number): { dds: Buffer; header: Buffer } {
  const mips = buildMipChain(base)
  const mipCount = mips.length

  // 1. 构建完整 DX10 BC7 .dds
  const ddsHeader = Buffer.alloc(148)
  ddsHeader.write('DDS ', 0, 4, 'ascii')
  ddsHeader.writeUInt32LE(124, 4) // dwSize
  ddsHeader.writeUInt32LE(0x21007, 8) // CAPS | HEIGHT | WIDTH | PIXELFORMAT | MIPMAPCOUNT
  ddsHeader.writeUInt32LE(base.height, 12)
  ddsHeader.writeUInt32LE(base.width, 16)
  ddsHeader.writeUInt32LE(0, 20) // dwPitchOrLinearSize
  ddsHeader.writeUInt32LE(1, 24) // dwDepth
  ddsHeader.writeUInt32LE(mipCount, 28) // dwMipMapCount
  // ddspf @76
  ddsHeader.writeUInt32LE(32, 76) // ddspf.dwSize
  ddsHeader.writeUInt32LE(0x4, 80) // DDPF_FOURCC
  ddsHeader.write('DX10', 84, 4, 'ascii')
  // dwCaps @108
  ddsHeader.writeUInt32LE(0x401008, 108) // COMPLEX | TEXTURE | MIPMAP
  // DX10 extended header @128
  ddsHeader.writeUInt32LE(98, 128) // DXGI_FORMAT_BC7_UNORM
  ddsHeader.writeUInt32LE(3, 132) // D3D10_RESOURCE_DIMENSION_TEXTURE2D
  ddsHeader.writeUInt32LE(0, 136) // miscFlag
  ddsHeader.writeUInt32LE(1, 140) // arraySize
  ddsHeader.writeUInt32LE(0, 144) // miscFlags2

  const bc7Levels = mips.map((m) => encodeBc7Surface(m))
  const dds = Buffer.concat([ddsHeader, ...bc7Levels])

  // 2. 构建配套 .dds.header（默认尾部 mip 从 level 2 开始；支持按原版 .dds.header 保持一致的起始 mip 级）
  const defaultTailStart = mipCount > 2 ? 2 : 0
  const tailStart =
    tailStartOverride != null && tailStartOverride >= 0 && tailStartOverride < mipCount
      ? tailStartOverride
      : defaultTailStart
  const tailMips = mips.slice(tailStart)
  const tailTop = tailMips[0]

  const innerHdr = Buffer.alloc(128)
  innerHdr.write('DDS ', 0, 4, 'ascii')
  innerHdr.writeUInt32LE(124, 4)
  innerHdr.writeUInt32LE(0x2100f, 8) // CAPS | HEIGHT | WIDTH | PITCH | PIXELFORMAT | MIPMAPCOUNT
  innerHdr.writeUInt32LE(tailTop.height, 12)
  innerHdr.writeUInt32LE(tailTop.width, 16)
  innerHdr.writeUInt32LE(tailTop.width * 4, 20)
  innerHdr.writeUInt32LE(1, 24)
  innerHdr.writeUInt32LE(tailMips.length, 28)
  // ddspf: RGBA8
  innerHdr.writeUInt32LE(32, 76)
  innerHdr.writeUInt32LE(0x41, 80) // DDPF_ALPHAPIXELS | DDPF_RGB
  innerHdr.writeUInt32LE(0, 84)
  innerHdr.writeUInt32LE(32, 88) // dwRGBBitCount
  innerHdr.writeUInt32LE(0x000000ff, 92) // R mask
  innerHdr.writeUInt32LE(0x0000ff00, 96) // G mask
  innerHdr.writeUInt32LE(0x00ff0000, 100) // B mask
  innerHdr.writeUInt32LE(0xff000000, 104) // A mask
  innerHdr.writeUInt32LE(0x401008, 108)

  const tailPixels = Buffer.concat(tailMips.map((m) => Buffer.from(m.data)))
  const tailDds = Buffer.concat([innerHdr, tailPixels])

  const prefix = Buffer.alloc(28)
  prefix.writeUInt32LE(3, 0) // PoE2 texture header version 3
  prefix.writeUInt32LE(base.width, 4)
  prefix.writeUInt32LE(base.height, 8)
  prefix.writeUInt32LE(mipCount, 12)
  prefix.writeUInt32LE(213, 16) // 0xd5（与原版 worldmapcontent*.dds.header 一致）
  prefix.writeUInt32LE(tailDds.length, 20)
  prefix.writeUInt32LE(dds.length, 24)

  return { dds, header: Buffer.concat([prefix, tailDds]) }
}

/**
 * 原位替换 DX10 BC7 图集（如 `art/2dart/minimap/player.dds`，896×5760，64×64 格子）中单个格子的 BC7 块。
 * 覆盖 mip 0..maxMip（默认 mip 0..4：64×64 → 32×32 → 16×16 → 8×8 → 4×4），不改写其余格子与文件总长。
 */
export function patchBc7AtlasCell(
  ddsBuf: Buffer,
  col: number,
  row: number,
  cellImg: RgbaImage,
  maxMip = 4
): void {
  if (ddsBuf.length < 148 || ddsBuf.toString('ascii', 0, 4) !== 'DDS ' || ddsBuf.toString('ascii', 84, 88) !== 'DX10') {
    throw new Error('BC7 图集补丁：输入不是合法的 DX10 DDS 文件')
  }
  const dxgi = ddsBuf.readUInt32LE(128)
  if (dxgi !== 98) {
    throw new Error(`BC7 图集补丁：仅支持 DXGI_FORMAT_BC7_UNORM(98)，实得 ${dxgi}`)
  }
  const atlasH = ddsBuf.readUInt32LE(12)
  const atlasW = ddsBuf.readUInt32LE(16)
  const mipCount = Math.max(1, ddsBuf.readUInt32LE(28))
  const cellSize = cellImg.width
  if (cellImg.height !== cellSize) {
    throw new Error(`BC7 图集补丁：格子图像必须为正方形，实得 ${cellImg.width}×${cellImg.height}`)
  }

  // 逐级计算图集 mip 偏移并写入对应格子块
  let mipOff = 148
  let curAtlasW = atlasW
  let curAtlasH = atlasH
  let curCell: RgbaImage = cellImg
  const limit = Math.min(mipCount - 1, maxMip)

  for (let mip = 0; mip < mipCount; mip++) {
    const atlasBw = Math.max(1, Math.ceil(curAtlasW / 4))
    const atlasBh = Math.max(1, Math.ceil(curAtlasH / 4))
    const mipBytes = atlasBw * atlasBh * 16

    if (mip <= limit && curCell.width >= 4 && curCell.height >= 4) {
      const cellBw = curCell.width / 4
      const cellBh = curCell.height / 4
      if (Number.isInteger(cellBw) && Number.isInteger(cellBh)) {
        const startBx = col * cellBw
        const startBy = row * cellBh
        if (startBx + cellBw <= atlasBw && startBy + cellBh <= atlasBh) {
          const encoded = encodeBc7Surface(curCell)
          for (let by = 0; by < cellBh; by++) {
            const srcRowStart = by * cellBw * 16
            const dstRowStart = mipOff + ((startBy + by) * atlasBw + startBx) * 16
            encoded.copy(ddsBuf, dstRowStart, srcRowStart, srcRowStart + cellBw * 16)
          }
        }
      }
      curCell = downsampleMip(curCell)
    }

    mipOff += mipBytes
    curAtlasW = Math.max(1, Math.floor(curAtlasW / 2))
    curAtlasH = Math.max(1, Math.floor(curAtlasH / 2))
  }
}

/** 轻量无依赖 PNG 解码器（支持 8-bit RGB / RGBA / Grayscale / Grayscale+Alpha 非隔行 PNG）。 */
export function decodePngRgba(buf: Buffer): RgbaImage {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a) {
    throw new Error('PNG 解码失败：文件头非法')
  }
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  let interlace = 0
  const idats: Buffer[] = []

  let pos = 8
  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    const dataStart = pos + 8
    const dataEnd = dataStart + len
    if (dataEnd + 4 > buf.length) break
    if (type === 'IHDR') {
      width = buf.readUInt32BE(dataStart)
      height = buf.readUInt32BE(dataStart + 4)
      bitDepth = buf[dataStart + 8]
      colorType = buf[dataStart + 9]
      interlace = buf[dataStart + 12]
    } else if (type === 'IDAT') {
      idats.push(buf.subarray(dataStart, dataEnd))
    } else if (type === 'IEND') {
      break
    }
    pos = dataEnd + 4
  }

  if (!width || !height || bitDepth !== 8 || interlace !== 0) {
    throw new Error(`PNG 解码暂不支持该格式（${width}×${height}, depth=${bitDepth}, interlace=${interlace}）`)
  }
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 0 ? 1 : 0
  if (!bpp) throw new Error(`PNG 解码暂不支持 colorType=${colorType}`)

  const raw = inflateSync(Buffer.concat(idats))
  const stride = width * bpp
  const recon = new Uint8Array(height * stride)

  const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c
    const pa = Math.abs(p - a)
    const pb = Math.abs(p - b)
    const pc = Math.abs(p - c)
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
  }

  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]
    const srcRow = y * (stride + 1) + 1
    const dstRow = y * stride
    for (let x = 0; x < stride; x++) {
      const val = raw[srcRow + x]
      const a = x >= bpp ? recon[dstRow + x - bpp] : 0
      const b = y > 0 ? recon[dstRow - stride + x] : 0
      const c = x >= bpp && y > 0 ? recon[dstRow - stride + x - bpp] : 0
      let out = val
      if (f === 1) out = (val + a) & 0xff
      else if (f === 2) out = (val + b) & 0xff
      else if (f === 3) out = (val + ((a + b) >> 1)) & 0xff
      else if (f === 4) out = (val + paeth(a, b, c)) & 0xff
      recon[dstRow + x] = out
    }
  }

  if (colorType === 6) return { width, height, data: recon }

  const rgba = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const d = i * 4
    if (colorType === 2) {
      rgba[d] = recon[i * 3]
      rgba[d + 1] = recon[i * 3 + 1]
      rgba[d + 2] = recon[i * 3 + 2]
      rgba[d + 3] = 255
    } else if (colorType === 4) {
      const g = recon[i * 2]
      rgba[d] = g
      rgba[d + 1] = g
      rgba[d + 2] = g
      rgba[d + 3] = recon[i * 2 + 1]
    } else {
      const g = recon[i]
      rgba[d] = g
      rgba[d + 1] = g
      rgba[d + 2] = g
      rgba[d + 3] = 255
    }
  }
  return { width, height, data: rgba }
}

// ============================================================================
// BC7 (DXGI_FORMAT_BC7_UNORM) 全模式（Mode 0..7）纯 TypeScript 解码器
// 分割与锚点表取自 Khronos BPTC / DirectXTex 规范常量，供贴图叠加角标时无损读回原图。
// ============================================================================

const W3 = [0, 9, 18, 27, 37, 46, 55, 64] as const

const BC7_PART2_PACKED = [
  0xcccc, 0x8888, 0xeeee, 0xecc8, 0xc880, 0xfeec, 0xfec8, 0xec80, 0xc800, 0xffec, 0xfe80, 0xe800, 0xffe8, 0xff00,
  0xfff0, 0xf000, 0xf710, 0x8e, 0x7100, 0x8ce, 0x8c, 0x7310, 0x3100, 0x8cce, 0x88c, 0x3110, 0x6666, 0x366c, 0x17e8,
  0xff0, 0x718e, 0x399c, 0xaaaa, 0xf0f0, 0x5a5a, 0x33cc, 0x3c3c, 0x55aa, 0x9696, 0xa55a, 0x73ce, 0x13c8, 0x324c, 0x3bdc,
  0x6996, 0xc33c, 0x9966, 0x660, 0x272, 0x4e4, 0x4e40, 0x2720, 0xc936, 0x936c, 0x39c6, 0x639c, 0x9336, 0x9cc6, 0x817e,
  0xe718, 0xccf0, 0xfcc, 0x7744, 0xee22
] as const

const BC7_PART3_PACKED = [
  0xaa685050, 0x6a5a5040, 0x5a5a4200, 0x5450a0a8, 0xa5a50000, 0xa0a05050, 0x5555a0a0, 0x5a5a5050, 0xaa550000,
  0xaa555500, 0xaaaa5500, 0x90909090, 0x94949494, 0xa4a4a4a4, 0xa9a59450, 0x2a0a4250, 0xa5945040, 0xa425054,
  0xa5a5a500, 0x55a0a0a0, 0xa8a85454, 0x6a6a4040, 0xa4a45000, 0x1a1a0500, 0x50a4a4, 0xaaa59090, 0x14696914, 0x69691400,
  0xa08585a0, 0xaa821414, 0x50a4a450, 0x6a5a0200, 0xa9a58000, 0x5090a0a8, 0xa8a09050, 0x24242424, 0xaa5500, 0x24924924,
  0x24499224, 0x50a50a50, 0x500aa550, 0xaaaa4444, 0x66660000, 0xa5a0a5a0, 0x50a050a0, 0x69286928, 0x44aaaa44,
  0x66666600, 0xaa444444, 0x54a854a8, 0x95809580, 0x96969600, 0xa85454a8, 0x80959580, 0xaa141414, 0x96960000,
  0xaaaa1414, 0xa05050a0, 0xa0a5a5a0, 0x96000000, 0x40804080, 0xa9a8a9a8, 0xaaaaaa44, 0x2a4a5254
] as const

const BC7_ANCHOR2 = [
  15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 2, 8, 2, 2, 8, 8, 15, 2, 8, 2, 2, 8, 8, 2, 2, 15,
  15, 6, 8, 2, 8, 15, 15, 2, 8, 2, 2, 2, 15, 15, 6, 6, 2, 6, 8, 15, 15, 2, 2, 15, 15, 15, 15, 15, 2, 2, 15
] as const

const BC7_ANCHOR3A = [
  3, 3, 15, 15, 8, 3, 15, 15, 8, 8, 6, 6, 6, 5, 3, 3, 3, 3, 8, 15, 3, 3, 6, 10, 5, 8, 8, 6, 8, 5, 15, 15, 8, 15, 3, 5,
  6, 10, 8, 15, 15, 3, 15, 5, 15, 15, 15, 15, 3, 15, 5, 5, 5, 8, 5, 10, 5, 10, 8, 13, 15, 12, 3, 3
] as const

const BC7_ANCHOR3B = [
  15, 8, 8, 3, 15, 15, 3, 8, 15, 15, 15, 15, 15, 15, 15, 8, 15, 8, 15, 3, 15, 8, 15, 8, 3, 15, 6, 10, 15, 15, 10, 8,
  15, 3, 15, 10, 10, 8, 9, 10, 6, 15, 8, 15, 3, 6, 6, 8, 15, 3, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 3, 15, 15, 8
] as const

interface Bc7ModeSpec {
  ns: number
  pb: number
  rb: number
  isb: number
  cb: number
  ab: number
  epb: number
  spb: number
  ib: number
  ib2: number
}

const BC7_MODES: readonly Bc7ModeSpec[] = [
  { ns: 3, pb: 4, rb: 0, isb: 0, cb: 4, ab: 0, epb: 1, spb: 0, ib: 3, ib2: 0 }, // Mode 0
  { ns: 2, pb: 6, rb: 0, isb: 0, cb: 6, ab: 0, epb: 0, spb: 1, ib: 3, ib2: 0 }, // Mode 1
  { ns: 3, pb: 6, rb: 0, isb: 0, cb: 5, ab: 0, epb: 0, spb: 0, ib: 2, ib2: 0 }, // Mode 2
  { ns: 2, pb: 6, rb: 0, isb: 0, cb: 7, ab: 0, epb: 1, spb: 0, ib: 2, ib2: 0 }, // Mode 3
  { ns: 1, pb: 0, rb: 2, isb: 1, cb: 5, ab: 6, epb: 0, spb: 0, ib: 2, ib2: 3 }, // Mode 4
  { ns: 1, pb: 0, rb: 2, isb: 0, cb: 7, ab: 8, epb: 0, spb: 0, ib: 2, ib2: 2 }, // Mode 5
  { ns: 1, pb: 0, rb: 0, isb: 0, cb: 7, ab: 7, epb: 1, spb: 0, ib: 4, ib2: 0 }, // Mode 6
  { ns: 2, pb: 6, rb: 0, isb: 0, cb: 5, ab: 5, epb: 1, spb: 0, ib: 2, ib2: 0 } // Mode 7
]

function unquantizeBc7(val: number, bits: number): number {
  if (bits >= 8) return val & 0xff
  const shifted = val << (8 - bits)
  return (shifted | (shifted >> bits)) & 0xff
}

function bc7SubsetOf(ns: number, part: number, idx: number): number {
  if (ns === 1) return 0
  if (ns === 2) return (BC7_PART2_PACKED[part] >>> idx) & 1
  return (BC7_PART3_PACKED[part] >>> (idx * 2)) & 3
}

function isBc7Anchor(ns: number, part: number, idx: number): boolean {
  if (idx === 0) return true
  if (ns === 2) return idx === BC7_ANCHOR2[part]
  if (ns === 3) return idx === BC7_ANCHOR3A[part] || idx === BC7_ANCHOR3B[part]
  return false
}

/** 解码单个 16 字节 BC7 块 → 64 字节 RGBA8（4×4 像素行主序）。 */
export function decodeBc7Block(src: Uint8Array, offset: number, dst: Uint8Array): void {
  const b0 = src[offset]
  if (b0 === 0) {
    dst.fill(0)
    return
  }
  let mode = 0
  while (mode < 8 && ((b0 >>> mode) & 1) === 0) mode++
  if (mode >= 8) {
    dst.fill(0)
    return
  }
  const m = BC7_MODES[mode]
  let bitPos = mode + 1
  const readBits = (w: number): number => {
    let v = 0
    for (let i = 0; i < w; i++) {
      const byte = src[offset + (bitPos >> 3)]
      if ((byte >>> (bitPos & 7)) & 1) v |= 1 << i
      bitPos++
    }
    return v
  }

  const part = m.pb ? readBits(m.pb) : 0
  const rot = m.rb ? readBits(m.rb) : 0
  const idxSel = m.isb ? readBits(m.isb) : 0

  const numEp = m.ns * 2
  const rEp = new Uint8Array(numEp)
  const gEp = new Uint8Array(numEp)
  const bEp = new Uint8Array(numEp)
  const aEp = new Uint8Array(numEp)

  for (let i = 0; i < numEp; i++) rEp[i] = readBits(m.cb)
  for (let i = 0; i < numEp; i++) gEp[i] = readBits(m.cb)
  for (let i = 0; i < numEp; i++) bEp[i] = readBits(m.cb)
  if (m.ab > 0) {
    for (let i = 0; i < numEp; i++) aEp[i] = readBits(m.ab)
  } else {
    aEp.fill(255)
  }

  let cBits = m.cb
  let aBits = m.ab
  if (m.epb) {
    for (let i = 0; i < numEp; i++) {
      const p = readBits(1)
      rEp[i] = (rEp[i] << 1) | p
      gEp[i] = (gEp[i] << 1) | p
      bEp[i] = (bEp[i] << 1) | p
      if (m.ab > 0) aEp[i] = (aEp[i] << 1) | p
    }
    cBits++
    if (m.ab > 0) aBits++
  } else if (m.spb) {
    for (let s = 0; s < m.ns; s++) {
      const p = readBits(1)
      for (let k = 0; k < 2; k++) {
        const i = s * 2 + k
        rEp[i] = (rEp[i] << 1) | p
        gEp[i] = (gEp[i] << 1) | p
        bEp[i] = (bEp[i] << 1) | p
      }
    }
    cBits++
  }

  for (let i = 0; i < numEp; i++) {
    rEp[i] = unquantizeBc7(rEp[i], cBits)
    gEp[i] = unquantizeBc7(gEp[i], cBits)
    bEp[i] = unquantizeBc7(bEp[i], cBits)
    if (m.ab > 0) aEp[i] = unquantizeBc7(aEp[i], aBits)
  }

  const idx1 = new Uint8Array(16)
  for (let i = 0; i < 16; i++) {
    const w = isBc7Anchor(m.ns, part, i) ? m.ib - 1 : m.ib
    idx1[i] = readBits(w)
  }
  const idx2 = m.ib2 > 0 ? new Uint8Array(16) : null
  if (idx2) {
    for (let i = 0; i < 16; i++) {
      const w = i === 0 ? m.ib2 - 1 : m.ib2
      idx2[i] = readBits(w)
    }
  }

  const weightsFor = (bits: number): readonly number[] => (bits === 2 ? W2 : bits === 3 ? W3 : W4)
  const wTable1 = weightsFor(m.ib)
  const wTable2 = m.ib2 > 0 ? weightsFor(m.ib2) : wTable1

  for (let i = 0; i < 16; i++) {
    const sub = bc7SubsetOf(m.ns, part, i)
    const e0 = sub * 2
    const e1 = e0 + 1

    const cw = idx2 && idxSel === 1 ? wTable2[idx2[i]] : wTable1[idx1[i]]
    const aw = idx2 ? (idxSel === 1 ? wTable1[idx1[i]] : wTable2[idx2[i]]) : cw

    let r = interp(rEp[e0], rEp[e1], cw)
    let g = interp(gEp[e0], gEp[e1], cw)
    let b = interp(bEp[e0], bEp[e1], cw)
    let a = m.ab > 0 ? interp(aEp[e0], aEp[e1], aw) : 255

    if (rot === 1) {
      const t = r
      r = a
      a = t
    } else if (rot === 2) {
      const t = g
      g = a
      a = t
    } else if (rot === 3) {
      const t = b
      b = a
      a = t
    }

    const o = i * 4
    dst[o] = r
    dst[o + 1] = g
    dst[o + 2] = b
    dst[o + 3] = a
  }
}

/** 解码 BC7 压缩表面字节为 RGBA8 图像。 */
export function decodeBc7Surface(buf: Uint8Array, width: number, height: number, offset = 0): RgbaImage {
  const bw = Math.max(1, Math.ceil(width / 4))
  const bh = Math.max(1, Math.ceil(height / 4))
  const data = new Uint8Array(width * height * 4)
  const blk = new Uint8Array(64)

  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const blkOff = offset + (by * bw + bx) * 16
      decodeBc7Block(buf, blkOff, blk)
      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py
        if (y >= height) break
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px
          if (x >= width) break
          const s = (py * 4 + px) * 4
          const d = (y * width + x) * 4
          data[d] = blk[s]
          data[d + 1] = blk[s + 1]
          data[d + 2] = blk[s + 2]
          data[d + 3] = blk[s + 3]
        }
      }
    }
  }
  return { width, height, data }
}

/** 解码 DX10 BC7 DDS 文件的 mip 0 为 RGBA8 图像（含 mipCount 元信息）。 */
export function decodeDdsBc7Mip0(ddsBuf: Buffer): RgbaImage & { mipCount: number } {
  if (ddsBuf.length < 148 || ddsBuf.toString('ascii', 0, 4) !== 'DDS ' || ddsBuf.toString('ascii', 84, 88) !== 'DX10') {
    throw new Error('BC7 DDS 解码：不是合法的 DX10 DDS 文件')
  }
  const dxgi = ddsBuf.readUInt32LE(128)
  if (dxgi !== 98 && dxgi !== 99) {
    throw new Error(`BC7 DDS 解码：仅支持 BC7_UNORM(98/99)，实得 ${dxgi}`)
  }
  const height = ddsBuf.readUInt32LE(12)
  const width = ddsBuf.readUInt32LE(16)
  const mipCount = Math.max(1, ddsBuf.readUInt32LE(28))
  const need = 148 + Math.ceil(width / 4) * Math.ceil(height / 4) * 16
  if (ddsBuf.length < need) {
    throw new Error(`BC7 DDS 解码：数据截断（需要 ${need} B，实得 ${ddsBuf.length} B）`)
  }
  return { ...decodeBc7Surface(ddsBuf, width, height, 148), mipCount }
}

/** 从原版 PoE2 `.dds.header` 推断尾部 mip 的起始级数（使重新编码的 `.dds.header` 字节结构完全一致）。 */
export function readDdsHeaderTailStart(headerBuf: Buffer | null | undefined, totalMips: number): number | undefined {
  if (!headerBuf || headerBuf.length < 156) return undefined
  if (headerBuf.toString('ascii', 28, 32) !== 'DDS ') return undefined
  const tailMips = headerBuf.readUInt32LE(28 + 28)
  if (tailMips <= 0 || tailMips > totalMips) return undefined
  return totalMips - tailMips
}
