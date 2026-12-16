/**
 * 数字范围正则单测：以 ^regex$ 全匹配验证数学正确性（穷举 0..1200 边界）
 * 覆盖 ≥N / 区间 / round10，重点边界 0 / 9 / 10 / 99 / 100 / 999
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { numberGte, numberRange } from '@shared/regex-tool/number'

/** 用 ^regex$ 全串匹配判断某整数是否命中（数学语义验证） */
function matches(regex: string, n: number): boolean {
  if (regex === '') return true // 空片段视为无约束（全命中）
  return new RegExp(`^(?:${regex})$`).test(String(n))
}

describe('numberGte（≥N）', () => {
  it('n<=0 无约束返回空串', () => {
    expect(numberGte(0)).toBe('')
    expect(numberGte(-5)).toBe('')
  })

  // ≥N 仅支持 1-3 位数（值域 0..999，与竞品一致），穷举该域全匹配
  it.each([1, 5, 9, 10, 45, 50, 90, 99, 100, 250, 500, 999])(
    '≥%i：穷举 0..999 全匹配正确',
    (threshold) => {
      const re = numberGte(threshold)
      for (let n = 0; n <= 999; n++) {
        expect(matches(re, n)).toBe(n >= threshold)
      }
    }
  )

  it('round10 向下取整阈值（45→≥40）', () => {
    const re = numberGte(45, true)
    expect(matches(re, 39)).toBe(false)
    expect(matches(re, 40)).toBe(true)
    expect(matches(re, 44)).toBe(true)
  })

  it('通配数字位严格使用 \\d，非锚定行中不误配 "5%" 或 "5 "', () => {
    const re = new RegExp(numberGte(50))
    expect(re.test('5%')).toBe(false)
    expect(re.test('Quality: +5%')).toBe(false)
    expect(re.test('Quality: +50%')).toBe(true)
  })
})

describe('numberRange（[min,max]）', () => {
  it('非法入参返回空串', () => {
    expect(numberRange(50, 10)).toBe('') // min>max
    expect(numberRange(-1, 10)).toBe('') // 越下界
    expect(numberRange(0, 1000)).toBe('') // 越上界
  })

  it('单值区间返回该数字', () => {
    expect(numberRange(42, 42)).toBe('42')
  })

  it.each([
    [0, 9],
    [0, 10],
    [0, 99],
    [0, 100],
    [0, 999],
    [5, 15],
    [9, 10],
    [10, 99],
    [10, 100],
    [95, 105],
    [99, 100],
    [100, 999],
    [100, 250],
    [123, 456],
    [200, 899],
    [7, 777]
  ])('区间 [%i,%i]：穷举 0..1050 全匹配正确', (lo, hi) => {
    const re = numberRange(lo, hi)
    for (let n = 0; n <= 1050; n++) {
      expect(matches(re, n)).toBe(n >= lo && n <= hi)
    }
  })

  it('round10 min/max 各向下取整（[45,88]→[40,80]）', () => {
    const re = numberRange(45, 88, true)
    expect(matches(re, 39)).toBe(false)
    expect(matches(re, 40)).toBe(true)
    expect(matches(re, 80)).toBe(true)
    expect(matches(re, 81)).toBe(false)
  })
})
