import { describe, expect, it } from 'vitest'
import {
  buildTierGoldOverrideText,
  injectTierGoldText
} from '../../../src/main/l10n/csd-tier-mark'
import type { TierStatRange } from '../../../src/main/l10n/tier-mark'

const FIRE_T1: TierStatRange = {
  row: 10,
  tier: 1,
  statIds: ['attack_minimum_added_fire_damage', 'attack_maximum_added_fire_damage'],
  ranges: [{ min: 43, max: 55 }, { min: 61, max: 68 }]
}

const FIRE_T2: TierStatRange = {
  row: 9,
  tier: 2,
  statIds: ['attack_minimum_added_fire_damage', 'attack_maximum_added_fire_damage'],
  ranges: [{ min: 30, max: 42 }, { min: 45, max: 60 }]
}

const FIRE_CSD = [
  'description',
  '\t2 attack_minimum_added_fire_damage attack_maximum_added_fire_damage',
  '\t1',
  '\t\t# # "Adds {0} to {1} [Fire] damage to [Attack|Attacks]"',
  '\tlang "Traditional Chinese"',
  '\t1',
  '\t\t# # "[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害"',
  '\tlang "Simplified Chinese"',
  '\t1',
  '\t\t# # "[Attack|攻击]附加 {0} - {1} 基础[Fire|火焰]伤害"',
  ''
].join('\r\n')

/** 数值亮青 / 角标暗青开标签（与 tier-mark.ts GOLD_RGB / BADGE_RGB 对应）。 */
const NUM = '<rgb(64,226,180)>'
const BADGE = '<rgb(42,156,134)>'
/** 数值占位符染青。 */
const n = (ph: string): string => `${NUM}{{${ph}}}`
/** 阶级角标 T¹ / T²。 */
const b1 = `${BADGE}{{T¹}}`
const b2 = `${BADGE}{{T²}}`

describe('injectTierGoldText', () => {
  it('分类 CSD 只保留命中块并 include 官方基础表', () => {
    const unrelated = [
      'description',
      '\t1 unrelated_stat',
      '\tlang "Traditional Chinese"',
      '\t1',
      '\t\t# "無關{0}"',
      ''
    ].join('\r\n')
    const result = buildTierGoldOverrideText(
      `${FIRE_CSD}${unrelated}`,
      [FIRE_T1],
      true,
      new Set([1])
    )
    expect(result.injected).toBe(1)
    expect(result.text).toMatch(/^include "Data\/StatDescriptions\/stat_descriptions\.csd"/)
    expect(result.text).toContain('attack_minimum_added_fire_damage')
    expect(result.text).not.toContain('unrelated_stat')
    expect(result.text.length).toBeLessThan(
      injectTierGoldText(`${FIRE_CSD}${unrelated}`, [FIRE_T1], true).text.length
    )
  })

  it('在繁中默认规则前插入 T1 精确范围金色规则', () => {
    const result = injectTierGoldText(FIRE_CSD, [FIRE_T1], true)

    expect(result.injected).toBe(1)
    // 数值染青 + 首数值后角标 T¹，正文其余原样（保持引擎来源色）
    expect(result.text).toContain(
      `\t2\r\n\t\t43|55 61|68 "[Attack|攻擊]附加${n('{0}')}${b1}至${n('{1}')}[Fire|火焰]傷害"\r\n` +
      '\t\t# # "[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害"'
    )
    // 简中行未被注入染色（原样保留）
    expect(result.text).not.toContain('[Attack|攻击]附加 <rgb')
    expect(result.text).toContain('\t\t# # "[Attack|攻击]附加 {0} - {1} 基础[Fire|火焰]伤害"')
  })

  it('低阶数值不落入生成的 T1 条件', () => {
    const result = injectTierGoldText(FIRE_CSD, [FIRE_T1], true)
    expect(result.text).toContain('43|55 61|68')
    expect(result.text).not.toContain('30|42 45|60')
  })

  it('description 只含复合词缀第二 stat 时不重复打点', () => {
    const content = [
      'description',
      '\t1 attack_maximum_added_fire_damage',
      '\t1',
      '\t\t# "Maximum fire {0}"',
      '\tlang "Traditional Chinese"',
      '\t1',
      '\t\t# "最大火焰{0}"',
      ''
    ].join('\n')
    const result = injectTierGoldText(content, [FIRE_T1], true)
    expect(result.injected).toBe(0)
    expect(result.text).toBe(content)
  })

  it('重复 stat 按出现顺序消费各自区间', () => {
    const content = [
      'description',
      '\t2 repeated_stat repeated_stat',
      '\tlang "Traditional Chinese"',
      '\t1',
      '\t\t# # "区间{0}至{1}"',
      ''
    ].join('\n')
    const candidate: TierStatRange = {
      row: 11,
      tier: 1,
      statIds: ['repeated_stat', 'repeated_stat'],
      ranges: [{ min: 10, max: 20 }, { min: 30, max: 40 }]
    }
    expect(injectTierGoldText(content, [candidate], true).text).toContain(
      `\t\t10|20 30|40 "区间${n('{0}')}${b1}至${n('{1}')}"`
    )
  })

  it('多分支描述对每个覆盖分支各注入一条（放行位继承各分支原条件）', () => {
    // 武器物理% 描述带 no_physical 标志位：分支 0（正常武器）与分支 1（无物理武器）。
    // 旧实现只克隆首条分支 → 注入行放行位恒 '1'，正常武器（值 0）永远匹配不上。
    const content = [
      'description',
      '\t2 local_physical_damage_+% local_weapon_no_physical_damage',
      '\tlang "Traditional Chinese"',
      '\t2',
      '\t\t# 1 "無物理{0}%"',
      '\t\t# 0 "物理提高{0}%"',
      ''
    ].join('\n')
    const merciless: TierStatRange = {
      row: 12,
      tier: 1,
      statIds: ['local_physical_damage_+%'],
      ranges: [{ min: 170, max: 179 }]
    }
    const result = injectTierGoldText(content, [merciless], true)
    expect(result.injected).toBe(2)
    expect(result.text).toContain(`\t\t170|179 1 "無物理${n('{0}')}${b1}%"`)
    expect(result.text).toContain(`\t\t170|179 0 "物理提高${n('{0}')}${b1}%"`)
  })

  it('T2 用上标 T²，且 T1 规则排在 T2 之前（首条命中优先）', () => {
    // 故意乱序传入（T2 在前），验证注入内部按 tier 排序
    const result = injectTierGoldText(FIRE_CSD, [FIRE_T2, FIRE_T1], true)
    expect(result.injected).toBe(2)
    const t1Line = `\t\t43|55 61|68 "[Attack|攻擊]附加${n('{0}')}${b1}至${n('{1}')}[Fire|火焰]傷害"`
    const t2Line = `\t\t30|42 45|60 "[Attack|攻擊]附加${n('{0}')}${b2}至${n('{1}')}[Fire|火焰]傷害"`
    expect(result.text).toContain(t1Line)
    expect(result.text).toContain(t2Line)
    expect(result.text.indexOf(t1Line)).toBeLessThan(result.text.indexOf(t2Line))
  })

  it('相同条件去重，重复执行保持幂等', () => {
    const first = injectTierGoldText(FIRE_CSD, [FIRE_T1, FIRE_T1], true)
    const second = injectTierGoldText(first.text, [FIRE_T1], true)
    expect(first.injected).toBe(1)
    expect(second.injected).toBe(0)
    expect(second.text).toBe(first.text)
  })

  it('原规则不能同时覆盖 T1 区间两端时保守跳过', () => {
    const content = FIRE_CSD.replace(
      '\t\t# # "[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害"',
      '\t\t1|45 # "低值{0}-{1}"\r\n\t\t46|# # "高值{0}-{1}"'
    ).replace('\tlang "Traditional Chinese"\r\n\t1', '\tlang "Traditional Chinese"\r\n\t2')
    const result = injectTierGoldText(content, [FIRE_T1], true)
    expect(result.injected).toBe(0)
    expect(result.text).toBe(content)
  })

  it('没有繁中段或 stat 不匹配时保持原文', () => {
    const noTw = FIRE_CSD.replace(/\r\n\tlang "Traditional Chinese"[\s\S]*?(?=\r\n\tlang "Simplified Chinese")/, '')
    expect(injectTierGoldText(noTw, [FIRE_T1], true).text).toBe(noTw)
    const other = { ...FIRE_T1, statIds: ['other_stat'] }
    expect(injectTierGoldText(FIRE_CSD, [other], true).text).toBe(FIRE_CSD)
  })

  it('复合三行只在首 stat 所在行打一次点', () => {
    const content = [
      'description', '\t1 evasion', '\tlang "Traditional Chinese"', '\t1', '\t\t# "+{0}閃避值"',
      'description', '\t1 energy_shield', '\tlang "Traditional Chinese"', '\t1', '\t\t# "+{0}能量護盾"',
      'description', '\t1 evasion_es_percent', '\tlang "Traditional Chinese"', '\t1', '\t\t# "增加{0}%閃避和能量護盾"', ''
    ].join('\n')
    const compound: TierStatRange = {
      row: 20,
      tier: 1,
      statIds: ['evasion', 'energy_shield', 'evasion_es_percent'],
      ranges: [{ min: 30, max: 39 }, { min: 11, max: 12 }, { min: 33, max: 38 }]
    }
    const result = injectTierGoldText(content, [compound], true)
    expect(result.injected).toBe(1)
    expect(result.text).toContain(`30|39 "+${n('{0}')}${b1}閃避值"`)
    // 能量護盾行、百分比行均未被打角标（复合词缀只标首 stat 行）
    expect(result.text).not.toContain(`${b1}能量護盾`)
    expect(result.text).not.toContain('增加<rgb')
  })

  it('不同阶重叠矩形按每个数值维度裁剪', () => {
    const conflict: TierStatRange = {
      row: 8,
      tier: 3,
      statIds: FIRE_T1.statIds,
      ranges: [{ min: 50, max: 52 }, { min: 65, max: 66 }]
    }
    const result = injectTierGoldText(FIRE_CSD, [FIRE_T1, conflict], true, new Set([1]))
    // 注入行引号后为正文 [Attack…；用「区间 token + " + 正文起始」定位裁剪出的分片
    expect(result.text).not.toContain('43|55 61|68 "[Attack')
    expect(result.text).toContain('43|49 61|68 "[Attack')
    expect(result.text).toContain('53|55 61|68 "[Attack')
    expect(result.text).toContain('50|52 61|64 "[Attack')
    expect(result.text).toContain('50|52 67|68 "[Attack')
  })

  it('保留 conditions 后、引号前的限制 token', () => {
    const content = FIRE_CSD.replace(
      '\t\t# # "[Attack|攻擊]',
      '\t\t# # reminderstring 7 "[Attack|攻擊]'
    )
    const result = injectTierGoldText(content, [FIRE_T1], true)
    expect(result.text).toContain('43|55 61|68 reminderstring 7 "[Attack')
  })
})
