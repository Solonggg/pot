/**
 * 真实环境集成验证（未登录直连官方）：一次 search + fetch 完整链路
 * 注意：本文件每次运行真实消耗官方配额，默认从 npm test 排除；
 * 手动运行：POT_REAL_NET=1 npx vitest run test/main/trade/client.real.test.ts
 */
import { describe, it, expect } from 'vitest'
import { TradeClient } from '@main/trade/client'

const ENABLED = process.env.POT_REAL_NET === '1'

describe.runIf(ENABLED)('TradeClient 真实请求', () => {
  it('search + fetch 完整链路返回真实物品，二次调用命中缓存', async () => {
    const client = new TradeClient()
    // 最简单真实查询：Standard 联盟在线弓类
    const payload = {
      query: {
        status: { option: 'online' },
        stats: [{ type: 'and', filters: [] }],
        filters: { type_filters: { filters: { category: { option: 'weapon.bow' } } } }
      },
      sort: { price: 'asc' }
    }
    const res = await client.search('Standard', payload)

    expect(res.queryId).toBeTruthy()
    expect(res.total).toBeGreaterThan(0)
    expect(res.items.length).toBeGreaterThan(0)
    expect(res.fromCache).toBe(false)

    const first = res.items[0]
    // 字段完整性：映射无丢字段
    expect(first.id).toBeTruthy()
    expect(first.baseType).toBeTruthy()
    expect(['normal', 'magic', 'rare', 'unique']).toContain(first.rarity)
    expect(first.listing.seller).toBeTruthy()
    expect(first.listing.indexedAt).toBeTruthy()
    expect(first.listing.price).not.toBeNull()
    expect(first.listing.whisper).toBeTruthy()

    // 限流头已被解析为规则
    const snap = client.searchLimiter.snapshot()
    expect(snap.windows.length).toBeGreaterThan(0)
    expect(snap.windows[0].used).toBeGreaterThan(0)

    // 相同查询第二次：命中 5 分钟缓存，零网络请求
    const usedBefore = client.searchLimiter.snapshot().windows[0].used
    const cached = await client.search('Standard', payload)
    expect(cached.fromCache).toBe(true)
    expect(client.searchLimiter.snapshot().windows[0].used).toBe(usedBefore)

    console.log(
      `真实结果: total=${res.total}, 取回 ${res.items.length} 条; ` +
        `首条: ${first.name || first.baseType} ${first.listing.price!.amount} ${first.listing.price!.currency} ` +
        `(${first.listing.seller}/${first.listing.sellerStatus}); ` +
        `搜索窗口: ${snap.windows.map((w) => `${w.used}/${w.max}per${w.periodS}s`).join(', ')}`
    )
  })
})
