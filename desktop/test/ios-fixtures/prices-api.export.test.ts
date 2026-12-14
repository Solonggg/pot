/**
 * iOS 比对样例 prices-api.json（P1–P6）：toHistory、mapCurrency、mapUnique、meta、list、请求错误归一、cacheKey、shouldSync。
 * 输入直接引用 shared/fixtures/poe2scout/*.json 原始返回（input.file + input.index），fetch 以样例文件打桩。
 * 暗金 accessory/armour 两页缺失且 POT_REAL_NET=1 时联网拉一次存入 poe2scout 目录。
 * author: wangjie
 */
import { describe, it, vi } from 'vitest'
import { existsSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PricesClient, mapCurrency, mapUnique } from '@main/prices/client'
import { cacheKey, shouldSync, SYNC_INTERVAL_MS } from '@shared/prices'
import { EXPORT, SCOUT_DIR, privateFns, readScout, writeFixture, type Case } from './fixture'

const UA = 'Pot/0.1 (contact: qq723201931@gmail.com)'
const BASE = 'https://api.poe2scout.com/poe2'

type Raw = Record<string, unknown>
interface Page {
  Items: Raw[]
}
const CURRENCY_FILES = ['currency-currency.json', 'currency-uncutgems.json']
const UNIQUE_FILES = ['unique-weapon.json', 'unique-accessory.json', 'unique-armour.json']

/** 暗金 accessory/armour 页：缺文件且允许联网时按当前联盟拉第 1 页原样落盘 */
async function ensureUniquePages(): Promise<void> {
  if (process.env.POT_REAL_NET !== '1') return
  const leagues = readScout<{ Value: string; IsCurrent: boolean }[]>('leagues.json')!
  const league = (leagues.find((l) => l.IsCurrent) ?? leagues[0]).Value
  for (const cat of ['accessory', 'armour']) {
    const file = resolve(SCOUT_DIR, `unique-${cat}.json`)
    if (existsSync(file)) continue
    const url = `${BASE}/Leagues/${encodeURIComponent(league)}/Uniques/ByCategory?Category=${cat}&Page=1&PerPage=250`
    const res = await fetch(url, { headers: { 'User-Agent': UA } })
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) throw new Error(`拉取失败 ${res.status} ${url}`)
    writeFileSync(file, await res.text())
  }
}

/** 打桩 fetch：按路径返回样例 JSON，记录请求 URL */
function stubFetch(routes: (url: string) => Response | Promise<Response>): string[] {
  const urls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    urls.push(url)
    return routes(url)
  })
  return urls
}
const json = (body: unknown, status = 200, type = 'application/json; charset=utf-8'): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': type } })

describe.runIf(EXPORT)('iOS 比对样例 prices-api', () => {
  it('导出 prices-api.json', { timeout: 60000 }, async () => {
    await ensureUniquePages()
    const { toHistory } = await privateFns<{ toHistory: (logs: unknown) => number[] }>('main/prices/client.ts', ['toHistory'])
    const cases: Case[] = []
    const add = (name: string, input: unknown, output: unknown): void => {
      cases.push({ name, input, output })
    }

    // P1 / P2 / P3：原始条目逐条映射
    for (const file of CURRENCY_FILES)
      readScout<Page>(file)!.Items.forEach((it, index) => {
        add(`toHistory ${file}#${index}`, { file, index }, toHistory(it.PriceLogs))
        add(`mapCurrency ${file}#${index}`, { file, index }, mapCurrency(it as never))
      })
    for (const file of UNIQUE_FILES)
      readScout<Page>(file)?.Items.forEach((it, index) => {
        add(`toHistory ${file}#${index}`, { file, index }, toHistory(it.PriceLogs))
        add(`mapUnique ${file}#${index}`, { file, index }, mapUnique(it as never))
      })
    const rawEdges: [string, Raw][] = [
      ['无现价无历史', { ApiId: 'a', Text: 'A', IconUrl: '', CategoryApiId: 'currency' }],
      ['无现价取最新历史', { ApiId: 'b', Text: 'B', IconUrl: '', CategoryApiId: 'currency', PriceLogs: [{ Price: 3 }, null, { Price: 2 }] }],
      ['历史价非数字与 0', { ApiId: 'c', Text: 'C', IconUrl: '', CategoryApiId: 'currency', CurrentPrice: 1, PriceLogs: [{ Price: '5' }, { Price: 0 }, {}, null, { Price: 1.5 }] }],
      ['成交量为 0', { ApiId: 'd', Text: 'D', IconUrl: '', CategoryApiId: 'currency', CurrentPrice: 0, CurrentQuantity: 0 }]
    ]
    for (const [name, raw] of rawEdges) {
      add(`toHistory 边界 ${name}`, raw.PriceLogs ?? null, toHistory(raw.PriceLogs))
      add(`mapCurrency 边界 ${name}`, raw, mapCurrency(raw as never))
    }
    const uniqueEdges: [string, Raw][] = [
      ['Name 为空取 Text', { UniqueItemId: 7, Text: 'Text Only', Name: '', IconUrl: '', CategoryApiId: 'armour', CurrentPrice: 2 }],
      ['无 ItemMetadata', { UniqueItemId: 8, Text: 'T', Name: 'N', IconUrl: '', CategoryApiId: 'armour', PriceLogs: [null, { Price: 4 }] }],
      ['ItemMetadata 无 base_type', { UniqueItemId: 9, Text: 'T', Name: 'N', IconUrl: '', CategoryApiId: 'armour', ItemMetadata: {}, CurrentQuantity: 5 }]
    ]
    for (const [name, raw] of uniqueEdges) add(`mapUnique 边界 ${name}`, raw, mapUnique(raw as never))

    // P4 meta：联盟选择 + 分类 label；记录请求 URL（含联盟名编码）
    // input 里 leaguesFile/categoriesFile 指向 poe2scout 样例文件，leagues/categories 为内联原始返回，二选一
    const metaCase = async (name: string, preferLeague: string | undefined, L: string | Raw[], C: string | Raw): Promise<void> => {
      const body = { L: typeof L === 'string' ? readScout(L) : L, C: typeof C === 'string' ? readScout(C) : C }
      const urls = stubFetch((url) => json(url.endsWith('/Leagues') ? body.L : body.C))
      const meta = await new PricesClient().meta(preferLeague)
      const input = typeof L === 'string' ? { leaguesFile: L } : { leagues: L }
      Object.assign(input, typeof C === 'string' ? { categoriesFile: C } : { categories: C }, { preferLeague })
      add(`meta ${name}`, input, { meta, urls })
    }
    for (const p of [undefined, '', 'Forbidden Rites', 'HC Forbidden Rites', 'Runes of Aldur', 'Standard', 'forbidden rites', 'Nope'])
      await metaCase(`prefer=${p}`, p, 'leagues.json', 'categories.json')
    await metaCase('无当前联盟取首个', 'Nope', [{ Value: 'Alpha', IsCurrent: false }, { Value: 'Beta', IsCurrent: false, DivinePrice: 3 }], 'categories.json')
    await metaCase('联盟为空回退 Standard', undefined, [], { CurrencyCategories: [{ ApiId: 'currency' }] })
    await metaCase('分类缺字段与未知分类', "Beta & Co's (1/2)?", [{ Value: "Beta & Co's (1/2)?", IsCurrent: true }], { UniqueCategories: [{ ApiId: 'relic' }, { ApiId: 'jewel' }] })
    await metaCase(
      '剔除旧赛季并按新赛季优先排序',
      'Forbidden Rites',
      [
        { Value: 'Runes of Aldur', IsCurrent: false, DivinePrice: 414 },
        { Value: 'HC Runes of Aldur', IsCurrent: false, DivinePrice: 312 },
        { Value: 'Forbidden Rites', IsCurrent: false, DivinePrice: 487 },
        { Value: 'Hardcore', IsCurrent: false, DivinePrice: 80 },
        { Value: 'HC Conquerors of Wraeclast', IsCurrent: true, DivinePrice: 120 },
        { Value: 'Standard', IsCurrent: false, DivinePrice: 157 },
        { Value: 'Conquerors of Wraeclast', IsCurrent: true, DivinePrice: 260 },
        { Value: 'Dawn of the Hunt', IsCurrent: false, DivinePrice: 1828 }
      ],
      'categories.json'
    )

    // P5 list：按现价降序；记录请求 URL
    const listCase = async (name: string, league: string, kind: 'currency' | 'unique', category: string, file?: string, body?: Raw): Promise<void> => {
      const urls = stubFetch(() => json(file ? readScout(file) : body))
      const snap = await new PricesClient().list(league, kind, category)
      add(`list ${name}`, { league, kind, category, file, body }, { urls, ids: snap.entries.map((e) => e.id), fromCache: snap.fromCache })
    }
    for (const file of CURRENCY_FILES) await listCase(file, 'Forbidden Rites', 'currency', file.slice('currency-'.length, -5), file)
    for (const file of UNIQUE_FILES)
      if (readScout(file)) await listCase(file, 'Forbidden Rites', 'unique', file.slice('unique-'.length, -5), file)
    await listCase('Items 缺失', 'Standard', 'currency', 'fragments', undefined, {})
    await listCase('同价保持接口顺序', 'Standard', 'currency', 'x', undefined, {
      Items: [
        { ApiId: 'p1', Text: 'P1', IconUrl: '', CategoryApiId: 'x', CurrentPrice: 1 },
        { ApiId: 'p2', Text: 'P2', IconUrl: '', CategoryApiId: 'x', CurrentPrice: 5 },
        { ApiId: 'p3', Text: 'P3', IconUrl: '', CategoryApiId: 'x', CurrentPrice: 1 },
        { ApiId: 'p4', Text: 'P4', IconUrl: '', CategoryApiId: 'x', CurrentPrice: 5 }
      ]
    })
    await listCase('联盟与分类名编码', "HC SSF Beta & Co's (1/2)?+=#", 'unique', 'a b/c', undefined, { Items: [] })

    // 请求错误归一
    const errCase = async (name: string, routes: () => Response | Promise<Response>): Promise<void> => {
      stubFetch(routes)
      const err = await new PricesClient().meta().then(
        () => null,
        (e: unknown) => e
      )
      add(`error ${name}`, name, err)
    }
    await errCase('HTTP 503', () => json({}, 503))
    await errCase('HTTP 404', () => json({}, 404))
    await errCase('非 JSON 响应', () => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }))
    await errCase('网络错误', () => Promise.reject(new Error('getaddrinfo ENOTFOUND api.poe2scout.com')))
    await errCase('请求超时', () => Promise.reject(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })))
    vi.unstubAllGlobals()

    // P6 缓存键与同步时机
    for (const [kind, cat] of [['currency', 'currency'], ['unique', 'accessory'], ['currency', ''], ['unique', 'a|b']] as const)
      add(`cacheKey ${kind} ${cat}`, { kind, category: cat }, cacheKey(kind, cat))
    const now = Date.parse('2026-09-22T12:00:00.000Z')
    const H = 3_600_000
    const syncCases: [string, string | null, number | undefined][] = [
      ['null', null, undefined],
      ['空串', '', undefined],
      ['非法串', 'garbage', undefined],
      ['刚同步', new Date(now).toISOString(), undefined],
      ['差 1ms 到 4h', new Date(now - SYNC_INTERVAL_MS + 1).toISOString(), undefined],
      ['恰好 4h', new Date(now - SYNC_INTERVAL_MS).toISOString(), undefined],
      ['超过 4h', new Date(now - SYNC_INTERVAL_MS - 1).toISOString(), undefined],
      ['3h 设置恰好到期', new Date(now - 3 * H).toISOString(), 3 * H],
      ['3h 设置差 1 分钟', new Date(now - 3 * H + 60_000).toISOString(), 3 * H],
      ['1h 设置', new Date(now - 2 * H).toISOString(), 1 * H],
      ['24h 设置', new Date(now - 23 * H).toISOString(), 24 * H],
      ['未来时刻', new Date(now + H).toISOString(), 3 * H],
      ['无毫秒', '2026-09-22T08:00:00Z', 3 * H],
      ['带时区偏移', '2026-09-22T17:00:00+08:00', 3 * H]
    ]
    for (const [name, iso, interval] of syncCases)
      add(`shouldSync ${name}`, { syncedAt: iso, nowMs: now, intervalMs: interval ?? SYNC_INTERVAL_MS }, shouldSync(iso, now, interval))
    writeFixture('prices-api', cases)
  })
})
