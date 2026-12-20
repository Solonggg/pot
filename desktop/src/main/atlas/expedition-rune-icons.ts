/**
 * 探险石碑 / 符形密典 / 传递槽 / 怪血条原生符文贴图强化（零浮层 · 纯游戏原生 DDS）：
 *
 * 目标路径（PoE2 1.0 Bundles2 实机核验，4K 与标准分辨率全覆盖）：
 *   1. 33 枚全覆盖两行大字符文（`stone.runeTextTiles`，预渲染 80×80 CoreText PNG → 按需缩放到可见裁切区）：
 *      - 石碑 4K：`.../expedition/remnant/4k/<remnantFile>.dds(.header)`（92×92，裁切 80×80）
 *      - 石碑 1K：`.../expedition/remnant/<remnantFile>.dds(.header)`（68×68，裁切 59×59）
 *      - 密典 4K：`.../expedition/tome/4k/<tomeFile>.dds(.header)`（76×76，裁切 67×67）
 *      - 密典 1K：`.../expedition/tome/<tomeFile>.dds(.header)`（60×60，裁切 49×49）
 *   2. 方案 3 · 词缀传递槽高对比亮青发光外框（`stone.highlightPropagation`，解码原版 BC7 保留轮廓并提亮染色）：
 *      - 石碑 4K/1K：`.../expedition/remnant/(4k/)runepropagation.dds(.header)`（116×184 / 88×140）
 *      - 密典 4K/1K：`.../expedition/tome/(4k/)runepropagationtome.dds(.header)`（116×116 / 88×88）
 *   3. 方案 4 · 怪血条上方 6 枚易暴毙战斗符文红框预警（`stone.alertEnemyBarRunes`，预渲染 40×40 CoreText PNG）：
 *      - 4K：`.../enemyhealthbars/runes/4k/<enemyFile>.dds(.header)`（52×52，裁切 40×40）
 *      - 1K：`.../enemyhealthbars/runes/<enemyFile>.dds(.header)`（40×40，裁切 29×29）
 *
 * author: wangjie
 */
import { existsSync, readFileSync } from 'fs'
import { join, resolve } from 'path'
import { EXPEDITION_RUNES, type ExpeditionMarksConfig, type ExpeditionRuneDef } from '@shared/expedition-marks'
import {
  decodeDdsBc7Mip0,
  decodePngRgba,
  encodePoe2WorldMapDds,
  readDdsHeaderTailStart,
  type RgbaImage
} from '../qol/dds-bc7'

export type ExpeditionAssetLang = 'tw' | 'cn' | 'en'

/** 客户端语言 → 符文贴图语言目录键。 */
export function runeAssetLangForClient(clientLang = 'traditional chinese'): ExpeditionAssetLang {
  const lang = clientLang.trim().toLowerCase()
  if (lang === 'english') return 'en'
  if (lang === 'tencent' || lang === 'simplified chinese') return 'cn'
  return 'tw'
}

/** 定位打包后的 resources/qol/expedition-runes 目录（兼容开发态、asar.unpacked 与测试环境）。 */
export function resolveExpeditionRuneAssetRoot(): string | null {
  const candidates: string[] = []
  const resPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  if (resPath) {
    candidates.push(join(resPath, 'app.asar.unpacked', 'resources', 'qol', 'expedition-runes'))
    candidates.push(join(resPath, 'resources', 'qol', 'expedition-runes'))
  }
  candidates.push(resolve(__dirname, '../../../resources/qol/expedition-runes'))
  candidates.push(resolve(process.cwd(), 'resources/qol/expedition-runes'))
  candidates.push(resolve(process.cwd(), 'desktop/resources/qol/expedition-runes'))
  for (const dir of candidates) {
    if (existsSync(dir)) return dir
  }
  return null
}

export interface RuneTextureVariant {
  kind: 'remnant-4k' | 'remnant-1k' | 'tome-4k' | 'tome-1k' | 'enemy-4k' | 'enemy-1k'
  ddsPath: string
  headerPath: string
  /** uiimages1.txt 中的可见裁切宽高（从左上角 0,0 起算）。 */
  cropSize: number
}

export interface RuneTileJob {
  rune: ExpeditionRuneDef
  pngName: string
  variants: RuneTextureVariant[]
}

export interface PropagationTextureVariant {
  kind: 'remnant-4k' | 'remnant-1k' | 'tome-4k' | 'tome-1k'
  ddsPath: string
  headerPath: string
  cropW: number
  cropH: number
}

const EXPEDITION_UI_DIR = 'art/textures/interface/2d/2dart/uiimages/ingame/expedition'
const ENEMY_RUNE_UI_DIR = 'art/textures/interface/2d/2dart/uiimages/ingame/enemyhealthbars/runes'

/** 返回单枚符文石碑 & 密典全部 4 组贴图路径（4K/1K × 石碑/密典）。 */
export function runeTextureVariants(rune: ExpeditionRuneDef): RuneTextureVariant[] {
  const rf = rune.remnantFile.toLowerCase()
  const tf = rune.tomeFile.toLowerCase()
  return [
    {
      kind: 'remnant-4k',
      ddsPath: `${EXPEDITION_UI_DIR}/remnant/4k/${rf}.dds`,
      headerPath: `${EXPEDITION_UI_DIR}/remnant/4k/${rf}.dds.header`,
      cropSize: 80
    },
    {
      kind: 'remnant-1k',
      ddsPath: `${EXPEDITION_UI_DIR}/remnant/${rf}.dds`,
      headerPath: `${EXPEDITION_UI_DIR}/remnant/${rf}.dds.header`,
      cropSize: 59
    },
    {
      kind: 'tome-4k',
      ddsPath: `${EXPEDITION_UI_DIR}/tome/4k/${tf}.dds`,
      headerPath: `${EXPEDITION_UI_DIR}/tome/4k/${tf}.dds.header`,
      cropSize: 67
    },
    {
      kind: 'tome-1k',
      ddsPath: `${EXPEDITION_UI_DIR}/tome/${tf}.dds`,
      headerPath: `${EXPEDITION_UI_DIR}/tome/${tf}.dds.header`,
      cropSize: 49
    }
  ]
}

/** 返回单枚符文怪血条上方 2 组贴图路径（4K 40×40 / 1K 29×29）。 */
export function enemyBarRuneVariants(rune: ExpeditionRuneDef): RuneTextureVariant[] {
  const ef = rune.enemyFile.toLowerCase()
  return [
    {
      kind: 'enemy-4k',
      ddsPath: `${ENEMY_RUNE_UI_DIR}/4k/${ef}.dds`,
      headerPath: `${ENEMY_RUNE_UI_DIR}/4k/${ef}.dds.header`,
      cropSize: 40
    },
    {
      kind: 'enemy-1k',
      ddsPath: `${ENEMY_RUNE_UI_DIR}/${ef}.dds`,
      headerPath: `${ENEMY_RUNE_UI_DIR}/${ef}.dds.header`,
      cropSize: 29
    }
  ]
}

/** 方案 3：石碑与符形密典词缀传递槽 4 组原生贴图路径（PoE2 1.0 实机核验）。 */
export const RUNE_PROPAGATION_VARIANTS: readonly PropagationTextureVariant[] = [
  {
    kind: 'remnant-4k',
    ddsPath: `${EXPEDITION_UI_DIR}/remnant/4k/runepropagation.dds`,
    headerPath: `${EXPEDITION_UI_DIR}/remnant/4k/runepropagation.dds.header`,
    cropW: 107,
    cropH: 175
  },
  {
    kind: 'remnant-1k',
    ddsPath: `${EXPEDITION_UI_DIR}/remnant/runepropagation.dds`,
    headerPath: `${EXPEDITION_UI_DIR}/remnant/runepropagation.dds.header`,
    cropW: 79,
    cropH: 129
  },
  {
    kind: 'tome-4k',
    ddsPath: `${EXPEDITION_UI_DIR}/tome/4k/runepropagationtome.dds`,
    headerPath: `${EXPEDITION_UI_DIR}/tome/4k/runepropagationtome.dds.header`,
    cropW: 107,
    cropH: 107
  },
  {
    kind: 'tome-1k',
    ddsPath: `${EXPEDITION_UI_DIR}/tome/runepropagationtome.dds`,
    headerPath: `${EXPEDITION_UI_DIR}/tome/runepropagationtome.dds.header`,
    cropW: 79,
    cropH: 79
  }
]

/** 根据配置收集所有需要加工的 33 枚大字符文与 6 枚怪血条预警贴图任务。 */
export function collectRuneIconJobs(config: ExpeditionMarksConfig): RuneTileJob[] {
  const jobs: RuneTileJob[] = []
  if (config.stone.runeTextTiles) {
    for (const rune of EXPEDITION_RUNES) {
      jobs.push({
        rune,
        pngName: `${rune.id}.png`,
        variants: runeTextureVariants(rune)
      })
    }
  }
  if (config.stone.alertEnemyBarRunes) {
    for (const rune of EXPEDITION_RUNES) {
      if (!rune.combatAlert) continue
      jobs.push({
        rune,
        pngName: `enemy_${rune.id}.png`,
        variants: enemyBarRuneVariants(rune)
      })
    }
  }
  return jobs
}

const pngCache = new Map<string, RgbaImage>()

/** 从内置 resources/qol/expedition-runes 读取并解码预渲染 PNG（内存缓存避免重复解压）。 */
export function loadExpeditionRunePng(
  pngName: string,
  clientLang = 'traditional chinese',
  assetRoot?: string | null
): RgbaImage {
  const root = assetRoot ?? resolveExpeditionRuneAssetRoot()
  if (!root) {
    throw new Error('探险符文贴图：缺少内置资源目录 resources/qol/expedition-runes，请重新构建或安装应用')
  }
  const lang = runeAssetLangForClient(clientLang)
  const file = join(root, lang, pngName)
  const cached = pngCache.get(file)
  if (cached) return cached
  if (!existsSync(file)) {
    throw new Error(`探险符文贴图：缺少预渲染资源 ${file}`)
  }
  const img = decodePngRgba(readFileSync(file))
  pngCache.set(file, img)
  return img
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v)
}

/**
 * 面积加权（premultiplied alpha box filter）高质量缩放：
 * 将 80×80 → 67×67 / 59×59 / 49×49 或 40×40 → 29×29 时保持中文笔画边缘清晰不产生暗边。
 */
export function resampleRgba(src: RgbaImage, dstW: number, dstH: number): RgbaImage {
  if (src.width === dstW && src.height === dstH) {
    return { width: dstW, height: dstH, data: new Uint8Array(src.data) }
  }
  const dst = new Uint8Array(dstW * dstH * 4)
  const scaleX = src.width / dstW
  const scaleY = src.height / dstH

  for (let dy = 0; dy < dstH; dy++) {
    const sy0 = dy * scaleY
    const sy1 = (dy + 1) * scaleY
    const iy0 = Math.max(0, Math.floor(sy0))
    const iy1 = Math.min(src.height - 1, Math.ceil(sy1) - 1)

    for (let dx = 0; dx < dstW; dx++) {
      const sx0 = dx * scaleX
      const sx1 = (dx + 1) * scaleX
      const ix0 = Math.max(0, Math.floor(sx0))
      const ix1 = Math.min(src.width - 1, Math.ceil(sx1) - 1)

      let wSum = 0
      let pr = 0
      let pg = 0
      let pb = 0
      let sa = 0

      for (let sy = iy0; sy <= iy1; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0)
        if (wy <= 0) continue
        for (let sx = ix0; sx <= ix1; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0)
          if (wx <= 0) continue
          const w = wx * wy
          const off = (sy * src.width + sx) * 4
          const a = src.data[off + 3] / 255
          wSum += w
          sa += w * a
          pr += w * src.data[off] * a
          pg += w * src.data[off + 1] * a
          pb += w * src.data[off + 2] * a
        }
      }

      const doff = (dy * dstW + dx) * 4
      if (wSum > 0 && sa > 1e-6) {
        dst[doff] = clampByte(pr / sa)
        dst[doff + 1] = clampByte(pg / sa)
        dst[doff + 2] = clampByte(pb / sa)
        dst[doff + 3] = clampByte((sa / wSum) * 255)
      }
    }
  }
  return { width: dstW, height: dstH, data: dst }
}

/** 读取原版 DDS 头部宽高与 mip 数（全覆盖替换无需先解码原版 BC7 像素，速度提升 10×）。 */
export function readDdsMeta(ddsBuf: Buffer): { width: number; height: number; mipCount: number } {
  if (ddsBuf.length < 148 || ddsBuf.toString('ascii', 0, 4) !== 'DDS ') {
    throw new Error('无效的 DDS 头部')
  }
  const height = ddsBuf.readUInt32LE(12)
  const width = ddsBuf.readUInt32LE(16)
  const mipCount = Math.max(1, ddsBuf.readUInt32LE(28))
  return { width, height, mipCount }
}

/**
 * 将预渲染 PNG 缩放至 `cropSize × cropSize` 并填入原版 DDS 画布 `(width × height)` 的左上可见裁切区，
 * 超出裁切区的右侧/底部 padding 保持纯透明 `[0,0,0,0]`。
 */
export function buildFullCoverageRuneCanvas(
  tilePng: RgbaImage,
  canvasWidth: number,
  canvasHeight: number,
  cropSize: number
): RgbaImage {
  const cw = Math.min(cropSize, canvasWidth)
  const ch = Math.min(cropSize, canvasHeight)
  const scaled = resampleRgba(tilePng, cw, ch)
  const data = new Uint8Array(canvasWidth * canvasHeight * 4)
  for (let y = 0; y < ch; y++) {
    const srcStart = y * cw * 4
    const dstStart = y * canvasWidth * 4
    data.set(scaled.data.subarray(srcStart, srcStart + cw * 4), dstStart)
  }
  return { width: canvasWidth, height: canvasHeight, data }
}

/**
 * 端到端替换单个符文 / 怪血条贴图对（`.dds` + `.dds.header`）：
 *   读取原版宽高与尾链 mip 偏移 → 填入高清大字 PNG 到可见裁切区 → 编码为同结构 BC7 `.dds` + `.dds.header`。
 */
export function patchExpeditionRuneTileDds(
  origDdsBuf: Buffer,
  origHeaderBuf: Buffer | null | undefined,
  tilePng: RgbaImage,
  cropSize: number
): { dds: Buffer; header: Buffer } {
  const meta = readDdsMeta(origDdsBuf)
  const canvas = buildFullCoverageRuneCanvas(tilePng, meta.width, meta.height, cropSize)
  const tailStart = readDdsHeaderTailStart(origHeaderBuf, meta.mipCount)
  return encodePoe2WorldMapDds(canvas, tailStart)
}

/**
 * 方案 3：强化 `RunePropagation*.dds` 词缀传递槽外框像素（保留 GGG 原版精准形状与透明区）：
 *   将原有暗青灰外框提亮染色为高对比发光亮青 `#2EE6D6` → 高光 `#D0FFF9`，并补一层柔和外发光，
 *   让点开石碑或密典时一眼盯住哪些槽位会向后续出土怪物传递。
 */
export function boostPropagationPixels(src: RgbaImage, cropW: number, cropH: number): RgbaImage {
  const { width, height } = src
  const cw = Math.min(cropW, width)
  const ch = Math.min(cropH, height)
  const out = new Uint8Array(src.data.length)

  // 第一遍：计算外发光距离场的简化 3×3/5×5 峰值 alpha 晕染
  const halo = new Float32Array(width * height)
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const a = src.data[(y * width + x) * 4 + 3] / 255
      if (a <= 0.04) continue
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= ch) continue
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= cw) continue
          const dist = Math.hypot(dx, dy)
          if (dist > 2.4) continue
          const falloff = a * (1 - dist / 2.6) * 0.65
          const idx = ny * width + nx
          if (falloff > halo[idx]) halo[idx] = falloff
        }
      }
    }
  }

  // 第二遍：将主体像素重映射到亮青→暖白高光色带，并叠加外层亮青柔光
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const idx = y * width + x
      const off = idx * 4
      const sr = src.data[off] / 255
      const sg = src.data[off + 1] / 255
      const sb = src.data[off + 2] / 255
      const sa = src.data[off + 3] / 255

      if (sa > 0.04) {
        const lum = Math.min(1, 0.299 * sr + 0.587 * sg + 0.114 * sb)
        // 低亮区域转高饱和亮青 (#1CD4C8)，高亮脊线转暖白青 (#D8FFF9)
        const hi = Math.pow(lum, 0.72)
        const nr = 28 + hi * (224 - 28)
        const ng = 212 + hi * (255 - 212)
        const nb = 200 + hi * (248 - 200)
        const na = Math.min(1, Math.pow(sa, 0.62) * 1.18)
        out[off] = clampByte(nr)
        out[off + 1] = clampByte(ng)
        out[off + 2] = clampByte(nb)
        out[off + 3] = clampByte(na * 255)
      } else if (halo[idx] > 0.02) {
        out[off] = 46
        out[off + 1] = 230
        out[off + 2] = 214
        out[off + 3] = clampByte(halo[idx] * 255)
      }
    }
  }

  return { width, height, data: out }
}

/** 端到端加工单个词缀传递槽贴图对（解码 BC7 mip0 → 亮青发光强化 → 按原结构重编码）。 */
export function patchPropagationDds(
  origDdsBuf: Buffer,
  origHeaderBuf: Buffer | null | undefined,
  cropW: number,
  cropH: number
): { dds: Buffer; header: Buffer } {
  const decoded = decodeDdsBc7Mip0(origDdsBuf)
  const boosted = boostPropagationPixels(decoded, cropW, cropH)
  const tailStart = readDdsHeaderTailStart(origHeaderBuf, decoded.mipCount)
  return encodePoe2WorldMapDds(boosted, tailStart)
}
