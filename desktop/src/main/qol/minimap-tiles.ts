/**
 * 图内小地图「未探索区域预烘焙图集直绘图标标记」补丁（方案 C · 预烘焙 `minimap/*.mtp` + 共用 BC3 图标图集）。
 *
 * 原理（经 ROG `Bundles2` 全部 1,887 份 `.mtp` 与 `HighQ` 预烘焙 BC3 图集实证闭环）：
 *   1. PoE2 1.0 小地图不实时光栅化 3D `.tgm`，而是直接依据 `minimap/*.mtp` 的矩形索引表，
 *      从预烘焙 2D BC3 sRGB (DXGI=78, single mip) 图集采样绘制到 `tilemap_sampler → geometry_sampler`；
 *   2. 本模块生成 1 张全游戏共用的 1024×1024 BC3 sRGB 单 mip 图标图集 `minimap/pot_mmo_icons.dds`
 *      （4 个 512×512 象限，Oodle 压缩后仅 ~15 KB，零新建目录），绘制 4 类 2×2 抗锯齿纯饱和哨兵徽标：
 *        - exit（出口）：       纯绿 `(0,255,0)` 粗空心方门框+中心菱形 → BlendMinimap 翡翠绿 #10E65C
 *        - reward（永久奖励）：  纯黄 `(255,255,0)` 锐利四角星芒       → BlendMinimap 锻金   #FAB814
 *        - boss（首领竞技场）：  纯品红 `(255,0,255)` 靶心准星环+十字  → BlendMinimap 绯红   #F22433
 *        - waypoint（传送点）：  纯青 `(0,255,255)` 经典空心菱形       → BlendMinimap 天青   #14D6FF
 *      徽标外均为 GGG 原生全透明空块（alpha = 0），下方可行走底图与墙体轮廓 100% 保留；
 *   3. 仅改写含目标 `.tdt` 的少量 `.mtp` 文件（追加第 2 张图集 `Minimap/pot_mmo_icons.dds`，将目标 `.tdt` 4 个旋转
 *      方向重定向到对应象限居中裁切框，非目标瓦片保持 `atlasIdx = 0` 原图集零改动）。
 *
 * 零改动 `.tgm`/`.tgt`/`.mat`/`.fxgraph`/`.ffx`、3D 画面零影响、应用耗时从数十秒降至毫秒级。
 *
 * author: wangjie
 */
import type { Replacement } from '../gamefiles/types'
import type { QolPlanIO } from './plan'
import {
  buildMinimapIconAtlasDds,
  patchMtpForTargets,
  type MinimapAtlasRole
} from './mtp-atlas'

export type MinimapTileRole = MinimapAtlasRole

export interface MinimapTileTarget {
  /** 所在 `minimap/*.mtp` 虚拟路径（小写）。 */
  mtpPath: string
  /** `.mtp` 内对应的 `.tdt` 逻辑路径（大小写不敏感匹配）。 */
  tdtPath: string
  role: MinimapTileRole
  zone: string
  label: string
}

/** 全游戏共用 BC3 图标图集落入既有 `minimap/` 目录（零新建目录，无需 `.dds.header`）。 */
export const MINIMAP_ICON_ATLAS_PATH = 'minimap/pot_mmo_icons.dds'
export const MINIMAP_ICON_ATLAS_REF = 'Minimap/pot_mmo_icons.dds'

/**
 * 先行验证目标表：第 1 章「皆伐（G1_2）」「猎场（G1_11）」全部 21 块独占目标瓦片 + 泥泞巢穴传送点
 * （全部已在 ROG 实时 `Bundles2` 的 5 份 `.mtp` 中 100% 核验命中）。
 */
export const POC_MINIMAP_TILE_TARGETS: readonly MinimapTileTarget[] = [
  // ---- G1_2 皆伐（Clearfell）----
  {
    mtpPath: 'minimap/metadata_terrain_woods_areatransitions.mtp',
    tdtPath: 'Metadata/Terrain/Woods/AreaTransitions/Clearfell_OldForest_Transition_01.tdt',
    role: 'exit',
    zone: 'G1_2',
    label: '皆伐 → 葛瑞尔林出口'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_areatransitions.mtp',
    tdtPath: 'Metadata/Terrain/Woods/AreaTransitions/FallenTreeAreaTransition_in.tdt',
    role: 'exit',
    zone: 'G1_2',
    label: '皆伐 → 泥泞巢穴入口（树洞内）'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_areatransitions.mtp',
    tdtPath: 'Metadata/Terrain/Woods/AreaTransitions/FallenTreeAreaTransition_out.tdt',
    role: 'exit',
    zone: 'G1_2',
    label: '皆伐 → 泥泞巢穴入口（树洞外）'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_areatransitions.mtp',
    tdtPath: 'Metadata/Terrain/Woods/AreaTransitions/FallenTreeSlash_in.tdt',
    role: 'exit',
    zone: 'G1_2',
    label: '皆伐 → 泥泞巢穴入口（伐木区）'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_areatransitions.mtp',
    tdtPath: 'Metadata/Terrain/Woods/AreaTransitions/FallenTreeSlash_out.tdt',
    role: 'exit',
    zone: 'G1_2',
    label: '皆伐 → 泥泞巢穴入口（伐木区外）'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_areatransitions.mtp',
    tdtPath: 'Metadata/Terrain/Woods/AreaTransitions/FallenTreeWoods_in.tdt',
    role: 'exit',
    zone: 'G1_2',
    label: '皆伐 → 泥泞巢穴入口（林区）'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_areatransitions.mtp',
    tdtPath: 'Metadata/Terrain/Woods/AreaTransitions/FallenTreeWoods_out.tdt',
    role: 'exit',
    zone: 'G1_2',
    label: '皆伐 → 泥泞巢穴入口（林区外）'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_slash.mtp',
    tdtPath: 'Metadata/Terrain/Woods/Slash/HagWitchArena_01.tdt',
    role: 'reward',
    zone: 'G1_2',
    label: '皆伐 · 贝伊拉（+10% 冰抗）#1'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_slash.mtp',
    tdtPath: 'Metadata/Terrain/Woods/Slash/HagWitchArena_02.tdt',
    role: 'reward',
    zone: 'G1_2',
    label: '皆伐 · 贝伊拉（+10% 冰抗）#2'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_slash.mtp',
    tdtPath: 'Metadata/Terrain/Woods/Slash/HagWitchArena_03.tdt',
    role: 'reward',
    zone: 'G1_2',
    label: '皆伐 · 贝伊拉（+10% 冰抗）#3'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_slash.mtp',
    tdtPath: 'Metadata/Terrain/Woods/Slash/HagWitchArena_04.tdt',
    role: 'reward',
    zone: 'G1_2',
    label: '皆伐 · 贝伊拉（+10% 冰抗）#4'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_slash.mtp',
    tdtPath: 'Metadata/Terrain/Woods/Slash/HagWitchArena_05.tdt',
    role: 'reward',
    zone: 'G1_2',
    label: '皆伐 · 贝伊拉（+10% 冰抗）#5'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_slash.mtp',
    tdtPath: 'Metadata/Terrain/Woods/Slash/HagWitchArena_06.tdt',
    role: 'reward',
    zone: 'G1_2',
    label: '皆伐 · 贝伊拉（+10% 冰抗）#6'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_slash.mtp',
    tdtPath: 'Metadata/Terrain/Woods/Slash/HagWitchArena_07.tdt',
    role: 'reward',
    zone: 'G1_2',
    label: '皆伐 · 贝伊拉（+10% 冰抗）#7'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_mudburrow.mtp',
    tdtPath: 'Metadata/Terrain/Woods/Mudburrow/mudburrow_waypoint_v01_01.tdt',
    role: 'waypoint',
    zone: 'G1_3',
    label: '泥泞巢穴传送点'
  },

  // ---- G1_11 猎场（Hunting Grounds）----
  {
    mtpPath: 'minimap/metadata_terrain_woods_areatransitions.mtp',
    tdtPath: 'Metadata/Terrain/Woods/AreaTransitions/CanopyRoadTransition_01.tdt',
    role: 'exit',
    zone: 'G1_11',
    label: '猎场 → 弗雷索恩出口'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_areatransitions.mtp',
    tdtPath: 'Metadata/Terrain/Woods/AreaTransitions/Bramble_Cnr_transition_01.tdt',
    role: 'exit',
    zone: 'G1_11',
    label: '猎场 → 奥格姆农田出口'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_areatransitions.mtp',
    tdtPath: 'Metadata/Terrain/Woods/AreaTransitions/CliffRoad_Cnr_transition_01.tdt',
    role: 'exit',
    zone: 'G1_11',
    label: '猎场 → 葛瑞尔林 / 墓地出入口'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_features_cairns.mtp',
    tdtPath: 'Metadata/Terrain/Woods/Features_Cairns/CairnBrecon.tdt',
    role: 'reward',
    zone: 'G1_11',
    label: '猎场 · 鸦铃石冢（+2 天赋点）'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_huntinggrounds.mtp',
    tdtPath: 'Metadata/Terrain/Woods/HuntingGrounds/RitualClearing01.tdt',
    role: 'reward',
    zone: 'G1_11',
    label: '猎场 · 祭坛空地'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_features_cairns.mtp',
    tdtPath: 'Metadata/Terrain/Woods/Features_Cairns/DolmenDeAzutan_01.tdt',
    role: 'boss',
    zone: 'G1_11',
    label: '猎场 · 鸦铃首领石阵 #1'
  },
  {
    mtpPath: 'minimap/metadata_terrain_woods_features_cairns.mtp',
    tdtPath: 'Metadata/Terrain/Woods/Features_Cairns/DolmenDeAzutan_03.tdt',
    role: 'boss',
    zone: 'G1_11',
    label: '猎场 · 鸦铃首领石阵 #3'
  }
]

function normPath(p: string): string {
  return p.replace(/\\/g, '/').toLowerCase()
}

export interface UnexploredTilesBuildResult {
  replacements: Replacement[]
  additions: Replacement[]
  stats: {
    targetsMatched: number
    targetsTotal: number
    mtpPatched: number
  }
}

/**
 * 构建未探索区小地图预烘焙图集图标补丁（方案 C）：
 *   1. 按 `.mtp` 路径分组提取目标 `.mtp`；
 *   2. 向每份命中 `.mtp` 追加 `Minimap/pot_mmo_icons.dds` 并将目标 `.tdt` 重定向到对应角色象限中心；
 *   3. 附带 1 份全游戏共用的 1024×1024 BC3 sRGB 图标图集 `minimap/pot_mmo_icons.dds`。
 */
export async function buildUnexploredTileHighlights(
  io: QolPlanIO,
  targets: readonly MinimapTileTarget[] = POC_MINIMAP_TILE_TARGETS
): Promise<UnexploredTilesBuildResult> {
  const empty: UnexploredTilesBuildResult = {
    replacements: [],
    additions: [],
    stats: { targetsMatched: 0, targetsTotal: targets.length, mtpPatched: 0 }
  }
  if (targets.length === 0) return empty

  const byMtp = new Map<string, Map<string, MinimapTileRole>>()
  for (const t of targets) {
    const mtpLower = normPath(t.mtpPath)
    const tdtLower = normPath(t.tdtPath)
    let roles = byMtp.get(mtpLower)
    if (!roles) {
      roles = new Map()
      byMtp.set(mtpLower, roles)
    }
    roles.set(tdtLower, t.role)
  }

  const mtpPaths = [...byMtp.keys()]
  const extracted = await io.extract(mtpPaths)
  const replacements: Replacement[] = []
  let targetsMatched = 0
  let mtpPatched = 0

  for (let i = 0; i < mtpPaths.length; i++) {
    const mtpLower = mtpPaths[i]
    const diskPath = extracted[mtpLower]
    if (!diskPath) continue
    const roles = byMtp.get(mtpLower)!
    const res = patchMtpForTargets(io.readFile(diskPath), MINIMAP_ICON_ATLAS_REF, roles)
    if (res.matchedRecords === 0) continue

    const stem = (mtpLower.split('/').pop() ?? `pack_${i}.mtp`).slice(0, -4)
    replacements.push({
      path: mtpLower,
      srcFile: io.writeTemp(`mm_mtp_${i}_${stem}.mtp`, res.mtpBytes)
    })
    targetsMatched += res.matchedTdts.length
    mtpPatched++
  }

  if (mtpPatched === 0) return empty

  const atlasDds = buildMinimapIconAtlasDds()
  const additions: Replacement[] = [
    {
      path: MINIMAP_ICON_ATLAS_PATH,
      srcFile: io.writeTemp('mm_pot_mmo_icons.dds', atlasDds)
    }
  ]

  return {
    replacements,
    additions,
    stats: {
      targetsMatched,
      targetsTotal: targets.length,
      mtpPatched
    }
  }
}
