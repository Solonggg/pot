/**
 * 异界策略 v2 单测：
 *   1) 产出 resources/atlas-strategies.json 的 statId 回填匹配率 ≥ 60%（设计验收阈值），八机制齐全；
 *   2) buildAtlasQuery 构造 SearchPayload（statId 跳过、baseType type 限制）；
 *   3) 存档兼容——旧 AtlasStrategy（无 mechanic）仍合法、可加载。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildAtlasQuery } from '@shared/atlas-query'
import type { AtlasStrategyData, AtlasStrategy, MechanicKey } from '@shared/atlas'

const DATA: AtlasStrategyData = JSON.parse(
  readFileSync(resolve(__dirname, '../../../resources/atlas-strategies.json'), 'utf8')
)

const EXPECTED_MECHANICS: MechanicKey[] = [
  'breach', 'abyss', 'ritual', 'delirium', 'chaos-trial', 'expedition', 'temple', 'sekhema'
]

describe('atlas-strategies.json 数据完整性', () => {
  it('八机制齐全', () => {
    const keys = DATA.mechanics.map((m) => m.key)
    for (const k of EXPECTED_MECHANICS) expect(keys).toContain(k)
    expect(DATA.mechanics.length).toBe(EXPECTED_MECHANICS.length)
  })

  it('有石板/圣物的机制词缀池非空且至少 1 个推荐组合', () => {
    for (const m of DATA.mechanics) {
      if (m.key === 'chaos-trial') continue // 无石板机制走攻略卡
      expect(m.affixPool.length).toBeGreaterThan(0)
      expect(m.presets.length).toBeGreaterThanOrEqual(1)
    }
  })

  it('无石板机制（chaos-trial/sekhema）配攻略说明卡', () => {
    for (const key of ['chaos-trial', 'sekhema'] as MechanicKey[]) {
      const m = DATA.mechanics.find((x) => x.key === key)!
      expect(m.guide && m.guide.length).toBeGreaterThan(0)
    }
  })

  it('statId 回填匹配率 ≥ 60%（去数值/去括号规整化匹配）', () => {
    let total = 0
    let withStat = 0
    for (const m of DATA.mechanics) {
      total += m.affixPool.length
      withStat += m.affixPool.filter((a) => a.statId).length
    }
    const pct = total ? (withStat / total) * 100 : 0
    expect(pct).toBeGreaterThanOrEqual(60)
  })

  it('每个推荐组合的词缀引用都能在本机制词缀池找到', () => {
    for (const m of DATA.mechanics) {
      for (const p of m.presets) {
        for (const en of p.affixes) {
          expect(m.affixPool.some((a) => a.en === en)).toBe(true)
        }
      }
    }
  })

  it('三语文案齐全（overview/name 各机制均有 cn/tw/en）', () => {
    for (const m of DATA.mechanics) {
      for (const field of [m.name, m.overview]) {
        expect(field.cn).toBeTruthy()
        expect(field.tw).toBeTruthy()
        expect(field.en).toBeTruthy()
      }
    }
  })
})

describe('buildAtlasQuery 市场 payload 构造', () => {
  it('statId 非空词缀进 stats 过滤，null 词缀记入 skipped', () => {
    const { payload, matched, skipped } = buildAtlasQuery(
      [
        { statId: 'explicit.stat_2306002879', en: 'increased Rarity' },
        { statId: null, en: 'some uncovered affix' }
      ],
      'Breach Precursor Tablet'
    )
    expect(matched).toBe(1)
    expect(skipped).toEqual(['some uncovered affix'])
    const stats = (payload.query.stats as { filters: { id: string }[] }[])[0]
    expect(stats.filters).toHaveLength(1)
    expect(stats.filters[0].id).toBe('explicit.stat_2306002879')
    expect(payload.query.type).toBe('Breach Precursor Tablet')
    expect(payload.sort).toEqual({ price: 'asc' })
  })

  it('baseType 为 Relic 时不设 type 限制（圣物基底多样，交由词缀过滤）', () => {
    const { payload } = buildAtlasQuery([{ statId: 'sanctum.stat_2287831219', en: 'Honour Res' }], 'Relic')
    expect(payload.query.type).toBeUndefined()
  })

  it('真实机制预设可构造 payload（breach 毕业组）', () => {
    const breach = DATA.mechanics.find((m) => m.key === 'breach')!
    const preset = breach.presets[0]
    const affixes = preset.affixes
      .map((en) => breach.affixPool.find((a) => a.en === en)!)
      .map((a) => ({ statId: a.statId, en: a.en }))
    const { matched, payload } = buildAtlasQuery(affixes, breach.baseType)
    expect(matched).toBeGreaterThan(0)
    expect(payload.query.type).toBe(breach.baseType)
  })
})

describe('AtlasStrategy 存档兼容', () => {
  it('旧存档无 mechanic 字段仍是合法 AtlasStrategy（类型可选，运行时不报错）', () => {
    const legacy: AtlasStrategy = {
      id: 'legacy-1',
      name: '旧崇高刷量',
      kind: 'tablet',
      highlights: [{ statId: 'explicit.stat_2306002879', en: '#% increased Rarity of Items found in Map', tw: null }],
      excludes: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    }
    expect(legacy.mechanic).toBeUndefined()
    expect(legacy.highlights).toHaveLength(1)
  })

  it('新存档带 mechanic + relic kind 合法', () => {
    const s: AtlasStrategy = {
      id: 'new-1',
      name: '荣誉速通',
      kind: 'relic',
      mechanic: 'sekhema',
      highlights: [{ statId: 'sanctum.stat_2287831219', en: '#% to Honour Resistance', tw: '+#%榮譽抗性' }],
      excludes: [],
      createdAt: '2026-07-05T00:00:00.000Z',
      updatedAt: '2026-07-05T00:00:00.000Z'
    }
    expect(s.mechanic).toBe('sekhema')
    expect(s.kind).toBe('relic')
  })
})
