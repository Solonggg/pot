import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  PricesClient,
  extractDivinePrice,
  mapExchangeOverview,
  mapNinjaLeagues,
  mapUniqueOverview,
  resolveNinjaType,
  sparklineToHistory
} from '@main/prices/client'
import { categoryLabel, formatPrice, normalizePriceLeagues, trendPct } from '@shared/prices'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('poe.ninja 通货交易所映射', () => {
  it('按 core.rates.exalted 将 Divine 计价换算为 Exalted，并还原 7 天趋势与 24h 单位成交量', () => {
    const entries = mapExchangeOverview(
      {
        core: {
          primary: 'divine',
          rates: { exalted: 300, chaos: 25 },
          items: [{ id: 'divine', name: 'Divine Orb', image: 'https://assets.poe.ninja/div.webp' }]
        },
        items: [
          { id: 'bloodvial-of-komaki', name: 'Bloodvial of Komaki', image: 'https://assets.poe.ninja/komaki.webp' },
          { id: 'eternal-gold', name: 'Eternal Gold', image: 'https://assets.poe.ninja/gold.webp' },
          { id: 'crimson-copper', name: 'Sanguar Resin', image: 'https://assets.poe.ninja/resin.webp' }
        ],
        lines: [
          {
            id: 'bloodvial-of-komaki',
            primaryValue: 0.78,
            volumePrimaryValue: 1560,
            sparkline: { totalChange: 25, data: [10, 15, 25] }
          },
          {
            id: 'eternal-gold',
            primaryValue: 4.2,
            volumePrimaryValue: 420,
            sparkline: { totalChange: -20, data: [-5, -10, -20] }
          },
          { id: 'crimson-copper', primaryValue: 0.02, volumePrimaryValue: 2 },
          { id: 'zero-item', primaryValue: 0, volumePrimaryValue: 10 },
          { id: 'unknown-id', primaryValue: 1, volumePrimaryValue: 10 }
        ]
      },
      'conquerors'
    )

    expect(entries.map((e) => e.name)).toEqual(['Eternal Gold', 'Bloodvial of Komaki', 'Sanguar Resin'])
    expect(entries[0].id).toBe('eternal-gold')
    expect(entries[0].currentPrice).toBeCloseTo(1260)
    expect(entries[0].quantity).toBe(100)
    expect(entries[0].category).toBe('conquerors')
    expect(trendPct(entries[0].history)).toBeCloseTo(-20, 4)

    expect(entries[1].currentPrice).toBeCloseTo(234)
    expect(entries[1].quantity).toBe(2000)
    expect(trendPct(entries[1].history)).toBeCloseTo(25, 4)

    expect(entries[2].currentPrice).toBeCloseTo(6)
    expect(entries[2].history).toEqual([])
  })

  it('primary=exalted 时直接按 1:1 计价；extractDivinePrice 正确读取神圣石汇率', () => {
    const raw = {
      core: { primary: 'exalted', rates: {} },
      items: [{ id: 'divine', name: 'Divine Orb' }],
      lines: [{ id: 'divine', primaryValue: 280 }]
    }
    expect(extractDivinePrice(raw)).toBe(280)
    expect(mapExchangeOverview(raw, 'currency')[0]?.currentPrice).toBe(280)
  })

  it('sparkline 跌幅达到 -100% 时安全返回空序列避免除零', () => {
    expect(sparklineToHistory(10, { totalChange: -100, data: [-50, -100] })).toEqual([])
  })
})

describe('poe.ninja 暗金 stash 映射', () => {
  it('优先使用当季统一神圣汇率（避免 stash 缓存旧汇率导致神圣价虚高）并识别大写 sparkLine 与 listingCount', () => {
    const entries = mapUniqueOverview(
      {
        core: { primary: 'divine', rates: { exalted: 323.1 } },
        lines: [
          {
            id: 527,
            name: 'Headhunter',
            baseType: 'Heavy Belt',
            icon: 'https://web.poecdn.com/hh.png',
            primaryValue: 360,
            listingCount: 253,
            sparkLine: { totalChange: 20, data: [0, 10, 20] }
          },
          {
            id: 312,
            name: 'Waistgate',
            baseType: 'Heavy Belt',
            icon: 'https://web.poecdn.com/wg.png',
            primaryValue: 0.01,
            listingCount: 5258
          }
        ]
      },
      'accessory',
      297
    )

    expect(entries.map((e) => e.name)).toEqual(['Headhunter', 'Waistgate'])
    expect(entries[0].id).toBe('527')
    expect(entries[0].baseType).toBe('Heavy Belt')
    expect(entries[0].quantity).toBe(253)
    // 360 * 297 = 106920，再按 297 换算回展示价恰为 360 div
    expect(entries[0].currentPrice).toBeCloseTo(360 * 297)
    expect(trendPct(entries[0].history)).toBeCloseTo(20, 4)
  })
})

describe('PricesClient 网络请求与缓存', () => {
  const jsonRes = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })

  it('meta 拉取 index-state 与目标联盟 Currency 汇率，并预热 currency 缓存', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url)
      if (url.includes('/index-state')) {
        return jsonRes({
          economyLeagues: [
            { name: 'Conquerors of Wraeclast', hardcore: false, indexed: true, isPrivate: false },
            { name: 'HC Conquerors of Wraeclast', hardcore: true, indexed: false, isPrivate: false },
            { name: 'Standard', hardcore: false, indexed: false, isPrivate: false },
            { name: 'Early Access', hardcore: false, indexed: false, isPrivate: false },
            { name: 'PrivateLeague', hardcore: false, indexed: false, isPrivate: true }
          ]
        })
      }
      return jsonRes({
        core: { primary: 'divine', rates: { exalted: 297 } },
        items: [{ id: 'divine', name: 'Divine Orb' }],
        lines: [{ id: 'divine', primaryValue: 1, volumePrimaryValue: 100 }]
      })
    })

    const client = new PricesClient()
    const meta = await client.meta('Conquerors of Wraeclast')
    expect(meta.leagues.map((l) => l.value)).toEqual([
      'Conquerors of Wraeclast',
      'HC Conquerors of Wraeclast',
      'Standard'
    ])
    expect(meta.leagues[0].divinePrice).toBe(297)
    expect(meta.currency).toHaveLength(15)
    expect(meta.unique).toHaveLength(8)

    // 紧接着 list(currency) 命中预热内存缓存，不发新请求
    const before = urls.length
    const snap = await client.list('Conquerors of Wraeclast', 'currency', 'currency')
    expect(snap.fromCache).toBe(true)
    expect(snap.entries[0]?.name).toBe('Divine Orb')
    expect(urls.length).toBe(before)
  })

  it('HTTP / 非 JSON 错误归一为 PricesError', async () => {
    vi.stubGlobal('fetch', async () => jsonRes({}, 503))
    await expect(new PricesClient().meta()).rejects.toEqual({ code: 'HTTP', message: 'poe.ninja 返回 503' })

    vi.stubGlobal('fetch', async () => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }))
    await expect(new PricesClient().meta()).rejects.toMatchObject({ code: 'HTTP' })
  })

  it('分类映射与三语标签完整（含新赛季征服者 / 咒符 / 碑牌）', () => {
    expect(resolveNinjaType('currency', 'conquerors')).toBe('Forgemarks')
    expect(resolveNinjaType('unique', 'charm')).toBe('UniqueCharms')
    expect(resolveNinjaType('unique', 'tablet')).toBe('UniqueTablets')
    expect(categoryLabel('currency', 'conquerors', 'cn')).toBe('征服者锻印')
    expect(categoryLabel('currency', 'conquerors', 'tw')).toBe('征服者鍛印')
    expect(categoryLabel('currency', 'verisium', 'cn')).toBe('维金 · 合金')
    expect(categoryLabel('currency', 'verisium', 'tw')).toBe('維里西姆 · 合金')
    expect(categoryLabel('unique', 'charm', 'cn')).toBe('咒符')
    expect(categoryLabel('unique', 'charm', 'tw')).toBe('護符')
    expect(categoryLabel('unique', 'tablet', 'cn')).toBe('碑牌')
  })
})

describe('价格展示与 7 天趋势', () => {
  it('达到神圣石价折算为 div，否则用 ex', () => {
    expect(formatPrice(1299758, 314)).toMatch(/div$/)
    expect(formatPrice(50, 314)).toBe('50.0 ex')
    expect(formatPrice(0.5, 314)).toBe('0.50 ex')
    expect(formatPrice(500, 0)).toMatch(/ex$/)
  })

  it('首尾涨跌百分比与边界', () => {
    expect(trendPct([100, 120, 150])).toBeCloseTo(50)
    expect(trendPct([200, 100])).toBeCloseTo(-50)
    expect(trendPct([100])).toBeNull()
    expect(trendPct([])).toBeNull()
    expect(trendPct([0, 0, 50])).toBeNull()
    expect(trendPct([0, 100, 150])).toBeCloseTo(50)
  })
})

describe('联盟过滤与排序（normalizePriceLeagues / mapNinjaLeagues）', () => {
  it('剔除历史旧赛季与 Early Access，按「当前 SC → 当前 HC → Standard → Hardcore」排列', () => {
    const raw = [
      { value: 'Runes of Aldur', isCurrent: false, divinePrice: 414 },
      { value: 'Hardcore', isCurrent: false, divinePrice: 80 },
      { value: 'HC Conquerors of Wraeclast', isCurrent: true, divinePrice: 120 },
      { value: 'Standard', isCurrent: false, divinePrice: 157 },
      { value: 'Conquerors of Wraeclast', isCurrent: true, divinePrice: 297 }
    ]
    expect(normalizePriceLeagues(raw).map((l) => l.value)).toEqual([
      'Conquerors of Wraeclast',
      'HC Conquerors of Wraeclast',
      'Standard',
      'Hardcore'
    ])

    const fromIndex = mapNinjaLeagues({
      economyLeagues: [
        { name: 'Standard', hardcore: false },
        { name: 'Early Access', hardcore: false },
        { name: 'HC Conquerors of Wraeclast', hardcore: true },
        { name: 'Conquerors of Wraeclast', hardcore: false, indexed: true }
      ]
    })
    expect(fromIndex.map((l) => l.value)).toEqual([
      'Conquerors of Wraeclast',
      'HC Conquerors of Wraeclast',
      'Standard'
    ])
  })

  it('无当前联盟且无永久联盟时兜底保留原列表，避免列表变空', () => {
    const raw = [
      { value: 'Alpha', isCurrent: false, divinePrice: 1 },
      { value: 'Beta', isCurrent: false, divinePrice: 2 }
    ]
    expect(normalizePriceLeagues(raw).map((l) => l.value)).toEqual(['Alpha', 'Beta'])
  })
})
