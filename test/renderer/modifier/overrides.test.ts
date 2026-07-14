import { describe, it, expect } from 'vitest'
import { applyOverrides, buildOverrideMap, classifyRow } from '@/modifier/overrides'
import { searchStats, type StatRow } from '@/modifier/match'
import type { ModifierOverride } from '@shared/modifier'

const rows: StatRow[] = [
  ['explicit.stat_1', 'explicit', '#% increased Spell Damage', '增加#%法術傷害', '增加#%法术伤害'],
  ['explicit.stat_2', 'explicit', 'Allies in your Presence deal #% more Damage', null, null]
]

function ov(partial: Partial<ModifierOverride>): ModifierOverride {
  return {
    statId: 'explicit.stat_2',
    textEn: 'Allies in your Presence deal #% more Damage',
    tw: '存在範圍內的盟友造成 #% 更多傷害',
    cn: '存在范围内的盟友造成 #% 更多伤害',
    baseTw: null,
    baseVersion: 'poe2-2026-06-12',
    updatedAt: '2026-06-12T00:00:00Z',
    ...partial
  }
}

describe('用户校准应用', () => {
  it('校准缺失词条后，三语搜索立即可命中', () => {
    const map = buildOverrideMap([ov({})])
    const effective = applyOverrides(rows, map)
    const res = searchStats(effective, '存在范围内的盟友', 'cn')
    expect(res[0]?.id).toBe('explicit.stat_2')
    expect(res[0]?.display).toBe('存在范围内的盟友造成 #% 更多伤害')
    expect(res[0]?.fallback).toBe(false)
  })

  it('状态分类：missing / calibrated / covered', () => {
    const empty = buildOverrideMap([])
    expect(classifyRow(rows[1], empty)).toBe('missing')
    expect(classifyRow(rows[0], empty)).toBe('covered')
    const map = buildOverrideMap([ov({})])
    expect(classifyRow(rows[1], map)).toBe('calibrated')
  })

  it('冲突检测：内置繁中相对校准基线变化时标记 conflict', () => {
    // 用户校准时内置 tw 是 A（baseTw=A），词库升级后内置变为 B
    const upgraded: StatRow[] = [['explicit.stat_1', 'explicit', '#% increased Spell Damage', '增加#%法術傷害（新版）', '增加#%法术伤害（新版）']]
    const map = buildOverrideMap([
      ov({ statId: 'explicit.stat_1', textEn: '#% increased Spell Damage', baseTw: '增加#%法術傷害' })
    ])
    expect(classifyRow(upgraded[0], map)).toBe('conflict')
    // 内置未变则仍是 calibrated
    const same = buildOverrideMap([
      ov({ statId: 'explicit.stat_1', textEn: '#% increased Spell Damage', baseTw: '增加#%法術傷害（新版）' })
    ])
    expect(classifyRow(upgraded[0], same)).toBe('calibrated')
  })

  it('移除校准后回退内置文本（恢复官方默认）', () => {
    const map = buildOverrideMap([])
    const effective = applyOverrides(rows, map)
    expect(effective[1][3]).toBeNull() // 缺失词条回到无繁中
  })
})

describe('校准跨前缀打通（去前缀 hash + textEn 匹配）', () => {
  // 同一词缀（核心 hash 相同）在不同前缀组下的变体：explicit 有译文、fractured/crafted 原始缺失
  const crossRows: StatRow[] = [
    ['explicit.stat_9', 'explicit', '#% increased Armour', '增加#%護甲', '增加#%护甲'],
    ['fractured.stat_9', 'fractured', '#% increased Armour', null, null],
    ['crafted.stat_9', 'crafted', '#% increased Armour', null, null]
  ]

  it('对 explicit 变体校准 → 同 hash 的 fractured/crafted 行同步生效', () => {
    const map = buildOverrideMap([
      ov({
        statId: 'explicit.stat_9',
        textEn: '#% increased Armour',
        tw: '增加#%護甲（校準）',
        cn: '增加#%护甲（校准）'
      })
    ])
    const effective = applyOverrides(crossRows, map)
    expect(effective[0][3]).toBe('增加#%護甲（校準）')
    expect(effective[1][3]).toBe('增加#%護甲（校準）') // fractured 打通
    expect(effective[2][4]).toBe('增加#%护甲（校准）') // crafted 打通
    // 行 id 与 group 原样保留
    expect(effective[1][0]).toBe('fractured.stat_9')
    expect(effective[1][1]).toBe('fractured')
  })

  it('classifyRow：fractured 变体因 explicit 校准同判 calibrated', () => {
    const map = buildOverrideMap([
      ov({ statId: 'explicit.stat_9', textEn: '#% increased Armour', baseTw: '增加#%護甲' })
    ])
    expect(classifyRow(crossRows[1], map)).toBe('calibrated')
  })

  it('同 hash 多条校准冲突取 updatedAt 最新（历史文件零迁移收敛）', () => {
    const older = ov({
      statId: 'explicit.stat_9',
      textEn: '#% increased Armour',
      tw: '舊校準',
      updatedAt: '2026-06-01T00:00:00Z'
    })
    const newer = ov({
      statId: 'fractured.stat_9',
      textEn: '#% increased Armour',
      tw: '新校準',
      updatedAt: '2026-07-01T00:00:00Z'
    })
    // 入参顺序无关，胜出者恒为 updatedAt 最新
    for (const list of [[older, newer], [newer, older]]) {
      const map = buildOverrideMap(list)
      const effective = applyOverrides(crossRows, map)
      expect(effective[0][3]).toBe('新校準')
      expect(effective[1][3]).toBe('新校準')
    }
  })

  it('不同 hash 互不影响（仅 textEn 相同不打通）', () => {
    const other: StatRow[] = [['explicit.stat_10', 'explicit', '#% increased Armour', null, null]]
    const map = buildOverrideMap([
      ov({ statId: 'explicit.stat_9', textEn: '#% increased Armour', tw: '校準' })
    ])
    const effective = applyOverrides(other, map)
    expect(effective[0][3]).toBeNull()
  })
})
