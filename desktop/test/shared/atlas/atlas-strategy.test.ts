/**
 * 异界策略 v2 单测：
 *   1) game.db atlas_payload 的 statId 回填匹配率 ≥ 60%（设计验收阈值），八机制齐全；
 *   2) 存档兼容——旧 AtlasStrategy（无 mechanic）仍合法、可加载。
 * author: wangjie
 */
import { describe, it, expect, beforeAll } from 'vitest'
import type { AtlasStrategyData, AtlasStrategy, MechanicKey } from '@shared/atlas'
import { getGameData } from '../../helpers/game-data'

// atlas 已迁入 game.db 的 atlas_payload 表：经读取器组装的 GameData.atlas 取用
let DATA: AtlasStrategyData
beforeAll(async () => {
  DATA = (await getGameData()).atlas
})

const EXPECTED_MECHANICS: MechanicKey[] = [
  'breach', 'abyss', 'ritual', 'delirium', 'chaos-trial', 'expedition', 'temple', 'sekhema'
]

describe('atlas_payload 数据完整性', () => {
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
