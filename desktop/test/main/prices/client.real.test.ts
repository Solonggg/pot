/**
 * 联网验证（默认从 npm test 排除，手动指定文件运行）：
 *   POT_REAL_NET=1 npx vitest run test/main/prices/client.real.test.ts
 * 验证 poe2scout 真实端点 + 映射端到端可用
 */
import { describe, it, expect } from 'vitest'
import { PricesClient } from '@main/prices/client'

const ENABLED = process.env.POT_REAL_NET === '1'

describe.runIf(ENABLED)('poe2scout 真实端点', () => {
  const client = new PricesClient()

  it('meta：联盟与分类', { timeout: 30000 }, async () => {
    const m = await client.meta()
    expect(m.leagues.length).toBeGreaterThan(0)
    expect(m.leagues.some((l) => l.isCurrent)).toBe(true)
    expect(m.currency.map((c) => c.apiId)).toContain('currency')
    expect(m.unique.map((c) => c.apiId)).toContain('accessory')
  })

  it('通货行情：字段完整且按价格降序', { timeout: 30000 }, async () => {
    const m = await client.meta()
    const league = (m.leagues.find((l) => l.isCurrent) ?? m.leagues[0]).value
    const snap = await client.list(league, 'currency', 'currency')
    expect(snap.entries.length).toBeGreaterThan(0)
    const top = snap.entries[0]
    expect(top.name).toBeTruthy()
    expect(top.iconUrl).toMatch(/^https?:/)
    for (let i = 1; i < snap.entries.length; i++) {
      expect(snap.entries[i - 1].currentPrice).toBeGreaterThanOrEqual(snap.entries[i].currentPrice)
    }
  })

  it('暗金行情：带基底', { timeout: 30000 }, async () => {
    const m = await client.meta()
    const league = (m.leagues.find((l) => l.isCurrent) ?? m.leagues[0]).value
    const snap = await client.list(league, 'unique', 'accessory')
    expect(snap.entries.length).toBeGreaterThan(0)
    expect(snap.entries.some((e) => e.baseType)).toBe(true)
  })
})
