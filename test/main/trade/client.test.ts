/**
 * 错误透出与输入校验（2026-06-12 根因修复：中文物品名直传官方 API 导致裸 400）
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { extractApiError, cleanMarkup, modLines, TradeClient } from '@main/trade/client'
import { hasCjkText } from '@shared/trade'

describe('TradeClient cookie 注入（登录后带用户会话 cookie）', () => {
  afterEach(() => vi.unstubAllGlobals())

  function stubFetch(): ReturnType<typeof vi.fn> {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({ id: 'q', total: 0, result: [] }),
      text: async () => ''
    }))
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }
  const payload = { query: { status: { option: 'online' }, stats: [{ type: 'and', filters: [] }] }, sort: { price: 'asc' } }

  it('提供 cookieProvider 时请求带 Cookie 头', async () => {
    const fetchMock = stubFetch()
    const client = new TradeClient(() => 'POESESSID=abc; cf_clearance=xyz')
    await client.search('Standard', payload)
    const init = fetchMock.mock.calls[0][1] as { headers: Record<string, string> }
    expect(init.headers['Cookie']).toBe('POESESSID=abc; cf_clearance=xyz')
    expect(init.headers['User-Agent']).toMatch(/^Pot\//)
  })

  it('未登录（无 cookieProvider）时不带 Cookie 头', async () => {
    const fetchMock = stubFetch()
    await new TradeClient().search('Standard', payload)
    const init = fetchMock.mock.calls[0][1] as { headers: Record<string, string> }
    expect(init.headers['Cookie']).toBeUndefined()
  })

  it('cookieProvider 返回空串（已登出）时不带 Cookie 头', async () => {
    const fetchMock = stubFetch()
    await new TradeClient(() => '').search('Standard', payload)
    const init = fetchMock.mock.calls[0][1] as { headers: Record<string, string> }
    expect(init.headers['Cookie']).toBeUndefined()
  })
})

describe('extractApiError', () => {
  it('解析官方错误体的 message', () => {
    expect(extractApiError('{"error":{"code":2,"message":"Unknown item name"}}')).toBe('Unknown item name')
  })
  it('非 JSON / 无 error 字段返回 null', () => {
    expect(extractApiError('<html>Bad Gateway</html>')).toBeNull()
    expect(extractApiError('{"foo":1}')).toBeNull()
    expect(extractApiError('')).toBeNull()
  })
})

describe('cleanMarkup', () => {
  it('[Term|Display] 取显示名，[Term] 取词条名', () => {
    expect(cleanMarkup('[Fire|Fire] Resistance')).toBe('Fire Resistance')
    expect(cleanMarkup('[Corrupted]')).toBe('Corrupted')
    expect(cleanMarkup('无 markup 原样返回')).toBe('无 markup 原样返回')
  })
  it('非字符串输入不崩溃（官方字段偶发数值/缺失）', () => {
    expect(cleanMarkup(42 as unknown as string)).toBe('42')
    expect(cleanMarkup(null as unknown as string)).toBe('')
    expect(cleanMarkup(undefined as unknown as string)).toBe('')
  })
})

describe('modLines（PoE1 string[] / PoE2 对象数组兼容）', () => {
  it('PoE1：string[] 原样清洗 markup', () => {
    expect(modLines(['Adds [Fire|Fire] Damage'])).toEqual(['Adds Fire Damage'])
  })
  it('PoE2：对象数组取 description 并清洗（修复 [object Object]）', () => {
    expect(modLines([{ description: 'Adds 3 to 4 [Fire|Fire] Damage' }, { description: '+8 to [Dexterity|Dexterity]' }])).toEqual([
      'Adds 3 to 4 Fire Damage',
      '+8 to Dexterity'
    ])
  })
  it('undefined / 非数组返回空数组', () => {
    expect(modLines(undefined)).toEqual([])
    expect(modLines(null)).toEqual([])
  })
  it('缺 description 的对象回退空串，不产出 [object Object]', () => {
    expect(modLines([{}])).toEqual([''])
  })
})

describe('hasCjkText', () => {
  it('检出中日韩字符', () => {
    expect(hasCjkText('先祖之骨')).toBe(true)
    expect(hasCjkText('複合弓')).toBe(true)
    expect(hasCjkText('Composite Bow 弓')).toBe(true)
  })
  it('纯英文（含撇号/连字符）不误判', () => {
    expect(hasCjkText("Kaom's Heart")).toBe(false)
    expect(hasCjkText('Time-Lost Diamond')).toBe(false)
    expect(hasCjkText('')).toBe(false)
  })
})
