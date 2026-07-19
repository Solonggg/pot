// @vitest-environment jsdom
/**
 * effectiveStatsOf 引用缓存契约：同一 overrides 引用返回同一 StatRow[] 引用，
 * 令 mods.ts 的 statIndexCache(WeakMap) 跨渲染命中；overrides 为空零拷贝返回内置词库。
 * author: wangjie
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { effectiveStatsOf } from '@/modifier/effective'
import { modifier } from '@/modifier'
import type { ModifierOverride } from '@shared/modifier'
import { initRenderer } from '../../helpers/game-data'

beforeAll(async () => {
  await initRenderer()
})

describe('effectiveStatsOf 引用缓存', () => {
  it('同一 overrides 引用连续调用返回同一数组引用', () => {
    const ov: ModifierOverride[] = []
    const a = effectiveStatsOf(ov)
    const b = effectiveStatsOf(ov)
    expect(a).toBe(b)
  })

  it('overrides 为空：零拷贝返回内置 modifier.stats 本体（引用天然稳定）', () => {
    expect(effectiveStatsOf([])).toBe(modifier.stats)
  })

  it('非空 overrides：叠加校准文本、返回新引用，且同引用重复调用仍命中缓存', () => {
    // 取一个内置无繁中的词条作为校准对象
    const target = modifier.stats.find((r) => r[3] === null)!
    const ov: ModifierOverride[] = [
      {
        statId: target[0],
        textEn: target[2],
        tw: '測試繁中',
        cn: '测试简中',
        baseTw: null,
        baseVersion: modifier.version,
        updatedAt: '2026-07-04T00:00:00Z'
      }
    ]
    const applied = effectiveStatsOf(ov)
    expect(applied).not.toBe(modifier.stats) // 有叠加 → 新数组
    expect(effectiveStatsOf(ov)).toBe(applied) // 同引用 → 同结果（WeakMap 索引缓存可命中）
    // 对应行的繁中/简中被叠加（去前缀 (hash, textEn) 匹配）
    const hit = applied.find((r) => r[0] === target[0] && r[2] === target[2])!
    expect(hit[3]).toBe('測試繁中')
    expect(hit[4]).toBe('测试简中')
  })

  it('引用切换后再切回：single-slot 缓存按最近一次引用生效', () => {
    const empty: ModifierOverride[] = []
    const other: ModifierOverride[] = [
      {
        statId: modifier.stats[0][0],
        textEn: modifier.stats[0][2],
        tw: 'x',
        cn: 'x',
        baseTw: null,
        baseVersion: modifier.version,
        updatedAt: '2026-07-04T00:00:00Z'
      }
    ]
    const e1 = effectiveStatsOf(empty)
    effectiveStatsOf(other) // 缓存键切换为 other
    const e2 = effectiveStatsOf(empty) // 键再切回 empty → 重算，但内容仍是 modifier.stats 本体
    expect(e1).toBe(modifier.stats)
    expect(e2).toBe(modifier.stats)
  })
})
