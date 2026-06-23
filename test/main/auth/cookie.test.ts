import { describe, it, expect } from 'vitest'
import { cookieHeader, hasSession, profileLoggedIn } from '@main/auth/cookie'

describe('cookieHeader', () => {
  it('拼接 name=value 并过滤空值', () => {
    expect(cookieHeader([{ name: 'POESESSID', value: 'abc' }, { name: 'cf_clearance', value: 'xyz' }])).toBe('POESESSID=abc; cf_clearance=xyz')
    expect(cookieHeader([{ name: 'POESESSID', value: 'abc' }, { name: 'empty', value: '' }])).toBe('POESESSID=abc')
    expect(cookieHeader([])).toBe('')
  })
})

describe('hasSession（持有 POESESSID，仅作发 profile 前门槛，非登录判定）', () => {
  it('存在非空 POESESSID 才为真', () => {
    expect(hasSession([{ name: 'POESESSID', value: 'x' }])).toBe(true)
    expect(hasSession([{ name: 'POESESSID', value: '' }])).toBe(false)
    expect(hasSession([{ name: 'cf_clearance', value: 'x' }])).toBe(false)
  })
})

describe('profileLoggedIn（唯一登录判据：/api/profile 200 + 账号名）', () => {
  it('200 且有 name 才算登录', () => {
    expect(profileLoggedIn(200, JSON.stringify({ name: 'jay' }))).toBe(true)
  })
  it('游客 401 / 非 200 一律未登录', () => {
    expect(profileLoggedIn(401, '{"error":"forbidden"}')).toBe(false)
    expect(profileLoggedIn(403, 'Cloudflare')).toBe(false)
    expect(profileLoggedIn(500, '')).toBe(false)
  })
  it('200 但无 name / 空 name / 非 JSON 不算登录', () => {
    expect(profileLoggedIn(200, JSON.stringify({}))).toBe(false)
    expect(profileLoggedIn(200, JSON.stringify({ name: '' }))).toBe(false)
    expect(profileLoggedIn(200, '<html>')).toBe(false)
  })
})
