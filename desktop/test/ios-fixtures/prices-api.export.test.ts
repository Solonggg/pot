/**
 * iOS 比对样例 prices-api.json：poe.ninja 行情映射（mapExchangeOverview / mapUniqueOverview /
 * mapNinjaLeagues / sparklineToHistory）、meta、list、错误归一、cacheKey、shouldSync。
 * author: wangjie
 */
import { describe, it, vi } from 'vitest'
import {
  PricesClient,
  mapExchangeOverview,
  mapNinjaLeagues,
  mapUniqueOverview,
  sparklineToHistory
} from '@main/prices/client'
import { cacheKey, shouldSync, SYNC_INTERVAL_MS } from '@shared/prices'
import { EXPORT, writeFixture, type Case } from './fixture'

const json = (body: unknown, status = 200, type = 'application/json; charset=utf-8'): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': type } })

describe.runIf(EXPORT)('iOS 比对样例 prices-api', () => {
  it('导出 prices-api.json', async () => {
    const cases: Case[] = []
    const add = (name: string, input: unknown, output: unknown): void => {
      cases.push({ name, input, output })
    }

    const exSample = {
      core: { primary: 'divine', rates: { exalted: 300, chaos: 25 } },
      items: [
        { id: 'eternal-gold', name: 'Eternal Gold', image: 'https://assets.poe.ninja/gold.webp' },
        { id: 'bloodvial-of-komaki', name: 'Bloodvial of Komaki', image: 'https://assets.poe.ninja/k.webp' }
      ],
      lines: [
        { id: 'bloodvial-of-komaki', primaryValue: 0.78, volumePrimaryValue: 1560, sparkline: { totalChange: 25, data: [10, 25] } },
        { id: 'eternal-gold', primaryValue: 4.2, volumePrimaryValue: 420, sparkline: { totalChange: -20, data: [-10, -20] } }
      ]
    }
    add('mapExchangeOverview conquerors', { raw: exSample, category: 'conquerors' }, mapExchangeOverview(exSample, 'conquerors'))

    const uniqSample = {
      core: { primary: 'divine', rates: { exalted: 323.1 } },
      lines: [
        {
          id: 527,
          name: 'Headhunter',
          baseType: 'Heavy Belt',
          icon: 'https://web.poecdn.com/hh.png',
          primaryValue: 360,
          listingCount: 250,
          sparkLine: { totalChange: 20, data: [0, 10, 20] }
        }
      ]
    }
    add('mapUniqueOverview accessory', { raw: uniqSample, category: 'accessory', leagueDivinePrice: 297 }, mapUniqueOverview(uniqSample, 'accessory', 297))
    add('sparklineToHistory -100%', { currentPrice: 10, sparkline: { totalChange: -100, data: [-50, -100] } }, sparklineToHistory(10, { totalChange: -100, data: [-50, -100] }))
    add(
      'mapNinjaLeagues',
      {
        economyLeagues: [
          { name: 'Conquerors of Wraeclast', hardcore: false, indexed: true },
          { name: 'HC Conquerors of Wraeclast', hardcore: true, indexed: false },
          { name: 'Standard', hardcore: false, indexed: false },
          { name: 'Early Access', hardcore: false, indexed: false }
        ]
      },
      mapNinjaLeagues({
        economyLeagues: [
          { name: 'Conquerors of Wraeclast', hardcore: false, indexed: true },
          { name: 'HC Conquerors of Wraeclast', hardcore: true, indexed: false },
          { name: 'Standard', hardcore: false, indexed: false },
          { name: 'Early Access', hardcore: false, indexed: false }
        ]
      })
    )

    vi.stubGlobal('fetch', async () => json({}, 503))
    add('error HTTP 503', 'HTTP 503', await new PricesClient().meta().then(() => null, (e: unknown) => e))
    vi.unstubAllGlobals()

    for (const [kind, cat] of [['currency', 'currency'], ['currency', 'conquerors'], ['unique', 'charm'], ['unique', 'tablet']] as const) {
      add(`cacheKey ${kind} ${cat}`, { kind, category: cat }, cacheKey(kind, cat))
    }
    const now = Date.parse('2026-12-21T12:00:00.000Z')
    add('shouldSync null', { syncedAt: null, nowMs: now, intervalMs: SYNC_INTERVAL_MS }, shouldSync(null, now))
    add('shouldSync 4h', { syncedAt: new Date(now - SYNC_INTERVAL_MS).toISOString(), nowMs: now, intervalMs: SYNC_INTERVAL_MS }, shouldSync(new Date(now - SYNC_INTERVAL_MS).toISOString(), now))
    writeFixture('prices-api', cases)
  })
})
