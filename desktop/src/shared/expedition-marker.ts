/** 保持图集 64 像素格和 32 像素图例单元，留边后图形约 24 像素。 */
export const REMNANT_ICON_SIZE = 32
// 图标表只接受整数半径。游戏原半径 2，改为 3 后缩放图案，实际约为原来的 1.2 倍。
export const REMNANT_RADIUS = 3
const glyphScale = 2 * 1.2 / REMNANT_RADIUS

const colors = {
  Blue: [0x38bdf8, 0xbae6fd, 0x0a1420],
  Gold: [0xf5c542, 0xfff0a8, 0x1c1609],
  Red: [0xf87171, 0xffb9af, 0x220f14]
} as const

export type MarkerTier = keyof typeof colors
export interface RemnantMarker {
  tier: MarkerTier
  covered: boolean
  selected: boolean
}
export const REMNANT_MARKERS = (['Blue', 'Gold', 'Red'] as const).flatMap(tier =>
  [false, true].flatMap(covered => [false, true].map(selected => ({ tier, covered, selected }))))

/** 引线、药帽和火星的局部几何，外部保留黑边，避免亮地形吞掉细线。 */
function fuse(x: number, y: number): number {
  const u = (x - 40) * Math.SQRT1_2
  const v = (y - 20) * Math.SQRT1_2
  const cap = Math.max(Math.abs(u + v) - 7, Math.abs(u - v) - 4.5)
  const wire = Math.max(Math.abs(Math.hypot(x - 48, y - 16) - 7) - 2, x - 54, y - 19)
  const a = Math.abs(x - 54)
  const b = Math.abs(y - 11)
  const spark = Math.min(a * 2.8 + b - 9, b * 2.8 + a - 9, Math.max(a, b) + 2 * Math.abs(a - b) - 6)
  return Math.min(cap, wire, spark)
}

export function renderRemnantMarker({ tier, covered, selected }: RemnantMarker) {
  const [rim, light, dark] = colors[tier]
  const size = REMNANT_ICON_SIZE * 2
  const data = new Uint8Array(size * size * 4)
  // 2×2 亚像素采样，图例与游戏图集共用同一套造型。
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, n = 0
      for (const dx of [0.25, 0.75]) {
        for (const dy of [0.25, 0.75]) {
          const x = 32 + (px + dx - 32) / glyphScale
          const y = 32 + (py + dy - 32) / glyphScale
          const a = x - (covered ? 26 : 32), h = y - (covered ? 38 : 32)
          const distance = covered ? Math.hypot(a, h) - 20 : (Math.abs(a) + Math.abs(h) - 26) * Math.SQRT1_2
          const wick = covered ? fuse(x, y) : Infinity
          if (distance > 4 && wick > 1.6) continue
          let color: number = 0x07090a
          if (distance <= 2.25 || wick <= 0) {
            color = rim
            if (distance < -2.25) {
              color = dark
              if (selected && distance <= -7) {
                color = Math.hypot(a, h) <= 4.5 ? 0xffffff : light
              }
            }
            if (covered && Math.hypot(x - 54, y - 11) < 2.6) color = 0xffffff
          }
          r += color >> 16
          g += (color >> 8) & 255
          b += color & 255
          n++
        }
      }
      if (n) data.set([r / n, g / n, b / n, Math.round(255 * n / 4)], (py * size + px) * 4)
    }
  }
  return { width: size, height: size, data }
}
