/**
 * 换界石/石板结构化条件编译（token 逐字对照 poe2.re 0.5 已验证片段）+
 * RegexPreset v2→v3 迁移 + 内置收藏快照可编译（验收项 2/3/4/6）
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { buildWaystoneRegex, tierToken, revivesToken } from '@shared/regex-tool/waystone'
import { buildTabletRegex, tabletTypeToken, usesToken } from '@shared/regex-tool/tablet'
import { migratePreset, type RegexPresetV2 } from '@shared/regex-presets'
import { BUILTIN_FAVORITES } from '@shared/regex-tool/builtin-favorites'
import { compileGroups } from '@shared/regex-tool/groups'
import { buildScenePool, poolCorpus } from '@shared/regex-tool/pool'
import { composeSearchString, quoteVendorFragment } from '@shared/regex-tool/vendor'
import { GAME_SEARCH_LIMIT } from '@shared/regex-tool/index'
import { getGameData } from '../../helpers/game-data'
import type { GameData } from '@shared/gamedb/types'

let data: GameData
beforeAll(async () => {
  data = await getGameData()
})

describe('buildWaystoneRegex（poe2.re 0.5 token 对照）', () => {
  it('六属性阈值前缀逐字一致', () => {
    const parts = buildWaystoneRegex({ quantity: 30, rarity: 30, dropChance: 90, packSize: 20, magicMonsters: 40, rareMonsters: 30 })
    expect(parts).toContain('m q.*([3-9].|\\d\\d\\d)%')
    expect(parts).toContain('m rar.*([3-9].|\\d\\d\\d)%')
    expect(parts).toContain('p c.*(9.|\\d\\d\\d)%')
    expect(parts).toContain('k s.*([2-9].|\\d\\d\\d)%')
    expect(parts).toContain('c m.*([4-9].|\\d\\d\\d)%')
    expect(parts).toContain('e mo.*([3-9].|\\d\\d\\d)%')
  })

  it('T15-16 阶级区间 = "er 1[5-6]\\)"（游戏物品名行 "(Tier 15)"）', () => {
    expect(tierToken({ min: 15, max: 16 })).toBe('er 1[5-6]\\)')
    expect(tierToken({ min: 15, max: 15 })).toBe('er 15\\)')
    // 跨位数：单位数与两位数分段并用括号分组，防止 | 拆开 er 前缀导致误匹配非阶级文本
    const cross = tierToken({ min: 8, max: 12 })!
    expect(cross).toBe('er ([8-9]\\)|1[0-2]\\))')
    expect(new RegExp(cross).test('(Tier 11)')).toBe(true)
    expect(new RegExp(cross).test('(Level 11)')).toBe(false)
    expect(tierToken({ min: 1, max: 16 })).toBeNull()
  })

  it('复活次数 0-0 = "le: 0"（六词缀满词图唯一筛法）', () => {
    expect(revivesToken({ min: 0, max: 0 })).toBe('le: 0')
    expect(revivesToken({ min: 0, max: 2 })).toBe('le: [0-2]')
    expect(revivesToken({ min: 0, max: 6 })).toBeNull()
  })

  it('腐化/稀有度与真实行为', () => {
    expect(buildWaystoneRegex({ corrupted: false })).toEqual(['!corr'])
    expect(buildWaystoneRegex({ corrupted: true })).toEqual(['corr'])
    expect(buildWaystoneRegex({ itemRarity: ['rare'] })).toEqual(['y: r'])
  })

  it('roundTo10 生效且生成正则可命中真实属性行', () => {
    const [tok] = buildWaystoneRegex({ quantity: 86, roundTo10: true })
    expect(tok).toBe('m q.*([8-9].|\\d\\d\\d)%')
    // 游戏内搜索大小写不敏感（"m q" 命中 "Item Quantity"），断言同样带 i
    expect(new RegExp(tok, 'i').test('Waystone Item Quantity: +86%')).toBe(true)
    expect(new RegExp(tok, 'i').test('Waystone Item Quantity: +42%')).toBe(false)
  })
})

describe('buildTabletRegex（poe2.re 0.5 token 对照）', () => {
  it('类型缩写逐字一致，多选 OR，全选不筛', () => {
    expect(tabletTypeToken(['Irradiated Tablet'])).toBe('rra')
    expect(tabletTypeToken(['Breach Tablet', 'Ritual Tablet'])).toBe('(eac|tual)')
    expect(tabletTypeToken(Object.keys({ a: 1 }))).toBeNull() // 无效 code
    expect(
      tabletTypeToken([
        'Irradiated Tablet',
        'Ritual Tablet',
        'Delirium Tablet',
        'Breach Tablet',
        'Abyss Tablet',
        'Temple Tablet',
        'Overseer Tablet',
        'Expedition Tablet'
      ])
    ).toBeNull()
  })

  it('剩余次数 ≥N 与 poe2.re 格式一致', () => {
    expect(usesToken(1)).toBe('([1-9]|1[0-8]) us')
    expect(usesToken(9)).toBe('(9|1[0-8]) us')
    expect(usesToken(12)).toBe('1[2-8] us')
    expect(usesToken(0)).toBeNull()
  })

  it('组合编译', () => {
    expect(buildTabletRegex({ types: ['Ritual Tablet'], usesRemaining: 4 })).toEqual(['tual', '([4-9]|1[0-8]) us'])
  })
})

describe('migratePreset v2→v3', () => {
  const v2: RegexPresetV2 = {
    id: 'p1',
    name: '旧公式',
    scene: 'vendor',
    clientLang: 'en',
    highlights: ['# to maximum Life', '#% increased Movement Speed'],
    excludes: ['#% increased Mana Regeneration Rate'],
    vendor: { categories: ['boots'] },
    output: 'x',
    createdAt: 1,
    updatedAt: 2
  }

  it('highlights→include 组 / excludes→exclude 组，其余字段保留', () => {
    const p = migratePreset(v2)
    expect(p.groups.length).toBe(2)
    expect(p.groups[0]).toMatchObject({ mode: 'include' })
    expect(p.groups[0].affixes.map((a) => a.text)).toEqual(v2.highlights)
    expect(p.groups[1]).toMatchObject({ mode: 'exclude' })
    expect(p.vendor).toEqual(v2.vendor)
    expect(p.output).toBe('x')
  })

  it('迁移语义等价：include "a|b" + exclude "!c"', async () => {
    const corpus = data.modifier.stats.map((r) => r[2] as string)
    const p = migratePreset(v2)
    const { fragments } = compileGroups(p.groups, corpus)
    expect(fragments.length).toBe(2)
    expect(fragments[0]).toMatch(/^".+\|.+"$/)
    expect(fragments[1].startsWith('"!')).toBe(true)
  })

  it('幂等：v3 条目原样返回；未知场景回退 general', () => {
    const p = migratePreset(v2)
    expect(migratePreset(p)).toBe(p)
    expect(migratePreset({ ...v2, scene: 'weird' }).scene).toBe('general')
  })
})

describe('内置收藏（12 条，快照可编译）', () => {
  it('共 12 条且 key/场景/出处齐全', () => {
    expect(BUILTIN_FAVORITES.length).toBe(12)
    for (const f of BUILTIN_FAVORITES) {
      expect(f.key).toBeTruthy()
      expect(f.output.length).toBeGreaterThan(0)
      expect(f.output.length).toBeLessThanOrEqual(GAME_SEARCH_LIMIT)
      expect(f.source).toBeTruthy()
      expect(f.name.cn && f.name.tw && f.name.en).toBeTruthy()
    }
  })

  it('结构化条目的条件组在真实语料下可编译出片段', () => {
    const pools = {
      waystone: poolCorpus(buildScenePool(data.craft.classes, 'waystone'), 'en'),
      tablet: poolCorpus(buildScenePool(data.craft.classes, 'tablet'), 'en'),
      relic: poolCorpus(buildScenePool(data.craft.classes, 'relic'), 'en'),
      general: data.modifier.stats.map((r) => r[2] as string),
      vendor: data.modifier.stats.map((r) => r[2] as string)
    }
    for (const f of BUILTIN_FAVORITES) {
      if (!f.state?.groups) continue
      const { fragments, compiled } = compileGroups(f.state.groups, pools[f.scene])
      expect(fragments.length, f.key).toBe(f.state.groups.length)
      for (const c of compiled) for (const d of c.details) expect(d.token, `${f.key}: ${d.text}`).toBeTruthy()
    }
  })

  it('结构化条目状态字段可回填生成串 ≤250（避雷+T15 未腐化组合）', () => {
    const avoid = BUILTIN_FAVORITES.find((f) => f.key === 'waystone-avoid')!
    const t15 = BUILTIN_FAVORITES.find((f) => f.key === 'waystone-t15-clean')!
    const corpus = poolCorpus(buildScenePool(data.craft.classes, 'waystone'), 'en')
    const structural = buildWaystoneRegex(t15.state!.waystone!).map(quoteVendorFragment)
    const { fragments } = compileGroups(avoid.state!.groups!, corpus)
    const compose = composeSearchString([...structural, ...fragments])
    expect(compose.length).toBeLessThanOrEqual(GAME_SEARCH_LIMIT)
    expect(compose.output).toContain('er 1[5-6]')
    expect(compose.output).toContain('"!')
  })
})
