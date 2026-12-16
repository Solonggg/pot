/**
 * 补丁工具（qol）PatchPlan 生成：小地图去雾 / 异界去雾 / 视距 / 通货交换页签图标 → Replacement[]。
 * 与 l10n / fx 同构：extract 基线字节 → 纯函数变换 → 临时文件 → plan，并入现有 mergePlans 单一 bundle。
 *
 * 路径冲突（关键）：视距清场处理全 metadata 的 .ot/.otc，与 fx 声音大类（清空 SoundEvents/SoundParams
 * 的 .ot/.otc 目标）可能选中同一文件；character.ot 主开关同样可能与 fx 声音重叠。mergePlans 是同路径
 * 后者覆盖，若两侧各自从基线独立变换、同路径就会互相丢弃。故本 builder 接收 overlay（已合并的 l10n+fx
 * plan），对其中同路径的 .ot/.otc 以 fx 变换产物为输入再做相机清场 / 主开关，复合两次编辑；由调用方把
 * qol plan 放在合并最后一位（qol 覆盖），使最终产物同时包含 fx 声音清空与 qol 相机改动。
 * 小地图 .hlsl 与异界 .fxgraph 与 fx/l10n 目标不相交（见测试断言），不受影响。
 *
 * author: wangjie
 */
import type { PatchPlan, Replacement } from '../gamefiles/types'
import type { ViewDistance } from '@shared/gamefiles'
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import {
  applyCameraZoom,
  atlasDefog,
  bufferHasCameraFunc,
  minimapDefog,
  minimapTintUnexplored,
  stripCameraCallsBytes
} from './transforms'
import { CX_CATEGORIES_EN, cxCategoriesPath, injectCxTabIcons } from './cx-tab-icons'

/** index 内固定路径（小写正斜杠）。 */
export const QOL_PATHS = {
  minimap: 'shaders/minimap_visibility_pixel.hlsl',
  minimapBlend: 'shaders/minimap_blending_pixel.hlsl',
  atlas: 'metadata/materials/environment/worldmap/worldmap_fogofwar.fxgraph',
  character: 'metadata/characters/character.ot'
} as const

/** 规范化：反斜杠→正斜杠 + 全小写（仅用于比较 / overlay 查表，不改 plan 内实际路径）。 */
function norm(p: string): string {
  return p.replace(/\\/g, '/').toLowerCase()
}

/** 磁盘安全文件名。 */
function safeName(path: string, index: number): string {
  return `${index}_${path.replace(/[\\/:*?"<>|]/g, '_')}`
}

/** 变换进度推送步长：每 ~200 文件或每 5%（与 fx 一致）。 */
function progressStep(total: number): number {
  return Math.max(1, Math.min(200, Math.ceil(total / 20)))
}

/**
 * IO 抽象（注入以便测试，风格对齐 l10n PlanIO）：
 *   list    按前缀枚举 index 路径（返回原始路径字符串，大小写/斜杠不归一，供 plan 直用）；
 *   extract 提取多路径到临时目录，返回 { 原路径 → 磁盘绝对路径 }（从基线 index）；
 *   readFile/writeTemp 读写磁盘。
 */
export interface QolPlanIO {
  list(filters: string[]): Promise<string[]>
  extract(paths: string[]): Promise<Record<string, string>>
  readFile(file: string): Buffer
  writeTemp(name: string, data: Buffer): string
}

/** qol plan 入参。 */
export interface QolPlanInput {
  minimapReveal: boolean
  atlasReveal: boolean
  /** 视距倍率（1 = 不打补丁）。 */
  viewDistance: ViewDistance
  /** 通货交换页签图标（改客户端语言的 currencyexchangecategories 名称列）。缺省视为关。 */
  cxTabIcons?: boolean
  /** 游戏客户端语言（settings.clientLang，如 "traditional chinese"），决定改哪份语言表。缺省为繁中。 */
  clientLang?: string
  /**
   * 覆盖层：已合并的 l10n+fx plan。其中 .ot/.otc 的变换产物作为 qol 相机改动的输入（复合），
   * 使同路径不被 mergePlans 后者覆盖丢弃。缺省表示无覆盖（qol 直接从基线变换）。
   */
  overlay?: PatchPlan
  /** 自建 bundle 名，默认 "Pot"。 */
  bundleName?: string
  /** 清场变换进度增量回调（节流后每 ~200 文件或每 5% 推一次，最后推 done=total）。 */
  onProgress?: (done: number, total: number) => void
  /** 可选运行时 dat-schema（提供时在改写 datc64 前做金丝雀校验）。 */
  datSchema?: DatSchemaFile | null
}

/**
 * 生成 qol PatchPlan。任一开关关闭 = 对应文件不进 plan；每次应用从干净基线重建，旧补丁自然消失。
 * 锚点失配（小地图行 / nodes,links / character.ot 双锚点）在构建期抛错（写窗口之前，游戏文件零接触）。
 */
export async function buildQolPlan(input: QolPlanInput, io: QolPlanIO): Promise<PatchPlan> {
  const reps: Replacement[] = []

  // overlay 中 .ot/.otc 的变换产物（fx 侧）：norm(path) → 磁盘 srcFile。qol 以此为输入复合。
  const overlayOt = new Map<string, string>()
  for (const r of input.overlay?.replacements ?? []) {
    const n = norm(r.path)
    if (n.endsWith('.ot') || n.endsWith('.otc')) overlayOt.set(n, r.srcFile)
  }

  // ---- A. 小地图去迷雾 + 未探索浅色背景（独立文件，与 fx/l10n 不相交） ----
  if (input.minimapReveal) {
    const ex = await io.extract([QOL_PATHS.minimap, QOL_PATHS.minimapBlend])
    const visDisk = ex[QOL_PATHS.minimap]
    const blendDisk = ex[QOL_PATHS.minimapBlend]
    // 文件缺失视为版本未适配（锚点失配同级）。
    if (!visDisk || !blendDisk) throw new Error('小地图去迷雾：游戏文件缺失，可能版本未适配，请关闭该开关或等待更新')
    const visBefore = io.readFile(visDisk)
    const visAfter = minimapDefog(visBefore) // 锚点失配内部抛错
    if (Buffer.compare(visBefore, visAfter) !== 0) {
      reps.push({ path: QOL_PATHS.minimap, srcFile: io.writeTemp('minimap_visibility.hlsl', visAfter) })
    }
    const blendBefore = io.readFile(blendDisk)
    const blendAfter = minimapTintUnexplored(blendBefore) // 锚点失配内部抛错
    if (Buffer.compare(blendBefore, blendAfter) !== 0) {
      reps.push({ path: QOL_PATHS.minimapBlend, srcFile: io.writeTemp('minimap_blending.hlsl', blendAfter) })
    }
  }

  // ---- B. 异界地图去迷雾（独立文件，与 fx/l10n 不相交） ----
  if (input.atlasReveal) {
    const ex = await io.extract([QOL_PATHS.atlas])
    const disk = ex[QOL_PATHS.atlas]
    if (!disk) throw new Error('异界地图去迷雾：游戏文件缺失，可能版本未适配，请关闭该开关或等待更新')
    const before = io.readFile(disk)
    const after = atlasDefog(before) // nodes/links 失配内部抛错
    if (Buffer.compare(before, after) !== 0) {
      reps.push({ path: QOL_PATHS.atlas, srcFile: io.writeTemp('worldmap_fogofwar.fxgraph', after) })
    }
  }

  // ---- C. 视距（viewDistance !== 1 才生效） ----
  if (input.viewDistance !== 1) {
    const mult = String(input.viewDistance)

    // C1. character.ot 主开关：若 fx 已改过（overlay）则以其产物为输入复合，否则从基线提取。
    const charOverlay = overlayOt.get(norm(QOL_PATHS.character))
    let charBefore: Buffer
    if (charOverlay) {
      charBefore = io.readFile(charOverlay)
    } else {
      const ex = await io.extract([QOL_PATHS.character])
      const disk = ex[QOL_PATHS.character]
      if (!disk) throw new Error('视距：游戏文件缺失，可能版本未适配，请关闭该开关或等待更新')
      charBefore = io.readFile(disk)
    }
    const charAfter = applyCameraZoom(charBefore, mult) // 双锚点失配内部抛错
    if (Buffer.compare(charBefore, charAfter) !== 0) {
      reps.push({ path: QOL_PATHS.character, srcFile: io.writeTemp('character.ot', charAfter) })
    }

    // C2. 清场：全 metadata 的 .ot/.otc（不含 character.ot 自身）删相机脚本调用。
    const listed = await io.list(['metadata/'])
    const otPaths = listed.filter((p) => {
      const n = norm(p)
      return (n.endsWith('.ot') || n.endsWith('.otc')) && n !== norm(QOL_PATHS.character)
    })
    // 非 overlay 文件从基线一次性提取；overlay 文件读 fx 产物（复合），不重复提取。
    const nonOverlay = otPaths.filter((p) => !overlayOt.has(norm(p)))
    const extracted = await io.extract(nonOverlay)

    const total = otPaths.length
    const step = progressStep(total)
    let done = 0
    let idx = 0
    for (const p of otPaths) {
      const ov = overlayOt.get(norm(p))
      const disk = ov ?? extracted[p]
      if (disk) {
        const before = io.readFile(disk)
        // 粗筛：不含相机函数名的文件原样跳过（不进 plan，避免完整解码）。
        if (bufferHasCameraFunc(before)) {
          const after = stripCameraCallsBytes(before)
          if (Buffer.compare(before, after) !== 0) {
            reps.push({ path: p, srcFile: io.writeTemp(safeName(p, idx++), after) })
          }
          // 无实际改动（仅子串/注释命中）：不推。overlay 文件由 merged 保留 fx 产物，结果一致。
        }
      }
      done++
      if (input.onProgress && (done === total || done % step === 0)) input.onProgress(done, total)
    }
    if (input.onProgress && total === 0) input.onProgress(0, 0)
  }

  // ---- D. 通货交换页签图标（数据表，与 fx/l10n 目标不相交） ----
  if (input.cxTabIcons) {
    const locPath = cxCategoriesPath(input.clientLang ?? 'traditional chinese')
    const ex = await io.extract(locPath === CX_CATEGORIES_EN ? [CX_CATEGORIES_EN] : [CX_CATEGORIES_EN, locPath])
    const enDisk = ex[CX_CATEGORIES_EN]
    const locDisk = ex[locPath]
    if (!enDisk || !locDisk) throw new Error('通货交换页签图标：游戏文件缺失，可能版本未适配，请关闭该开关或等待更新')
    const enBuf = io.readFile(enDisk)
    const after = injectCxTabIcons(
      enBuf,
      locPath === CX_CATEGORIES_EN ? enBuf : io.readFile(locDisk),
      undefined,
      input.datSchema
    )
    if (after) reps.push({ path: locPath, srcFile: io.writeTemp('currencyexchangecategories.datc64', after) })
  }

  return { replacements: reps, bundleName: input.bundleName ?? 'Pot' }
}
