/**
 * 探险石碑 & 符形密典原生符文贴图强化（零浮层 · 纯游戏原生 DDS 叠加）：
 *
 * 目标路径（PoE2 1.0 Bundles2 实机核验，4K 与标准分辨率全覆盖）：
 *   - 石碑 4K：`art/textures/interface/2d/2dart/uiimages/ingame/expedition/remnant/4k/<remnantFile>.dds(.header)`（92×92，显示裁切 80×80）
 *   - 石碑 1K：`art/textures/interface/2d/2dart/uiimages/ingame/expedition/remnant/<remnantFile>.dds(.header)`（68×68，显示裁切 59×59）
 *   - 密典 4K：`art/textures/interface/2d/2dart/uiimages/ingame/expedition/tome/4k/<tomeFile>.dds(.header)`（76×76，显示裁切 67×67）
 *   - 密典 1K：`art/textures/interface/2d/2dart/uiimages/ingame/expedition/tome/<tomeFile>.dds(.header)`（60×60，显示裁切 49×49）
 *
 * 视觉方案（在保留原版符文中心图案的基础上，仅于 `uiimages1.txt` 可见裁切区内叠加）：
 *   - 10 枚稀有符文：锻金圆角边框（#F6C445 + #FFF3B0 内高光）+ 左上角锻金「稀」角标；
 *   - 玩家标记的「未收集」符文：高对比猩红圆角边框（#FF3358 + #FFD0DA 内高光）+ 右上角猩红「缺」角标；
 *   - 同时命中稀有与未收集：外猩红 + 内锻金双环边框，同时保留左上「稀」与右上「缺」双角标。
 *
 * author: wangjie
 */
import { EXPEDITION_RUNES, type ExpeditionMarksConfig, type ExpeditionRuneDef } from '@shared/expedition-marks'
import {
  decodeDdsBc7Mip0,
  encodePoe2WorldMapDds,
  readDdsHeaderTailStart,
  type RgbaImage
} from '../qol/dds-bc7'

export interface RuneTextureVariant {
  kind: 'remnant-4k' | 'remnant-1k' | 'tome-4k' | 'tome-1k'
  ddsPath: string
  headerPath: string
  /** uiimages1.txt 中的可见裁切宽高（从左上角 0,0 起算）。 */
  cropSize: number
}

export interface RuneIconJob {
  rune: ExpeditionRuneDef
  isRare: boolean
  isMissing: boolean
  variants: RuneTextureVariant[]
}

const BASE_DIR = 'art/textures/interface/2d/2dart/uiimages/ingame/expedition'

/** 返回单枚符文全部 4 组原生贴图路径（4K/1K × 石碑/密典）及对应可见裁切尺寸。 */
export function runeTextureVariants(rune: ExpeditionRuneDef): RuneTextureVariant[] {
  const rf = rune.remnantFile.toLowerCase()
  const tf = rune.tomeFile.toLowerCase()
  return [
    {
      kind: 'remnant-4k',
      ddsPath: `${BASE_DIR}/remnant/4k/${rf}.dds`,
      headerPath: `${BASE_DIR}/remnant/4k/${rf}.dds.header`,
      cropSize: 80
    },
    {
      kind: 'remnant-1k',
      ddsPath: `${BASE_DIR}/remnant/${rf}.dds`,
      headerPath: `${BASE_DIR}/remnant/${rf}.dds.header`,
      cropSize: 59
    },
    {
      kind: 'tome-4k',
      ddsPath: `${BASE_DIR}/tome/4k/${tf}.dds`,
      headerPath: `${BASE_DIR}/tome/4k/${tf}.dds.header`,
      cropSize: 67
    },
    {
      kind: 'tome-1k',
      ddsPath: `${BASE_DIR}/tome/${tf}.dds`,
      headerPath: `${BASE_DIR}/tome/${tf}.dds.header`,
      cropSize: 49
    }
  ]
}

/** 根据配置筛选需要加工贴图的符文清单。 */
export function collectRuneIconJobs(config: ExpeditionMarksConfig): RuneIconJob[] {
  const missingSet = new Set(config.stone.missingRunes)
  const jobs: RuneIconJob[] = []
  for (const rune of EXPEDITION_RUNES) {
    const isRare = config.stone.highlightRareRunes && rune.rare
    const isMissing = missingSet.has(rune.id)
    if (!isRare && !isMissing) continue
    jobs.push({
      rune,
      isRare,
      isMissing,
      variants: runeTextureVariants(rune)
    })
  }
  return jobs
}

type Rgba = readonly [number, number, number, number]

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}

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

function sdRoundedBox(px: number, py: number, bx: number, by: number, r: number): number {
  const qx = Math.abs(px) - bx + r
  const qy = Math.abs(py) - by + r
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

function sdFourStar(px: number, py: number, outerR: number): number {
  const ax = Math.abs(px)
  const ay = Math.abs(py)
  const s = 0.56
  const d = Math.pow(Math.pow(ax + 1e-4, s) + Math.pow(ay + 1e-4, s), 1 / s)
  return (d - outerR) * 0.65
}

/**
 * 手工调校的 11×11 高可读性像素字形（「稀」/「缺」），保证在 59–80px 游戏 UI 图标角标内笔画分离清晰、不糊团。
 */
const GLYPH_XI: readonly string[] = [
  '..##..#...#',
  '###....#.#.',
  '..#.....#..',
  '####...#.#.',
  '..#..######',
  '.###...#...',
  '#.#.#.#####',
  '#.#.#.#.#.#',
  '..#...#.#.#',
  '..#.....#.#',
  '..#.....#..'
]

const GLYPH_QUE: readonly string[] = [
  '..#....#...',
  '.###...#...',
  '####.#####.',
  '..#....#.#.',
  '#####..#.#.',
  '..#..#####.',
  '.###...#...',
  '.#.#..#.#..',
  '.###..#.#..',
  '####.#...#.',
  '....#.....#'
]

function sampleGlyph(rows: readonly string[], u: number, v: number): number {
  const h = rows.length
  const w = rows[0].length
  const gx = u * w
  const gy = v * h
  if (gx < 0 || gy < 0 || gx >= w || gy >= h) return 0
  // 2×2 超采样双线性混合，令缩放后字形边沿顺滑不锯齿
  const x0 = Math.floor(gx - 0.5)
  const y0 = Math.floor(gy - 0.5)
  const fx = gx - 0.5 - x0
  const fy = gy - 0.5 - y0
  const at = (ix: number, iy: number): number => {
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return 0
    return rows[iy][ix] === '#' ? 1 : 0
  }
  const c00 = at(x0, y0)
  const c10 = at(x0 + 1, y0)
  const c01 = at(x0, y0 + 1)
  const c11 = at(x0 + 1, y0 + 1)
  const top = c00 * (1 - fx) + c10 * fx
  const bot = c01 * (1 - fx) + c11 * fx
  return top * (1 - fy) + bot * fy
}

/**
 * 在原版符文 RGBA 图像的可见裁切区 `(0, 0, cropSize, cropSize)` 上叠加边框与角标（纯函数，返回新图像副本）。
 */
export function compositeRuneOverlay(
  src: RgbaImage,
  opts: { cropSize: number; isRare: boolean; isMissing: boolean }
): RgbaImage {
  const { isRare, isMissing } = opts
  const data = new Uint8Array(src.data)
  if (!isRare && !isMissing) return { width: src.width, height: src.height, data }

  const crop = Math.min(opts.cropSize, src.width, src.height)
  const scale = crop / 80
  const cx = (crop - 1) / 2
  const cy = (crop - 1) / 2
  const half = crop / 2 - 1.5 * scale
  const cornerR = Math.max(4, 8 * scale)

  // 1. 边框层（只画在可见裁切区四周，中心原版符文图案完全保留）
  for (let y = 0; y < crop; y++) {
    for (let x = 0; x < crop; x++) {
      const px = x - cx
      const py = y - cy
      const d = sdRoundedBox(px, py, half, half, cornerR)
      const off = (y * src.width + x) * 4

      if (isRare && isMissing) {
        // 双环：暗底描边 + 外猩红框 + 内锻金框
        const backing = Math.abs(d + 2.8 * scale) - 3.6 * scale
        blendPixel(data, off, [18, 8, 10, 220], 1 - smoothstep(-0.7, 0.8, backing))
        const outerRed = Math.abs(d + 1.3 * scale) - 1.45 * scale
        blendPixel(data, off, [255, 51, 88, 255], 1 - smoothstep(-0.65, 0.65, outerRed))
        const innerGold = Math.abs(d + 4.1 * scale) - 1.2 * scale
        blendPixel(data, off, [246, 196, 69, 255], 1 - smoothstep(-0.65, 0.65, innerGold))
      } else if (isMissing) {
        // 猩红未收集框
        const backing = Math.abs(d + 2.0 * scale) - 3.0 * scale
        blendPixel(data, off, [26, 6, 12, 220], 1 - smoothstep(-0.7, 0.8, backing))
        const ring = Math.abs(d + 1.8 * scale) - 1.7 * scale
        blendPixel(data, off, [255, 48, 84, 255], 1 - smoothstep(-0.65, 0.65, ring))
        const gleam = Math.abs(d + 3.2 * scale) - 0.55 * scale
        blendPixel(data, off, [255, 212, 222, 210], 1 - smoothstep(-0.5, 0.5, gleam))
      } else {
        // 锻金稀有框
        const backing = Math.abs(d + 2.0 * scale) - 3.0 * scale
        blendPixel(data, off, [20, 14, 6, 215], 1 - smoothstep(-0.7, 0.8, backing))
        const ring = Math.abs(d + 1.8 * scale) - 1.65 * scale
        blendPixel(data, off, [246, 196, 69, 255], 1 - smoothstep(-0.65, 0.65, ring))
        const gleam = Math.abs(d + 3.1 * scale) - 0.55 * scale
        blendPixel(data, off, [255, 245, 198, 220], 1 - smoothstep(-0.5, 0.5, gleam))
      }
    }
  }

  // 2. 角标绘制辅助（左上「稀」金标 / 右上「缺」红标；小于 56px 的密典 1K 用高对比星/叹号）
  const useChinese = crop >= 56
  const pillW = Math.round((useChinese ? 23 : 16) * scale)
  const pillH = Math.round((useChinese ? 22 : 16) * scale)
  const pillR = Math.max(2.5, 4.5 * scale)
  const margin = Math.max(1, Math.round(2 * scale))

  const drawCornerPill = (
    left: number,
    top: number,
    bg: Rgba,
    border: Rgba,
    fg: Rgba,
    kind: 'rare' | 'missing'
  ): void => {
    const pcx = left + (pillW - 1) / 2
    const pcy = top + (pillH - 1) / 2
    const bx = pillW / 2
    const by = pillH / 2
    const padX = Math.max(2, Math.round(3 * scale))
    const padY = Math.max(2, Math.round(2.5 * scale))

    const y0 = Math.max(0, Math.floor(top - 2))
    const y1 = Math.min(crop - 1, Math.ceil(top + pillH + 2))
    const x0 = Math.max(0, Math.floor(left - 2))
    const x1 = Math.min(crop - 1, Math.ceil(left + pillW + 2))

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x - pcx
        const py = y - pcy
        const d = sdRoundedBox(px, py, bx, by, pillR)
        const off = (y * src.width + x) * 4

        // 暗投影底，确保角标在亮色符文上同样锐利
        blendPixel(data, off, [10, 6, 4, 215], 1 - smoothstep(0.2, 2.2, d))
        // 角标主体填充
        blendPixel(data, off, bg, 1 - smoothstep(-0.6, 0.6, d))
        // 角标描边
        const rim = Math.abs(d + 0.5) - 0.7
        blendPixel(data, off, border, 1 - smoothstep(-0.5, 0.5, rim))

        // 字形 / 几何符号
        if (d < -0.4) {
          if (useChinese) {
            const u = (x - (left + padX)) / Math.max(1, pillW - padX * 2)
            const v = (y - (top + padY)) / Math.max(1, pillH - padY * 2)
            const g = sampleGlyph(kind === 'rare' ? GLYPH_XI : GLYPH_QUE, u, v)
            if (g > 0.05) blendPixel(data, off, fg, clamp01(g * 1.35))
          } else if (kind === 'rare') {
            const star = sdFourStar(px, py, by * 0.68)
            blendPixel(data, off, fg, 1 - smoothstep(-0.6, 0.6, star))
          } else {
            // 小尺寸 49×49：醒目白色感叹号 `!`
            const bar = sdRoundedBox(px, py + by * 0.18, Math.max(1, bx * 0.16), by * 0.34, 0.8)
            const dot = Math.hypot(px, py - by * 0.44) - Math.max(1.1, by * 0.18)
            blendPixel(data, off, fg, 1 - smoothstep(-0.5, 0.5, Math.min(bar, dot)))
          }
        }
      }
    }
  }

  if (isRare) {
    drawCornerPill(margin, margin, [246, 196, 69, 255], [255, 246, 200, 255], [22, 14, 4, 255], 'rare')
  }
  if (isMissing) {
    drawCornerPill(crop - margin - pillW, margin, [238, 36, 72, 255], [255, 220, 228, 255], [255, 255, 255, 255], 'missing')
  }

  return { width: src.width, height: src.height, data }
}

/**
 * 端到端加工单个原生符文贴图对（`.dds` + `.dds.header`）：
 *   解码原版 BC7 mip 0 → 在可见裁切区叠加稀有金框 / 未收集红标 → 按原版 mip 与尾链结构重编码。
 */
export function patchExpeditionRuneDds(
  ddsBuf: Buffer,
  headerBuf: Buffer | null | undefined,
  opts: { cropSize: number; isRare: boolean; isMissing: boolean }
): { dds: Buffer; header: Buffer } {
  const decoded = decodeDdsBc7Mip0(ddsBuf)
  const overlaid = compositeRuneOverlay(decoded, opts)
  const tailStart = readDdsHeaderTailStart(headerBuf, decoded.mipCount)
  return encodePoe2WorldMapDds(overlaid, tailStart)
}
