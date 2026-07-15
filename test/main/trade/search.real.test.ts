/**
 * 查价端到端真实验证：多分类 × 多条件，真实打官方接口
 * 注意：消耗真实官方配额并受限流约束；限流命中时该用例软跳过（不误报失败）。
 * 默认从 npm test 排除；手动运行：POT_REAL_NET=1 npx vitest run test/main/trade/search.real.test.ts
 * author: wangjie
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { TradeClient } from '@main/trade/client'
import type { SearchPayload, SearchResult, TradeError } from '@shared/trade'
import { getModifier } from '../../helpers/game-data'

type Row = [string, string, string, ...unknown[]]
/** 取一个真实「+# 最大生命」explicit stat id（构造真实词缀条件） */
let lifeStatId = 'explicit.stat_3299347043'
beforeAll(async () => {
  const stats = (await getModifier()).stats as unknown as Row[]
  lifeStatId = stats.find((r) => r[1] === 'explicit' && /maximum Life/i.test(r[2]))?.[0] ?? lifeStatId
})

const client = new TradeClient()

/** 限流命中时返回 null（软跳过），其它错误照常抛出 */
async function trySearch(payload: SearchPayload): Promise<SearchResult | null> {
  try {
    return await client.search('Standard', payload)
  } catch (e) {
    const code = (e as TradeError).code
    if (code === 'RATE_WAIT' || code === 'RATE_BANNED') {
      console.warn(`[search.real] 限流(${code})，软跳过`)
      return null
    }
    throw e
  }
}

function basePayload(category: string): SearchPayload {
  return {
    query: {
      status: { option: 'online' },
      stats: [{ type: 'and', filters: [] }],
      filters: { type_filters: { filters: { category: { option: category } } } }
    },
    sort: { price: 'asc' }
  }
}

/** 结果字段完整性断言（映射无丢字段、价格升序） */
function assertSnapshot(res: SearchResult): void {
  expect(res.queryId).toBeTruthy()
  expect(res.total).toBeGreaterThan(0)
  expect(res.items.length).toBeGreaterThan(0)
  const first = res.items[0]
  expect(first.id).toBeTruthy()
  expect(first.baseType).toBeTruthy()
  expect(first.baseType).not.toContain('[object Object]')
  expect(['normal', 'magic', 'rare', 'unique']).toContain(first.rarity)
  expect(first.listing.seller).toBeTruthy()
  // 词缀映射为字符串数组，绝不出现对象字面量
  for (const m of [...first.explicitMods, ...first.implicitMods, ...first.runeMods]) {
    expect(typeof m).toBe('string')
    expect(m).not.toBe('[object Object]')
  }
}

const ENABLED = process.env.POT_REAL_NET === '1'

describe.runIf(ENABLED)('查价 多分类 × 多条件（真实接口）', () => {
  it('多分类基础查询：弓 / 法杖 / 护甲胸甲均返回结果且字段完整', async () => {
    const categories = ['weapon.bow', 'weapon.wand', 'armour.chest']
    let verified = 0
    for (const cat of categories) {
      const res = await trySearch(basePayload(cat))
      if (!res) continue
      assertSnapshot(res)
      verified++
    }
    // 至少一类真实验证成功（全限流则本次无网络可用，给出提示但不误报）
    expect(verified).toBeGreaterThan(0)
  })

  it('多条件组合：弓 + 物品等级范围 + 在线 + 价格升序', async () => {
    const payload: SearchPayload = {
      query: {
        status: { option: 'online' },
        stats: [{ type: 'and', filters: [] }],
        filters: {
          type_filters: { filters: { category: { option: 'weapon.bow' }, ilvl: { min: 70 } } }
        }
      },
      sort: { price: 'asc' }
    }
    const res = await trySearch(payload)
    if (!res) return
    assertSnapshot(res)
    // 价格升序校验
    for (let i = 1; i < res.items.length; i++) {
      const a = res.items[i - 1].listing.price
      const b = res.items[i].listing.price
      if (a && b && a.currency === b.currency) expect(a.amount).toBeLessThanOrEqual(b.amount)
    }
  })

  it('词缀条件：弓 + 真实 stat 过滤（最大生命）COUNT 逻辑可被接受', async () => {
    const payload: SearchPayload = {
      query: {
        status: { option: 'online' },
        stats: [{ type: 'count', filters: [{ id: lifeStatId, value: {}, disabled: false }], value: { min: 1 } }],
        filters: { type_filters: { filters: { category: { option: 'weapon.bow' } } } }
      },
      sort: { price: 'asc' }
    }
    const res = await trySearch(payload)
    if (!res) return
    // 带词缀过滤可能 0 结果（冷门），只验证请求被接受、结构合法、限流头解析
    expect(res.queryId).toBeTruthy()
    expect(client.searchLimiter.snapshot().windows.length).toBeGreaterThan(0)
  })

  it('逻辑规则 NOT / COUNT(min) 均被官方接受（修复 COUNT 无阈值退化）', async () => {
    const mk = (group: Record<string, unknown>): SearchPayload => ({
      query: { status: { option: 'online' }, stats: [group], filters: { type_filters: { filters: { category: { option: 'weapon.bow' } } } } },
      sort: { price: 'asc' }
    })
    // NOT：排除最大生命的弓
    const notRes = await trySearch(mk({ type: 'not', filters: [{ id: lifeStatId, value: {}, disabled: false }] }))
    if (notRes) expect(notRes.queryId).toBeTruthy()
    // COUNT(min:1)：带 value 时阈值生效（探针确认无 value 会退化为无约束）
    const countRes = await trySearch(mk({ type: 'count', value: { min: 1 }, filters: [{ id: lifeStatId, value: {}, disabled: false }] }))
    if (countRes) expect(countRes.queryId).toBeTruthy()
  })
})
