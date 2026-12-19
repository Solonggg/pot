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
import { existsSync, readFileSync } from 'fs'
import { join, resolve } from 'path'
import { CAMPAIGN_PERMANENT_REWARDS, type CampaignRewardBadgeKey } from '@shared/campaign-rewards'
import type { AuxIndexPatch, Replacement } from '../gamefiles/types'
import type { QolPlanIO } from './plan'
import { rewardLangForClient, type RewardLangKey } from './campaign-rewards'
import { decodePngRgba, type RgbaImage } from './dds-bc7'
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

export type MinimapStampKey = 'exit' | 'boss' | 'waypoint' | CampaignRewardBadgeKey

/** 需要原位叠画预烘焙小地图图集的副索引（Steam HighQ 必有；若存在 LowQ 则一并适配）。 */
const MINIMAP_AUX_INDEX_SPECS: ReadonlyArray<{ indexName: string; bundleName: string }> = [
  { indexName: '_.index.high.bin', bundleName: 'PotHighQ' },
  { indexName: '_.index.low.bin', bundleName: 'PotLowQ' }
]

/** 区域 ID → 永久奖励角标键映射（由单一真相表 `CAMPAIGN_PERMANENT_REWARDS` 派生）。 */
const ZONE_REWARD_STAMP_KEY: ReadonlyMap<string, CampaignRewardBadgeKey> = (() => {
  const m = new Map<string, CampaignRewardBadgeKey>()
  for (const spec of CAMPAIGN_PERMANENT_REWARDS) {
    for (const areaId of spec.areaIds) {
      if (!m.has(areaId)) m.set(areaId, spec.badgeKey)
    }
  }
  return m
})()

/** 解析目标瓦片对应的预渲染图文徽标键（永久奖励精确到具体属性，如 `+2天賦`/`+30精魂`/`+10%冰抗`）。 */
export function resolveMinimapStampKey(target: MinimapTileTarget): MinimapStampKey {
  if (target.role !== 'reward') return target.role
  if (target.tdtPath.toLowerCase().includes('hinekora')) return 'tattoos'
  return ZONE_REWARD_STAMP_KEY.get(target.zone) ?? 'passive2'
}

/** 解析随包未探索小地图图文徽标 PNG 目录（兼容 Electron 打包态、开发态与 vitest 测试态）。 */
export function resolveMinimapStampRoot(): string | null {
  const candidates: string[] = []
  if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
    candidates.push(join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'qol', 'minimap-stamps'))
    candidates.push(join(process.resourcesPath, 'resources', 'qol', 'minimap-stamps'))
  }
  candidates.push(resolve(__dirname, '../../../resources/qol/minimap-stamps'))
  candidates.push(resolve(process.cwd(), 'resources/qol/minimap-stamps'))
  candidates.push(resolve(process.cwd(), 'desktop/resources/qol/minimap-stamps'))
  for (const dir of candidates) {
    if (existsSync(dir)) return dir
  }
  return null
}

const stampSpritesCache = new Map<string, RgbaImage[]>()

function loadMinimapStampSprites(root: string | null, lang: RewardLangKey, key: MinimapStampKey): RgbaImage[] {
  if (!root) return []
  const cacheKey = `${root}|${lang}|${key}`
  const hit = stampSpritesCache.get(cacheKey)
  if (hit) return hit
  const out: RgbaImage[] = []
  for (const suffix of ['', '_sm']) {
    const file = join(root, lang, `${key}${suffix}.png`)
    if (existsSync(file)) out.push(decodePngRgba(readFileSync(file)))
  }
  stampSpritesCache.set(cacheKey, out)
  return out
}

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
 *   1. 只读提取目标 `.mtp`，收集每张 `Minimap/*.dds` 图集对应的全部目标像素框（含 4 旋转）及图文徽标精灵；
 *   2. 通过 `io.extractAux` 从 `_.index.high.bin`（及存在的 `_.index.low.bin`）提取原版 BC3 图集；
 *   3. 在原版 BC3 图集上原位叠画 6 通道哨兵图文徽标（与已探索区一致的黑曜石底+彩框符号+文字胶囊）并输出为 `auxIndexes`。
 */
export async function buildUnexploredTileHighlights(
  io: QolPlanIO,
  targets: readonly MinimapTileTarget[] = MINIMAP_TILE_TARGETS,
  clientLang = 'traditional chinese'
): Promise<UnexploredTilesBuildResult> {
  const empty: UnexploredTilesBuildResult = {
    replacements: [],
    additions: [],
    auxIndexes: [],
    stats: { targetsMatched: 0, targetsTotal: targets.length, atlasesPatched: 0 }
  }
  if (targets.length === 0 || !io.extractAux) return empty

  const stampRoot = resolveMinimapStampRoot()
  const lang = rewardLangForClient(clientLang)

  const byMtp = new Map<string, Map<string, { role: MinimapTileRole; sprites: RgbaImage[] }>>()
  for (const t of targets) {
    const mtpLower = normPath(t.mtpPath)
    const tdtLower = normPath(t.tdtPath)
    let entries = byMtp.get(mtpLower)
    if (!entries) {
      entries = new Map()
      byMtp.set(mtpLower, entries)
    }
    const stampKey = resolveMinimapStampKey(t)
    const sprites = loadMinimapStampSprites(stampRoot, lang, stampKey)
    entries.set(tdtLower, { role: t.role, sprites })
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
    const entries = byMtp.get(mtpLower)!
    for (const r of parsed.records) {
      const tdtLower = normPath(r.tdtPath)
      const entry = entries.get(tdtLower)
      if (!entry) continue
      const atlasRaw = parsed.atlases[r.atlasIdx] ?? parsed.atlases[0]
      if (!atlasRaw) continue
      const atlasLower = normPath(atlasRaw)
      let list = stampsByAtlas.get(atlasLower)
      if (!list) {
        list = []
        stampsByAtlas.set(atlasLower, list)
      }
      list.push({ x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1, role: entry.role, sprites: entry.sprites })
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
