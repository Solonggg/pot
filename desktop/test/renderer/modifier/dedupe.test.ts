/**
 * dedupeStats 去重派生单测：聚合、归属块序、首次出现序、代表行选取、translated 变体并条。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { dedupeStats } from '@/modifier/dedupe'
import type { StatRow } from '@/modifier/match'

describe('dedupeStats 词缀本体去重', () => {
  it('同 (去前缀 hash, text_en) 的多前缀行聚合为一条，归属按固定块序', () => {
    // 故意乱序给入（fractured 在 explicit 前），断言 groups 仍按固定块序排列
    const rows: StatRow[] = [
      ['fractured.stat_9', 'fractured', '#% increased Armour', null, null],
      ['explicit.stat_9', 'explicit', '#% increased Armour', '增加#%護甲', '增加#%护甲'],
      ['crafted.stat_9', 'crafted', '#% increased Armour', null, null]
    ]
    const out = dedupeStats(rows)
    expect(out).toHaveLength(1)
    expect(out[0].hash).toBe('stat_9')
    // 固定块序：explicit → fractured → crafted
    expect(out[0].groups).toEqual(['explicit', 'fractured', 'crafted'])
  })

  it('代表行取首次出现的展开行（首个归属）', () => {
    const rows: StatRow[] = [
      ['explicit.stat_9', 'explicit', '#% increased Armour', '增加#%護甲', '增加#%护甲'],
      ['fractured.stat_9', 'fractured', '#% increased Armour', null, null]
    ]
    const out = dedupeStats(rows)
    // 代表行 = 第一条（explicit，带译文）
    expect(out[0].row[0]).toBe('explicit.stat_9')
    expect(out[0].row[1]).toBe('explicit')
    expect(out[0].row[3]).toBe('增加#%護甲')
  })

  it('条目顺序按首次出现（不同 hash 保持输入序）', () => {
    const rows: StatRow[] = [
      ['explicit.stat_A', 'explicit', 'A text', null, null],
      ['explicit.stat_B', 'explicit', 'B text', null, null],
      ['fractured.stat_A', 'fractured', 'A text', null, null]
    ]
    const out = dedupeStats(rows)
    expect(out.map((e) => e.hash)).toEqual(['stat_A', 'stat_B'])
  })

  it('text_en 不同则视为不同词缀（同 hash 多文本变体各成一条）', () => {
    const rows: StatRow[] = [
      ['explicit.stat_X', 'explicit', '#% increased Damage in this Area', null, null],
      ['explicit.stat_X', 'explicit', '#% increased Damage in Map', null, null]
    ]
    const out = dedupeStats(rows)
    expect(out).toHaveLength(2)
  })

  it('translated 变体（同 hash+text_en，一有译文一无）并为一条，代表行取首个', () => {
    // loader 会为 translated 0/1 各产出行；工作台去重键仅 (hash, text_en) → 并条
    const rows: StatRow[] = [
      ['explicit.stat_T', 'explicit', 'Same Text', '譯文', '译文'],
      ['fractured.stat_T', 'fractured', 'Same Text', null, null]
    ]
    const out = dedupeStats(rows)
    expect(out).toHaveLength(1)
    expect(out[0].row[3]).toBe('譯文') // 代表行=首个（带译文）
    expect(out[0].groups).toEqual(['explicit', 'fractured'])
  })

  it('rune 组 id（loader 映射为 augment）纳入块序 augment 位', () => {
    const rows: StatRow[] = [
      ['desecrated.stat_R', 'desecrated', 'Rune Text', null, null],
      ['rune.stat_R', 'augment', 'Rune Text', null, null] // loader 行内组 id = augment
    ]
    const out = dedupeStats(rows)
    // 块序 augment(6) 在 desecrated(7) 之前
    expect(out[0].groups).toEqual(['augment', 'desecrated'])
  })
})
