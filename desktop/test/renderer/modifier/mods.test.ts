/**
 * 搜索结果词条翻译 + T 阶提取（2026-06-12：fetch extended.hashes 提供每行 stat id 与 tier）
 */
import { describe, it, expect } from 'vitest'
import { buildModDisplays } from '@/modifier/mods'
import type { StatRow } from '@/modifier/match'

// 官方模板约定：# 占位不带符号，符号由实际数值携带（如行 "+120 to maximum Life"）
const stats: StatRow[] = [
  ['explicit.stat_3299347043', 'explicit', '# to maximum Life', '#最大生命', '#最大生命', ['life']],
  ['explicit.stat_691932474', 'explicit', '#% increased Attack Speed', '增加#%攻擊速度', '增加#%攻击速度', ['speed']],
  ['explicit.stat_nofanyi', 'explicit', '# to maximum Mana', null, null, ['mana']],
  ['rune.stat_runex', 'rune', 'Adds # to # Fire Damage', null, '附加 # - # 火焰傷害', ['fire']]
] as unknown as StatRow[]

const raw = {
  extended: {
    mods: {
      explicit: [
        { name: 'of the Whelpling', tier: 'S8', magnitudes: [] },
        { name: "Reaver's", tier: 'P6', magnitudes: [] },
        { name: 'of Mana', tier: 'S3', magnitudes: [] }
      ],
      rune: [{ name: '', magnitudes: [] }]
    },
    hashes: {
      explicit: [
        ['explicit.stat_3299347043', [0]],
        ['explicit.stat_691932474', [1]],
        ['explicit.stat_nofanyi', [2]]
      ],
      rune: [['rune.stat_runex', [0]]]
    }
  }
}

describe('buildModDisplays', () => {
  it('按 hashes 对应 stat id 翻译并带数值与 T 阶', () => {
    const out = buildModDisplays(['+120 to maximum Life', '14% increased Attack Speed', '+50 to maximum Mana'], 'explicit', raw, stats, 'cn')
    expect(out[0]).toMatchObject({ text: '+120最大生命', tier: 'S8' })
    expect(out[1]).toMatchObject({ text: '增加14%攻击速度', tier: 'P6' })
  })
  it('无译文回退英文原文，tier 仍保留', () => {
    const out = buildModDisplays(['+50 to maximum Mana'], 'explicit', { extended: { mods: raw.extended.mods, hashes: { explicit: [['explicit.stat_nofanyi', [2]]] } } }, stats, 'cn')
    expect(out[0]).toMatchObject({ text: '+50 to maximum Mana', tier: 'S3' })
  })
  it('PoE2：tier 取自内嵌 <scope>Mods[i].mods[0]（extended.mods 为空时仍翻译 + 带 T 阶）', () => {
    const r = {
      explicitMods: [{ description: '+120 to maximum Life', mods: [{ tier: 'P10' }] }],
      extended: { mods: {}, hashes: { explicit: [['explicit.stat_3299347043', [0]]] } }
    }
    const out = buildModDisplays(['+120 to maximum Life'], 'explicit', r, stats, 'cn')
    expect(out[0]).toMatchObject({ text: '+120最大生命', tier: 'P10' })
  })
  it('英文界面语言不翻译，只附 tier', () => {
    const out = buildModDisplays(['+120 to maximum Life'], 'explicit', raw, stats, 'en')
    expect(out[0]).toMatchObject({ text: '+120 to maximum Life', tier: 'S8' })
  })
  it('rune 词条用 cn→tw 回退链翻译，无 tier', () => {
    const out = buildModDisplays(['Adds 5 to 9 Fire Damage'], 'rune', raw, stats, 'cn')
    expect(out[0]).toMatchObject({ text: '附加 5 - 9 火焰傷害', tier: null })
  })
  it('本地词缀模板的 " (Local)/(部分)" 标记不参与匹配与输出', () => {
    const local: StatRow[] = [['explicit.stat_210067635', 'explicit', '#% increased Attack Speed (Local)', '增加#%攻擊速度 (部分)', '增加#%攻击速度 (部分)', []]] as unknown as StatRow[]
    const r = { extended: { mods: { explicit: [{ tier: 'P2' }] }, hashes: { explicit: [['explicit.stat_210067635', [0]]] } } }
    const out = buildModDisplays(['5% increased Attack Speed'], 'explicit', r, local, 'cn')
    expect(out[0]).toMatchObject({ text: '增加5%攻击速度', tier: 'P2' })
  })
  it('无 extended 数据时整体回退原文', () => {
    const out = buildModDisplays(['+120 to maximum Life'], 'explicit', {}, stats, 'cn')
    expect(out[0]).toMatchObject({ text: '+120 to maximum Life', tier: null })
  })
  it('模板与行数值不匹配时回退原文（不产出错位翻译）', () => {
    const bad = { extended: { mods: { explicit: [] }, hashes: { explicit: [['explicit.stat_3299347043', null]] } } }
    const out = buildModDisplays(['Bow Attacks fire an additional Arrow'], 'explicit', bad, stats, 'cn')
    expect(out[0].text).toBe('Bow Attacks fire an additional Arrow')
  })
})

describe('ModLineDisplay statId / fallback（校准快捷入口标记）', () => {
  it('命中翻译：statId=官方 stat id（hashes[i][0]），fallback=false', () => {
    const out = buildModDisplays(['+120 to maximum Life'], 'explicit', raw, stats, 'cn')
    expect(out[0].statId).toBe('explicit.stat_3299347043')
    expect(out[0].fallback).toBe(false)
  })
  it('缺翻译回退英文：statId 非空且 fallback=true（触发校准入口）', () => {
    const r = { extended: { mods: {}, hashes: { explicit: [['explicit.stat_nofanyi', [2]]] } } }
    const out = buildModDisplays(['+50 to maximum Mana'], 'explicit', r, stats, 'cn')
    expect(out[0].text).toBe('+50 to maximum Mana') // 回退英文原文
    expect(out[0].statId).toBe('explicit.stat_nofanyi')
    expect(out[0].fallback).toBe(true)
  })
  it('英文界面：有 statId 但 fallback 恒 false（英文为源，无校准语义）', () => {
    const out = buildModDisplays(['+120 to maximum Life'], 'explicit', raw, stats, 'en')
    expect(out[0].statId).toBe('explicit.stat_3299347043')
    expect(out[0].fallback).toBe(false)
  })
  it('无 hash 的行：statId=null，fallback=false', () => {
    const r = { extended: { mods: {}, hashes: { explicit: [] } } }
    const out = buildModDisplays(['+120 to maximum Life'], 'explicit', r, stats, 'cn')
    expect(out[0].statId).toBeNull()
    expect(out[0].fallback).toBe(false)
  })
})
