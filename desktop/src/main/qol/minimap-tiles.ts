/**
 * 图内小地图「未探索区域原生直绘标记」补丁（方案 A · 纯 Bundles2 静态资源，零覆盖层 / 零读内存 / 3D 零穿帮）。
 *
 * 原理（基于 PoE2 1.0.0 实时 Bundles2 逆向验证）：
 *   1. 进图 0% 探索时，动态实体（areatransition/waypoint/boss）受服务器视野气泡限制尚未下发；
 *      但全图静态地形瓦片（.arm → .tdt → .tgt/.tgm）已在读条阶段 100% 本地生成，
 *      并经顶视烘焙通道（定义宏 `MINIMAP`）写入 `tilemap_sampler` → `RenderTiles`（零 visibility 过滤）→ `geometry_sampler`。
 *   2. 新增一个通用 1 KB 材质节点图 `metadata/materials/utility/pot_minimap_mark.fxgraph`：
 *      调用引擎内置 `IsMinimap` 节点（`#ifdef MINIMAP` 返回 `1.0f`，3D 游戏画面返回 `0.0f`），
 *      在 `Texturing`（AlbedoColor）与 `PreLighting_Final`（EmissiveColor）按 `IsMinimap` 混合至 4 种纯饱和哨兵色：
 *        - exit（出口）：      [0, 1, 0] → BlendMinimap 重映射为翡翠绿 #10EB5C
 *        - reward（永久奖励）： [1, 1, 0] → BlendMinimap 重映射为锻金   #FAB814
 *        - boss（首领竞技场）： [1, 0, 0] → BlendMinimap 重映射为绯红   #F22433
 *        - waypoint（传送点）： [0, 1, 1] → BlendMinimap 重映射为天青   #14D6FF
 *      3D 实机渲染中 `IsMinimap = 0.0f`，原始漫反射/自发光原样透传，一像素不变。
 *   3. 仅针对关键目标 `.tgt`（出入口 / 永久奖励房 / 首领 / 传送点），将其引用的可见 `.mat` 克隆到既有目录
 *      `art/textures/misc/pot_mm_<role>_<sha1>.mat` 并追加上述 `graphinstance`；
 *      再把目标 `.tgt` 内的材质引用切到克隆版。其他未标记瓦片继续使用原版 `.mat`，零误伤。
 *   4. 配合 `shaders/minimap_blending_pixel.hlsl`（`minimapHighlightTiles`）：在 `geometry_opacity` 与 `visibility`
 *      衰减之前识别 4 种哨兵纯色并抗锯齿叠加到小地图顶层——即使探索度 0%、地形透明度 0%，进图按 Tab 立即可见。
 *
 * 当前阶段：第 1 章「皆伐（G1_2）」+「猎场（G1_11）」最小实机验证闭环（22 块独占目标 .tgt）；
 * ROG 实机确认通过后可直接把目标表扩展到 1–6 章全量与异界地图。
 *
 * author: wangjie
 */
import { createHash } from 'crypto'
import { encodeUtf16Bom } from '../fx/transforms'
import type { Replacement } from '../gamefiles/types'
import type { QolPlanIO } from './plan'

export type MinimapTileRole = 'exit' | 'reward' | 'boss' | 'waypoint'

export interface MinimapTileTarget {
  /** index 内小写虚拟路径（.tgt）。 */
  tgtPath: string
  role: MinimapTileRole
  zone: string
  label: string
}

/** 新增 fxgraph 落入既有目录 `metadata/materials/utility/`（不建新目录，保证 bundle 路径树兼容）。 */
export const MINIMAP_MARK_FXGRAPH_PATH = 'metadata/materials/utility/pot_minimap_mark.fxgraph'
const MINIMAP_MARK_FXGRAPH_REF = 'Metadata/Materials/Utility/pot_minimap_mark.fxgraph'

/** 克隆材质落入既有目录 `art/textures/misc/`（与 GGG 原生 cosmicedge_mmoc.mat / map_areatransitionc.mat 同目录）。 */
export const MINIMAP_MARK_MAT_DIR = 'art/textures/misc'
const MINIMAP_MARK_MAT_DIR_REF = 'Art/Textures/Misc'

/**
 * 4 类角色的纯饱和哨兵 RGB（RGB 立方体顶点：0^p=0、1^p=1，经 BlendMinimapColour pow/gamma 后零漂移）。
 * 最终展示配色由 `shaders/minimap_blending_pixel.hlsl` 的 `minimapHighlightTiles` 统一精调。
 */
export const MINIMAP_ROLE_SENTINEL_RGB: Record<MinimapTileRole, readonly [number, number, number]> = {
  exit: [0.0, 1.0, 0.0],
  reward: [1.0, 1.0, 0.0],
  boss: [1.0, 0.0, 0.0],
  waypoint: [0.0, 1.0, 1.0]
}

/**
 * 先行验证目标表：第 1 章「皆伐（G1_2）」与「猎场（G1_11）」全部 22 块独占目标瓦片（实机 Bundles2 逐一核验）。
 * 注：刻意跳过 15×18 的城镇外墙 `encampment_01.tgt`，避免把出生营地外围大片染绿。
 */
export const POC_MINIMAP_TILE_TARGETS: readonly MinimapTileTarget[] = [
  // ---- G1_2 皆伐（Clearfell）----
  {
    tgtPath: 'art/models/terrain/woods/tiles/areatransitions/clearfell_oldforest_transition_01.tgt',
    role: 'exit',
    zone: 'G1_2',
    label: '皆伐 → 葛瑞尔林出口'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/areatransitions/fallentreeareatransition_in.tgt',
    role: 'exit',
    zone: 'G1_2',
    label: '皆伐 → 泥泞巢穴入口（树洞内）'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/areatransitions/fallentreeareatransition_out.tgt',
    role: 'exit',
    zone: 'G1_2',
    label: '皆伐 → 泥泞巢穴入口（树洞外）'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/areatransitions/fallentreeslash_in.tgt',
    role: 'exit',
    zone: 'G1_2',
    label: '皆伐 → 泥泞巢穴入口（伐木区）'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/areatransitions/fallentreeslash_out.tgt',
    role: 'exit',
    zone: 'G1_2',
    label: '皆伐 → 泥泞巢穴入口（伐木区外）'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/areatransitions/fallentreewoods_in.tgt',
    role: 'exit',
    zone: 'G1_2',
    label: '皆伐 → 泥泞巢穴入口（林区）'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/areatransitions/fallentreewoods_out.tgt',
    role: 'exit',
    zone: 'G1_2',
    label: '皆伐 → 泥泞巢穴入口（林区外）'
  },
  {
    tgtPath: 'art/models/terrain/forest/forestwaypoint_v01_01.tgt',
    role: 'waypoint',
    zone: 'G1_2',
    label: '森林传送点'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/slash/hagwitcharena_01.tgt',
    role: 'reward',
    zone: 'G1_2',
    label: '皆伐 · 贝伊拉（+10% 冰抗）#1'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/slash/hagwitcharena_02.tgt',
    role: 'reward',
    zone: 'G1_2',
    label: '皆伐 · 贝伊拉（+10% 冰抗）#2'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/slash/hagwitcharena_03.tgt',
    role: 'reward',
    zone: 'G1_2',
    label: '皆伐 · 贝伊拉（+10% 冰抗）#3'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/slash/hagwitcharena_04.tgt',
    role: 'reward',
    zone: 'G1_2',
    label: '皆伐 · 贝伊拉（+10% 冰抗）#4'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/slash/hagwitcharena_05.tgt',
    role: 'reward',
    zone: 'G1_2',
    label: '皆伐 · 贝伊拉（+10% 冰抗）#5'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/slash/hagwitcharena_06.tgt',
    role: 'reward',
    zone: 'G1_2',
    label: '皆伐 · 贝伊拉（+10% 冰抗）#6'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/slash/hagwitcharena_07.tgt',
    role: 'reward',
    zone: 'G1_2',
    label: '皆伐 · 贝伊拉（+10% 冰抗）#7'
  },

  // ---- G1_11 猎场（Hunting Grounds）----
  {
    tgtPath: 'art/models/terrain/woods/tiles/areatransitions/canopyroadtransition_01.tgt',
    role: 'exit',
    zone: 'G1_11',
    label: '猎场 → 弗雷索恩出口'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/road/cliffroad/bramble_cnr_transition_01.tgt',
    role: 'exit',
    zone: 'G1_11',
    label: '猎场 → 奥格姆农田出口'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/road/cliffroad/cliffroad_cnr_transition_01.tgt',
    role: 'exit',
    zone: 'G1_11',
    label: '猎场 → 葛瑞尔林 / 墓地出入口'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/features_cairns/cairnbrecon.tgt',
    role: 'reward',
    zone: 'G1_11',
    label: '猎场 · 鸦铃石冢（+2 天赋点）'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/huntinggrounds/ritualclearing01.tgt',
    role: 'reward',
    zone: 'G1_11',
    label: '猎场 · 祭坛空地'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/features_cairns/dolmendeazutan_01.tgt',
    role: 'boss',
    zone: 'G1_11',
    label: '猎场 · 鸦铃首领石阵 #1'
  },
  {
    tgtPath: 'art/models/terrain/woods/tiles/features_cairns/dolmendeazutan_03.tgt',
    role: 'boss',
    zone: 'G1_11',
    label: '猎场 · 鸦铃首领石阵 #3'
  }
]

/** 规范化 bundle 虚拟路径为小写正斜杠。 */
function normPath(p: string): string {
  return p.replace(/\\/g, '/').toLowerCase()
}

/** 自动识别 UTF-16LE（带或不带 BOM）与 UTF-8，保留编码元信息供无损写回。 */
function decodeTextPreserve(buf: Buffer): { text: string; encoding: 'utf16le-bom' | 'utf16le' | 'utf8' } {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { text: buf.subarray(2).toString('utf16le'), encoding: 'utf16le-bom' }
  }
  // PoE2 的 .mat 与 .tgt 为无 BOM UTF-16LE（ASCII 首字符第二字节为 0x00）
  const probe = Math.min(buf.length, 32)
  let nulOdd = 0
  for (let i = 1; i < probe; i += 2) {
    if (buf[i] === 0) nulOdd++
  }
  if (probe >= 4 && nulOdd >= Math.floor(probe / 4)) {
    return { text: buf.toString('utf16le'), encoding: 'utf16le' }
  }
  return { text: buf.toString('utf8'), encoding: 'utf8' }
}

function encodeTextPreserve(text: string, encoding: 'utf16le-bom' | 'utf16le' | 'utf8'): Buffer {
  if (encoding === 'utf16le-bom') return encodeUtf16Bom(text)
  if (encoding === 'utf16le') return Buffer.from(text, 'utf16le')
  return Buffer.from(text, 'utf8')
}

/**
 * 构建 `metadata/materials/utility/pot_minimap_mark.fxgraph`（UTF-16LE + BOM，对齐 PoE2 原生 .fxgraph v3 规范）：
 * - 3D 渲染通道（`MINIMAP` 未定义）：`IsMinimap.is_minimap = 0.0f` → AlbedoColor 与 EmissiveColor 原样透传；
 * - 小地图烘焙通道（`MINIMAP` 已定义）：`IsMinimap.is_minimap = 1.0f` → 同时将 AlbedoColor.xyz 与 EmissiveColor 设为 `Pot_MarkColor`。
 */
export function buildMinimapMarkFxGraph(): Buffer {
  const graph = {
    version: 3,
    shader_group: ['Material'],
    nodes: [
      {
        type: 'InputAlbedoColor',
        index: 0,
        stage: 'Texturing',
        ui_position: [1000.0, 0.0]
      },
      {
        type: 'IsMinimap',
        index: 0,
        ui_position: [1000.0, 180.0]
      },
      {
        type: 'ConstantPixel3',
        index: 0,
        parameters: [
          {
            value: [1.0, 1.0, 0.0],
            layout: {
              mode: 'ColorPicker'
            }
          }
        ],
        custom_parameter: 'Pot_MarkColor',
        ui_position: [1000.0, 320.0]
      },
      {
        type: 'Lerp3',
        index: 0,
        ui_position: [1420.0, 40.0]
      },
      {
        type: 'AlbedoColor',
        index: 0,
        stage: 'Texturing',
        ui_position: [1760.0, 0.0]
      },
      {
        type: 'InputEmissiveColor',
        index: 0,
        stage: 'PreLighting_Final',
        ui_position: [1000.0, 520.0]
      },
      {
        type: 'Lerp3',
        index: 1,
        ui_position: [1420.0, 520.0]
      },
      {
        type: 'EmissiveColor',
        index: 0,
        stage: 'PreLighting_Final',
        ui_position: [1760.0, 520.0]
      }
    ],
    links: [
      {
        src: {
          type: 'InputAlbedoColor',
          index: 0,
          stage: 'Texturing',
          variable: 'output',
          swizzle: 'xyz'
        },
        dst: {
          type: 'Lerp3',
          index: 0,
          variable: 'a'
        }
      },
      {
        src: {
          type: 'ConstantPixel3',
          index: 0,
          variable: 'output'
        },
        dst: {
          type: 'Lerp3',
          index: 0,
          variable: 'b'
        }
      },
      {
        src: {
          type: 'IsMinimap',
          index: 0,
          variable: 'is_minimap'
        },
        dst: {
          type: 'Lerp3',
          index: 0,
          variable: 'alpha'
        }
      },
      {
        src: {
          type: 'Lerp3',
          index: 0,
          variable: 'output'
        },
        dst: {
          type: 'AlbedoColor',
          index: 0,
          stage: 'Texturing',
          variable: 'input',
          swizzle: 'xyz'
        }
      },
      {
        src: {
          type: 'InputAlbedoColor',
          index: 0,
          stage: 'Texturing',
          variable: 'output',
          swizzle: 'w'
        },
        dst: {
          type: 'AlbedoColor',
          index: 0,
          stage: 'Texturing',
          variable: 'input',
          swizzle: 'w'
        }
      },
      {
        src: {
          type: 'InputEmissiveColor',
          index: 0,
          stage: 'PreLighting_Final',
          variable: 'output'
        },
        dst: {
          type: 'Lerp3',
          index: 1,
          variable: 'a'
        }
      },
      {
        src: {
          type: 'ConstantPixel3',
          index: 0,
          variable: 'output'
        },
        dst: {
          type: 'Lerp3',
          index: 1,
          variable: 'b'
        }
      },
      {
        src: {
          type: 'IsMinimap',
          index: 0,
          variable: 'is_minimap'
        },
        dst: {
          type: 'Lerp3',
          index: 1,
          variable: 'alpha'
        }
      },
      {
        src: {
          type: 'Lerp3',
          index: 1,
          variable: 'output'
        },
        dst: {
          type: 'EmissiveColor',
          index: 0,
          stage: 'PreLighting_Final',
          variable: 'input'
        }
      }
    ]
  }
  return encodeUtf16Bom(JSON.stringify(graph, null, 4).replace(/\n/g, '\r\n'))
}

/** 从 .tgt 文本中提取所有去重后的 `.mat` 规范化小写虚拟路径。 */
export function extractTgtMatPaths(tgtBytes: Buffer): string[] {
  const { text } = decodeTextPreserve(tgtBytes)
  const out = new Set<string>()
  for (const m of text.matchAll(/"([^"]+\.mat)"/gi)) {
    out.add(normPath(m[1]))
  }
  return [...out]
}

/** 判断某材质是否应跳过（纯阴影/隐藏贴花/明确不入小地图的材质保持原样，避免阴影面污染小地图轮廓）。 */
export function shouldSkipMinimapMat(matObj: Record<string, unknown>): boolean {
  if (matObj.no_minimap === true) return true
  if (typeof matObj.minimapcolourmultiplier === 'number' && matObj.minimapcolourmultiplier <= 0) return true
  const gis = Array.isArray(matObj.graphinstances) ? matObj.graphinstances : []
  for (const gi of gis) {
    if (gi && typeof gi === 'object' && typeof (gi as Record<string, unknown>).parent === 'string') {
      const parent = ((gi as Record<string, unknown>).parent as string).toLowerCase()
      if (parent.includes('shadowonly')) return true
    }
  }
  return false
}

/** 生成克隆材质在既有目录 `art/textures/misc/` 下的稳定路径与 .tgt 引用串。 */
export function clonedMatVirtualPath(
  origMatPath: string,
  role: MinimapTileRole
): { lowerPath: string; tgtRef: string } {
  const hash = createHash('sha1').update(`${role}:${normPath(origMatPath)}`).digest('hex').slice(0, 10)
  const stem = `pot_mm_${role}_${hash}.mat`
  return {
    lowerPath: `${MINIMAP_MARK_MAT_DIR}/${stem}`,
    tgtRef: `${MINIMAP_MARK_MAT_DIR_REF}/${stem}`
  }
}

/**
 * 克隆原始 `.mat` 并追加 `pot_minimap_mark.fxgraph` 节点图实例（仅小地图通道生效，3D 外观 100% 不变）。
 * 若该材质属于纯阴影/不入小地图类型或 JSON 非法，返回 null（调用方保留原材质引用）。
 */
export function cloneMatForMinimapMark(matBytes: Buffer, role: MinimapTileRole): Buffer | null {
  const { text, encoding } = decodeTextPreserve(matBytes)
  let obj: Record<string, unknown>
  try {
    obj = JSON.parse(text) as Record<string, unknown>
  } catch {
    return null
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null
  if (shouldSkipMinimapMat(obj)) return null

  const rgb = MINIMAP_ROLE_SENTINEL_RGB[role]
  const existing = Array.isArray(obj.graphinstances) ? [...obj.graphinstances] : []
  // 幂等：移除旧的 pot_minimap_mark 节点（若已存在）后再追加最新角色色
  const filtered = existing.filter((gi) => {
    if (!gi || typeof gi !== 'object') return true
    const parent = (gi as Record<string, unknown>).parent
    return typeof parent !== 'string' || !parent.toLowerCase().endsWith('/pot_minimap_mark.fxgraph')
  })
  filtered.push({
    parent: MINIMAP_MARK_FXGRAPH_REF,
    custom_parameters: [
      {
        name: 'Pot_MarkColor',
        parameters: [{ value: [rgb[0], rgb[1], rgb[2]] }]
      }
    ]
  })
  const cloned: Record<string, unknown> = {
    ...obj,
    graphinstances: filtered,
    minimapcolourmultiplier: 1.0
  }
  return encodeTextPreserve(JSON.stringify(cloned), encoding)
}

/** 将 .tgt 文件中的 `.mat` 引号路径按映射表改写为克隆材质路径（保留原始编码与行尾）。 */
export function rewriteTgtMatPaths(tgtBytes: Buffer, mapByLowerPath: ReadonlyMap<string, string>): Buffer | null {
  const { text, encoding } = decodeTextPreserve(tgtBytes)
  let changed = false
  const out = text.replace(/"([^"]+\.mat)"/gi, (full, rawPath: string) => {
    const next = mapByLowerPath.get(normPath(rawPath))
    if (!next || next === rawPath) return full
    changed = true
    return `"${next}"`
  })
  if (!changed) return null
  return encodeTextPreserve(out, encoding)
}

export interface UnexploredTilesBuildResult {
  replacements: Replacement[]
  additions: Replacement[]
  stats: {
    targetsMatched: number
    targetsTotal: number
    clonedMats: number
    skippedMats: number
  }
}

/**
 * 构建未探索区小地图直绘补丁：
 *   1. 批量提取目标 `.tgt`；
 *   2. 收集并批量提取它们引用的去重 `.mat`；
 *   3. 为每个 `(mat, role)` 生成一份仅小地图通道着色的克隆 `.mat`（放入 `art/textures/misc/`）；
 *   4. 改写对应 `.tgt` 指向克隆 `.mat`，并附带共用 `pot_minimap_mark.fxgraph`。
 */
export async function buildUnexploredTileHighlights(
  io: QolPlanIO,
  targets: readonly MinimapTileTarget[] = POC_MINIMAP_TILE_TARGETS
): Promise<UnexploredTilesBuildResult> {
  const empty: UnexploredTilesBuildResult = {
    replacements: [],
    additions: [],
    stats: { targetsMatched: 0, targetsTotal: targets.length, clonedMats: 0, skippedMats: 0 }
  }
  if (targets.length === 0) return empty

  const tgtPaths = [...new Set(targets.map((t) => normPath(t.tgtPath)))]
  const extractedTgts = await io.extract(tgtPaths)

  // 读取所有成功提取的 .tgt 并收集需提取的 .mat
  const loadedTgts: Array<{ target: MinimapTileTarget; bytes: Buffer; mats: string[] }> = []
  const allMatPaths = new Set<string>()
  for (const t of targets) {
    const p = normPath(t.tgtPath)
    const disk = extractedTgts[p]
    if (!disk) continue
    const bytes = io.readFile(disk)
    const mats = extractTgtMatPaths(bytes)
    loadedTgts.push({ target: t, bytes, mats })
    for (const m of mats) allMatPaths.add(m)
  }
  if (loadedTgts.length === 0 || allMatPaths.size === 0) return empty

  const extractedMats = await io.extract([...allMatPaths])

  // 按 (origMatPath, role) 去重克隆 .mat
  const matCache = new Map<string, { lowerPath: string; tgtRef: string } | null>()
  const additions: Replacement[] = []
  let clonedMats = 0
  let skippedMats = 0

  const ensureClonedMat = (origLower: string, role: MinimapTileRole): { lowerPath: string; tgtRef: string } | null => {
    const cacheKey = `${role}|${origLower}`
    if (matCache.has(cacheKey)) return matCache.get(cacheKey)!
    const disk = extractedMats[origLower]
    if (!disk) {
      matCache.set(cacheKey, null)
      skippedMats++
      return null
    }
    const clonedBytes = cloneMatForMinimapMark(io.readFile(disk), role)
    if (!clonedBytes) {
      matCache.set(cacheKey, null)
      skippedMats++
      return null
    }
    const dest = clonedMatVirtualPath(origLower, role)
    const tmpName = `mm_${dest.lowerPath.split('/').pop() ?? 'tile.mat'}`
    additions.push({ path: dest.lowerPath, srcFile: io.writeTemp(tmpName, clonedBytes) })
    matCache.set(cacheKey, dest)
    clonedMats++
    return dest
  }

  const replacements: Replacement[] = []
  let targetsMatched = 0
  for (let i = 0; i < loadedTgts.length; i++) {
    const { target, bytes, mats } = loadedTgts[i]
    const mapForTgt = new Map<string, string>()
    for (const m of mats) {
      const dest = ensureClonedMat(m, target.role)
      if (dest) mapForTgt.set(m, dest.tgtRef)
    }
    if (mapForTgt.size === 0) continue
    const rewritten = rewriteTgtMatPaths(bytes, mapForTgt)
    if (!rewritten) continue
    const lowerTgt = normPath(target.tgtPath)
    const stem = lowerTgt.split('/').pop() ?? `tile_${i}.tgt`
    replacements.push({ path: lowerTgt, srcFile: io.writeTemp(`mm_tgt_${i}_${stem}`, rewritten) })
    targetsMatched++
  }

  if (replacements.length === 0) return empty

  // 写入共用节点图 metadata/materials/utility/pot_minimap_mark.fxgraph
  additions.unshift({
    path: MINIMAP_MARK_FXGRAPH_PATH,
    srcFile: io.writeTemp('pot_minimap_mark.fxgraph', buildMinimapMarkFxGraph())
  })

  return {
    replacements,
    additions,
    stats: {
      targetsMatched,
      targetsTotal: targets.length,
      clonedMats,
      skippedMats
    }
  }
}
