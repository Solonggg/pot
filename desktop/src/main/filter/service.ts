/**
 * 物品过滤器：游戏过滤器目录读写（我的文档/My Games/Path of Exile 2）。
 * 只写 Pot 自己的四份文件（Pot-*.filter），不动玩家自己的过滤器和在线订阅。
 * author: wangjie
 */
import { app } from 'electron'
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { effectivePack, generateFilter, type VoiceContext } from '@shared/filter/generate'
import {
  normalizeItemFilter,
  PROFILE_FILE,
  PROFILES,
  type FilterCatalogItem,
  type ItemFilterApplyResult,
  type ItemFilterConfig,
  type ItemFilterStatus
} from '@shared/filter/model'
import { withGameDb } from '../gamedata/sqlite'
import { loadSettings } from '../settings/service'

export function filterDir(): string {
  return join(app.getPath('documents'), 'My Games', 'Path of Exile 2')
}

const filePath = (dir: string, profile: (typeof PROFILES)[number]): string => join(dir, `${PROFILE_FILE[profile]}.filter`)

/** 语音包：过滤器目录下含 .mp3 的子目录。 */
export function listPacks(dir: string): ItemFilterStatus['packs'] {
  if (!existsSync(dir)) return []
  const out: ItemFilterStatus['packs'] = []
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    const files = readdirSync(join(dir, d.name))
      .filter((f) => f.toLowerCase().endsWith('.mp3'))
      .map((f) => f.slice(0, -4))
    if (files.length) out.push({ name: d.name, files: files.sort() })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

let catalogCache: FilterCatalogItem[] | null = null
let catalogInFlight: Promise<FilterCatalogItem[]> | null = null
let catalogEpoch = 0

/** 失效过滤器物品目录缓存（datasync 换库后由 invalidateGameDb 调用）。 */
export function invalidateFilterCatalogCache(): void {
  catalogEpoch++
  catalogCache = null
  catalogInFlight = null
}

/** 物品名目录：game.db item 表的英文名 → 中文名与图标（传奇只取底材名，且不覆盖同名的普通物品）。 */
export async function catalog(): Promise<FilterCatalogItem[]> {
  if (catalogCache) return catalogCache
  if (catalogInFlight) return catalogInFlight
  const epoch = catalogEpoch
  const p = (async () => {
    const map = new Map<string, FilterCatalogItem>()
    try {
      await withGameDb((db) => {
        const r = db.exec('SELECT kind, name_en, name_cn, name_tw, base_type_en, base_type_cn, base_type_tw, icon FROM item')
        for (const [kind, en, cn, tw, ben, bcn, btw, icon] of (r[0]?.values ?? []) as (string | null)[][]) {
          const unique = kind === 'unique'
          const key = unique ? ben : en
          if (!key || (unique && map.has(key))) continue
          map.set(key, { en: key, cn: (unique ? bcn : cn) ?? key, tw: (unique ? btw : tw) ?? key, icon: unique ? '' : (icon ?? '') })
        }
      })
    } catch {
      return []
    }
    const list = [...map.values()]
    if (catalogEpoch === epoch) catalogCache = list
    return list
  })().finally(() => {
    if (catalogEpoch === epoch) catalogInFlight = null
  })
  catalogInFlight = p
  return p
}

async function voiceContext(config: ItemFilterConfig, packs: ItemFilterStatus['packs']): Promise<VoiceContext> {
  const pack = effectivePack(config, packs)
  const cn = new Map((await catalog()).map((i) => [i.en, i.cn]))
  return { pack: pack?.name ?? null, files: new Set(pack?.files ?? []), cnName: (en) => cn.get(en) }
}

async function build(config: ItemFilterConfig, dir: string): Promise<Record<string, string>> {
  const ctx = await voiceContext(config, listPacks(dir))
  return Object.fromEntries(PROFILES.map((p) => [p, generateFilter(p, config, ctx)]))
}

const readText = (f: string): string | null => {
  try {
    return readFileSync(f, 'utf8')
  } catch {
    return null
  }
}

export async function status(): Promise<ItemFilterStatus> {
  const dir = filterDir()
  const dirExists = existsSync(dir)
  const texts = dirExists ? await build(normalizeItemFilter(loadSettings().itemFilter), dir) : {}
  return {
    dir,
    dirExists,
    packs: listPacks(dir),
    files: PROFILES.map((p) => {
      const cur = dirExists ? readText(filePath(dir, p)) : null
      return { profile: p, file: PROFILE_FILE[p], state: cur === null ? 'none' : cur === texts[p] ? 'current' : 'stale' }
    })
  }
}

export async function apply(): Promise<ItemFilterApplyResult> {
  const dir = filterDir()
  if (!existsSync(dir)) return { ok: false, error: 'no-dir' }
  try {
    const texts = await build(normalizeItemFilter(loadSettings().itemFilter), dir)
    for (const p of PROFILES) writeFileSync(filePath(dir, p), texts[p], 'utf8')
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

export function remove(): ItemFilterApplyResult {
  const dir = filterDir()
  try {
    for (const p of PROFILES) if (existsSync(filePath(dir, p))) unlinkSync(filePath(dir, p))
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/** 试听：读语音包里的一个文件，返回 data URL（pack 与 file 均须为安全裸名，防路径穿越）。 */
const SAFE_SEGMENT = /^[^\\/:\0]+$/
export function sound(pack: string, file: string): string | null {
  if (!pack || !file || pack === '.' || pack === '..' || file === '.' || file === '..') return null
  if (!SAFE_SEGMENT.test(pack) || !SAFE_SEGMENT.test(file) || pack.includes('..') || file.includes('..')) return null
  const f = join(filterDir(), pack, `${file}.mp3`)
  if (!existsSync(f)) return null
  return `data:audio/mpeg;base64,${readFileSync(f).toString('base64')}`
}
