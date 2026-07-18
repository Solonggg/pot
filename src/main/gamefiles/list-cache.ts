/**
 * sidecar list 结果缓存。
 *
 * list 每次都要在 sidecar 内重建 index 全部约 420 万条路径（实测 ~5.4s/次），而目录块只随
 * 游戏更新变化。以「当前 index sha」为命名空间、按**单个过滤前缀**为键落盘缓存：
 *   - 多前缀请求 = 各前缀桶的并集（按路径去重），与 sidecar 一次多 --filter 的语义一致；
 *   - 任一前缀未命中 → 只为缺失前缀发一次 sidecar list，按前缀分桶回填；
 *   - sha 变化（应用/还原/游戏更新都会变）整体作废重建；
 *   - 超大桶（如 'metadata/' 全量）不落盘，避免缓存文件失控——该前缀每次实付 list 成本。
 * author: wangjie
 */
import { readFileSync, writeFileSync, renameSync, mkdtempSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { list } from './sidecar'
import type { ListEntry } from './types'

/** 单桶落盘上限（条）。约 60B/条 × 12 万 ≈ 8MB JSON，读写均在百毫秒级。 */
const MAX_ENTRIES_PER_FILTER = 120_000

interface ListCacheFile {
  sha: string
  filters: Record<string, ListEntry[]>
}

function cacheFile(userDataDir: string): string {
  return join(userDataDir, 'list-cache.json')
}

function readCache(userDataDir: string, sha: string): ListCacheFile {
  try {
    const parsed = JSON.parse(readFileSync(cacheFile(userDataDir), 'utf8')) as ListCacheFile
    if (parsed.sha === sha && parsed.filters && typeof parsed.filters === 'object') return parsed
  } catch {
    // 无缓存或损坏：从空开始。
  }
  return { sha, filters: {} }
}

/** 原子写：临时文件 + rename，避免中断留下半截 JSON。 */
function writeCache(userDataDir: string, cache: ListCacheFile): void {
  const file = cacheFile(userDataDir)
  const dir = mkdtempSync(join(tmpdir(), 'pot-listcache-'))
  try {
    const temp = join(dir, 'list-cache.json')
    writeFileSync(temp, JSON.stringify(cache))
    try {
      renameSync(temp, file)
    } catch {
      // 跨盘 rename 失败（tmp 与 userData 不同盘）：直接写目标。
      writeFileSync(file, JSON.stringify(cache))
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function normalizeFilter(filter: string): string {
  return filter.replace(/\\/g, '/').toLowerCase()
}

/**
 * 带缓存的 list：语义等价 `list(root, filters)`（并集、每文件一条）。
 * indexSha 须为**当前** index 的 sha（applied/基线态都各有稳定 sha，重复应用即命中）。
 */
export async function cachedList(
  root: string,
  filters: string[],
  indexSha: string,
  userDataDir: string
): Promise<ListEntry[]> {
  const normalized = [...new Set(filters.map(normalizeFilter))].filter(Boolean)
  if (normalized.length === 0 || !indexSha) {
    return normalized.length === 0 ? [] : (await list(root, normalized)).files
  }
  const cache = readCache(userDataDir, indexSha)
  const missing = normalized.filter((f) => !(f in cache.filters))

  const freshBuckets = new Map<string, ListEntry[]>()
  if (missing.length > 0) {
    const res = await list(root, missing)
    for (const f of missing) freshBuckets.set(f, [])
    for (const entry of res.files) {
      const p = normalizeFilter(entry.path)
      for (const f of missing) {
        if (p.startsWith(f)) freshBuckets.get(f)!.push(entry)
      }
    }
    let dirty = false
    for (const [f, entries] of freshBuckets) {
      if (entries.length <= MAX_ENTRIES_PER_FILTER) {
        cache.filters[f] = entries
        dirty = true
      }
    }
    if (dirty) {
      try {
        writeCache(userDataDir, cache)
      } catch (e) {
        console.error('[gamefiles] list 缓存写入失败（忽略，不影响本次结果）：', e)
      }
    }
  }

  // 并集去重（同一路径可能命中多个前缀桶），并按路径排序对齐 sidecar list 的输出顺序。
  const seen = new Set<string>()
  const out: ListEntry[] = []
  for (const f of normalized) {
    const bucket = freshBuckets.get(f) ?? cache.filters[f] ?? []
    for (const entry of bucket) {
      const key = normalizeFilter(entry.path)
      if (seen.has(key)) continue
      seen.add(key)
      out.push(entry)
    }
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/** 供测试/维护：清除缓存文件。 */
export function clearListCache(userDataDir: string): void {
  rmSync(cacheFile(userDataDir), { force: true })
}
