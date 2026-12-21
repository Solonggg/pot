/**
 * 物价后台同步调度单测（§28）：
 * - shouldSync 边界（无缓存 / 差 1 分钟 / 恰 4h / 超 4h / 非法时刻）；
 * - PricesSync 单飞（并发复用同一在途 promise）、doSync 联盟解析回退、
 *   schedule 首判触发条件、onLeagueChanged 触发/跳过、autoSyncPrices=false 不调度。
 * electron.app 桩到临时目录，client 注入假实现，不触网不落真盘。
 * author: wangjie
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PRICES_CACHE_VERSION, shouldSync, SYNC_INTERVAL_MS, type PriceMeta, type PriceSnapshot } from '@shared/prices'

// electron.app.getPath → 临时 userData 目录（sync.ts 落 prices-cache.json 于此）
const TMP = mkdtempSync(join(tmpdir(), 'pot-sync-'))
vi.mock('electron', () => ({ app: { getPath: () => TMP } }))

// 动态 import：确保 electron mock 生效后再加载 sync.ts
const { PricesSync, readCache } = await import('@main/prices/sync')
import type { PricesClient } from '@main/prices/client'

const META: PriceMeta = {
  leagues: [
    { value: 'Runes of Aldur', isCurrent: true, divinePrice: 1000 },
    { value: 'Standard', isCurrent: false, divinePrice: 500 }
  ],
  currency: [{ apiId: 'currency', label: '通货', kind: 'currency' }],
  unique: [{ apiId: 'accessory', label: '饰品', kind: 'unique' }]
}

function snap(price: number): PriceSnapshot {
  return {
    entries: [{ id: 'x', name: 'X', iconUrl: '', category: 'currency', currentPrice: price, quantity: null, history: [] }],
    fromCache: false,
    fetchedAt: new Date().toISOString()
  }
}

/** 假 client：记录调用，list 立即返回 */
function fakeClient(): { client: PricesClient; listCalls: string[]; metaCalls: number } {
  const listCalls: string[] = []
  const state = { metaCalls: 0 }
  const client = {
    meta: vi.fn(async () => {
      state.metaCalls++
      return META
    }),
    list: vi.fn(async (league: string, kind: string, cat: string) => {
      listCalls.push(`${league}|${kind}|${cat}`)
      return snap(1)
    })
  } as unknown as PricesClient
  return { client, listCalls, get metaCalls() { return state.metaCalls } }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('shouldSync 边界', () => {
  const now = Date.parse('2026-07-05T12:00:00Z')
  it('无缓存（空 / undefined / null）→ 应同步', () => {
    expect(shouldSync(undefined, now)).toBe(true)
    expect(shouldSync(null, now)).toBe(true)
    expect(shouldSync('', now)).toBe(true)
  })
  it('非法时刻 → 应同步', () => {
    expect(shouldSync('not-a-date', now)).toBe(true)
  })
  it('距今 1 分钟（远小于 4h）→ 不同步', () => {
    expect(shouldSync(new Date(now - 60_000).toISOString(), now)).toBe(false)
  })
  it('恰好 4h → 应同步（≥ 边界含等号）', () => {
    expect(shouldSync(new Date(now - SYNC_INTERVAL_MS).toISOString(), now)).toBe(true)
  })
  it('差 1 分钟不到 4h → 不同步', () => {
    expect(shouldSync(new Date(now - (SYNC_INTERVAL_MS - 60_000)).toISOString(), now)).toBe(false)
  })
  it('超 4h → 应同步', () => {
    expect(shouldSync(new Date(now - (SYNC_INTERVAL_MS + 1)).toISOString(), now)).toBe(true)
  })
})

describe('PricesSync.syncAll', () => {
  beforeEach(() => {
    rmSync(join(TMP, 'prices-cache.json'), { force: true })
  })

  it('全量拉取每个 kind×category 并落盘（含 syncedAt / league）', async () => {
    const { client, listCalls } = fakeClient()
    const sync = new PricesSync(client, () => 'Runes of Aldur', () => true, () => SYNC_INTERVAL_MS, 0)
    const cache = await sync.syncAll()
    expect(listCalls).toEqual(['Runes of Aldur|currency|currency', 'Runes of Aldur|unique|accessory'])
    expect(cache.league).toBe('Runes of Aldur')
    expect(cache.data['currency|currency']).toHaveLength(1)
    expect(cache.data['unique|accessory']).toHaveLength(1)
    expect(cache.syncedAt).toBeTruthy()
    // 落盘可回读
    expect(readCache()?.league).toBe('Runes of Aldur')
  })

  it('联盟不在 poe2scout 联盟表 → 回退 IsCurrent 联盟', async () => {
    const { client } = fakeClient()
    const sync = new PricesSync(client, () => '不存在的联盟', () => true, () => SYNC_INTERVAL_MS, 0)
    const cache = await sync.syncAll()
    expect(cache.league).toBe('Runes of Aldur') // IsCurrent 回退
  })

  it('单飞：并发调用复用同一在途 promise（meta 只拉一次）', async () => {
    const fc = fakeClient()
    const sync = new PricesSync(fc.client, () => 'Standard', () => true, () => SYNC_INTERVAL_MS, 0)
    const [a, b] = await Promise.all([sync.syncAll(), sync.syncAll()])
    expect(a).toBe(b) // 同一 promise 结果
    expect(fc.metaCalls).toBe(1)
  })

  it('合并 poe.ninja 补充批次：追加新赛季 conquerors 分类与漏收通货并落盘', async () => {
    const fc = fakeClient()
    ;(fc.client as unknown as { supplementCurrency: unknown }).supplementCurrency = vi.fn(async () => [
      {
        categoryApiId: 'conquerors',
        entries: [
          { id: 'ninja:eternal-gold', name: 'Eternal Gold', iconUrl: '', category: 'conquerors', currentPrice: 4200, quantity: 50, history: [] }
        ]
      }
    ])
    const sync = new PricesSync(fc.client, () => 'Runes of Aldur', () => true, () => SYNC_INTERVAL_MS, 0)
    const cache = await sync.syncAll()
    expect(cache.meta.currency.map((c) => c.apiId)).toContain('conquerors')
    expect(cache.data['currency|conquerors'].map((e) => e.name)).toEqual(['Eternal Gold'])
    expect(readCache()?.data['currency|conquerors'][0]?.name).toBe('Eternal Gold')
  })

  it('poe.ninja 补充失败时静默降级，仍正常落盘 poe2scout 数据', async () => {
    const fc = fakeClient()
    ;(fc.client as unknown as { supplementCurrency: unknown }).supplementCurrency = vi.fn(async () => {
      throw new Error('ninja down')
    })
    const sync = new PricesSync(fc.client, () => 'Runes of Aldur', () => true, () => SYNC_INTERVAL_MS, 0)
    const cache = await sync.syncAll()
    expect(cache.data['currency|currency']).toHaveLength(1)
  })
})

describe('PricesSync 调度', () => {
  beforeEach(() => {
    rmSync(join(TMP, 'prices-cache.json'), { force: true })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('autoSyncPrices=false → schedule 不触发同步、不建 tick', async () => {
    const fc = fakeClient()
    const sync = new PricesSync(fc.client, () => 'Standard', () => false, () => SYNC_INTERVAL_MS, 0)
    sync.schedule()
    await new Promise((r) => setTimeout(r, 10))
    expect(fc.metaCalls).toBe(0)
    sync.stop()
  })

  it('缺缓存且开启 → schedule 立即触发一次同步', async () => {
    const fc = fakeClient()
    const sync = new PricesSync(fc.client, () => 'Standard', () => true, () => SYNC_INTERVAL_MS, 0)
    sync.schedule()
    // 首判 void 异步，等一拍
    await vi.waitFor(() => expect(fc.metaCalls).toBeGreaterThanOrEqual(1))
    sync.stop()
  })

  it('onLeagueChanged：缓存已是该联盟且未过期 → 跳过', async () => {
    const fc = fakeClient()
    const sync = new PricesSync(fc.client, () => 'Standard', () => true, () => SYNC_INTERVAL_MS, 0)
    await sync.syncAll('Standard') // 写入 league=Standard 的新缓存
    const before = fc.listCalls.length
    sync.onLeagueChanged('Standard')
    await new Promise((r) => setTimeout(r, 10))
    expect(fc.listCalls.length).toBe(before) // 未再拉
  })

  it('onLeagueChanged：新联盟 → 触发同步', async () => {
    const fc = fakeClient()
    const sync = new PricesSync(fc.client, () => 'Standard', () => true, () => SYNC_INTERVAL_MS, 0)
    await sync.syncAll('Standard')
    const before = fc.listCalls.length
    sync.onLeagueChanged('Runes of Aldur')
    await vi.waitFor(() => expect(fc.listCalls.length).toBeGreaterThan(before))
  })

  it('readCache：剔除历史缓存中的旧赛季并重排；若缓存本身属于已下线旧赛季则视为失效', () => {
    const file = join(TMP, 'prices-cache.json')
    writeFileSync(
      file,
      JSON.stringify({
        version: PRICES_CACHE_VERSION,
        league: 'Conquerors of Wraeclast',
        syncedAt: '2026-12-14T08:00:00.000Z',
        meta: {
          leagues: [
            { value: 'Forbidden Rites', isCurrent: false, divinePrice: 487 },
            { value: 'Standard', isCurrent: false, divinePrice: 157 },
            { value: 'HC Conquerors of Wraeclast', isCurrent: true, divinePrice: 120 },
            { value: 'Conquerors of Wraeclast', isCurrent: true, divinePrice: 260 }
          ],
          currency: [],
          unique: []
        },
        data: {}
      })
    )
    expect(readCache()?.meta.leagues.map((l) => l.value)).toEqual([
      'Conquerors of Wraeclast',
      'HC Conquerors of Wraeclast',
      'Standard'
    ])

    writeFileSync(
      file,
      JSON.stringify({
        version: PRICES_CACHE_VERSION,
        league: 'Forbidden Rites',
        syncedAt: '2026-12-14T08:00:00.000Z',
        meta: {
          leagues: [
            { value: 'Forbidden Rites', isCurrent: false, divinePrice: 487 },
            { value: 'Conquerors of Wraeclast', isCurrent: true, divinePrice: 260 },
            { value: 'Standard', isCurrent: false, divinePrice: 157 }
          ],
          currency: [],
          unique: []
        },
        data: {}
      })
    )
    expect(readCache()).toBeNull()
  })
})
