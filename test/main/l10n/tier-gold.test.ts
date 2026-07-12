/**
 * T1 tier 推导 + 金色标记单测（合成 fixture）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { parseDat, type StringColumn } from '../../../src/main/l10n/datc64'
import {
  deriveT1StatRanges,
  wrapGold,
  GOLD_RGB,
  MODS_COLS
} from '../../../src/main/l10n/tier-gold'
import { buildModsFixture } from './fixtures/build-mods'

const NAME: StringColumn = { name: 'Name', offset: 98 }

describe('deriveT1StatRanges', () => {
  it('同 family 内不同 stat 组合分别按独立梯度取 T1', () => {
    const buf = buildModsFixture([
      {
        name: 'Flame T2', level: 50, domain: 1, gen: 1, families: [10],
        stats: [{ id: 100, min: 30, max: 42 }, { id: 101, min: 45, max: 60 }]
      },
      {
        name: 'Flame T1', level: 70, domain: 1, gen: 1, families: [10],
        stats: [{ id: 100, min: 43, max: 55 }, { id: 101, min: 61, max: 68 }]
      },
      {
        name: 'Lightning T2', level: 52, domain: 1, gen: 1, families: [10],
        stats: [{ id: 200, min: 3, max: 10 }, { id: 201, min: 30, max: 50 }]
      },
      {
        name: 'Lightning T1', level: 72, domain: 1, gen: 1, families: [10],
        stats: [{ id: 200, min: 4, max: 12 }, { id: 201, min: 51, max: 108 }]
      }
    ])

    const ranges = deriveT1StatRanges(parseDat(buf), NAME, new Map([
      [100, 'attack_minimum_added_fire_damage'],
      [101, 'attack_maximum_added_fire_damage'],
      [200, 'attack_minimum_added_lightning_damage'],
      [201, 'attack_maximum_added_lightning_damage']
    ]))

    expect(ranges).toEqual([
      {
        row: 1,
        statIds: ['attack_minimum_added_fire_damage', 'attack_maximum_added_fire_damage'],
        ranges: [{ min: 43, max: 55 }, { min: 61, max: 68 }]
      },
      {
        row: 3,
        statIds: ['attack_minimum_added_lightning_damage', 'attack_maximum_added_lightning_damage'],
        ranges: [{ min: 4, max: 12 }, { min: 51, max: 108 }]
      }
    ])
  })

  it('跳过无 stat、未知 stat 与空名称行', () => {
    const buf = buildModsFixture([
      { name: 'No stats', level: 90, domain: 1, gen: 1, families: [1] },
      { name: 'Unknown', level: 80, domain: 1, gen: 1, families: [2], stats: [{ id: 999, min: 1, max: 2 }] },
      { name: '', level: 70, domain: 1, gen: 1, families: [3], stats: [{ id: 100, min: 1, max: 2 }] }
    ])
    expect(deriveT1StatRanges(parseDat(buf), NAME, new Map([[100, 'known']]))).toEqual([])
  })

  it('单例 mod 不视为可判阶梯度', () => {
    const buf = buildModsFixture([
      {
        name: 'Unique-only effect', level: 80, domain: 1, gen: 1, families: [9],
        stats: [{ id: 100, min: 20, max: 20 }]
      }
    ])
    expect(deriveT1StatRanges(parseDat(buf), NAME, new Map([[100, 'single_stat']]))).toEqual([])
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
    expect(MODS_COLS).toEqual({
      level: 26,
      domain: 94,
      generationType: 106,
      families: 110,
      stats: [30, 46, 62, 78],
      statValues: [126, 134, 142, 150]
    })
  })
})
