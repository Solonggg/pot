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
import { generateFilter, groupBuckets, type VoiceContext } from '@shared/filter/generate'

const SHARED = resolve(__dirname, '../../../shared')
/** game.db 里没有（含 1.0.0 下线/改名旧底材）、但在游戏能正常加载的过滤器里出现过的名称（NeverSink 4.5.0）。 */
const KNOWN_NAMES = new Set([
  'Bronze Key', 'Silver Key', 'Gold Key', 'Alchemy Shard', "Atziri's Call", "Dreamer's Knell",
  'Rune of Acrobatics', 'Armoured Cap', 'Armoured Vest', 'Wyrm Quarterstaff', 'Plated Raiment', 'Steeltoe Boots'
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
      'Class', 'BaseType', 'Rarity', 'ItemLevel', 'AreaLevel', 'StackSize', 'Quality', 'Sockets', 'WaystoneTier', 'GemLevel',
      'UnidentifiedItemTier', 'HasExplicitMod', 'Width', 'Height', 'BaseArmour', 'BaseEvasion', 'BaseEnergyShield', 'Identified',
      'Corrupted', 'TwiceCorrupted', 'IsVaalUnique', 'Mirrored', 'AnyEnchantment', 'SetFontSize', 'SetTextColor', 'SetBorderColor',
      'SetBackgroundColor', 'MinimapIcon', 'PlayEffect', 'PlayAlertSound', 'CustomAlertSound', 'DisableDropSound'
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

  it('按物品名匹配语音包文件，其余物品用规则语音', () => {
    const ctx: VoiceContext = {
      pack: '音效',
      files: new Set(['神圣石', '卡兰德的魔镜']),
      cnName: (en) => ({ 'Divine Orb': '神圣石', 'Mirror of Kalandra': '卡兰德的魔镜' })[en]
    }
    const cur = blocks(generateFilter('story', { voicePack: '音效', rules: {} }, ctx)).filter((b) => b.includes('# Pot cur-s'))
    const divine = cur.find((b) => b.includes('CustomAlertSound "音效/神圣石.mp3" 300'))!
    expect(divine).toContain('BaseType == "Divine Orb"')
    expect(cur.some((b) => b.includes('BaseType == "Mirror of Kalandra"') && b.includes('卡兰德的魔镜.mp3'))).toBe(true)
    const rest = cur.find((b) => b.includes('"Orb of Annulment"'))!
    expect(rest).toContain('CustomAlertSound "音效/神圣石.mp3" 300')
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
