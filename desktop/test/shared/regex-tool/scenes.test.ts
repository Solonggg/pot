/**
 * 换界石/石板结构化条件编译（EN & TW 双语 1.0.0 校验）+
 * RegexPreset v2→v3 迁移 + 全部 25 条开荒/异界内置收藏（EN & TW 双语 ≤250 字符严格断言）
 * author: wangjie
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { buildWaystoneRegex, tierToken, revivesToken } from '@shared/regex-tool/waystone'
import { buildTabletRegex, tabletTypeToken, usesToken } from '@shared/regex-tool/tablet'
import { migratePreset, type RegexPresetV2 } from '@shared/regex-presets'
import { BUILTIN_FAVORITES } from '@shared/regex-tool/builtin-favorites'
import { compileGroups, type ConditionGroup } from '@shared/regex-tool/groups'
import { buildScenePool, poolCorpus } from '@shared/regex-tool/pool'
import { buildVendorRegex, composeSearchString, quoteVendorFragment } from '@shared/regex-tool/vendor'
import { GAME_SEARCH_LIMIT } from '@shared/regex-tool/index'
import { getGameData } from '../../helpers/game-data'
import type { GameData } from '@shared/gamedb/types'

let data: GameData
beforeAll(async () => {
  data = await getGameData()
})

describe('buildWaystoneRegex（EN & TW 1.0.0 实机校验）', () => {
  it('全部 8 项属性阈值前缀（含 1.0.0 怪物效能/怪物稀有度）与 \\d 数字段正确', () => {
    const parts = buildWaystoneRegex({
      monsterEffectiveness: 30,
      monsterRarity: 40,
      quantity: 30,
      rarity: 30,
      dropChance: 90,
      packSize: 20,
      magicMonsters: 40,
      rareMonsters: 30
    })
    expect(parts).toContain('r ef.*([3-9]\\d|\\d\\d\\d)%')
    expect(parts).toContain('r rar.*([4-9]\\d|\\d\\d\\d)%')
    expect(parts).toContain('m q.*([3-9]\\d|\\d\\d\\d)%')
    expect(parts).toContain('m rar.*([3-9]\\d|\\d\\d\\d)%')
    expect(parts).toContain('p c.*(9\\d|\\d\\d\\d)%')
    expect(parts).toContain('k s.*([2-9]\\d|\\d\\d\\d)%')
    expect(parts).toContain('c m.*([4-9]\\d|\\d\\d\\d)%')
    expect(parts).toContain('e mo.*([3-9]\\d|\\d\\d\\d)%')
  })

  it('T15-16 阶级区间：EN "er 1[5-6]\\)" / TW "階級 1[5-6][)）]"', () => {
    expect(tierToken({ min: 15, max: 16 })).toBe('er 1[5-6]\\)')
    expect(tierToken({ min: 15, max: 15 })).toBe('er 15\\)')
    const cross = tierToken({ min: 8, max: 12 })!
    expect(cross).toBe('er ([8-9]\\)|1[0-2]\\))')
    expect(new RegExp(cross).test('(Tier 11)')).toBe(true)
    expect(new RegExp(cross).test('(Level 11)')).toBe(false)
    expect(tierToken({ min: 1, max: 16 })).toBeNull()

    const twTier = tierToken({ min: 15, max: 16 }, 'tw')!
    expect(new RegExp(twTier).test('換界石（階級 15）')).toBe(true)
    expect(new RegExp(twTier).test('換界石(階級 16)')).toBe(true)
    expect(new RegExp(twTier).test('換界石（階級 14）')).toBe(false)
  })

  it('复活次数 0-0：EN "le: 0" / TW "活數: 0"', () => {
    expect(revivesToken({ min: 0, max: 0 })).toBe('le: 0')
    expect(revivesToken({ min: 0, max: 2 })).toBe('le: [0-2]')
    expect(revivesToken({ min: 0, max: 6 })).toBeNull()
    expect(revivesToken({ min: 0, max: 0 }, 'tw')).toBe('活數: 0')
    expect(new RegExp(revivesToken({ min: 0, max: 0 }, 'tw')!).test('可用的復活數: 0')).toBe(true)
  })

  it('腐化/谵妄/未鉴定/稀有度：EN & TW 双语', () => {
    expect(buildWaystoneRegex({ corrupted: false, delirious: true, unidentified: false, itemRarity: ['rare'] })).toEqual([
      'y: r',
      '!corr',
      'delir',
      '!unid'
    ])
    expect(buildWaystoneRegex({ corrupted: false, delirious: true, unidentified: true, itemRarity: ['rare'] }, 'tw')).toEqual([
      '度: 稀',
      '!已汙染',
      '譫妄',
      '未鑑定'
    ])
  })

  it('roundTo10 生效且生成正则在 EN & TW 真实行上命中/拒绝', () => {
    const [tokEn] = buildWaystoneRegex({ monsterEffectiveness: 36, roundTo10: true }, 'en')
    expect(new RegExp(tokEn, 'i').test('Monster Effectiveness: +38%')).toBe(true)
    expect(new RegExp(tokEn, 'i').test('Monster Effectiveness: +5%')).toBe(false)

    const [tokTw] = buildWaystoneRegex({ monsterEffectiveness: 36, roundTo10: true }, 'tw')
    expect(new RegExp(tokTw).test('怪物效能: +38%')).toBe(true)
    expect(new RegExp(tokTw).test('怪物效能: +5%')).toBe(false)
  })
})

describe('buildTabletRegex（EN & TW 1.0.0 实机校验）', () => {
  it('类型缩写 EN & TW 一致，多选 OR，全选不筛', () => {
    expect(tabletTypeToken(['Irradiated Tablet'])).toBe('rra')
    expect(tabletTypeToken(['Breach Tablet', 'Ritual Tablet'])).toBe('(eac|tual)')
    expect(tabletTypeToken(['Breach Tablet', 'Ritual Tablet'], 'tw')).toBe('(裂痕|祭祀)碑牌')
    expect(tabletTypeToken(['nope'])).toBeNull()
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

  it('剩余次数上限 20，EN & TW 精确匹配 1..20', () => {
    const reEn = new RegExp(`^${usesToken(6, 'en')}$`)
    const reTw = new RegExp(`^${usesToken(6, 'tw')}$`)
    for (let n = 1; n <= 20; n++) {
      expect(reEn.test(`${n} us`), `EN ${n}`).toBe(n >= 6)
      expect(reTw.test(`剩餘${n}次`), `TW ${n}`).toBe(n >= 6)
    }
    expect(usesToken(20, 'en')).toBe('20 us')
    expect(usesToken(20, 'tw')).toBe('剩餘20次')
    expect(usesToken(0)).toBeNull()
    expect(usesToken(21)).toBeNull()
  })

  it('组合编译含稀有度与腐化（EN & TW）', () => {
    expect(buildTabletRegex({ types: ['Ritual Tablet'], usesRemaining: 10, corrupted: false }, 'en')).toEqual([
      'tual',
      '(1\\d|20) us',
      '!corr'
    ])
    expect(buildTabletRegex({ types: ['Ritual Tablet'], usesRemaining: 10, corrupted: false }, 'tw')).toEqual([
      '祭祀碑牌',
      '剩餘(1\\d|20)次',
      '!已汙染'
    ])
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
    const corpus = data.modifier.stats.filter((r) => r[1] !== 'pseudo').map((r) => r[2] as string)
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

describe('内置收藏（开荒阶段 + 异界阶段 25 条，双语 ≤250 字符严格门禁）', () => {
  it('开荒 7 条 + 异界 18 条，key 唯一，EN & TW 均非空、合法正则且 ≤250 字符', () => {
    const keys = new Set(BUILTIN_FAVORITES.map((f) => f.key))
    expect(keys.size).toBe(BUILTIN_FAVORITES.length)
    expect(BUILTIN_FAVORITES.filter((f) => f.stage === 'campaign').length).toBe(7)
    expect(BUILTIN_FAVORITES.filter((f) => f.stage === 'endgame').length).toBe(18)

    for (const f of BUILTIN_FAVORITES) {
      expect(f.key).toBeTruthy()
      expect(f.source.cn && f.source.tw && f.source.en).toBeTruthy()
      expect(f.name.cn && f.name.tw && f.name.en).toBeTruthy()
      expect(f.desc.cn && f.desc.tw && f.desc.en).toBeTruthy()
      expect(f.output.length, `${f.key} EN empty`).toBeGreaterThan(0)
      expect(f.output.length, `${f.key} EN > 250`).toBeLessThanOrEqual(GAME_SEARCH_LIMIT)
      expect(f.outputTw.length, `${f.key} TW empty`).toBeGreaterThan(0)
      expect(f.outputTw.length, `${f.key} TW > 250`).toBeLessThanOrEqual(GAME_SEARCH_LIMIT)
      // 校验每个带引号 token 的正则本体都能在 JS RegExp 中编译（无非法转义/未闭合括号）
      for (const str of [f.output, f.outputTw]) {
        const tokens = str.match(/"[^"]+"|\S+/g) ?? []
        for (const raw of tokens) {
          const body = raw.replace(/^"(.*)"$/, '$1').replace(/^!/, '')
          expect(() => new RegExp(body, 'i'), `${f.key}: ${raw}`).not.toThrow()
        }
      }
    }
  })

  it('全部结构化条目在真实语料下（EN & TW 双语）均可完整编译且总长 ≤250 字符', () => {
    const poolsEn = {
      waystone: poolCorpus(buildScenePool(data.craft.classes, 'waystone'), 'en'),
      tablet: poolCorpus(buildScenePool(data.craft.classes, 'tablet'), 'en'),
      relic: poolCorpus(buildScenePool(data.craft.classes, 'relic'), 'en'),
      general: data.modifier.stats.filter((r) => r[1] !== 'pseudo').map((r) => r[2] as string),
      vendor: data.modifier.stats.filter((r) => r[1] !== 'pseudo').map((r) => r[2] as string)
    }
    const poolsTw = {
      waystone: poolCorpus(buildScenePool(data.craft.classes, 'waystone'), 'tw'),
      tablet: poolCorpus(buildScenePool(data.craft.classes, 'tablet'), 'tw'),
      relic: poolCorpus(buildScenePool(data.craft.classes, 'relic'), 'tw'),
      general: data.modifier.stats.filter((r) => r[1] !== 'pseudo').map((r) => r[3] as string).filter(Boolean),
      vendor: data.modifier.stats.filter((r) => r[1] !== 'pseudo').map((r) => r[3] as string).filter(Boolean)
    }
    const tradeEnToTw = new Map<string, string>()
    for (const pass of [0, 1]) {
      for (const r of data.modifier.stats) {
        if (r[1] === 'pseudo') continue
        if (pass === 0 && r[1] !== 'explicit') continue
        if (r[2] && r[3] && !tradeEnToTw.has(r[2] as string)) tradeEnToTw.set(r[2] as string, r[3] as string)
      }
    }

    for (const f of BUILTIN_FAVORITES) {
      if (!f.state) continue
      for (const lang of ['en', 'tw'] as const) {
        const structural =
          f.scene === 'vendor' && f.state.vendor
            ? buildVendorRegex(f.state.vendor, lang).map(quoteVendorFragment)
            : f.scene === 'waystone' && f.state.waystone
              ? buildWaystoneRegex(f.state.waystone, lang).map(quoteVendorFragment)
              : f.scene === 'tablet' && f.state.tablet
                ? buildTabletRegex(f.state.tablet, lang).map(quoteVendorFragment)
                : []

        let groups: ConditionGroup[] = f.state.groups ?? []
        let corpus: string[]
        if (f.scene === 'waystone' || f.scene === 'tablet' || f.scene === 'relic') {
          const sp = buildScenePool(
            data.craft.classes,
            f.scene,
            f.scene === 'tablet' ? f.state.tablet?.types : f.scene === 'relic' ? f.state.relicCategories : undefined
          )
          corpus = poolCorpus(sp, lang)
          if (lang === 'tw') {
            const map = new Map(sp.map((a) => [a.linesEn[0], a.linesTw[0]]))
            groups = groups.map((g) => ({
              ...g,
              affixes: g.affixes.map((a) => ({ ...a, text: map.get(a.text) ?? a.text }))
            }))
          }
        } else {
          corpus = lang === 'en' ? poolsEn[f.scene] : poolsTw[f.scene]
          if (lang === 'tw') {
            groups = groups.map((g) => ({
              ...g,
              affixes: g.affixes.map((a) => ({ ...a, text: tradeEnToTw.get(a.text) ?? a.text }))
            }))
          }
        }

        const { fragments, compiled } = compileGroups(groups, corpus)
        expect(fragments.length, `${f.key} (${lang})`).toBe(groups.length)
        for (const c of compiled) {
          for (const d of c.details) expect(d.token, `${f.key} (${lang}): ${d.text}`).toBeTruthy()
        }
        const composed = composeSearchString([...structural, ...fragments])
        expect(composed.length, `${f.key} (${lang}) compiled len=${composed.length}`).toBeLessThanOrEqual(GAME_SEARCH_LIMIT)
        expect(composed.overLimit, `${f.key} (${lang}) overLimit`).toBe(false)
      }
    }
  })

  it('组合场景：避雷 + T15 未腐化在 EN & TW 双语均 ≤250 字符', () => {
    const avoid = BUILTIN_FAVORITES.find((f) => f.key === 'waystone-avoid')!
    const t15 = BUILTIN_FAVORITES.find((f) => f.key === 'waystone-t15-clean')!
    const sp = buildScenePool(data.craft.classes, 'waystone')

    for (const lang of ['en', 'tw'] as const) {
      const corpus = poolCorpus(sp, lang)
      const structural = buildWaystoneRegex(t15.state!.waystone!, lang).map(quoteVendorFragment)
      const map = new Map(sp.map((a) => [a.linesEn[0], a.linesTw[0]]))
      const groups =
        lang === 'tw'
          ? avoid.state!.groups!.map((g) => ({ ...g, affixes: g.affixes.map((a) => ({ ...a, text: map.get(a.text) ?? a.text })) }))
          : avoid.state!.groups!
      const { fragments } = compileGroups(groups, corpus)
      const compose = composeSearchString([...structural, ...fragments])
      expect(compose.length, `combined (${lang})`).toBeLessThanOrEqual(GAME_SEARCH_LIMIT)
      expect(compose.output).toContain(lang === 'tw' ? '階級 1[5-6]' : 'er 1[5-6]')
      expect(compose.output).toContain('"!')
    }
  })
})
