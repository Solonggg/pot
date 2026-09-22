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
  BADGE_RGB,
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
  const NUM = `<rgb(${GOLD_RGB.r},${GOLD_RGB.g},${GOLD_RGB.b})>` // 数值亮青开标签
  const BADGE = `<rgb(${BADGE_RGB.r},${BADGE_RGB.g},${BADGE_RGB.b})>` // 角标暗青开标签
  /** 数值占位符染青：<rgb(数值)>{{占位符}}（三连括号 {{{0}}} 边界安全）。 */
  const num = (ph: string): string => `${NUM}{{${ph}}}`
  /** 阶级角标：<rgb(角标)>{{T¹}}（tier 2 为 T²）。 */
  const badge = (tier: number): string => `${BADGE}{{T${tier === 2 ? '²' : '¹'}}}`

  it('无占位符纯文本行退回行首角标', () => {
    expect(wrapGold('魔镜', true)).toBe(`${badge(1)} 魔镜`)
    expect(wrapGold('魔镜', true, 2)).toBe(`${badge(2)} 魔镜`)
  })
  it('降级：无颜色标签，仅纯文本角标', () => {
    expect(wrapGold('魔镜', false)).toBe('T¹ 魔镜')
    expect(wrapGold('傷害{0}', false)).toBe('傷害{0}T¹')
    expect(wrapGold('傷害{0}', false, 2)).toBe('傷害{0}T²')
  })
  it('数值染青，首数值后紧跟角标，正文原样：附加{0}至{1}物理傷害', () => {
    expect(wrapGold('附加{0}至{1}物理傷害', true)).toBe(
      `附加${num('{0}')}${badge(1)}至${num('{1}')}物理傷害`
    )
    // 复合词缀多数值只标一次角标
    expect(wrapGold('附加{0}至{1}物理傷害', true).match(/T[¹²]/g)).toHaveLength(1)
    // 第二个占位符只染青、不带角标
    expect(wrapGold('附加{0}至{1}物理傷害', true)).toContain(`至${num('{1}')}物理`)
  })
  it('冒号格式占位符整体染青：{0:+d}%暴擊率', () => {
    expect(wrapGold('{0:+d}%暴擊率', true)).toBe(`${num('{0:+d}')}${badge(1)}%暴擊率`)
  })
  it('占位符结尾产出三连括号 {{{0}}}（边界安全），角标收尾：傷害{0}', () => {
    expect(wrapGold('傷害{0}', true)).toBe(`傷害${num('{0}')}${badge(1)}`)
    expect(wrapGold('傷害{0}', true)).toContain('{{{0}}}')
    expect(wrapGold('傷害{0}', true)).not.toContain('{{{{') // 无非法四连括号
  })
  it('T2 用上标 T²', () => {
    expect(wrapGold('火焰抗性+{0}%', true, 2)).toBe(`火焰抗性+${num('{0}')}${badge(2)}%`)
  })
  it('方括号替换 token 原样保留：[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害', () => {
    expect(wrapGold('[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害', true)).toBe(
      `[Attack|攻擊]附加${num('{0}')}${badge(1)}至${num('{1}')}[Fire|火焰]傷害`
    )
  })

  it('性质：移除本函数新增 markup 后逐字还原原文（正文零改动 → 来源色不被覆盖）', () => {
    const rgbLiteral = (tag: string): string => tag.replace(/[()]/g, '\\$&')
    const stripBadge = new RegExp(`${rgbLiteral(BADGE)}\\{\\{T[¹²]\\}\\} ?`, 'g')
    const stripNumOpen = new RegExp(rgbLiteral(NUM), 'g')
    const strip = (s: string): string =>
      s
        .replace(stripBadge, '') // 删角标（含行首角标形态的尾随空格）
        .replace(stripNumOpen, '') // 删数值开标签
        .replace(/\{\{(\{\d+(?::[^}]*)?\})\}\}/g, '$1') // 数值占位符脱外层双花括号
    for (const text of [
      '魔镜',
      '附加{0}至{1}物理傷害',
      '{0:+d}%暴擊率',
      '傷害{0}',
      '獲得等同{0}%閃避值的偏斜值',
      '額外火焰傷害',
      '[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害'
    ]) {
      expect(strip(wrapGold(text, true))).toBe(text)
      expect(strip(wrapGold(text, true, 2))).toBe(text)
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
