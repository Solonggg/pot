/**
 * 职业下拉过滤单测：仅列有底图的 8 个 PoE2 职业、默认 Monk、保留原 classIndex。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import type { TreePayload } from '../../../src/shared/trees'
import { poe2ClassOptions, defaultClassIndex } from '../../../src/renderer/src/components/tree/classFilter'

/** 构造最小 payload：给定 [英文名, 是否有底图] 列表。 */
function makePayload(defs: Array<[string, boolean]>): TreePayload {
  const spriteAssets: Record<string, { json: string; image: string }> = {}
  const classes = defs.map(([en, hasBg]) => {
    if (hasBg) spriteAssets[`background-${en.toLowerCase()}`] = { json: 'x.json', image: 'x.webp' }
    return {
      name: { en, cn: en, tw: en },
      base_str: 0,
      base_dex: 0,
      base_int: 0,
      ascendancies: []
    }
  })
  return {
    classes,
    groups: {},
    nodes: {},
    constants: { skillsPerOrbit: [], orbitRadii: [] },
    points: { totalPoints: 100, ascendancyPoints: 8 },
    jewelSlots: [],
    min_x: 0,
    min_y: 0,
    max_x: 0,
    max_y: 0,
    imageZoomLevels: [],
    spriteAssets
  }
}

// 官方 12 项顺序（4 个 PoE1 遗留无底图）。
const FULL: Array<[string, boolean]> = [
  ['Marauder', false],
  ['Witch', true],
  ['Ranger', true],
  ['Duelist', false],
  ['Shadow', false],
  ['Templar', false],
  ['Warrior', true],
  ['Sorceress', true],
  ['Huntress', true],
  ['Mercenary', true],
  ['Monk', true],
  ['Druid', true]
]

describe('poe2ClassOptions', () => {
  it('仅列 8 个有底图的 PoE2 职业', () => {
    const opts = poe2ClassOptions(makePayload(FULL), 'cn')
    expect(opts).toHaveLength(8)
    expect(opts.map((o) => o.label)).toEqual([
      'Witch',
      'Ranger',
      'Warrior',
      'Sorceress',
      'Huntress',
      'Mercenary',
      'Monk',
      'Druid'
    ])
  })

  it('value 为原 classIndex（不重排），排除 PoE1 遗留索引', () => {
    const opts = poe2ClassOptions(makePayload(FULL), 'en')
    expect(opts.map((o) => o.value)).toEqual(['1', '2', '6', '7', '8', '9', '10', '11'])
  })

  it('无底图职业全被排除', () => {
    const opts = poe2ClassOptions(makePayload([['Marauder', false], ['Duelist', false]]), 'en')
    expect(opts).toHaveLength(0)
  })
})

describe('defaultClassIndex', () => {
  it('默认选 Monk（原索引 10）', () => {
    expect(defaultClassIndex(makePayload(FULL))).toBe(10)
  })

  it('Monk 缺失时回退首个 PoE2 职业', () => {
    const opts: Array<[string, boolean]> = [
      ['Marauder', false],
      ['Witch', true],
      ['Ranger', true]
    ]
    expect(defaultClassIndex(makePayload(opts))).toBe(1)
  })

  it('无任何 PoE2 职业时回退 0', () => {
    expect(defaultClassIndex(makePayload([['Marauder', false]]))).toBe(0)
  })
})
