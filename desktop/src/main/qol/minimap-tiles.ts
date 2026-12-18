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
  type AtlasIconStamp
} from './mtp-atlas'
import {
  MINIMAP_TILE_TARGETS,
  type MinimapTileRole,
  type MinimapTileTarget
} from './minimap-tile-targets'

export { MINIMAP_TILE_TARGETS, type MinimapTileRole, type MinimapTileTarget }

/** 向后兼容别名（已由主线 1–6 章 + 终局全量目标表 `MINIMAP_TILE_TARGETS` 取代）。 */
export const POC_MINIMAP_TILE_TARGETS = MINIMAP_TILE_TARGETS

/** 需要原位叠画预烘焙小地图图集的副索引（Steam HighQ 必有；若存在 LowQ 则一并适配）。 */
const MINIMAP_AUX_INDEX_SPECS: ReadonlyArray<{ indexName: string; bundleName: string }> = [
  { indexName: '_.index.high.bin', bundleName: 'PotHighQ' },
  { indexName: '_.index.low.bin', bundleName: 'PotLowQ' }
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
  targets: readonly MinimapTileTarget[] = MINIMAP_TILE_TARGETS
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
