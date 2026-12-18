/**
 * 图内小地图「未探索区域原生直绘纯矢量图标标记」补丁（方案 B · 100% 沿用 GGG `minimaponly: true` + `BasicColour.fxgraph`）。
 *
 * 原理（基于 ROG RTX 5080 实机闭环 + GGG `BrambleThinwall/Door_01` / `InnerWall_Door_01` / `mapc.mat` 逐字节对标）：
 *   1. 在 ROG 实机测试中已直接验证：GGG 原生 `door_01.tgt` 的 `mapc.mat`（`"minimaponly": true` +
 *      `BasicColour.fxgraph`）即使在 **0% 探索、0% 地形透明度** 下，也会经 `tilemap_sampler → geometry_sampler`
 *      清晰穿透迷雾并被 `minimap_blending_pixel.hlsl` 捕获取出，且 **3D 画面完全隐形**、无需编译任何新着色器。
 *   2. 本模块生成 4 份 240 字节 4×4 纯色 `.dds.header`（与 GGG `map.dds.header` / `map_areatransition.dds.header`
 *      逐字节同构，3 级 mip 内嵌无须 `.dds` 文件，永不发生 mip 混色衰减）与 4 份克隆自 `mapc.mat` 的 `"minimaponly": true`
 *      材质（全部落入既有目录 `art/textures/misc/`，全游戏总计仅 **8 个新增文件 < 4.5 KB**）：
 *        - exit（出口）：       纯绿 `(0,255,0)` 空心方门框+中心菱形 → BlendMinimap 翡翠绿 #10E65C
 *        - reward（永久奖励）：  纯黄 `(255,255,0)` 锐利四角星芒      → BlendMinimap 锻金   #FAB814
 *        - boss（首领竞技场）：  纯品红 `(255,0,255)` 八角准星环+十字 → BlendMinimap 绯红   #F22433（避开 GGG 橙色门洞）
 *        - waypoint（传送点）：  纯青 `(0,255,255)` 经典空心菱形      → BlendMinimap 天青   #14D6FF
 *   3. 调用 `tgm-quad.ts` 在 22 块目标瓦片（第 1 章皆伐 `G1_2` + 猎场 `G1_11`）的 `.tgm` 正中央注入对应角色的
 *      水平双面纯矢量多边形徽标（零背景矩形，绝不抹黑下方道路与墙体），并在 `.tgt` 追加 `pot_mmo_<role>.mat` 引用。
 *
 * 零改动 `internalonly.ffx`、零自定义 `.fxgraph`、零黑底遮挡、3D 画面零穿帮、全游戏 100% 命中官方预编译 shadercache。
 *
 * author: wangjie
 */
import type { Replacement } from '../gamefiles/types'
import type { QolPlanIO } from './plan'
import { appendMinimapMatToTgt, injectMinimapQuadIntoTgm } from './tgm-quad'

export type MinimapTileRole = 'exit' | 'reward' | 'boss' | 'waypoint'

export interface MinimapTileTarget {
  /** index 内小写虚拟路径（.tgt）；对应 `.tgm` 为同路径换后缀。 */
  tgtPath: string
  role: MinimapTileRole
  zone: string
  label: string
}

/** 4 套共用标记资产全部落入既有目录 `art/textures/misc/`（零新建目录）。 */
export const MINIMAP_MARK_MAT_DIR = 'art/textures/misc'
const MINIMAP_MARK_MAT_DIR_REF = 'Art/Textures/Misc'

export const MINIMAP_TILE_ROLES: readonly MinimapTileRole[] = ['exit', 'reward', 'boss', 'waypoint']

/** 4 类角色的纯饱和哨兵 RGB（与 `minimapHighlightTiles` 4 角匹配器严格配对，避开 GGG `mapc.mat` 橙色）。 */
export const MINIMAP_ROLE_SENTINEL_RGB: Record<MinimapTileRole, readonly [number, number, number]> = {
  exit: [0, 255, 0],
  reward: [255, 255, 0],
  boss: [255, 0, 255],
  waypoint: [0, 255, 255]
}

/**
 * GGG PoE2 1.0 原生 4×4 非压缩 RGBA8 `.dds.header` 固定 156 字节前缀
 * （经对标 `art/textures/misc/map.dds.header` 与 `map_areatransition.dds.header` 确认 0..155 逐字节一致，
 *  SHA-256 = `5d5764cce373be83055f00e1f5538329321622723112e938b222f3fbe927155b`：
 *  28 B PoE2 v3 头 [4×4, 3 mips, comp=0xcd] + 128 B 传统 RGBA8 DDS 头；后续紧跟 16+4+1=21 个 RGBA8 像素 = 84 B，总长 240 B）。
 */
function buildPoe24x4DdsHeaderPrefix(): Buffer {
  const b = Buffer.alloc(156)
  // PoE2 v3 .dds.header 前缀（28 B）
  b.writeUInt32LE(3, 0) // version
  b.writeUInt32LE(4, 4) // width
  b.writeUInt32LE(4, 8) // height
  b.writeUInt32LE(3, 12) // mipCount (4x4, 2x2, 1x1)
  b.writeUInt32LE(205, 16) // comp = 0xcd (RGBA8 inline)
  b.writeUInt32LE(212, 20) // payload size (128 DDS hdr + 84 pixels)
  b.writeUInt32LE(172, 24) // inner offset/size
  // 标准 128 B 传统 RGBA8 DDS 头（@28..155）
  b.write('DDS ', 28, 4, 'ascii')
  b.writeUInt32LE(124, 32) // dwSize
  b.writeUInt32LE(0x2100f, 36) // dwFlags: CAPS | HEIGHT | WIDTH | PITCH | PIXELFORMAT | MIPMAPCOUNT
  b.writeUInt32LE(4, 40) // dwHeight
  b.writeUInt32LE(4, 44) // dwWidth
  b.writeUInt32LE(16, 48) // dwPitchOrLinearSize (4 * 4B)
  b.writeUInt32LE(1, 52) // dwDepth
  b.writeUInt32LE(3, 56) // dwMipMapCount
  // ddspf（32 B @104 = 28 + 76）
  b.writeUInt32LE(32, 104) // ddspf.dwSize
  b.writeUInt32LE(0x41, 108) // ddspf.dwFlags: DDPF_ALPHAPIXELS | DDPF_RGB
  b.writeUInt32LE(0, 112) // ddspf.dwFourCC
  b.writeUInt32LE(32, 116) // ddspf.dwRGBBitCount
  b.writeUInt32LE(0x000000ff, 120) // R mask
  b.writeUInt32LE(0x0000ff00, 124) // G mask
  b.writeUInt32LE(0x00ff0000, 128) // B mask
  b.writeUInt32LE(0xff000000, 132) // A mask
  // dwCaps（@136 = 28 + 108）
  b.writeUInt32LE(0x00401008, 136) // COMPLEX | TEXTURE | MIPMAP
  return b
}

const POE2_4X4_DDS_HEADER_PREFIX = buildPoe24x4DdsHeaderPrefix()

/**
 * 先行验证目标表：第 1 章「皆伐（G1_2）」与「猎场（G1_11）」全部 22 块独占目标瓦片（实机 Bundles2 逐一核验）。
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

function normPath(p: string): string {
  return p.replace(/\\/g, '/').toLowerCase()
}

export function minimapEmblemPaths(role: MinimapTileRole): {
  matPath: string
  matRef: string
  ddsRef: string
  headerPath: string
} {
  const stem = `pot_mmo_${role}`
  return {
    matPath: `${MINIMAP_MARK_MAT_DIR}/${stem}.mat`,
    matRef: `${MINIMAP_MARK_MAT_DIR_REF}/${stem}.mat`,
    ddsRef: `${MINIMAP_MARK_MAT_DIR_REF}/${stem}.dds`,
    headerPath: `${MINIMAP_MARK_MAT_DIR}/${stem}.dds.header`
  }
}

/**
 * 构建 240 字节 4×4 纯色哨兵 `.dds.header`（逐字节对标 GGG `map.dds.header`，无须独立 `.dds` 文件）。
 * 3 级 mip（4×4 + 2×2 + 1×1 = 21 像素）全部填纯饱和哨兵 RGBA8，任意缩放级别零色偏。
 */
export function buildSolidColorDdsHeader(role: MinimapTileRole): Buffer {
  const [r, g, b] = MINIMAP_ROLE_SENTINEL_RGB[role]
  const out = Buffer.alloc(240)
  POE2_4X4_DDS_HEADER_PREFIX.copy(out, 0)
  for (let i = 0; i < 21; i++) {
    const o = 156 + i * 4
    out[o] = r
    out[o + 1] = g
    out[o + 2] = b
    out[o + 3] = 255
  }
  return out
}

/** 构建与 GGG `mapc.mat` 逐字段同构的 `"minimaponly": true` 材质（无 BOM UTF-16LE）。 */
export function buildMinimapOnlyMat(role: MinimapTileRole): Buffer {
  const { ddsRef } = minimapEmblemPaths(role)
  const mat = {
    version: 4,
    textures: [{ filename: ddsRef, format: 'DXT1', count: 1 }],
    defaultgraph: { version: 3, shader_group: ['Material'] },
    graphinstances: [
      {
        parent: 'Metadata/Effects/Graphs/General/BasicColour.fxgraph',
        custom_parameters: [
          {
            name: 'base_color_texture',
            parameters: [{ path: ddsRef, format: 'DXT1', srgb: true }, {}]
          }
        ]
      }
    ],
    minimaponly: true
  }
  return Buffer.from(JSON.stringify(mat), 'utf16le')
}

let cachedSharedAssets: Array<{ path: string; data: Buffer }> | null = null

/** 构建全游戏共用的 4 套 `minimaponly` 材质 + 240 B 纯色 `.dds.header`（总计仅 8 个新增文件）。 */
export function buildSharedMinimapEmblemAssets(): Array<{ path: string; data: Buffer }> {
  if (cachedSharedAssets) return cachedSharedAssets
  const out: Array<{ path: string; data: Buffer }> = []
  for (const role of MINIMAP_TILE_ROLES) {
    const p = minimapEmblemPaths(role)
    out.push({ path: p.matPath, data: buildMinimapOnlyMat(role) })
    out.push({ path: p.headerPath, data: buildSolidColorDdsHeader(role) })
  }
  cachedSharedAssets = out
  return out
}

export interface UnexploredTilesBuildResult {
  replacements: Replacement[]
  additions: Replacement[]
  stats: {
    targetsMatched: number
    targetsTotal: number
    sharedAssets: number
  }
}

/**
 * 构建未探索区小地图原生矢量图标补丁（方案 B）：
 *   1. 批量提取目标 `.tgt` 与同名 `.tgm`；
 *   2. 在每块 `.tgm` 正中央注入对应角色的水平双面纯矢量徽标网格，并同步把 `pot_mmo_<role>.mat` 写入 `.tgt`；
 *   3. 附带 4 套共用的 `pot_mmo_<role>.mat` + 240 B `.dds.header`（共 8 个新增文件，零新建目录）。
 */
export async function buildUnexploredTileHighlights(
  io: QolPlanIO,
  targets: readonly MinimapTileTarget[] = POC_MINIMAP_TILE_TARGETS
): Promise<UnexploredTilesBuildResult> {
  const empty: UnexploredTilesBuildResult = {
    replacements: [],
    additions: [],
    stats: { targetsMatched: 0, targetsTotal: targets.length, sharedAssets: 0 }
  }
  if (targets.length === 0) return empty

  const pairPaths: string[] = []
  for (const t of targets) {
    const tgt = normPath(t.tgtPath)
    if (!tgt.endsWith('.tgt')) continue
    const tgm = `${tgt.slice(0, -4)}.tgm`
    pairPaths.push(tgt, tgm)
  }
  const uniquePaths = [...new Set(pairPaths)]
  if (uniquePaths.length === 0) return empty

  const extracted = await io.extract(uniquePaths)
  const replacements: Replacement[] = []
  let targetsMatched = 0

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]
    const tgtLower = normPath(t.tgtPath)
    const tgmLower = `${tgtLower.slice(0, -4)}.tgm`
    const tgtDisk = extracted[tgtLower]
    const tgmDisk = extracted[tgmLower]
    if (!tgtDisk || !tgmDisk) continue

    const { tgmBytes, subtileIndex } = injectMinimapQuadIntoTgm(io.readFile(tgmDisk), t.role)
    const { matRef } = minimapEmblemPaths(t.role)
    const tgtBytes = appendMinimapMatToTgt(io.readFile(tgtDisk), matRef, subtileIndex)

    const stem = (tgtLower.split('/').pop() ?? `tile_${i}.tgt`).slice(0, -4)
    replacements.push({ path: tgmLower, srcFile: io.writeTemp(`mm_tgm_${i}_${stem}.tgm`, tgmBytes) })
    replacements.push({ path: tgtLower, srcFile: io.writeTemp(`mm_tgt_${i}_${stem}.tgt`, tgtBytes) })
    targetsMatched++
  }

  if (targetsMatched === 0) return empty

  const shared = buildSharedMinimapEmblemAssets()
  const additions: Replacement[] = shared.map((asset) => {
    const fn = asset.path.split('/').pop() ?? 'emblem'
    return { path: asset.path, srcFile: io.writeTemp(`mm_${fn}`, asset.data) }
  })

  return {
    replacements,
    additions,
    stats: {
      targetsMatched,
      targetsTotal: targets.length,
      sharedAssets: additions.length
    }
  }
}
