/**
 * 技能屏蔽维度扫描：给出每个玩家技能目录（metadata/effects/spells/<dir>）实际存在的维度，
 * 带磁盘缓存（userData/fx-dims-cache.json，按 index sha256 失效——游戏更新自动重扫）。
 *
 * 维度来源两路并集：
 *   - 扩展名维度：目录含 .pet→particles、.trl→trails、.epk→epk；
 *   - 块体维度：目录内 .ao/.aoc 解码后「非空块体」的块名映射（ParticleEffects/WindEvents/DecalEvents→particles、
 *     TrailsEffects→trails、Lights→lights、ScreenShake→shake、SoundEvents/SoundParams→sounds、EffectPack→epk）。
 *
 * 提取纪律：已 patched 态必须透传活跃备份的基线 index（由调用方注入 indexFile/indexSha），
 * 否则会扫到被剥过的文件而漏判维度；非 patched 态用现行 index（indexFile=null）。
 * author: wangjie
 */
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { FxDim, FxDimsResult } from '@shared/gamefiles'
import { readJson, writeJsonAtomic } from '../lib/storage'
import { extractMapped, list } from '../gamefiles/sidecar'
import { normalizePath } from './categories'
import { collectNonEmptyBlocks, decodeUtf16, FX_DIM_BLOCKS } from './transforms'

/** 玩家技能 / 升华 / 辅助 / 暗金特效目录前缀（规范化小写）。 */
const SPELLS_PREFIX = 'metadata/effects/spells/'
const MISC_UNIQUES_PREFIX = 'metadata/effects/misc/uniques/'
const MTX_UNIQUES_PREFIX = 'metadata/effects/microtransactions/misc/uniques/'
const SCAN_PREFIXES = [SPELLS_PREFIX, MISC_UNIQUES_PREFIX, MTX_UNIQUES_PREFIX] as const

/** 升华目录下直接放资源而非子技能的通用子目录名。 */
const ASCENDANCY_ASSET_SUBS = new Set([
  'ao',
  'audio',
  'epk',
  'epks',
  'fx',
  'fxgraph',
  'graph',
  'graphs',
  'mat',
  'mats',
  'onact',
  'onacts',
  'attachment',
  'attachments',
  'pet',
  'trl'
])

/** 输出维度固定顺序（particles,trails,lights,shake,sounds,epk）。 */
const DIM_ORDER: readonly FxDim[] = ['particles', 'trails', 'lights', 'shake', 'sounds', 'epk']

/** 块名 → 维度反向映射（复用 FX_DIM_BLOCKS，单一事实来源）。 */
const BLOCK_TO_DIM = new Map<string, FxDim>()
for (const [dim, blocks] of Object.entries(FX_DIM_BLOCKS) as [FxDim, readonly string[]][]) {
  for (const b of blocks) BLOCK_TO_DIM.set(b, dim)
}

/** 缓存文件结构。 */
interface DimsCache {
  version: number
  indexSha: string
  builtAt: string
  dims: Record<string, FxDim[]>
}

const CACHE_VERSION = 2

/** 缓存文件绝对路径。 */
function cacheFile(userDataDir: string): string {
  return join(userDataDir, 'fx-dims-cache.json')
}

/**
 * 只读维度缓存：版本匹配才有效，返回 { indexSha, dims, builtAt }；
 * 缺失 / 损坏 / 版本不符返回 null。不做任何哈希与扫描（打开特效页走此路，零阻塞）。
 */
export function loadFxDimsCache(userDataDir: string): FxDimsResult | null {
  const cache = readJson<DimsCache | null>(cacheFile(userDataDir), null)
  if (!cache || cache.version !== CACHE_VERSION) return null
  return { indexSha: cache.indexSha, dims: cache.dims, builtAt: cache.builtAt }
}

/**
 * 判定某路径所属的技能特效组 key，不在范围返回 null：
 *   - spells/ascendancy_classes/<asc>/<skill>/...（若第 2 级为通用资源目录如 epk/fx/mat 则归到 <asc>）；
 *   - spells/supports/<support>/... 与 spells/curse_aura/<curse>/...；
 *   - spells/<dir>/...（排除 monsters_effects 与 ground_effects*）；
 *   - microtransactions/misc/uniques/<item>/...；
 *   - misc/uniques/weapons/(twohandweapons|one_handed)/<cat>/<item>/...、shields/<cat>/<item>/...、
 *     (body_armour|boots|gloves|helmets)/<item>/...。
 */
export function groupKeyOf(path: string): string | null {
  const n = normalizePath(path)
  if (n.startsWith(SPELLS_PREFIX)) {
    const segs = n.slice(SPELLS_PREFIX.length).split('/')
    if (segs.length < 2) return null
    const sub = segs[0]
    if (sub === 'monsters_effects' || sub.startsWith('ground_effects')) return null
    if (sub === 'supports' || sub === 'curse_aura') {
      return segs.length >= 3 ? `${SPELLS_PREFIX}${sub}/${segs[1]}` : null
    }
    if (sub === 'ascendancy_classes') {
      if (segs.length < 3) return null
      const asc = segs[1]
      const third = segs[2]
      if (segs.length >= 4 && !ASCENDANCY_ASSET_SUBS.has(third)) {
        return `${SPELLS_PREFIX}ascendancy_classes/${asc}/${third}`
      }
      return `${SPELLS_PREFIX}ascendancy_classes/${asc}`
    }
    return SPELLS_PREFIX + sub
  }
  if (n.startsWith(MTX_UNIQUES_PREFIX)) {
    const segs = n.slice(MTX_UNIQUES_PREFIX.length).split('/')
    if (segs.length < 2) return null
    return MTX_UNIQUES_PREFIX + segs[0]
  }
  if (n.startsWith(MISC_UNIQUES_PREFIX)) {
    const segs = n.slice(MISC_UNIQUES_PREFIX.length).split('/')
    if (segs[0] === 'weapons' && segs.length >= 5) {
      return `${MISC_UNIQUES_PREFIX}${segs.slice(0, 4).join('/')}`
    }
    if (segs[0] === 'shields' && segs.length >= 4) {
      return `${MISC_UNIQUES_PREFIX}${segs.slice(0, 3).join('/')}`
    }
    if (segs.length >= 3) {
      return `${MISC_UNIQUES_PREFIX}${segs[0]}/${segs[1]}`
    }
    return null
  }
  return null
}

/** 是否 .ao/.aoc（块体维度取自这两类文件）。 */
function isAoc(path: string): boolean {
  const n = normalizePath(path)
  return n.endsWith('.ao') || n.endsWith('.aoc')
}

/**
 * 纯映射：技能目录下全部文件清单 + 每个 .ao/.aoc 的非空块名集合 → 目录维度表。
 * 扩展名维度与块体维度取并集；维度数组按 DIM_ORDER 固定顺序。可单测。
 */
export function computeDimsTable(
  files: string[],
  blockSets: Record<string, ReadonlySet<string>>
): Record<string, FxDim[]> {
  const sets = new Map<string, Set<FxDim>>()
  const ensure = (k: string): Set<FxDim> => {
    let s = sets.get(k)
    if (!s) {
      s = new Set()
      sets.set(k, s)
    }
    return s
  }
  for (const f of files) {
    const key = groupKeyOf(f)
    if (!key) continue
    const n = normalizePath(f)
    const s = ensure(key)
    // 扩展名维度。
    if (n.endsWith('.pet')) s.add('particles')
    else if (n.endsWith('.trl')) s.add('trails')
    else if (n.endsWith('.epk')) s.add('epk')
    // 块体维度（.ao/.aoc）。
    if (isAoc(f)) {
      const blocks = blockSets[f]
      if (blocks) for (const b of blocks) {
        const d = BLOCK_TO_DIM.get(b)
        if (d) s.add(d)
      }
    }
  }
  const out: Record<string, FxDim[]> = {}
  for (const [k, s] of sets) out[k] = DIM_ORDER.filter((d) => s.has(d))
  return out
}

/** 扫描入参。 */
export interface ScanFxDimsInput {
  /** sidecar root：loose 的 Bundles2 目录或 ggpk 的 Content.ggpk 路径（透传，扫描器不感知布局）。 */
  root: string
  userDataDir: string
  /** 基线 index 文件路径（patched 态传活跃备份 index；否则 null，用现行 index）。 */
  indexFile: string | null
  /** 基线 index 的 sha256（缓存失效键）。 */
  indexSha: string
}

/** 模块级单飞：防并发重建（首个重建进行时后续调用复用其 Promise）。 */
let inflight: Promise<FxDimsResult> | null = null

/**
 * 扫描每个技能目录的可用维度：命中缓存（sha 一致）直接返回；否则重建后原子写回。
 * 单飞保护并发重建。
 */
export async function scanFxDims(input: ScanFxDimsInput): Promise<FxDimsResult> {
  const cache = readJson<DimsCache | null>(cacheFile(input.userDataDir), null)
  if (cache && cache.version === CACHE_VERSION && cache.indexSha === input.indexSha && input.indexSha) {
    return { indexSha: cache.indexSha, dims: cache.dims, builtAt: cache.builtAt }
  }
  if (inflight) return inflight
  inflight = rebuild(input).finally(() => {
    inflight = null
  })
  return inflight
}

/** 重建：list 全量（玩家技能 + 暗金专属技能）→ 提取 .ao/.aoc（透传基线 index）→ 收集非空块 → 纯映射 → 原子写缓存。 */
async function rebuild(input: ScanFxDimsInput): Promise<FxDimsResult> {
  const listRes = await list(input.root, [...SCAN_PREFIXES])
  const files = listRes.files.map((f) => f.path)
  // 仅提取在范围内技能组的 .ao/.aoc（排除 monsters_effects/ground_effects*，省去海量怪物文件提取）。
  const aoPaths = files.filter((p) => isAoc(p) && groupKeyOf(p) !== null)

  const blockSets: Record<string, Set<string>> = {}
  if (aoPaths.length > 0) {
    const tmp = mkdtempSync(join(tmpdir(), 'pot-fxdims-'))
    try {
      const diskByPath = await extractMapped(
        input.root,
        tmp,
        aoPaths,
        input.indexFile ?? undefined
      )
      for (const p of aoPaths) {
        const disk = diskByPath[p]
        if (!disk) continue
        let text: string
        try {
          text = decodeUtf16(readFileSync(disk))
        } catch {
          continue // 非法 UTF-16：跳过（不贡献块体维度）。
        }
        blockSets[p] = collectNonEmptyBlocks(text)
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }

  const dims = computeDimsTable(files, blockSets)
  const builtAt = new Date().toISOString()
  const cache: DimsCache = {
    version: CACHE_VERSION,
    indexSha: input.indexSha,
    builtAt,
    dims
  }
  writeJsonAtomic(cacheFile(input.userDataDir), cache)
  return { indexSha: input.indexSha, dims, builtAt }
}
