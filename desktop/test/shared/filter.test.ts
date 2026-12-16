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
/** game.db 里没有（如试炼钥匙等任务道具）、但在游戏能正常加载的过滤器里出现过的名称。 */
const KNOWN_NAMES = new Set([
  'Bronze Key', 'Silver Key', 'Gold Key', 'Alchemy Shard', "Atziri's Call", "Dreamer's Knell"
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

  it('最后一条规则无条件显示其余物品', () => {
    const last = RULES[RULES.length - 1]
    expect(last.conds).toEqual([])
    expect(last.cells.every((c) => c === 'E')).toBe(true)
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

  it('分档组按显示下限拆成显示块和隐藏块', () => {
    const text = generateFilter('late', EMPTY, NO_VOICE)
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

  it('空列表条件安全跳过并产出静态告警（绝不生成无条件 Hide）', () => {
    const config: ItemFilterConfig = {
      voicePack: null,
      rules: {
        wisdom: { cells: ['hide', 'hide', 'hide', 'hide'], conds: [{ key: 'base', values: [] }] }
      }
    }
    const text = generateFilter('story', config, NO_VOICE)
    expect(text).not.toContain('# Pot wisdom')
    const warns = validateFilter(config)
    expect(warns).toContainEqual({ ruleId: 'wisdom', code: 'empty-list-cond', detail: 'base' })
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
        // 同底材 Heavy Belt 有两个传奇：一个 2E，一个 500E → 必须按最高价归 S 档
        { id: 'u1', name: 'Cheap Belt', baseType: 'Heavy Belt', iconUrl: '', category: 'accessory', currentPrice: 2, quantity: 100, history: [] },
        { id: 'u2', name: 'Headhunter', baseType: 'Heavy Belt', iconUrl: '', category: 'accessory', currentPrice: 500, quantity: 5, history: [] }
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

  it('多暗金同底材按最高价归档，且默认保留用户手动调整', () => {
    const config: ItemFilterConfig = {
      voicePack: null,
      rules: {
        essence: { items: { 'Greater Essence of Battle': 'hide' } }
      }
    }
    const res = rebalanceFilterByPrices(MOCK_CACHE, config, { keepManual: true })
    expect(res.ok).toBe(true)
    expect(res.skippedManual).toBe(1)
    expect(res.nextConfig?.rules.essence?.items?.['Greater Essence of Battle']).toBe('hide')
    expect(res.nextConfig?.rules.tablet?.items?.['Delirium Tablet']).toBe('A')
    expect(res.nextConfig?.rules['uniq-base']?.items?.['Heavy Belt']).toBe('S')

    const overwrite = rebalanceFilterByPrices(MOCK_CACHE, config, { keepManual: false })
    expect(overwrite.skippedManual).toBe(0)
    expect(overwrite.nextConfig?.rules.essence?.items?.['Greater Essence of Battle']).toBe('B')
  })
})
