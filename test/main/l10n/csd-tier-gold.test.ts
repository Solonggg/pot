import { describe, expect, it } from 'vitest'
import { injectTierGoldText } from '../../../src/main/l10n/csd-tier-gold'
import type { T1StatRange } from '../../../src/main/l10n/tier-gold'

const FIRE_T1: T1StatRange = {
  row: 10,
  statIds: ['attack_minimum_added_fire_damage', 'attack_maximum_added_fire_damage'],
  ranges: [{ min: 43, max: 55 }, { min: 61, max: 68 }]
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

describe('injectTierGoldText', () => {
  it('在繁中默认规则前插入 T1 精确范围金色规则', () => {
    const result = injectTierGoldText(FIRE_CSD, [FIRE_T1], true)

    expect(result.injected).toBe(1)
    // csd 描述行 = 双花括号整句包裹，占位符原样留体内（<rgb(...)>{{原文}}）
    expect(result.text).toContain(
      '\t2\r\n\t\t43|55 61|68 "<rgb(170,158,120)>{{[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害}}"\r\n' +
      '\t\t# # "[Attack|攻擊]附加{0}至{1}[Fire|火焰]傷害"'
    )
    expect(result.text).not.toContain('<rgb(170,158,120)>{{[Attack|攻击]')
  })

  it('低阶数值不落入生成的 T1 条件', () => {
    const result = injectTierGoldText(FIRE_CSD, [FIRE_T1], true)
    expect(result.text).toContain('43|55 61|68')
    expect(result.text).not.toContain('30|42 45|60 "<rgb')
  })

  it('description 只使用 mod 的部分 stat 时按对应顺序生成条件', () => {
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
    // 占位符结尾 → {0}}} 三连括号，边界安全（原生样本佐证）
    expect(result.text).toContain('\t\t61|68 "<rgb(170,158,120)>{{最大火焰{0}}}"')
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
    const candidate: T1StatRange = {
      row: 11,
      statIds: ['repeated_stat', 'repeated_stat'],
      ranges: [{ min: 10, max: 20 }, { min: 30, max: 40 }]
    }
    expect(injectTierGoldText(content, [candidate], true).text).toContain(
      '\t\t10|20 30|40 "<rgb(170,158,120)>{{区间{0}至{1}}}"'
    )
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
})
