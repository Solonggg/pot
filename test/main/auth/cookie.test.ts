import { describe, it, expect } from 'vitest'
import { cookieHeader, isMarketUrl, hasSession } from '@main/auth/cookie'

describe('cookieHeader', () => {
  it('拼接 name=value 并过滤空值', () => {
    expect(cookieHeader([{ name: 'POESESSID', value: 'abc' }, { name: 'cf_clearance', value: 'xyz' }])).toBe('POESESSID=abc; cf_clearance=xyz')
    expect(cookieHeader([{ name: 'POESESSID', value: 'abc' }, { name: 'empty', value: '' }])).toBe('POESESSID=abc')
    expect(cookieHeader([])).toBe('')
  })
})

describe('isMarketUrl（确保进入 trade2 市场页后才抓 cookie，含 cf_clearance）', () => {
  it('仅匹配官方 trade2 市场页', () => {
    expect(isMarketUrl('https://www.pathofexile.com/trade2')).toBe(true)
    expect(isMarketUrl('https://www.pathofexile.com/trade2/search/poe2/Standard')).toBe(true)
    expect(isMarketUrl('https://pathofexile.com/trade2')).toBe(true)
  })
  it('登录页 / PoE1 trade / 仿冒域名不匹配', () => {
    expect(isMarketUrl('https://www.pathofexile.com/login')).toBe(false)
    expect(isMarketUrl('https://www.pathofexile.com/trade')).toBe(false)
    expect(isMarketUrl('https://www.pathofexile.com/trade2abc')).toBe(false)
    expect(isMarketUrl('https://evil.com/trade2')).toBe(false)
    expect(isMarketUrl('https://www.pathofexile.com.evil.com/trade2')).toBe(false)
  })
})

describe('hasSession', () => {
  it('存在非空 POESESSID 才算登录', () => {
    expect(hasSession([{ name: 'POESESSID', value: 'x' }])).toBe(true)
    expect(hasSession([{ name: 'POESESSID', value: '' }])).toBe(false)
    expect(hasSession([{ name: 'cf_clearance', value: 'x' }])).toBe(false)
  })
})
