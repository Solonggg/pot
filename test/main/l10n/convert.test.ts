/**
 * 繁→简转换 + 术语覆盖 + 缓存单测。
 * author: wangjie
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { Converter, convertWithCache, readCacheMap } from '../../../src/main/l10n/convert'

const fakeOpencc = (s: string): string => s.replace(/緩/g, '缓').replace(/獲/g, '获').replace(/術/g, '术')

describe('Converter', () => {
  it('opencc 字级转换', () => {
    const c = new Converter(fakeOpencc, [])
    expect(c.convert('冰緩')).toBe('冰缓')
  })

  it('术语整串覆盖优先于 opencc（tw→cn）', () => {
    const c = new Converter(fakeOpencc, [{ en: 'X', tw: '知識卷軸', cn: '知识卷轴' }])
    // opencc 不认识“識/軸”这里，但术语整串命中直接给官方译名
    expect(c.convert('知識卷軸')).toBe('知识卷轴')
  })

  it('tw==cn 的术语不建覆盖（走 opencc）', () => {
    const c = new Converter(fakeOpencc, [{ en: 'Y', tw: '增幅石', cn: '增幅石' }])
    expect(c.convert('增幅石')).toBe('增幅石')
  })

  it('空串直接返回', () => {
    expect(new Converter(fakeOpencc, []).convert('')).toBe('')
  })
})

describe('convertWithCache', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'l10n-cache-test-'))
  })
  afterEach(() => {
    if (dir && existsSync(dir)) rmSync(dir, { recursive: true, force: true })
  })

  it('首次转换写缓存，二次命中缓存', () => {
    const c = new Converter(fakeOpencc, [])
    const m1 = convertWithCache(c, ['冰緩', '獲得'], dir, 'hash123', 'mods')
    expect(m1).toEqual({ 冰緩: '冰缓', 獲得: '获得' })
    expect(existsSync(join(dir, 'l10n-cache', 'hash123'.slice(0, 16), 'mods.json'))).toBe(true)

    // 二次：即使换个会“坏掉”的转换函数，命中缓存也返回原结果
    const broken = new Converter(() => 'WRONG', [])
    const m2 = convertWithCache(broken, ['冰緩'], dir, 'hash123', 'mods')
    expect(m2['冰緩']).toBe('冰缓') // 命中缓存，未调用 broken
  })

  it('不同 indexHash 隔离缓存', () => {
    const c = new Converter(fakeOpencc, [])
    convertWithCache(c, ['冰緩'], dir, 'AAAA', 'mods')
    expect(readCacheMap(dir, 'BBBB', 'mods')).toEqual({}) // 另一 hash 空
  })
})
