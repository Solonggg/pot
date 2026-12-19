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
import type { AuxIndexPatch, PatchPlan, Replacement } from '../gamefiles/types'
import type { FontReplaceConfig, ViewDistance } from '@shared/gamefiles'
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import {
  applyCameraZoom,
  atlasDefog,
  bufferHasCameraFunc,
  minimapDefog,
  minimapHighlightTiles,
  minimapTintUnexplored,
  minimapUnmirrorTiles,
  stripCameraCallsBytes
} from './transforms'
import { CX_CATEGORIES_EN, cxCategoriesPath, injectCxTabIcons } from './cx-tab-icons'
import {
  buildCampaignRewardBadgeAdditions,
  campaignRewardPaths,
  injectCampaignMapPins,
  injectCampaignMapPinsBase,
  patchUiImagesForCampaignRewards,
  patchWorldMapArmForUndergroundRewards,
  QUESTFLAGS_PATH,
  revealPermanentRewardMapPins,
  UIIMAGES_PATH,
  UNDERGROUND_SURFACE_ARM_PATHS
} from './campaign-rewards'
import { boostMinimapIconsWithAtlas, MINIMAP_ICONS_PATH } from './minimap-icons'
import { MINIMAP_ATLAS_PATH, patchMinimapIconAtlas } from './minimap-atlas'
import { buildUnexploredTileHighlights } from './minimap-tiles'
import {
  inspectFontBuffer,
  patchBaseUiSettingsXml,
  patchLangUiSettingsXml,
  resolveFontLangTarget,
  SEMIBOLD_FONT_TYPEFACE
} from './font'

/** index 内固定路径（小写正斜杠）。 */
export const QOL_PATHS = {
  minimap: 'shaders/minimap_visibility_pixel.hlsl',
  minimapBlend: 'shaders/minimap_blending_pixel.hlsl',
  minimapPixel: 'shaders/minimap_pixel.hlsl',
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
  /** 可选：从副索引（如 `_.index.high.bin` / `_.index.low.bin`）提取预烘焙资产（仅 loose 布局提供）。 */
  extractAux?(indexName: string, paths: string[]): Promise<Record<string, string>>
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
  /** 战役世界地图永久奖励标记（改客户端语言的 worldareas + mappins）。缺省视为关。 */
  campaignRewards?: boolean
  /** 图内小地图关键导航图标强化（改 minimapicons.datc64）。缺省视为关。 */
  minimapIconsBoost?: boolean
  /** 客户端字体替换（内置思源黑体加粗 / 本地自定义 .ttf/.otf）。缺省不替换。 */
  fontReplace?: FontReplaceConfig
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
  const additions: Replacement[] = []
  const auxIndexes: AuxIndexPatch[] = []

  // overlay 中已改写的 .ot/.otc 路径 → 磁盘 srcFile，供 qol 相机改动复合叠加。
  const overlayOt = new Map<string, string>()
  for (const r of input.overlay?.replacements ?? []) {
    const n = norm(r.path)
    if (n.endsWith('.ot') || n.endsWith('.otc')) overlayOt.set(n, r.srcFile)
  }

  // 若 minimapReveal 与 minimapIconsBoost 同开，复用同一份 minimap_blending_pixel.hlsl 复合变换，避免重复项覆盖。
  let minimapBlendBuf: Buffer | null = null
  let minimapBlendRepIdx = -1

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
    minimapBlendBuf = blendAfter
    if (Buffer.compare(blendBefore, blendAfter) !== 0) {
      minimapBlendRepIdx = reps.length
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

  // ---- E. 战役世界地图永久奖励标记（A1 方案：直显锻金/绿勾✓ BC7 角标 + uiimages1.txt 注册 + 双表 mappins + 章节早期揭示） ----
  if (input.campaignRewards) {
    const clientLang = input.clientLang ?? 'traditional chinese'
    const p = campaignRewardPaths(clientLang)
    const needExtract = [
      ...(p.pinsLoc === p.pinsEn ? [p.pinsEn] : [p.pinsEn, p.pinsLoc]),
      UIIMAGES_PATH,
      QUESTFLAGS_PATH
    ]
    const ex = await io.extract(needExtract)
    const pinsEnDisk = ex[p.pinsEn]
    const pinsLocDisk = ex[p.pinsLoc]
    if (!pinsEnDisk || !pinsLocDisk) {
      throw new Error('世界地图永久奖励：游戏文件缺失，可能版本未适配，请关闭该开关或等待更新')
    }

    const pinsEnBuf = io.readFile(pinsEnDisk)
    const pinsLocBuf = p.pinsLoc === p.pinsEn ? pinsEnBuf : io.readFile(pinsLocDisk)
    const qfDisk = ex[QUESTFLAGS_PATH]
    const qfBuf = qfDisk ? io.readFile(qfDisk) : null

    let pinsAfter = injectCampaignMapPins(pinsEnBuf, pinsLocBuf, clientLang, undefined, input.datSchema)
    if (qfBuf) {
      const revealed = revealPermanentRewardMapPins(
        pinsEnBuf,
        pinsAfter ?? pinsLocBuf,
        qfBuf,
        undefined,
        input.datSchema
      )
      if (revealed) pinsAfter = revealed
    }
    if (pinsAfter) reps.push({ path: p.pinsLoc, srcFile: io.writeTemp('campaign_mappins.datc64', pinsAfter) })

    // 非英文客户端同步改写英文基准表 mappins.datc64 的 WorldMapIcon@124 与 ShowIfAnyQuestFlag@56，保证引擎无论读哪张表都生效
    if (p.pinsLoc !== p.pinsEn) {
      let pinsEnAfter = injectCampaignMapPinsBase(pinsEnBuf, undefined, input.datSchema)
      if (qfBuf) {
        const revealedEn = revealPermanentRewardMapPins(
          pinsEnBuf,
          pinsEnAfter ?? pinsEnBuf,
          qfBuf,
          undefined,
          input.datSchema
        )
        if (revealedEn) pinsEnAfter = revealedEn
      }
      if (pinsEnAfter) reps.push({ path: p.pinsEn, srcFile: io.writeTemp('campaign_mappins_en.datc64', pinsEnAfter) })
    }

    // 注册全部 28 项 PotReward_<key>(_done) 到 art/uiimages1.txt，否则引擎无法解析新图标路径
    const uiDisk = ex[UIIMAGES_PATH]
    if (uiDisk) {
      const uiAfter = patchUiImagesForCampaignRewards(io.readFile(uiDisk))
      if (uiAfter) reps.push({ path: UIIMAGES_PATH, srcFile: io.writeTemp('campaign_uiimages1.txt', uiAfter) })
    }

    // 写入 14 类未获得(亮锻金) + 已获得(暗灰+绿勾✓) 108×108 BC7 贴图 (.dds + .dds.header)
    for (const badge of buildCampaignRewardBadgeAdditions(clientLang)) {
      const tmpName = `wm_${badge.path.split('/').pop() ?? 'badge.dds'}`
      additions.push({ path: badge.path, srcFile: io.writeTemp(tmpName, badge.data) })
    }

    // 地下永久奖励（Act 1 奥格姆宅第 / Act 3 剧毒墓穴+机械迷城 / Act 5 蓄水池+愉悦巢穴+凋落墓穴）地表锚点直显
    const wmListed = await io.list(['metadata/terrain/worldmaps/']).catch(() => [] as string[])
    const wmSet = new Set(wmListed.map((x) => norm(x)))
    const existingArms = UNDERGROUND_SURFACE_ARM_PATHS.filter((arm) => wmSet.has(arm))
    const armEx = existingArms.length > 0 ? await io.extract(existingArms).catch(() => ({} as Record<string, string>)) : {}
    let armIdx = 0
    for (const armPath of existingArms) {
      const armDisk = armEx[armPath]
      if (!armDisk) continue
      const armAfter = patchWorldMapArmForUndergroundRewards(armPath, io.readFile(armDisk))
      if (armAfter) {
        reps.push({ path: armPath, srcFile: io.writeTemp(safeName(armPath, armIdx++), armAfter) })
      }
    }
  }

  // ---- E2. 图内小地图关键导航强化（已探索图标放大重绘 + 方案 A 未探索区静态瓦片 4 色原生直绘） ----
  if (input.minimapIconsBoost) {
    const ex = await io.extract([MINIMAP_ICONS_PATH, MINIMAP_ATLAS_PATH])
    const disk = ex[MINIMAP_ICONS_PATH]
    if (!disk) throw new Error('小地图图标强化：minimapicons.datc64 缺失，可能版本未适配，请关闭该开关或等待更新')
    const res = boostMinimapIconsWithAtlas(io.readFile(disk), undefined, input.datSchema)
    if (res.dat) reps.push({ path: MINIMAP_ICONS_PATH, srcFile: io.writeTemp('minimapicons.datc64', res.dat) })
    const atlasDisk = ex[MINIMAP_ATLAS_PATH]
    if (atlasDisk && res.atlasPatches.length > 0) {
      const atlasAfter = patchMinimapIconAtlas(io.readFile(atlasDisk), res.atlasPatches)
      if (atlasAfter) reps.push({ path: MINIMAP_ATLAS_PATH, srcFile: io.writeTemp('minimap_player.dds', atlasAfter) })
    }

    // 方案 C：直接把 6 通道哨兵图文徽标原位叠画到 HighQ 预烘焙小地图 BC3 图集（_.index.high.bin），
    // 并在 minimap_blending_pixel.hlsl 穿透迷雾与地形透明度（零改动 .tgm/.tgt/.mtp）
    const tileMarks = await buildUnexploredTileHighlights(io, undefined, input.clientLang)
    const hasTileMarks =
      tileMarks.replacements.length > 0 ||
      tileMarks.additions.length > 0 ||
      tileMarks.auxIndexes.length > 0
    if (hasTileMarks) {
      reps.push(...tileMarks.replacements)
      additions.push(...tileMarks.additions)
      auxIndexes.push(...tileMarks.auxIndexes)
      let blendBefore = minimapBlendBuf
      if (!blendBefore) {
        const bEx = await io.extract([QOL_PATHS.minimapBlend])
        const bDisk = bEx[QOL_PATHS.minimapBlend]
        if (!bDisk) throw new Error('小地图未探索区标记：minimap_blending_pixel.hlsl 缺失，可能版本未适配')
        blendBefore = io.readFile(bDisk)
      }
      const blendAfter = minimapHighlightTiles(blendBefore)
      minimapBlendBuf = blendAfter
      if (Buffer.compare(blendBefore, blendAfter) !== 0) {
        const tempFile = io.writeTemp('minimap_blending.hlsl', blendAfter)
        if (minimapBlendRepIdx >= 0) {
          reps[minimapBlendRepIdx] = { path: QOL_PATHS.minimapBlend, srcFile: tempFile }
        } else {
          minimapBlendRepIdx = reps.length
          reps.push({ path: QOL_PATHS.minimapBlend, srcFile: tempFile })
        }
      }

      // 瓦片渲染着色器实时反镜像：保证镜像瓦片（ddx(uv.x) < 0）上的文字与箭头 100% 正向可读
      const pxEx = await io.extract([QOL_PATHS.minimapPixel]).catch(() => ({} as Record<string, string>))
      const pxDisk = pxEx[QOL_PATHS.minimapPixel]
      if (pxDisk) {
        const pxBefore = io.readFile(pxDisk)
        const pxAfter = minimapUnmirrorTiles(pxBefore)
        if (Buffer.compare(pxBefore, pxAfter) !== 0) {
          reps.push({ path: QOL_PATHS.minimapPixel, srcFile: io.writeTemp('minimap_pixel.hlsl', pxAfter) })
        }
      }
    }
  }

  // ---- F. 客户端字体替换（semibold 内置免导字体 / custom 本地 .ttf/.otf） ----
  const fontCfg = input.fontReplace
  if (fontCfg && (fontCfg.preset === 'semibold' || (fontCfg.preset === 'custom' && fontCfg.customPath?.trim()))) {
    const target = resolveFontLangTarget(input.clientLang ?? 'traditional chinese')
    let newTypeface: string
    let customFontBytes: Buffer | null = null

    if (fontCfg.preset === 'semibold') {
      newTypeface = SEMIBOLD_FONT_TYPEFACE
    } else {
      const customPath = fontCfg.customPath!.trim()
      try {
        customFontBytes = io.readFile(customPath)
      } catch {
        throw new Error(`客户端字体替换：无法读取自定义字体文件（${customPath}），请重新选择`)
      }
      const info = inspectFontBuffer(customFontBytes, customPath)
      if (!info.ok || !info.family) {
        throw new Error(`客户端字体替换：${info.error ?? '自定义字体文件无效'}`)
      }
      newTypeface = info.family
    }

    const xmlPaths = target.langXml ? [target.baseXml, target.langXml] : [target.baseXml]
    const ex = await io.extract(xmlPaths)
    const baseDisk = ex[target.baseXml]
    if (!baseDisk || (target.langXml && !ex[target.langXml])) {
      throw new Error('客户端字体替换：游戏字体配置文件缺失，可能版本未适配，请关闭该选项或等待更新')
    }

    const baseBefore = io.readFile(baseDisk)
    const baseAfter = patchBaseUiSettingsXml(baseBefore, {
      mode: fontCfg.preset === 'semibold' ? 'semibold' : 'custom',
      targetXmlFontValue: target.xmlFontValue,
      newTypeface
    })
    if (Buffer.compare(baseBefore, baseAfter) !== 0) {
      reps.push({ path: target.baseXml, srcFile: io.writeTemp('uisettings.xml', baseAfter) })
    }

    if (target.langXml) {
      const langBefore = io.readFile(ex[target.langXml])
      const langAfter = patchLangUiSettingsXml(langBefore, target.oldTypeface, newTypeface)
      if (Buffer.compare(langBefore, langAfter) !== 0) {
        reps.push({ path: target.langXml, srcFile: io.writeTemp('uisettings_lang.xml', langAfter) })
      }
    } else if (fontCfg.preset === 'custom') {
      // 英文客户端无独立语言 XML，直接将 uisettings.xml 中的默认 Fontin 引用切到新字体族名
      const baseCur = reps.find((r) => r.path === target.baseXml)
      const srcBuf = baseCur ? io.readFile(baseCur.srcFile) : baseBefore
      const enAfter = patchLangUiSettingsXml(srcBuf, target.oldTypeface, newTypeface)
      const tempFile = io.writeTemp('uisettings.xml', enAfter)
      if (baseCur) baseCur.srcFile = tempFile
      else reps.push({ path: target.baseXml, srcFile: tempFile })
    }

    if (customFontBytes) {
      reps.push({ path: target.bundleFontPath, srcFile: io.writeTemp('custom_font.ttf', customFontBytes) })
    }
  }

  return {
    replacements: reps,
    ...(additions.length ? { additions } : {}),
    ...(auxIndexes.length ? { auxIndexes } : {}),
    bundleName: input.bundleName ?? 'Pot'
  }
}
