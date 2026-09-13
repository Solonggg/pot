/**
 * pipeline/lib/modifier-fetch.mjs · fetchLeagues 单测（datasync leagues 域的抓取层）。
 * author: wangjie
 */
import { describe, it, expect, vi } from 'vitest'
import { fetchLeagues, EN_BASE } from '../../pipeline/lib/modifier-fetch.mjs'

/** 构造一次性 fetch 桩：返回给定 JSON。 */
function stub(json: unknown): typeof fetch {
  return vi.fn(async () => ({ ok: true, json: async () => json })) as unknown as typeof fetch
}

describe('fetchLeagues', () => {
  it('按官方顺序透视 id / realm / text', async () => {
    const fetchImpl = stub({
      result: [
        { id: 'Rise of the Abyssal', realm: 'poe2', text: 'Rise of the Abyssal', extra: 1 },
        { id: 'Standard', realm: 'poe2', text: 'Standard' },
        { id: 'Standard', realm: 'pc', text: 'Standard' }
      ]
    })
    const leagues = await fetchLeagues({ fetchImpl })
    expect(leagues).toEqual([
      { id: 'Rise of the Abyssal', realm: 'poe2', text: 'Rise of the Abyssal' },
      { id: 'Standard', realm: 'poe2', text: 'Standard' },
      { id: 'Standard', realm: 'pc', text: 'Standard' }
    ])
    expect(fetchImpl).toHaveBeenCalledWith(`${EN_BASE}/leagues`, expect.anything())
  })

  it('缺 result 字段时返回空数组（由调用域判定为异常，不清空联盟表）', async () => {
    expect(await fetchLeagues({ fetchImpl: stub({}) })).toEqual([])
  })
})
