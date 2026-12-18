/**
 * 图内小地图「未探索区域预烘焙图集原位直绘图标」补丁（方案 C · 改写 `_.index.high.bin` 预烘焙 BC3 图集）。
 *
 * 原理（经 ROG `Bundles2` 全部 1,887 份 `.mtp` + `HighQ` `bramblethinwall.dds` 实证闭环）：
 *   1. PoE2 1.0 运行时直接按 `minimap/*.mtp` 的 `(x0, y0, x1, y1)` 像素框从 `_.index.high.bin`
 *      （或低画质 `_.index.low.bin`）内的预烘焙 BC3 sRGB (`DXGI=78`, single mip) `.dds` 图集绘制小地图；
 *   2. 本模块只读解析目标 `.mtp`，收集每块目标 `.tdt` 全部 4 个旋转方向的像素框，
 *      从 `_.index.high.bin` 提取对应原版 `.dds` 图集，仅在每个目标瓦片中心原位叠画 4 类纯饱和哨兵徽标：
 *        - exit（出口）：       纯绿 `(0,255,0)` 粗空心方门框+中心菱形 → BlendMinimap 翡翠绿 #10E65C
 *        - reward（永久奖励）：  纯黄 `(255,255,0)` 锐利四角星芒       → BlendMinimap 锻金   #FAB814
 *        - boss（首领竞技场）：  纯品红 `(255,0,255)` 靶心准星环+十字  → BlendMinimap 绯红   #F22433
 *        - waypoint（传送点）：  纯青 `(0,255,255)` 经典空心菱形       → BlendMinimap 天青   #14D6FF
 *      其余全部地形像素块逐字节原样保留，零改动 `.tgm`/`.tgt`/`.mtp`/`.mat`/`.fxgraph`/`.ffx`；
 *   3. 写回 `_.index.high.bin`（1.8 MB 副索引 + `PotHighQ/0.bundle.bin`，随主索引自动备份与还原）。
 *
 * author: wangjie
 */
import type { AuxIndexPatch, Replacement } from '../gamefiles/types'
import type { QolPlanIO } from './plan'
import {
  parseMtp,
  stampIconsIntoBc3Atlas,
  type AtlasIconStamp,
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

/** 需要原位叠画预烘焙小地图图集的副索引（Steam HighQ 必有；若存在 LowQ 则一并适配）。 */
const MINIMAP_AUX_INDEX_SPECS: ReadonlyArray<{ indexName: string; bundleName: string }> = [
  { indexName: '_.index.high.bin', bundleName: 'PotHighQ' },
  { indexName: '_.index.low.bin', bundleName: 'PotLowQ' }
]

/**
 * 先行验证目标表：第 1 章「皆伐（G1_2）」「猎场（G1_11）」全部 21 块独占目标瓦片 + 泥泞巢穴传送点
 * （全部已在 ROG 实时 `Bundles2` 的 5 份 `.mtp` + `HighQ` `.dds` 中 100% 核验命中）。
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
  auxIndexes: AuxIndexPatch[]
  stats: {
    targetsMatched: number
    targetsTotal: number
    atlasesPatched: number
  }
}

/**
 * 构建未探索区小地图预烘焙图集原位徽标补丁（方案 C）：
 *   1. 只读提取目标 `.mtp`，收集每张 `Minimap/*.dds` 图集对应的全部目标像素框（含 4 旋转）；
 *   2. 通过 `io.extractAux` 从 `_.index.high.bin`（及存在的 `_.index.low.bin`）提取原版 BC3 图集；
 *   3. 在原版 BC3 图集上原位叠画 4 类纯哨兵徽标并输出为 `auxIndexes`（零改动主索引 `.mtp`/`.tgm`/`.tgt`）。
 */
export async function buildUnexploredTileHighlights(
  io: QolPlanIO,
  targets: readonly MinimapTileTarget[] = POC_MINIMAP_TILE_TARGETS
): Promise<UnexploredTilesBuildResult> {
  const empty: UnexploredTilesBuildResult = {
    replacements: [],
    additions: [],
    auxIndexes: [],
    stats: { targetsMatched: 0, targetsTotal: targets.length, atlasesPatched: 0 }
  }
  if (targets.length === 0 || !io.extractAux) return empty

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

  // 1. 从主 index 只读提取 .mtp，解析出 (atlasDdsPath -> stamps[])
  const mtpPaths = [...byMtp.keys()]
  const extractedMtps = await io.extract(mtpPaths)
  const stampsByAtlas = new Map<string, AtlasIconStamp[]>()
  const matchedTdts = new Set<string>()

  for (const mtpLower of mtpPaths) {
    const disk = extractedMtps[mtpLower]
    if (!disk) continue
    const parsed = parseMtp(io.readFile(disk))
    const roles = byMtp.get(mtpLower)!
    for (const r of parsed.records) {
      const tdtLower = normPath(r.tdtPath)
      const role = roles.get(tdtLower)
      if (!role) continue
      const atlasRaw = parsed.atlases[r.atlasIdx] ?? parsed.atlases[0]
      if (!atlasRaw) continue
      const atlasLower = normPath(atlasRaw)
      let list = stampsByAtlas.get(atlasLower)
      if (!list) {
        list = []
        stampsByAtlas.set(atlasLower, list)
      }
      list.push({ x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1, role })
      matchedTdts.add(tdtLower)
    }
  }

  const atlasPaths = [...stampsByAtlas.keys()]
  if (atlasPaths.length === 0) return empty

  // 2. 逐个副索引（HighQ / LowQ）提取原版 BC3 图集并原位叠画徽标
  const auxIndexes: AuxIndexPatch[] = []
  let atlasesPatched = 0

  for (const spec of MINIMAP_AUX_INDEX_SPECS) {
    let extractedDds: Record<string, string>
    try {
      extractedDds = await io.extractAux(spec.indexName, atlasPaths)
    } catch {
      // 某画质副索引对应的物理 bundle 未下载（如 Steam 默认不含 LowQ），静默跳过
      continue
    }
    const auxReps: Replacement[] = []
    for (let i = 0; i < atlasPaths.length; i++) {
      const atlasLower = atlasPaths[i]
      const disk = extractedDds[atlasLower]
      if (!disk) continue
      const stamps = stampsByAtlas.get(atlasLower)!
      const patched = stampIconsIntoBc3Atlas(io.readFile(disk), stamps)
      const stem = (atlasLower.split('/').pop() ?? `atlas_${i}.dds`).slice(0, -4)
      auxReps.push({
        path: atlasLower,
        srcFile: io.writeTemp(`mm_${spec.bundleName}_${i}_${stem}.dds`, patched)
      })
    }
    if (auxReps.length > 0) {
      auxIndexes.push({
        indexName: spec.indexName,
        bundleName: spec.bundleName,
        replacements: auxReps
      })
      atlasesPatched += auxReps.length
    }
  }

  return {
    replacements: [],
    additions: [],
    auxIndexes,
    stats: {
      targetsMatched: matchedTdts.size,
      targetsTotal: targets.length,
      atlasesPatched
    }
  }
}
