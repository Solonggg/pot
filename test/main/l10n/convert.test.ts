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

describe('Converter 用户校准层', () => {
  it('userMap 整串命中优先于 terms 与 opencc', () => {
    // 同一 key '冰緩' 三层都可命中：用户层最高。
    const c = new Converter(
      fakeOpencc,
      [{ en: 'X', tw: '冰緩', cn: '术语缓' }],
      new Map([['冰緩', '用户缓']])
    )
    expect(c.convert('冰緩')).toBe('用户缓')
  })

  it('恒等模式只应用 userMap（en→tw 整串命中，未命中原样返回）', () => {
    // 未开简中化时 generatePlan 用恒等函数 + 空术语 + userMap；模拟该场景。
    const c = new Converter((s) => s, [], new Map([['Increased Attack Speed', '提高攻擊速度']]))
    expect(c.convert('Increased Attack Speed')).toBe('提高攻擊速度') // 命中
    expect(c.convert('Unmatched English')).toBe('Unmatched English') // 未命中 → 恒等原样
  })

  it('userMap 未命中时回落 terms / opencc', () => {
    const c = new Converter(
      fakeOpencc,
      [{ en: 'Y', tw: '知識', cn: '知识' }],
      new Map([['其他', '别的']])
    )
    expect(c.convert('知識')).toBe('知识') // 术语命中
    expect(c.convert('冰緩')).toBe('冰缓') // opencc 字级
  })

  it('缺省无 userMap（第三参不传）行为不变', () => {
    const c = new Converter(fakeOpencc, [{ en: 'Z', tw: '知識', cn: '知识' }])
    expect(c.convert('知識')).toBe('知识')
    expect(c.convert('冰緩')).toBe('冰缓')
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
