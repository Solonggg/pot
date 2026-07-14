/**
 * 三语匹配验证：用真实词库数据（modifier.json，G2 管线产物）
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { searchStats, type StatRow } from '@/modifier/match'
import { getModifier } from '../../helpers/game-data'

let rows: StatRow[]
beforeAll(async () => {
  rows = (await getModifier()).stats as StatRow[]
})

describe('searchStats（真实词库 8000+ 条）', () => {
  it('简中、繁中、英文输入命中同一 stat id', () => {
    const byCn = searchStats(rows, '增加物理伤害', 'cn')
    const byTw = searchStats(rows, '增加物理傷害', 'cn')
    const byEn = searchStats(rows, 'increased physical damage', 'cn')
    expect(byCn.length).toBeGreaterThan(0)
    expect(byTw.length).toBeGreaterThan(0)
    expect(byEn.length).toBeGreaterThan(0)
    // 三种输入的首选结果集合有交集（命中同一词条）
    const cnIds = new Set(byCn.map((s) => s.id))
    expect(byTw.some((s) => cnIds.has(s.id))).toBe(true)
    expect(byEn.some((s) => cnIds.has(s.id))).toBe(true)
  })

  it('返回的建议包含英文原文且显示语言正确', () => {
    const res = searchStats(rows, '最大生命', 'cn')
    expect(res.length).toBeGreaterThan(0)
    const first = res[0]
    expect(first.en).toBeTruthy()
    expect(first.display).toContain('生命')
    expect(first.fallback).toBe(false)
  })

  it('繁中缺失词条按英文回退并标记 fallback', () => {
    // 找一条真实的无繁中词条，用其完整英文文本搜索
    const missing = rows.find((r) => r[3] === null)!
    expect(missing).toBeTruthy()
    const res = searchStats(rows, missing[2], 'cn', 20)
    const hit = res.find((s) => s.id === missing[0])
    expect(hit).toBeTruthy()
    expect(hit!.fallback).toBe(true)
    expect(hit!.display).toBe(missing[2])
  })

  it('归一化：全角与空格不影响匹配', () => {
    const a = searchStats(rows, '增加 物理 伤害', 'cn')
    const b = searchStats(rows, '增加物理伤害', 'cn')
    expect(a.map((s) => s.id)).toEqual(b.map((s) => s.id))
  })

  it('同一 stat id 多变体去重，限 8 条', () => {
    const res = searchStats(rows, 'damage', 'en')
    expect(res.length).toBeLessThanOrEqual(8)
    expect(new Set(res.map((s) => s.id)).size).toBe(res.length)
  })

  it('8000+ 条全量匹配性能可接受（单次 < 50ms）', () => {
    const t0 = performance.now()
    searchStats(rows, '抗性', 'cn')
    const dt = performance.now() - t0
    expect(dt).toBeLessThan(50)
  })
})
