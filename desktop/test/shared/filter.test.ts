/**
 * 物品过滤器：规则表自检与 .filter 生成。
 * author: wangjie
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { RULES } from '@shared/filter/rules'
import { FILTER_CLASSES, RARITIES, type ItemFilterConfig } from '@shared/filter/model'
import { generateFilter, groupBuckets, validateFilter, type VoiceContext } from '@shared/filter/generate'
import { normalizeScoutItemName, rebalanceFilterByPrices, tierForPrice } from '@shared/filter/price-tier'
import type { PricesCache } from '@shared/prices'

const SHARED = resolve(__dirname, '../../../shared')
/** game.db 里没有（如试炼钥匙、1.0 热修新名与低级溶剂）、但已由真实 1.0 BaseItemTypes.datc64 校验合法的名称。 */
const KNOWN_NAMES = new Set([
  'Bronze Key', 'Silver Key', 'Gold Key', 'Alchemy Shard', "Atziri's Call", "Dreamer's Knell",
  'Sanguar Oil', 'Sanguar Resin', 'Sanguar Thread',
  'Thaumaturgic Flux (Level 1)', 'Thaumaturgic Flux (Level 2)', 'Thaumaturgic Flux (Level 3)', 'Thaumaturgic Flux (Level 4)',
  'Mutated Verisium', 'Corrupted Verisium', 'Founders Verisium'
])

let db: DatabaseSync
beforeAll(() => {
  db = new DatabaseSync(resolve(SHARED, 'data/game.db'), { readOnly: true })
})
afterAll(() => db.close())

const EMPTY: ItemFilterConfig = { voicePack: null, rules: {} }
const NO_VOICE: VoiceContext = { pack: null, files: new Set(), cnName: () => undefined }
const blocks = (text: string): string[] => text.split('\r\n\r\n').filter((b) => /^(Show|Hide)/.test(b))

describe('规则表', () => {
  it('id 唯一，图标文件存在', () => {
    expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length)
    for (const r of RULES) expect(existsSync(resolve(SHARED, 'assets', r.icon)), r.icon).toBe(true)
  })

  it('物品名都能在 game.db 或已知名称里找到', () => {
    const known = new Set<string>(KNOWN_NAMES)
    for (const row of db.prepare('SELECT name_en, base_type_en FROM item').all() as { name_en: string; base_type_en: string | null }[]) {
      known.add(row.name_en)
      if (row.base_type_en) known.add(row.base_type_en)
    }
    const missing: string[] = []
    for (const r of RULES) {
      const names = [
        ...r.conds.flatMap((c) => (c.key === 'base' && !c.partial ? c.values : [])),
        ...Object.values(r.groups ?? {}).flat()
      ]
      for (const n of names) if (!known.has(n)) missing.push(`${r.id}: ${n}`)
    }
    expect(missing).toEqual([])
  })

  it('类别与稀有度取值合法', () => {
    for (const r of RULES) {
      for (const c of r.conds) {
        if (c.key === 'class') for (const v of c.values) expect(FILTER_CLASSES[v], `${r.id}: ${v}`).toBeDefined()
        if (c.key === 'rarity') for (const v of c.values) expect(RARITIES).toContain(v)
      }
    }
  })

  it('1.0.0 合法物品类别：不含已废弃的 Shields，包含拆分的盾牌/胎赠/碑牌且不遮蔽传奇碑牌', () => {
    expect(FILTER_CLASSES['Shields']).toBeUndefined()
    expect(FILTER_CLASSES['Tower Shields']).toBeDefined()
    expect(FILTER_CLASSES['Crest Shields']).toBeDefined()
    expect(FILTER_CLASSES['Targes']).toBeDefined()
    expect(FILTER_CLASSES['Wombgifts']).toBeDefined()
    expect(FILTER_CLASSES['Tablet']).toBeDefined()
    const tablet = RULES.find((r) => r.id === 'tablet')!
    expect(tablet.conds).toContainEqual({ key: 'class', values: ['Tablet'] })
    expect(tablet.conds).toContainEqual({ key: 'rarity', values: ['Normal', 'Magic', 'Rare'] })
    const fragment = RULES.find((r) => r.id === 'fragment')!
    expect(fragment.conds).toContainEqual({ key: 'class', values: ['Map Fragments'] })
    const wombgift = RULES.find((r) => r.id === 'wombgift')!
    expect(wombgift.conds).toContainEqual({ key: 'class', values: ['Wombgifts'] })
  })

  it('分档组内同一物品只出现在一档', () => {
    for (const r of RULES.filter((x) => x.groups)) {
      const all = Object.values(r.groups ?? {}).flat()
      expect(new Set(all).size, r.id).toBe(all.length)
    }
  })

  it('最后一条规则无条件高亮显示其余未知物品（NeverSink 安全防漏兜底）', () => {
    const last = RULES[RULES.length - 1]
    expect(last.conds).toEqual([])
    expect(last.cells.every((c) => c === 'A')).toBe(true)
  })

  it('高价值 1.0 物品在四档过滤器（含速刷）下绝不隐藏且不含失效热修旧名', () => {
    const mustShowItems: Array<{ ruleId?: string; base: string }> = [
      { base: 'Mirror of Kalandra' },
      { base: 'Divine Orb' },
      { base: "Hinekora's Lock" },
      { base: 'Eternal Gold' },
      { base: 'Auric Gold' },
      { base: 'Bloodvial of Komaki' },
      { base: 'Sanguar Oil' },
      { base: 'Azmeri Reliquary Key' },
      { base: "Sevira's First Signet" },
      { base: "Silas' Hunger" },
      { base: 'Revelatory Wombgift' },
      { ruleId: 'uniq-base', base: 'Silk Robe' },
      { ruleId: 'uniq-base', base: 'Utility Belt' },
      { ruleId: 'uniq-base', base: 'Heavy Belt' },
      { ruleId: 'uniq-base', base: 'Wide Belt' }
    ]
    for (const profile of ['story', 'early', 'late', 'speed'] as const) {
      const text = generateFilter(profile, EMPTY, NO_VOICE)
      expect(text).not.toContain('"Crimson Copper"')
      expect(text).not.toContain('"Crimson Leather"')
      expect(text).not.toContain('"Crimson Silver"')
      const bs = blocks(text)
      for (const item of mustShowItems) {
        const hit = bs.find(
          (b) => b.includes(`"${item.base}"`) && (!item.ruleId || b.includes(`# Pot ${item.ruleId}`))
        )
        expect(hit, `${profile} missing ${item.base}`).toBeDefined()
        expect(hit!.startsWith('Show'), `${profile} hid ${item.base}`).toBe(true)
      }
      // 所有 Hide 块必须带 DisableDropSound 与小字号（静音防噪音）
      for (const h of bs.filter((b) => b.startsWith('Hide'))) {
        expect(h).toContain('DisableDropSound')
        expect(h).toContain('SetFontSize 18')
      }
    }
  })
})

describe('生成 .filter', () => {
  it('CRLF 换行，每块只含合法关键字', () => {
    const text = generateFilter('story', EMPTY, NO_VOICE)
    expect(text.includes('\r\n')).toBe(true)
    expect(/[^\r]\n/.test(text)).toBe(false)
    const keywords = new Set([
      'Class', 'BaseType', 'Rarity', 'ItemLevel', 'AreaLevel', 'DropLevel', 'StackSize', 'Quality', 'Sockets', 'WaystoneTier', 'GemLevel',
      'UnidentifiedItemTier', 'HasExplicitMod', 'Width', 'Height', 'BaseArmour', 'BaseEvasion', 'BaseEnergyShield', 'BaseWard',
      'BaseDefencePercentile', 'Identified', 'Corrupted', 'TwiceCorrupted', 'IsVaalUnique', 'Mirrored', 'AnyEnchantment',
      'SetFontSize', 'SetTextColor', 'SetBorderColor', 'SetBackgroundColor', 'MinimapIcon', 'PlayEffect', 'PlayAlertSound',
      'CustomAlertSound', 'CustomAlertSoundOptional', 'DisableDropSound'
    ])
    for (const b of blocks(text)) {
      for (const line of b.split('\r\n').slice(1).filter(Boolean)) expect(keywords.has(line.trim().split(' ')[0]), line).toBe(true)
    }
  })

  it('剧情阶段：任务物品按 S 档显示，off 的规则不写入', () => {
    const text = generateFilter('story', EMPTY, NO_VOICE)
    const quest = blocks(text).find((b) => b.startsWith('Show # Pot quest\r\n'))!
    expect(quest).toContain('Class == "Quest Items"')
    expect(quest).toContain('SetFontSize 45')
    expect(quest).toContain('SetBackgroundColor 217 4 31 255')
    expect(quest).toContain('MinimapIcon 0 Red Pentagon')
    expect(quest).toContain('PlayEffect Red')
    expect(quest).toContain('PlayAlertSound 6 300')
    expect(text).not.toContain('# Pot ws-16')
  })

  it('除速刷档屏蔽品质与打孔通货外，其余通货、玩法通货与换界石在四档默认配置下均不隐藏', () => {
    const mustShowIds = new Set(
      RULES.filter((r) => r.section === 'currency' || r.section === 'league' || r.id.startsWith('ws-')).map((r) => r.id)
    )
    const sampleItems = ['Crimson Iron', 'Scroll of Wisdom', 'Orb of Transmutation', 'Alchemy Shard', 'Greater Essence of Battle', 'Vision Rune']
    const qualityItems = ["Arcanist's Etcher", "Armourer's Scrap", "Artificer's Orb", "Blacksmith's Whetstone", "Glassblower's Bauble"]
    for (const profile of ['story', 'early', 'late', 'speed'] as const) {
      const bs = blocks(generateFilter(profile, EMPTY, NO_VOICE))
      const hidden = bs.filter((b) => {
        if (!b.startsWith('Hide # Pot ')) return false
        const id = b.split('\r\n')[0].slice('Hide # Pot '.length)
        if (profile === 'speed' && id === 'cur-quality') return false
        return mustShowIds.has(id)
      })
      expect(hidden, `${profile} hid currency/waystone rules`).toEqual([])
      for (const item of sampleItems) {
        const hit = bs.find((b) => b.includes(`"${item}"`))
        expect(hit, `${profile} missing ${item}`).toBeDefined()
        expect(hit!.startsWith('Show'), `${profile} hid ${item}`).toBe(true)
      }
      const qualBlock = bs.find((b) => b.includes('# Pot cur-quality\r\n'))
      expect(qualBlock, `${profile} missing cur-quality`).toBeDefined()
      for (const item of qualityItems) expect(qualBlock).toContain(`"${item}"`)
      if (profile === 'speed') {
        expect(qualBlock!.startsWith('Hide')).toBe(true)
        expect(qualBlock).toContain('DisableDropSound')
        expect(qualBlock).toContain('SetFontSize 18')
      } else {
        expect(qualBlock!.startsWith('Show')).toBe(true)
      }
      if (profile !== 'story') {
        const wsLow = bs.find((b) => b.startsWith('Show # Pot ws-low\r\n'))
        expect(wsLow, `${profile} missing Show ws-low`).toBeDefined()
      }
    }
  })

  it('分档组按显示下限拆成显示块和隐藏块', () => {
    const config: ItemFilterConfig = { voicePack: null, rules: { essence: { cells: ['E', 'E', 'C', 'B'] } } }
    const text = generateFilter('late', config, NO_VOICE)
    const ess = blocks(text).filter((b) => b.includes('# Pot essence'))
    expect(ess.find((b) => b.includes('"Essence of Delirium"'))!.startsWith('Show')).toBe(true)
    expect(ess.find((b) => b.includes('"Greater Essence of Battle"'))!.startsWith('Hide')).toBe(true)
  })

  it('按物品名匹配语音包文件，使用 CustomAlertSoundOptional + PlayAlertSound 兜底', () => {
    const ctx: VoiceContext = {
      pack: '音效',
      files: new Set(['神圣石', '卡兰德的魔镜']),
      cnName: (en) => ({ 'Divine Orb': '神圣石', 'Mirror of Kalandra': '卡兰德的魔镜' })[en]
    }
    const cur = blocks(generateFilter('story', { voicePack: '音效', rules: {} }, ctx)).filter((b) => b.includes('# Pot cur-s'))
    const divine = cur.find((b) => b.includes('BaseType == "Divine Orb"'))!
    expect(divine).toContain('CustomAlertSoundOptional "音效/神圣石.mp3" 300')
    expect(divine).toContain('PlayAlertSound 6 300')
    expect(cur.some((b) => b.includes('BaseType == "Mirror of Kalandra"') && b.includes('CustomAlertSoundOptional "音效/卡兰德的魔镜.mp3" 300'))).toBe(true)
    const rest = cur.find((b) => b.includes('"Orb of Annulment"'))!
    expect(rest).toContain('CustomAlertSoundOptional "音效/神圣石.mp3" 300')
  })

  it('空列表条件或删空全部条件安全跳过并产出静态告警（绝不生成无条件 Hide）', () => {
    const config: ItemFilterConfig = {
      voicePack: null,
      rules: {
        wisdom: { cells: ['hide', 'hide', 'hide', 'hide'], conds: [{ key: 'base', values: [] }] },
        gold: { cells: ['hide', 'hide', 'hide', 'hide'], conds: [] }
      }
    }
    const text = generateFilter('story', config, NO_VOICE)
    expect(text).not.toContain('# Pot wisdom')
    expect(text).not.toContain('# Pot gold\r\n')
    const warns = validateFilter(config)
    expect(warns).toContainEqual({ ruleId: 'wisdom', code: 'empty-list-cond', detail: 'base' })
    expect(warns).toContainEqual({ ruleId: 'gold', code: 'empty-conds' })
  })

  it('玩家修改：档位、条件、分档、语音', () => {
    const config: ItemFilterConfig = {
      voicePack: null,
      rules: {
        wisdom: { cells: ['hide', 'hide', 'hide', 'hide'] },
        'cur-exalt-stack': { conds: [{ key: 'base', values: ['Exalted Orb'] }, { key: 'stack', op: '>=', value: 5 }] },
        essence: { items: { 'Essence of Delirium': 'hide' } },
        quest: { voice: 'none' }
      }
    }
    const text = generateFilter('story', config, NO_VOICE)
    const bs = blocks(text)
    expect(bs.find((b) => b.includes('# Pot wisdom'))!.startsWith('Hide')).toBe(true)
    expect(bs.find((b) => b.includes('# Pot cur-exalt-stack'))).toContain('StackSize >= 5')
    expect(bs.find((b) => b.includes('# Pot essence') && b.includes('"Essence of Delirium"'))!.startsWith('Hide')).toBe(true)
    expect(bs.find((b) => b.startsWith('Show # Pot quest\r\n'))).not.toContain('AlertSound')
    const essence = RULES.find((r) => r.id === 'essence')!
    expect(groupBuckets(essence, config.rules.essence).hide).toEqual(['Essence of Delirium'])
  })
})

describe('按实时物价重排分档', () => {
  const MOCK_CACHE: PricesCache = {
    version: 1,
    league: 'Conquerors',
    syncedAt: '2026-12-16T00:00:00Z',
    meta: {
      leagues: [{ value: 'Conquerors', isCurrent: true, divinePrice: 200 }],
      currency: [],
      unique: []
    },
    data: {
      'currency|essences': [
        { id: '1', name: 'Essence of Delirium', iconUrl: '', category: 'essences', currentPrice: 250, quantity: 100, history: [] },
        { id: '2', name: 'Greater Essence of Battle', iconUrl: '', category: 'essences', currentPrice: 12, quantity: 100, history: [] }
      ],
      'currency|fragments': [
        { id: '3', name: 'Delirium Precursor Tablet', iconUrl: '', category: 'fragments', currentPrice: 60, quantity: 50, history: [] }
      ],
      'unique|accessory': [
        // 同底材 Gold Amulet（预设 E 档）有两个传奇：一个 2E，一个 500E → 必须按最高价归 S 档
        { id: 'u1', name: 'Cheap Amulet', baseType: 'Gold Amulet', iconUrl: '', category: 'accessory', currentPrice: 2, quantity: 100, history: [] },
        { id: 'u2', name: 'Chase Amulet', baseType: 'Gold Amulet', iconUrl: '', category: 'accessory', currentPrice: 500, quantity: 5, history: [] }
      ]
    }
  }

  it('Precursor Tablet 别名与档位阈值正确', () => {
    expect(normalizeScoutItemName('Delirium Precursor Tablet')).toBe('Delirium Tablet')
    expect(tierForPrice(200, 200)).toBe('S')
    expect(tierForPrice(45, 200)).toBe('A')
    expect(tierForPrice(12, 200)).toBe('B')
    expect(tierForPrice(2, 200)).toBe('C')
    expect(tierForPrice(0.5, 200)).toBe('D')
    expect(tierForPrice(0.1, 200)).toBe('E')
  })

  it('多暗金同底材按最高价归档，且连续重排只保留真正手改项不锁死自动项', () => {
    const config: ItemFilterConfig = {
      voicePack: null,
      rules: {
        essence: { items: { 'Greater Essence of Battle': 'hide' } }
      }
    }
    const res1 = rebalanceFilterByPrices(MOCK_CACHE, config, { keepManual: true })
    expect(res1.ok).toBe(true)
    expect(res1.skippedManual).toBe(1)
    expect(res1.nextConfig?.rules.essence?.items?.['Greater Essence of Battle']).toBe('hide')
    expect(res1.nextConfig?.rules.tablet?.items?.['Delirium Tablet']).toBe('A')
    expect(res1.nextConfig?.rules.tablet?.autoItemKeys).toContain('Delirium Tablet')
    expect(res1.nextConfig?.rules['uniq-base']?.items?.['Gold Amulet']).toBe('S')

    // 价格变动后二次重排（仍 keepManual=true）：自动项 Delirium Tablet 必须随新价降回 C，手改项 Greater Essence of Battle 保持 hide
    const cache2: PricesCache = {
      ...MOCK_CACHE,
      data: {
        ...MOCK_CACHE.data,
        'currency|fragments': [
          { id: '3', name: 'Delirium Precursor Tablet', iconUrl: '', category: 'fragments', currentPrice: 2, quantity: 50, history: [] }
        ]
      }
    }
    const res2 = rebalanceFilterByPrices(cache2, res1.nextConfig!, { keepManual: true })
    expect(res2.ok).toBe(true)
    expect(res2.skippedManual).toBe(1)
    expect(res2.nextConfig?.rules.essence?.items?.['Greater Essence of Battle']).toBe('hide')
    expect(res2.nextConfig?.rules.tablet?.items?.['Delirium Tablet']).toBe('C')

    const overwrite = rebalanceFilterByPrices(MOCK_CACHE, config, { keepManual: false })
    expect(overwrite.skippedManual).toBe(0)
    expect(overwrite.nextConfig?.rules.essence?.items?.['Greater Essence of Battle']).toBe('B')
  })
})
