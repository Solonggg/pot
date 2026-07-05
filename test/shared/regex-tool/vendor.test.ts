/**
 * 商店筛选正则单测：片段生成、多选 OR、数字条件复用、组合长度与占用明细
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  buildVendorRegex,
  composeSearchString,
  quoteVendorFragment,
  VENDOR_CATEGORIES,
  type VendorFilters
} from '@shared/regex-tool/vendor'
import { GAME_SEARCH_LIMIT } from '@shared/regex-tool/index'

describe('buildVendorRegex', () => {
  it('空条件返回空数组', () => {
    expect(buildVendorRegex({})).toEqual([])
  })

  it('单类别 → s: 缩写', () => {
    expect(buildVendorRegex({ categories: ['ring'] })).toEqual(['s: ri'])
  })

  it('多类别 → s: (a|b|c)', () => {
    expect(buildVendorRegex({ categories: ['ring', 'amulet', 'belt'] })).toEqual(['s: (ri|am|be)'])
  })

  it('未知类别键被忽略', () => {
    expect(buildVendorRegex({ categories: ['ring', 'nope'] })).toEqual(['s: ri'])
  })

  it('稀有度单选/多选，全选或空不筛', () => {
    expect(buildVendorRegex({ rarity: ['rare'] })).toEqual(['y: r'])
    expect(buildVendorRegex({ rarity: ['rare', 'magic'] })).toEqual(['y: (r|m)'])
    expect(buildVendorRegex({ rarity: ['normal', 'magic', 'rare'] })).toEqual([])
    expect(buildVendorRegex({ rarity: [] })).toEqual([])
  })

  it('品质 ≥min 生成 y: \\+数字正则', () => {
    const [frag] = buildVendorRegex({ quality: { min: 20 } })
    expect(frag.startsWith('y: \\+')).toBe(true)
    // 内嵌数字正则匹配 ≥20
    const num = frag.replace('y: \\+', '')
    expect(new RegExp(`^(?:${num})$`).test('20')).toBe(true)
    expect(new RegExp(`^(?:${num})$`).test('19')).toBe(false)
  })

  it('插槽 ≥min 生成 s: 数字正则', () => {
    const [frag] = buildVendorRegex({ sockets: { min: 3 } })
    expect(frag.startsWith('s: ')).toBe(true)
  })

  it('物等区间 min+max → m level: 区间正则', () => {
    const [frag] = buildVendorRegex({ itemLevel: { min: 80, max: 82 } })
    expect(frag.startsWith('m level: ')).toBe(true)
    const num = frag.replace('m level: ', '')
    const re = new RegExp(`^(?:${num})$`)
    expect(re.test('79')).toBe(false)
    expect(re.test('80')).toBe(true)
    expect(re.test('82')).toBe(true)
    expect(re.test('83')).toBe(false)
  })

  it('物等仅 min → ≥min', () => {
    const [frag] = buildVendorRegex({ itemLevel: { min: 82 } })
    const num = frag.replace('m level: ', '')
    expect(new RegExp(`^(?:${num})$`).test('82')).toBe(true)
    expect(new RegExp(`^(?:${num})$`).test('81')).toBe(false)
  })

  it('全条件按固定顺序：类别→稀有度→品质→插槽→物等', () => {
    const filters: VendorFilters = {
      categories: ['ring'],
      rarity: ['rare'],
      quality: { min: 10 },
      sockets: { min: 2 },
      itemLevel: { min: 80 }
    }
    const frags = buildVendorRegex(filters)
    expect(frags.length).toBe(5)
    expect(frags[0].startsWith('s: ')).toBe(true)
    expect(frags[1].startsWith('y: ')).toBe(true)
    expect(frags[4].startsWith('m level: ')).toBe(true)
  })

  it('所有类别缩写非空且无正则特殊字符', () => {
    for (const c of VENDOR_CATEGORIES) {
      expect(c.abbr.length).toBeGreaterThan(0)
      expect(/[.*+?^${}()|[\]\\]/.test(c.abbr)).toBe(false)
    }
  })
})

describe('composeSearchString', () => {
  it('空片段 → 空串、无 largest', () => {
    const r = composeSearchString([])
    expect(r.output).toBe('')
    expect(r.length).toBe(0)
    expect(r.overLimit).toBe(false)
    expect(r.largest).toBe(null)
  })

  it('空格分隔拼接，长度含分隔空格', () => {
    const r = composeSearchString(['"s: ri"', '"y: r"'])
    expect(r.output).toBe('"s: ri" "y: r"')
    expect(r.length).toBe(r.output.length)
    // 首片段占用 = 自身；次片段 = 自身 + 1 前导空格
    expect(r.usages[0].length).toBe('"s: ri"'.length)
    expect(r.usages[1].length).toBe('"y: r"'.length + 1)
  })

  it('largest 指向占用最大的片段', () => {
    const r = composeSearchString(['"a"', '"longer fragment here"', '"bb"'])
    expect(r.largest?.fragment).toBe('"longer fragment here"')
  })

  it('超限判定与 GAME_SEARCH_LIMIT 一致', () => {
    const big = quoteVendorFragment('x'.repeat(GAME_SEARCH_LIMIT + 5))
    const r = composeSearchString([big])
    expect(r.overLimit).toBe(true)
    const small = composeSearchString([quoteVendorFragment('x')])
    expect(small.overLimit).toBe(false)
  })

  it('过滤空片段', () => {
    const r = composeSearchString(['"a"', '', '"b"'])
    expect(r.output).toBe('"a" "b"')
    expect(r.usages.length).toBe(2)
  })
})
