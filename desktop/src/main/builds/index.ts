/**
 * 热门 Build 主进程服务：
 *   - 个人收藏 / 进度勾选 / 个人导入库读写（userData/builds-user.json）
 *   - 本地 poe.ninja 缓存实时暗金物价索引（零网络延迟）
 *   - PoB2 / pobb.in 分享码解码（URL-safe Base64 + zlib.inflateSync + XML 解析 + game.db 名称绑定）
 *   - PoE2 1.0.0 游戏内 BuildPlanner/*.build JSON 导出
 *   - poe.ninja 天梯过滤页外部打开（严格域名白名单）
 * author: wangjie
 */
import { app, dialog, ipcMain, shell } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { inflateRawSync, inflateSync } from 'node:zlib'
import { IPC } from '@shared/ipc'
import {
  DEFAULT_BUILD_USER_STATE,
  decodePobBase64Payload,
  parsePobXml,
  pobXmlToPersonalBuild,
  resolvePobbinRawUrl,
  sanitizeBuildFileSlug,
  type BuildExportResult,
  type BuildPriceIndex,
  type BuildUserState,
  type PobImportResult,
  type PoE2BuildFile
} from '@shared/builds'
import { withGameDb } from '../gamedata/sqlite'
import { readCache as readPricesCache } from '../prices/sync'

const UA = 'Pot/0.1 (PoE2 Build Toolbox)'
const ALLOWED_EXTERNAL_HOSTS = new Set(['poe.ninja', 'www.poe.ninja', 'pobb.in', 'www.pobb.in'])

function userStatePath(): string {
  return join(app.getPath('userData'), 'builds-user.json')
}

export function buildPlannerDir(): string {
  return join(app.getPath('documents'), 'My Games', 'Path of Exile 2', 'BuildPlanner')
}

export function loadUserState(): BuildUserState {
  const p = userStatePath()
  if (!existsSync(p)) return { ...DEFAULT_BUILD_USER_STATE }
  try {
    const raw = JSON.parse(readFileSync(p, 'utf8')) as Partial<BuildUserState>
    return {
      favorites: Array.isArray(raw.favorites) ? raw.favorites.filter((x): x is string => typeof x === 'string') : [],
      checklist: raw.checklist && typeof raw.checklist === 'object' ? { ...raw.checklist } : {},
      personalBuilds: Array.isArray(raw.personalBuilds) ? raw.personalBuilds : []
    }
  } catch {
    return { ...DEFAULT_BUILD_USER_STATE }
  }
}

export function saveUserState(next: BuildUserState): BuildUserState {
  const normalized: BuildUserState = {
    favorites: [...new Set(next.favorites ?? [])],
    checklist: next.checklist ?? {},
    personalBuilds: next.personalBuilds ?? []
  }
  const p = userStatePath()
  const tmp = `${p}.tmp`
  writeFileSync(tmp, JSON.stringify(normalized, null, 2))
  renameSync(tmp, p)
  return normalized
}

/** 从本地 poe.ninja 全量物价缓存组装暗金名 → 崇高石价格索引 */
export function loadUniquePriceIndex(requestedLeague?: string): BuildPriceIndex {
  const cache = readPricesCache()
  if (!cache) {
    return { league: requestedLeague || '', syncedAt: null, divinePrice: 0, byNameLower: {} }
  }
  const league = cache.league || requestedLeague || ''
  const leagueMeta = cache.meta?.leagues?.find((l) => l.value === league) ?? cache.meta?.leagues?.[0]
  const divinePrice = leagueMeta?.divinePrice ?? 0
  const byNameLower: BuildPriceIndex['byNameLower'] = {}
  const runeVariantByKey = new Map<string, boolean>()
  const isRuneVariant = (base?: string): boolean => !!base && /^Rune(?:forged|mastered)\s+/i.test(base)

  for (const [k, entries] of Object.entries(cache.data ?? {})) {
    if (!k.startsWith('unique|')) continue
    for (const e of entries ?? []) {
      if (!e?.name || !Number.isFinite(e.currentPrice) || e.currentPrice <= 0) continue
      const key = e.name.toLowerCase()
      const prev = byNameLower[key]
      const nextIsRune = isRuneVariant(e.baseType)
      const prevIsRune = runeVariantByKey.get(key) ?? false
      // 同名多变体存在时：优先普通底材（避开 Runeforged/Runemastered 稀缺高价），同级别保留挂单量更大者
      const preferNext =
        !prev ||
        (prevIsRune && !nextIsRune) ||
        (prevIsRune === nextIsRune && (e.quantity ?? 0) > (prev.quantity ?? 0))
      if (preferNext) {
        byNameLower[key] = {
          nameEn: e.name,
          priceEx: e.currentPrice,
          quantity: e.quantity ?? null,
          history: Array.isArray(e.history) ? e.history : []
        }
        runeVariantByKey.set(key, nextIsRune)
      }
    }
  }

  return { league, syncedAt: cache.syncedAt ?? null, divinePrice, byNameLower }
}

/** 解压并解析 PoB2 分享码或 pobb.in 链接，并写入个人导入库 */
export async function importPobCode(input: string, customName?: string): Promise<PobImportResult> {
  const rawInput = (input || '').trim()
  if (!rawInput) return { ok: false, error: '请粘贴 PoB2 分享码或 pobb.in 链接' }

  let rawCode = rawInput
  let source: 'pob2' | 'pobbin' = 'pob2'
  let sourceRef: string | undefined

  const pobbinUrl = resolvePobbinRawUrl(rawInput)
  if (pobbinUrl) {
    source = 'pobbin'
    sourceRef = rawInput
    try {
      const ac = new AbortController()
      const timer = setTimeout(() => ac.abort(), 15_000)
      try {
        const res = await fetch(pobbinUrl, { headers: { 'User-Agent': UA }, signal: ac.signal })
        if (!res.ok) return { ok: false, error: `拉取 pobb.in 失败（HTTP ${res.status}）` }
        rawCode = (await res.text()).trim()
      } finally {
        clearTimeout(timer)
      }
    } catch (err) {
      return { ok: false, error: `连接 pobb.in 失败：${err instanceof Error ? err.message : String(err)}` }
    }
  }

  let xml: string
  if (rawCode.startsWith('<?xml') || rawCode.startsWith('<PathOfBuilding')) {
    xml = rawCode
  } else {
    try {
      const compressed = decodePobBase64Payload(rawCode)
      let inflated: Buffer
      try {
        inflated = inflateSync(compressed)
      } catch {
        inflated = inflateRawSync(compressed)
      }
      xml = inflated.toString('utf8')
    } catch (err) {
      return {
        ok: false,
        error: `PoB2 分享码解压失败，请确认粘贴完整：${err instanceof Error ? err.message : String(err)}`
      }
    }
  }

  let parsed
  try {
    parsed = parsePobXml(xml)
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }

  // 查询 game.db 绑定宝石与暗金 ID
  const { gemMap, uniqueMap } = await withGameDb((db) => {
    const gMap = new Map<string, { id: number; gemKind: string }>()
    const uMap = new Map<string, number>()
    const gRes = db.exec(
      "SELECT i.id, LOWER(i.name_en), g.gem_kind FROM item i JOIN item_gem_detail g ON g.item_id = i.id WHERE i.kind = 'gem'"
    )
    if (gRes.length) {
      for (const r of gRes[0].values) gMap.set(String(r[1]), { id: Number(r[0]), gemKind: String(r[2]) })
    }
    const uRes = db.exec("SELECT id, LOWER(name_en) FROM item WHERE kind = 'unique'")
    if (uRes.length) {
      for (const r of uRes[0].values) uMap.set(String(r[1]), Number(r[0]))
    }
    return { gemMap: gMap, uniqueMap: uMap }
  })

  const { entry, warnings } = pobXmlToPersonalBuild(
    parsed,
    {
      gemIdByNameLower: (n) => gemMap.get(n) ?? null,
      uniqueIdByNameLower: (n) => uniqueMap.get(n) ?? null
    },
    {
      source,
      sourceRef,
      name: customName,
      rawPobCode: rawCode.length <= 200_000 ? rawCode : undefined
    }
  )

  const state = loadUserState()
  saveUserState({ ...state, personalBuilds: [entry, ...state.personalBuilds] })
  return { ok: true, entry, warnings }
}

/** 导出 PoE2 1.0.0 `.build` 文件到游戏目录 BuildPlanner 或用户所选位置 */
export async function exportIngameBuild(
  file: PoE2BuildFile,
  opts?: { slug?: string; askPath?: boolean }
): Promise<BuildExportResult> {
  const dir = buildPlannerDir()
  const defaultFileName = `${sanitizeBuildFileSlug(opts?.slug || file.name)}.build`
  let targetPath = join(dir, defaultFileName)

  if (opts?.askPath) {
    const picked = await dialog.showSaveDialog({
      defaultPath: targetPath,
      filters: [{ name: 'PoE2 Build Planner (*.build)', extensions: ['build'] }]
    })
    if (picked.canceled || !picked.filePath) return { ok: false, error: 'canceled' }
    targetPath = picked.filePath
  } else {
    mkdirSync(dir, { recursive: true })
  }

  try {
    writeFileSync(targetPath, JSON.stringify(file, null, 2) + '\n', 'utf8')
    return { ok: true, filePath: targetPath, fileName: basename(targetPath), buildDir: dir }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export async function openExternalBuildUrl(url: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' || !ALLOWED_EXTERNAL_HOSTS.has(u.hostname.toLowerCase())) {
      return { ok: false, error: '不支持的外链域名' }
    }
    await shell.openExternal(u.toString())
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export function registerBuildsIpc(): void {
  ipcMain.handle(IPC.buildsState, () => loadUserState())
  ipcMain.handle(IPC.buildsSaveState, (_e, state: BuildUserState) => saveUserState(state))
  ipcMain.handle(IPC.buildsPrices, (_e, league?: string) => loadUniquePriceIndex(league))
  ipcMain.handle(IPC.buildsImportPob, (_e, input: string, customName?: string) => importPobCode(input, customName))
  ipcMain.handle(IPC.buildsExportIngame, (_e, file: PoE2BuildFile, opts?: { slug?: string; askPath?: boolean }) =>
    exportIngameBuild(file, opts)
  )
  ipcMain.handle(IPC.buildsOpenExternal, (_e, url: string) => openExternalBuildUrl(url))
}
