/**
 * 查价器三语词库缓存服务（game.db 离线基线 + 官方 live trade2 stats/items 增量合并）：
 *   - 0ms 冷启动先返回持久化缓存或 game.db 基线；
 *   - 后台按 6 小时 TTL 自动经 Electron `net.fetch` 同步最新 `pathofexile.com` + `pathofexile.tw`
 *     的 `/api/trade2/data/stats` 与 `/items`，确保赛季新加的苍白王谕亲和/暗金/技能等级词条 100% 覆盖；
 *   - 自动做跨前缀繁简回填、OpenCC 繁→简转换与 game.db 天赋树国服简中名注入。
 * author: wangjie
 */
import { app, net } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  buildOfflineCatalogFromGameData,
  isLocalStatText,
  type PriceCheckCatalog,
  type PriceCheckCatalogStatus,
  type PriceCheckItemCatalogEntry,
  type PriceCheckStatCatalogEntry,
  type TradeStatDomain
} from '@shared/price-check'
import type { GameData } from '@shared/gamedb/types'
import { ensureGameData } from '../gamedata'
import { tw2s } from '../l10n/opencc'

const UA = 'Pot/0.1 (PoE2 Price Checker; contact: pot-desktop)'
const LIVE_TTL_MS = 6 * 60 * 60 * 1000
const FETCH_TIMEOUT_MS = 18_000

const VALID_DOMAINS = new Set<TradeStatDomain>([
  'explicit',
  'implicit',
  'enchant',
  'fractured',
  'desecrated',
  'rune',
  'crafted',
  'sanctum',
  'skill',
  'pseudo'
])

interface RawTradeStatGroup {
  id: string
  label?: string
  entries: Array<{ id: string; text: string; type?: string }>
}
interface RawTradeItemGroup {
  id: string
  entries: Array<{ type: string; name?: string; flags?: { unique?: boolean } }>
}

function catalogFilePath(): string {
  return join(app.getPath('userData'), 'price-check-catalog.json')
}

async function fetchJsonWithNet<T>(url: string, fetchImpl?: typeof fetch): Promise<T> {
  const fn = fetchImpl ?? ((u: string, init?: RequestInit) => net.fetch(u, init))
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fn(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: ac.signal
    })
    if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
    return (await res.json()) as T
  } finally {
    clearTimeout(timer)
  }
}

function domainFromId(id: string): TradeStatDomain {
  const dot = id.indexOf('.')
  const prefix = dot > 0 ? id.slice(0, dot) : 'explicit'
  return VALID_DOMAINS.has(prefix as TradeStatDomain) ? (prefix as TradeStatDomain) : 'explicit'
}

/**
 * 合并官方 EN/TW live trade2 数据与 game.db 离线数据，产出完整三语查价词典（纯函数，便于测试）。
 */
export function mergeLiveTrade2Catalog(
  raw: {
    enStats: { result: RawTradeStatGroup[] }
    twStats: { result: RawTradeStatGroup[] }
    enItems?: { result: RawTradeItemGroup[] }
    twItems?: { result: RawTradeItemGroup[] }
  },
  gd: GameData | null,
  convertTwToCn: (text: string) => string
): PriceCheckCatalog {
  const passiveNodes = gd?.builds?.passiveTree?.nodes ?? {}

  // 1) 从 game.db 提取已有三语词条与物品译名（含国服简中名，如「苍白王谕」）
  const dbStatById = new Map<string, { tw: string | null; cn: string | null }>()
  const dbItemByUnique = new Map<string, { tw: string | null; cn: string | null }>()
  const dbItemByType = new Map<string, { tw: string | null; cn: string | null }>()
  if (gd) {
    for (const r of gd.modifier.stats) {
      const id = String(r[0] ?? '')
      if (!id) continue
      dbStatById.set(id, {
        tw: r[3] != null ? String(r[3]) : null,
        cn: r[4] != null ? String(r[4]) : null
      })
    }
    for (const r of gd.modifier.items) {
      const typeEn = String(r[1] ?? '')
      const nameEn = r[2] != null ? String(r[2]) : null
      const typeTw = r[3] != null ? String(r[3]) : null
      const typeCn = r[4] != null ? String(r[4]) : null
      const nameTw = r[5] != null ? String(r[5]) : null
      const nameCn = r[6] != null ? String(r[6]) : null
      if (nameEn && (nameTw || nameCn)) {
        dbItemByUnique.set(nameEn, { tw: nameTw, cn: nameCn })
      }
      if (typeEn && (typeTw || typeCn) && !dbItemByType.has(typeEn)) {
        dbItemByType.set(typeEn, { tw: typeTw, cn: typeCn })
      }
    }
  }

  // 2) 建立 TW live 索引：同时按 exact id 与去前缀 coreHash 建表（实现跨前缀补全）
  const twById = new Map<string, string[]>()
  const twByHash = new Map<string, string>()
  for (const g of raw.twStats?.result ?? []) {
    for (const e of g.entries ?? []) {
      const arr = twById.get(e.id)
      if (arr) arr.push(e.text)
      else twById.set(e.id, [e.text])
      const dot = e.id.indexOf('.')
      const hash = dot >= 0 ? e.id.slice(dot + 1) : e.id
      if (e.text && !twByHash.has(hash)) twByHash.set(hash, e.text)
    }
  }

  // 3) 遍历 EN live 全量词缀，按变体序对齐 TW 并生成 CN + 特殊别名
  const stats: PriceCheckStatCatalogEntry[] = []
  const seen = new Set<string>()
  const cursor = new Map<string, number>()

  for (const g of raw.enStats?.result ?? []) {
    for (const e of g.entries ?? []) {
      const key = `${e.id}\0${e.text}`
      if (seen.has(key)) continue
      seen.add(key)

      const vi = cursor.get(e.id) ?? 0
      cursor.set(e.id, vi + 1)
      const dot = e.id.indexOf('.')
      const hash = dot >= 0 ? e.id.slice(dot + 1) : e.id

      const dbRec = dbStatById.get(e.id)
      const tw = twById.get(e.id)?.[vi] ?? twById.get(e.id)?.[0] ?? twByHash.get(hash) ?? dbRec?.tw ?? null
      const cnFromTw = tw ? convertTwToCn(tw) : null
      const cn = cnFromTw || dbRec?.cn || null

      const aliases: string[] = []
      if (dbRec?.cn && dbRec.cn !== cn) aliases.push(dbRec.cn)
      if (dbRec?.tw && dbRec.tw !== tw) aliases.push(dbRec.tw)

      // 利用 game.db passiveTree 补全 Allocates / From Nothing 国服简中译名
      const pipe = hash.indexOf('|')
      if (pipe > 0) {
        const baseHash = hash.slice(0, pipe)
        const optId = Number(hash.slice(pipe + 1))
        const node = Number.isInteger(optId) ? passiveNodes[optId] : undefined
        if (node) {
          if (baseHash === 'stat_2954116742') {
            if (node.name.cn) aliases.push(`配置 ${node.name.cn}`, `配置${node.name.cn}`, `分配 ${node.name.cn}`, `分配${node.name.cn}`)
            if (node.name.tw) aliases.push(`配置 ${node.name.tw}`, `配置${node.name.tw}`)
          } else if (baseHash === 'stat_2422708892') {
            if (node.name.cn) {
              aliases.push(
                `范围${node.name.cn}内的天赋可以在没有连接你的天赋树下被配置`,
                `${node.name.cn} 范围内的天赋可以在未连接至你的天赋树时配置`,
                `范围 ${node.name.cn} 内的天赋可以在未连接至你的天赋树时配置`
              )
            }
            if (node.name.tw) {
              aliases.push(`範圍${node.name.tw}內的天賦可以在沒有連結你的天賦樹下被配置`)
            }
          }
        }
      }

      stats.push({
        id: e.id,
        domain: domainFromId(e.id),
        textEn: e.text,
        textTw: tw,
        textCn: cn,
        ...(aliases.length ? { aliases: [...new Set(aliases)] } : {}),
        local: isLocalStatText(e.text)
      })
    }
  }

  // 4) 合并物品表（live EN+TW 优先，用 game.db 的国服简中名 name_cn/type_cn 覆盖增强）
  const items: PriceCheckItemCatalogEntry[] = []
  const seenItems = new Set<string>()
  const twItemGroups = new Map((raw.twItems?.result ?? []).map((g) => [g.id, g.entries ?? []]))

  if (raw.enItems?.result?.length) {
    for (const g of raw.enItems.result) {
      const twList = twItemGroups.get(g.id) ?? []
      const aligned = twList.length === g.entries.length
      g.entries.forEach((e, i) => {
        const twE = aligned ? twList[i] : undefined
        const isUnique = !!e.flags?.unique
        const nameEn = e.name ?? null
        const typeEn = e.type
        const key = `${g.id}\0${nameEn ?? ''}\0${typeEn}\0${isUnique ? 1 : 0}`
        if (seenItems.has(key)) return
        seenItems.add(key)

        const dbU = nameEn ? dbItemByUnique.get(nameEn) : undefined
        const dbT = dbItemByType.get(typeEn)
        const nameTw = twE?.name ?? dbU?.tw ?? null
        const nameCn = dbU?.cn ?? (nameTw ? convertTwToCn(nameTw) : null)
        const typeTw = twE?.type ?? dbT?.tw ?? null
        const typeCn = dbT?.cn ?? (typeTw ? convertTwToCn(typeTw) : null)

        items.push({
          category: g.id,
          typeEn,
          nameEn,
          typeTw,
          typeCn,
          nameTw,
          nameCn,
          isUnique
        })
      })
    }
  }

  // 补入 game.db 有但 live 暂缺的条目（如未上架过的冷门底材/暗金）
  if (gd) {
    for (const r of gd.modifier.items) {
      const category = String(r[0] ?? '')
      const typeEn = String(r[1] ?? '')
      const nameEn = r[2] != null ? String(r[2]) : null
      const isUnique = Number(r[7] ?? 0) === 1
      const key = `${category}\0${nameEn ?? ''}\0${typeEn}\0${isUnique ? 1 : 0}`
      if (seenItems.has(key)) continue
      seenItems.add(key)
      items.push({
        category,
        typeEn,
        nameEn,
        typeTw: r[3] != null ? String(r[3]) : null,
        typeCn: r[4] != null ? String(r[4]) : null,
        nameTw: r[5] != null ? String(r[5]) : null,
        nameCn: r[6] != null ? String(r[6]) : null,
        isUnique
      })
    }
  }

  const syncedAt = new Date().toISOString()
  return {
    version: `trade2-live-${syncedAt.slice(0, 10)}`,
    syncedAt,
    source: 'live',
    statCount: stats.length,
    stats,
    items
  }
}

let cachedCatalog: PriceCheckCatalog | null = null
let syncInFlight: Promise<PriceCheckCatalog> | null = null
let lastSyncError: string | null = null

function readDiskCatalog(): PriceCheckCatalog | null {
  try {
    const p = catalogFilePath()
    if (!existsSync(p)) return null
    const parsed = JSON.parse(readFileSync(p, 'utf8')) as Partial<PriceCheckCatalog>
    if (!Array.isArray(parsed.stats) || parsed.stats.length < 1000 || !Array.isArray(parsed.items)) return null
    return {
      version: String(parsed.version ?? 'live'),
      syncedAt: typeof parsed.syncedAt === 'string' ? parsed.syncedAt : null,
      source: parsed.source === 'live' ? 'live' : 'gamedb',
      statCount: parsed.stats.length,
      stats: parsed.stats,
      items: parsed.items
    }
  } catch {
    return null
  }
}

function writeDiskCatalog(cat: PriceCheckCatalog): void {
  try {
    const p = catalogFilePath()
    const tmp = `${p}.tmp`
    writeFileSync(tmp, JSON.stringify(cat))
    renameSync(tmp, p)
  } catch {
    /* 写盘失败不影响内存缓存使用 */
  }
}

export function getCatalogStatus(): PriceCheckCatalogStatus {
  const cat = cachedCatalog
  return {
    source: cat?.source ?? 'gamedb',
    syncedAt: cat?.syncedAt ?? null,
    statCount: cat?.statCount ?? 0,
    itemCount: cat?.items.length ?? 0,
    syncing: !!syncInFlight,
    error: lastSyncError
  }
}

/** 获取查价词典：优先内存/磁盘 live 缓存，否则 0ms 回退 game.db 并异步触发后台刷新。 */
export async function getPriceCheckCatalog(onStatusChange?: () => void): Promise<PriceCheckCatalog> {
  if (!cachedCatalog) {
    const disk = readDiskCatalog()
    if (disk) {
      cachedCatalog = disk
    } else {
      const gd = await ensureGameData()
      cachedCatalog = buildOfflineCatalogFromGameData(gd)
    }
  }

  // 检查是否需要后台刷新 live 词库（缺 live 或超 6h TTL）
  const stale =
    cachedCatalog.source !== 'live' ||
    !cachedCatalog.syncedAt ||
    Date.now() - Date.parse(cachedCatalog.syncedAt) > LIVE_TTL_MS

  if (stale && !syncInFlight && !process.env['POT_SHOT']) {
    void syncLivePriceCheckCatalog(onStatusChange).catch(() => {})
  }

  return cachedCatalog
}

/** 主动同步官方 live trade2 stats + items（EN + TW），单飞去重并落盘缓存。 */
export async function syncLivePriceCheckCatalog(
  onStatusChange?: () => void,
  fetchImpl?: typeof fetch
): Promise<PriceCheckCatalog> {
  if (syncInFlight) return syncInFlight

  const p = (async () => {
    lastSyncError = null
    onStatusChange?.()
    try {
      const [enStats, twStats, enItems, twItems, gd] = await Promise.all([
        fetchJsonWithNet<{ result: RawTradeStatGroup[] }>('https://www.pathofexile.com/api/trade2/data/stats', fetchImpl),
        fetchJsonWithNet<{ result: RawTradeStatGroup[] }>('https://pathofexile.tw/api/trade2/data/stats', fetchImpl).catch(
          () => ({ result: [] })
        ),
        fetchJsonWithNet<{ result: RawTradeItemGroup[] }>('https://www.pathofexile.com/api/trade2/data/items', fetchImpl).catch(
          () => ({ result: [] })
        ),
        fetchJsonWithNet<{ result: RawTradeItemGroup[] }>('https://pathofexile.tw/api/trade2/data/items', fetchImpl).catch(
          () => ({ result: [] })
        ),
        ensureGameData().catch(() => null)
      ])

      const conv = tw2s()
      const merged = mergeLiveTrade2Catalog({ enStats, twStats, enItems, twItems }, gd, conv)
      cachedCatalog = merged
      writeDiskCatalog(merged)
      lastSyncError = null
      return merged
    } catch (err) {
      lastSyncError = err instanceof Error ? err.message : String(err)
      throw err
    } finally {
      syncInFlight = null
      onStatusChange?.()
    }
  })()

  syncInFlight = p
  return p
}
