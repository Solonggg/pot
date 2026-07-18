/**
 * T1 tier 推导 + 金色标记单测（合成 fixture）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { parseDat, type StringColumn } from '../../../src/main/l10n/datc64'
import {
  deriveTierStatRanges,
  wrapGold,
  GOLD_RGB,
  MODS_COLS
} from '../../../src/main/l10n/tier-mark'
import { buildModsFixture } from './fixtures/build-mods'

const NAME: StringColumn = { name: 'Name', offset: 98 }

describe('deriveTierStatRanges', () => {
  it('同 family 内不同 stat 组合分别按独立梯度取 T1/T2', () => {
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

    const ranges = deriveTierStatRanges(parseDat(buf), NAME, new Map([
      [100, 'attack_minimum_added_fire_damage'],
      [101, 'attack_maximum_added_fire_damage'],
      [200, 'attack_minimum_added_lightning_damage'],
      [201, 'attack_maximum_added_lightning_damage']
    ]))

    expect(ranges).toEqual([
      {
        row: 0,
        tier: 2,
        statIds: ['attack_minimum_added_fire_damage', 'attack_maximum_added_fire_damage'],
        ranges: [{ min: 30, max: 42 }, { min: 45, max: 60 }]
      },
      {
        row: 1,
        tier: 1,
        statIds: ['attack_minimum_added_fire_damage', 'attack_maximum_added_fire_damage'],
        ranges: [{ min: 43, max: 55 }, { min: 61, max: 68 }]
      },
      {
        row: 2,
        tier: 2,
        statIds: ['attack_minimum_added_lightning_damage', 'attack_maximum_added_lightning_damage'],
        ranges: [{ min: 3, max: 10 }, { min: 30, max: 50 }]
      },
      {
        row: 3,
        tier: 1,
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
    expect(deriveTierStatRanges(parseDat(buf), NAME, new Map([[100, 'known']]))).toEqual([])
  })

  it('精华等特殊来源行（Id 词干不同）不劫持掉落梯度的 T1', () => {
    const buf = buildModsFixture([
      {
        id: 'SpellAddedFireDamage8', name: 'Flaming T2', level: 60, domain: 1, gen: 1, families: [7],
        stats: [{ id: 100, min: 40, max: 50 }]
      },
      {
        id: 'SpellAddedFireDamage9', name: 'Cremating', level: 74, domain: 1, gen: 1, families: [7],
        stats: [{ id: 100, min: 53, max: 66 }]
      },
      {
        // 精华专属行 Level 更高，但词干不同 → 独立单行梯度，被 ≥2 行过滤器排除
        id: 'SpellAddedFireDamageEssence7', name: 'Essences', level: 80, domain: 1, gen: 1, families: [7],
        stats: [{ id: 100, min: 70, max: 80 }]
      }
    ])
    expect(deriveTierStatRanges(parseDat(buf), NAME, new Map([[100, 'spell_fire']]))).toEqual([
      { row: 0, tier: 2, statIds: ['spell_fire'], ranges: [{ min: 40, max: 50 }] },
      { row: 1, tier: 1, statIds: ['spell_fire'], ranges: [{ min: 53, max: 66 }] }
    ])
  })

  it('同 Level 平阶梯度按数值幅度取最高阶（晕眩回避型数据）', () => {
    const buf = buildModsFixture([
      { id: 'StunAvoidance1', name: 'of Composure', level: 1, domain: 1, gen: 2, families: [5], stats: [{ id: 100, min: 11, max: 13 }] },
      { id: 'StunAvoidance2', name: 'of Surefootedness', level: 1, domain: 1, gen: 2, families: [5], stats: [{ id: 100, min: 14, max: 16 }] },
      { id: 'StunAvoidance4', name: 'of Relentlessness', level: 1, domain: 1, gen: 2, families: [5], stats: [{ id: 100, min: 20, max: 22 }] }
    ])
    expect(deriveTierStatRanges(parseDat(buf), NAME, new Map([[100, 'stun_avoid']]))).toEqual([
      { row: 0, tier: 3, statIds: ['stun_avoid'], ranges: [{ min: 11, max: 13 }] },
      { row: 1, tier: 2, statIds: ['stun_avoid'], ranges: [{ min: 14, max: 16 }] },
      { row: 2, tier: 1, statIds: ['stun_avoid'], ranges: [{ min: 20, max: 22 }] }
    ])
  })

  it('单双手变体词干各自独立取 T1，互不顶替', () => {
    const buf = buildModsFixture([
      { id: 'SpellAddedColdDamage8', name: '1H T2', level: 60, domain: 1, gen: 1, families: [7], stats: [{ id: 100, min: 30, max: 40 }] },
      { id: 'SpellAddedColdDamage9', name: '1H T1', level: 74, domain: 1, gen: 1, families: [7], stats: [{ id: 100, min: 44, max: 54 }] },
      { id: 'SpellAddedColdDamageTwoHand8', name: '2H T2', level: 60, domain: 1, gen: 1, families: [7], stats: [{ id: 100, min: 45, max: 60 }] },
      { id: 'SpellAddedColdDamageTwoHand9', name: '2H T1', level: 74, domain: 1, gen: 1, families: [7], stats: [{ id: 100, min: 66, max: 82 }] }
    ])
    expect(deriveTierStatRanges(parseDat(buf), NAME, new Map([[100, 'spell_cold']]))).toEqual([
      { row: 0, tier: 2, statIds: ['spell_cold'], ranges: [{ min: 30, max: 40 }] },
      { row: 1, tier: 1, statIds: ['spell_cold'], ranges: [{ min: 44, max: 54 }] },
      { row: 2, tier: 2, statIds: ['spell_cold'], ranges: [{ min: 45, max: 60 }] },
      { row: 3, tier: 1, statIds: ['spell_cold'], ranges: [{ min: 66, max: 82 }] }
    ])
  })

  it('单阶家族在无区间冲突时也标 T1（游戏详情页同样显示阶层 1）', () => {
    const buf = buildModsFixture([
      {
        id: 'AbyssModExposureEffect', name: 'of Kurgal', level: 65, domain: 28, gen: 2, families: [9],
        stats: [{ id: 100, min: 10, max: 15 }]
      }
    ])
    expect(deriveTierStatRanges(parseDat(buf), NAME, new Map([[100, 'exposure_effect_+%']]))).toEqual([
      { row: 0, tier: 1, statIds: ['exposure_effect_+%'], ranges: [{ min: 10, max: 15 }] }
    ])
  })

  it('全部阶与单阶家族都返回，重叠由具体装备 CSD 注入阶段精确裁剪', () => {
    const buf = buildModsFixture([
      // 掉落梯度：T2 8..11 / T1 20..23
      { id: 'ChaosResist2', name: 'of Banishment', level: 30, domain: 1, gen: 2, families: [3], stats: [{ id: 100, min: 8, max: 11 }] },
      { id: 'ChaosResist5', name: 'of Exile', level: 68, domain: 1, gen: 2, families: [3], stats: [{ id: 100, min: 20, max: 23 }] },
      // 单阶宽区间特殊词缀 3..41 盖住掉落 T2 → 不得作为 T1 注入
      { id: 'ConvertedSoulHybridResistance1', name: 'of the Soul', level: 65, domain: 1, gen: 2, families: [4], stats: [{ id: 100, min: 3, max: 41 }] }
    ])
    expect(deriveTierStatRanges(parseDat(buf), NAME, new Map([[100, 'base_chaos_damage_resistance_%']]))).toEqual([
      { row: 0, tier: 2, statIds: ['base_chaos_damage_resistance_%'], ranges: [{ min: 8, max: 11 }] },
      { row: 1, tier: 1, statIds: ['base_chaos_damage_resistance_%'], ranges: [{ min: 20, max: 23 }] },
      { row: 2, tier: 1, statIds: ['base_chaos_damage_resistance_%'], ranges: [{ min: 3, max: 41 }] }
    ])
  })

  it('传入具体基底 tags 后按 SpawnWeight 首个命中项排阶', () => {
    const buf = buildModsFixture([
      { id: 'Pool1', name: 'High', level: 80, domain: 1, gen: 1, families: [1], stats: [{ id: 100, min: 90, max: 100 }], spawnWeights: [{ tag: 10, weight: 0 }, { tag: 20, weight: 100 }] },
      { id: 'Pool2', name: 'Mid', level: 60, domain: 1, gen: 1, families: [1], stats: [{ id: 100, min: 80, max: 89 }], spawnWeights: [{ tag: 10, weight: 100 }, { tag: 20, weight: 100 }] },
      { id: 'Pool3', name: 'Low', level: 40, domain: 1, gen: 1, families: [1], stats: [{ id: 100, min: 70, max: 79 }], spawnWeights: [{ tag: 10, weight: 100 }, { tag: 20, weight: 100 }] }
    ])
    const ranges = deriveTierStatRanges(parseDat(buf), NAME, new Map([[100, 'defence']]), new Set([10]))
    expect(ranges.map((r) => [r.row, r.tier])).toEqual([[1, 1], [2, 2]])
  })
})

describe('wrapGold', () => {
  const { r, g, b } = GOLD_RGB
  const TAG = `<rgb(${r},${g},${b})>`
  /** 行首青色小点记号：<rgb(...)>{{·}} 原文（正文体外原样，保持引擎来源色）。 */
  const HEAD = `${TAG}{{·}} `
  const marked = (text: string): string => `${HEAD}${text}`

  it('纯文本行首加记号', () => {
    expect(wrapGold('魔镜', true)).toBe(marked('魔镜'))
  })
  it('降级纯文本记号', () => {
    expect(wrapGold('魔镜', false)).toBe('·魔镜')
  })
  it('含占位符正文原样跟在体外：附加{0}至{1}物理傷害', () => {
    expect(wrapGold('附加{0}至{1}物理傷害', true)).toBe(marked('附加{0}至{1}物理傷害'))
    // 关键：不切段、不整行包裹——正文里不得出现任何新增花括号
    expect(wrapGold('附加{0}至{1}物理傷害', true)).not.toContain('}{0}')
  })
  it('冒号格式占位符原样：{0:+d}%暴擊率', () => {
    expect(wrapGold('{0:+d}%暴擊率', true)).toBe(marked('{0:+d}%暴擊率'))
  })
  it('占位符结尾不再产生三连括号（正文在体外）：傷害{0}', () => {
    expect(wrapGold('傷害{0}', true)).toBe(marked('傷害{0}'))
    expect(wrapGold('傷害{0}', true).endsWith('{0}')).toBe(true)
  })
  it('方括号替换 token 原样：[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害', () => {
    expect(wrapGold('[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害', true)).toBe(
      marked('[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害')
    )
  })

  it('性质：剥掉行首记号后逐字等于原文本（正文零改动 → 来源色不被覆盖）', () => {
    for (const text of [
      '魔镜',
      '附加{0}至{1}物理傷害',
      '{0:+d}%暴擊率',
      '傷害{0}',
      '獲得等同{0}%閃避值的偏斜值',
      '額外火焰傷害',
      '[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害'
    ]) {
      const m = wrapGold(text, true)
      expect(m.startsWith(HEAD)).toBe(true)
      expect(m.slice(HEAD.length)).toBe(text) // 剥记号还原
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
      statValues: [126, 134, 142, 150],
      spawnWeightTags: 158,
      spawnWeightValues: 661
    })
  })
})
