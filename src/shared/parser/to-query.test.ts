/**
 * 真实链路验证：EE2 真实样本 → 解析 → 真实词库匹配 → 查询构造
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { parseItemText } from './index'
import { buildItemQuery, type LexStatRow } from './to-query'
import samples from './samples.json'

// 真实词库（G2 管线产物）
const lexicon = JSON.parse(
  readFileSync(resolve(__dirname, '../../renderer/src/assets/lexicon.json'), 'utf8')
) as { stats: LexStatRow[] }

describe('ParsedItem → 查询构造（真实词库）', () => {
  it('RareItem 词缀匹配到官方 stat id（命中率 ≥ 60%）', () => {
    const s = (samples as { name: string; text: string }[]).find((x) => x.name === 'RareItem')!
    const item = parseItemText(s.text)!
    const q = buildItemQuery(item, lexicon.stats)
    expect(q.total).toBeGreaterThan(3)
    expect(q.matched / q.total).toBeGreaterThanOrEqual(0.6)
    // payload 结构合法
    const stats = q.payload.query['stats'] as { filters: { id: string }[] }[]
    expect(stats[0].filters.length).toBe(q.matched)
    expect(stats[0].filters.every((f) => /^(explicit|implicit|rune|enchant|fractured|desecrated)\./.test(f.id))).toBe(true)
    expect(q.payload.query['type']).toBe('Rider Bow')
  })

  it('多条样本平均命中率 ≥ 50%（真实可用性基线）', () => {
    let matched = 0
    let total = 0
    const names = ['RareItem', 'HighDamageRareItem', 'WandRareItem', 'RareWithImplicit', 'TwoImplicitItem']
    for (const n of names) {
      const s = (samples as { name: string; text: string }[]).find((x) => x.name === n)
      if (!s) continue
      const item = parseItemText(s.text)
      if (!item) continue
      const q = buildItemQuery(item, lexicon.stats)
      matched += q.matched
      total += q.total
    }
    expect(total).toBeGreaterThan(10)
    const rate = matched / total
    console.log(`词缀匹配率: ${matched}/${total} = ${(rate * 100).toFixed(0)}%`)
    expect(rate).toBeGreaterThanOrEqual(0.5)
  })
})
