/**
 * 远程图标 → 本地缓存协议 src 包装
 */
import { describe, it, expect } from 'vitest'
import { currencyIconSrc, iconSrc } from '@/lib/icon'

describe('iconSrc', () => {
  it('http(s) 远程图标转交本地缓存协议（base64 编码原始 URL）', () => {
    const url = 'https://web.poecdn.com/image/Art/2DItems/x.png'
    const out = iconSrc(url)!
    expect(out.startsWith('pot-icon://i/')).toBe(true)
    const enc = out.slice('pot-icon://i/'.length)
    expect(atob(enc)).toBe(url)
  })

  it('http 同样走本地缓存协议', () => {
    expect(iconSrc('http://x/a.png')!.startsWith('pot-icon://i/')).toBe(true)
  })

  it('本地/相对资源原样返回，不包装', () => {
    expect(iconSrc('/assets/a.png')).toBe('/assets/a.png')
    expect(iconSrc('./a.png')).toBe('./a.png')
    expect(iconSrc('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA')
  })

  it('空值返回 undefined', () => {
    expect(iconSrc(null)).toBeUndefined()
    expect(iconSrc(undefined)).toBeUndefined()
    expect(iconSrc('')).toBeUndefined()
  })
})

describe('currencyIconSrc（通货图标双源）', () => {
  it("poe2db 本地相对路径走 fx-assets r 分支", () => {
    expect(currencyIconSrc('item-icons/divine.webp')).toBe('pot-icon://r/item-icons/divine.webp')
  })

  it("官方 CDN 相对路径（/ 开头）拼域名走缓存协议", () => {
    const out = currencyIconSrc('/gen/image/abc')!
    expect(out.startsWith('pot-icon://i/')).toBe(true)
    expect(atob(out.slice('pot-icon://i/'.length))).toBe('https://web.poecdn.com/gen/image/abc')
  })

  it('空值返回 undefined', () => {
    expect(currencyIconSrc(null)).toBeUndefined()
    expect(currencyIconSrc('')).toBeUndefined()
  })
})
