import { describe, it, expect } from 'vitest'
import { applyOverrides, buildOverrideMap, classifyRow } from '@/lexicon/overrides'
import { searchStats, type StatRow } from '@/lexicon/match'
import type { LexiconOverride } from '@shared/lexicon'

const rows: StatRow[] = [
  ['explicit.stat_1', 'explicit', '#% increased Spell Damage', '增加#%法術傷害', '增加#%法术伤害'],
  ['explicit.stat_2', 'explicit', 'Allies in your Presence deal #% more Damage', null, null]
]

function ov(partial: Partial<LexiconOverride>): LexiconOverride {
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
