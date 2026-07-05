/**
 * T1 tier 推导 + 金色标记单测（合成 fixture）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { parseDat, type StringColumn } from '../../../src/main/l10n/datc64'
import { deriveT1Rows, wrapGold, GOLD_RGB, MODS_COLS } from '../../../src/main/l10n/tier-gold'
import { buildModsFixture } from './fixtures/build-mods'

const NAME: StringColumn = { name: 'Name', offset: 98 }

describe('deriveT1Rows', () => {
  it('同梯度（Domain/Gen/Family 相同）内最高 Level 判为 T1', () => {
    // 三行同家族 147：Level 1/11/46 → 只有 Level46 那行是 T1。
    const buf = buildModsFixture([
      { name: 'of the Brute', level: 1, domain: 1, gen: 2, families: [147] },
      { name: 'of the Wrestler', level: 11, domain: 1, gen: 2, families: [147] },
      { name: 'of the Titan', level: 46, domain: 1, gen: 2, families: [147] }
    ])
    const t1 = deriveT1Rows(parseDat(buf), NAME)
    expect(t1).toEqual(new Set([2]))
  })

  it('不同家族各自成梯度，各取最高档', () => {
    const buf = buildModsFixture([
      { name: 'A1', level: 1, domain: 1, gen: 1, families: [1] },
      { name: 'A2', level: 60, domain: 1, gen: 1, families: [1] }, // T1 of fam1
      { name: 'B1', level: 5, domain: 1, gen: 1, families: [2] }, // 唯一 → T1 of fam2
      { name: 'B0', level: 5, domain: 1, gen: 2, families: [2] } // 不同 gen → 独立梯度 → T1
    ])
    const t1 = deriveT1Rows(parseDat(buf), NAME)
    expect(t1).toEqual(new Set([1, 2, 3]))
  })

  it('无名字的行不参与（不金色）', () => {
    const buf = buildModsFixture([
      { name: '', level: 99, domain: 1, gen: 1, families: [1] },
      { name: 'Named', level: 10, domain: 1, gen: 1, families: [1] }
    ])
    const t1 = deriveT1Rows(parseDat(buf), NAME)
    expect(t1).toEqual(new Set([1])) // 空名的 99 级不算，Named 成唯一 → T1
  })

  it('同 Level 并列均判 T1', () => {
    const buf = buildModsFixture([
      { name: 'X', level: 50, domain: 1, gen: 1, families: [1] },
      { name: 'Y', level: 50, domain: 1, gen: 1, families: [1] }
    ])
    expect(deriveT1Rows(parseDat(buf), NAME)).toEqual(new Set([0, 1]))
  })
})

describe('wrapGold', () => {
  it('rgb 语法（P1 实测支持）', () => {
    const { r, g, b } = GOLD_RGB
    expect(wrapGold('魔镜', true)).toBe(`<rgb(${r},${g},${b})>{魔镜}`)
  })
  it('降级星标', () => {
    expect(wrapGold('魔镜', false)).toBe('★魔镜')
  })
})

describe('MODS_COLS 常量', () => {
  it('列偏移与 datc64 头注校准值一致', () => {
    expect(MODS_COLS).toEqual({ level: 26, domain: 94, generationType: 106, families: 110 })
  })
})
