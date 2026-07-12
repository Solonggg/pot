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
  const { r, g, b } = GOLD_RGB
  const OPEN = `<rgb(${r},${g},${b})>{`

  /** 剥除所有 <rgb(...)>{...} 标记，还原原文本。 */
  function stripGold(marked: string): string {
    return marked.replace(/<rgb\(\d+,\d+,\d+\)>\{([^{}]*)\}/g, '$1')
  }

  /** 取出所有 <rgb(...)>{...} 标记体，供“体内无花括号”断言。 */
  function markupBodies(marked: string): string[] {
    return [...marked.matchAll(/<rgb\(\d+,\d+,\d+\)>\{([^{}]*)\}/g)].map((m) => m[1])
  }

  it('纯文本整段染色（行为不变）', () => {
    expect(wrapGold('魔镜', true)).toBe(`${OPEN}魔镜}`)
  })
  it('降级星标', () => {
    expect(wrapGold('魔镜', false)).toBe('★魔镜')
  })
  it('中段占位符切段染色：附加{0}至{1}物理傷害', () => {
    expect(wrapGold('附加{0}至{1}物理傷害', true)).toBe(
      `${OPEN}附加}{0}${OPEN}至}{1}${OPEN}物理傷害}`
    )
  })
  it('开头占位符 + 冒号格式：{0:+d}%暴擊率', () => {
    expect(wrapGold('{0:+d}%暴擊率', true)).toBe(`{0:+d}${OPEN}%暴擊率}`)
  })
  it('末尾占位符不产出空标记：傷害{0}', () => {
    expect(wrapGold('傷害{0}', true)).toBe(`${OPEN}傷害}{0}`)
  })
  it('连续占位符不产出空标记：{0}{1}', () => {
    expect(wrapGold('{0}{1}', true)).toBe('{0}{1}')
  })
  it('纯占位符：{0}', () => {
    expect(wrapGold('{0}', true)).toBe('{0}')
  })
  it('空文本不产出空标记', () => {
    expect(wrapGold('', true)).toBe('')
  })
  it('方括号替换 token 保留在标记体内：[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害', () => {
    expect(wrapGold('[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害', true)).toBe(
      `${OPEN}[Attack|攻擊]附加}{0}${OPEN}至}{1}${OPEN}[Fire|火焰]傷害}`
    )
  })

  it('性质：剥除标记后逐字等于原文本', () => {
    for (const text of [
      '魔镜',
      '附加{0}至{1}物理傷害',
      '{0:+d}%暴擊率',
      '傷害{0}',
      '{0}{1}',
      '{0}',
      '',
      '[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害'
    ]) {
      expect(stripGold(wrapGold(text, true))).toBe(text)
    }
  })
  it('性质：每个 rgb 标记体内不含花括号', () => {
    for (const text of [
      '附加{0}至{1}物理傷害',
      '{0:+d}%暴擊率',
      '傷害{0}',
      '[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害'
    ]) {
      const marked = wrapGold(text, true)
      for (const body of markupBodies(marked)) {
        expect(body).not.toMatch(/[{}]/)
      }
      // 不残留空标记
      expect(marked).not.toContain(`${OPEN}}`)
    }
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
