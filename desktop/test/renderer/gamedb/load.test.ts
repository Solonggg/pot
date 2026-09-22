/**
 * 读取器单测（游戏数据 SQLite 化 · 设计 §6.2）：
 * sql.js 载入 shared/data/game.db → loadGameData → GameData 形状与关键行数断言。
 * 六区块行数>0、StatRow 六元组、items 8 列、CraftMod 含 textCn/textTw、Waystone 类目 mod 池非空。
 * author: wangjie
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { getGameData } from '../../helpers/game-data'
import type { GameData } from '@shared/gamedb/types'

let data: GameData
beforeAll(async () => {
  data = await getGameData()
})

describe('GameData 词库区块形状', () => {
  it('六区块行数均 > 0', () => {
    const l = data.modifier
    expect(l.stats.length).toBeGreaterThan(0)
    expect(l.items.length).toBeGreaterThan(0)
    expect(l.statGroups.length).toBeGreaterThan(0)
    expect(l.filters.length).toBeGreaterThan(0)
    expect(l.currencies.length).toBeGreaterThan(0)
    expect(l.leagues.length).toBeGreaterThan(0)
  })

  it('stats 保留全部 8054 行（含同 id 多文本变体）', () => {
    expect(data.modifier.stats.length).toBe(8054)
  })

  it('稳定组（pseudo/explicit/skill）行与金标逐字节一致（v3 块内序不变）', () => {
    const s = data.modifier.stats
    // 首行 pseudo（稳定组，位置不变）
    expect(s[0]).toEqual([
      'pseudo.pseudo_total_cold_resistance', 'pseudo', '+#% total to Cold Resistance',
      '+#% 冰冷抗性', '+#% 冰冷抗性', ['cold', 'resistance']
    ])
    // 末行 skill（稳定组，位置不变）
    expect(s[8053]).toEqual([
      'skill.fireball', 'skill', 'Grants Skill: Level # Fireball',
      '賦予技能: 等級 # 火球', '赋予技能: 等级 # 火球', ['fire']
    ])
    // null 变体行：explicit 稳定组，同 (hash, text_en) 他前缀有译文，本行原始即 NULL（translated 维度还原，不得串译）
    expect(s[2118]).toEqual([
      'explicit.stat_1879206848', 'explicit', '#% increased effect of Fully Broken Armour',
      null, null, ['defences']
    ])
  })

  it('rune 归属行 group label = augment（前缀 rune → 组 augment 映射，集合保真）', () => {
    // v3：策展组组内序改为首次出现序（设计 §9 偏离），故按成员集合而非位置断言。
    const rune = data.modifier.stats.filter((r) => r[0].startsWith('rune.'))
    expect(rune.length).toBe(523)
    expect(rune.every((r) => r[1] === 'augment')).toBe(true)
    const bonded = rune.find((r) => r[0] === 'rune.stat_2280525771')
    expect(bonded).toEqual([
      'rune.stat_2280525771', 'augment', 'Bonded: # to maximum Life',
      '命定: #最大生命', '命定: #最大生命', ['life']
    ])
  })

  it('statGroups = 官方原 10 组（占位组已过滤）', () => {
    expect(data.modifier.statGroups.length).toBe(10)
    expect(data.modifier.statGroups.map((g) => g.id)).toEqual([
      'pseudo', 'explicit', 'implicit', 'fractured', 'crafted', 'enchant', 'rune', 'desecrated', 'sanctum', 'skill'
    ])
  })

  it('StatRow 为六元组 [id, group, en, tw, cn, tags]', () => {
    const r = data.modifier.stats[0]
    expect(r.length).toBe(6)
    expect(typeof r[0]).toBe('string') // id
    expect(typeof r[1]).toBe('string') // group
    expect(typeof r[2]).toBe('string') // en
    expect(Array.isArray(r[5])).toBe(true) // tags
  })

  it('items 为 8 列紧凑行 [category, typeEn, nameEn, typeTw, typeCn, nameTw, nameCn, unique]', () => {
    const r = data.modifier.items[0]
    expect(r.length).toBe(8)
    expect(typeof r[0]).toBe('string') // category
    expect(typeof r[1]).toBe('string') // typeEn
    expect(typeof r[7]).toBe('number') // unique 0/1
  })

  it('leagues 含 poe2 realm 赛季', () => {
    expect(data.modifier.leagues.some((l) => l.realm === 'poe2')).toBe(true)
  })
})

describe('GameData 做装区块形状', () => {
  it('classes 非空且带 group/label/池数组', () => {
    expect(data.craft.classes.length).toBeGreaterThan(0)
    const c = data.craft.classes[0]
    expect(typeof c.code).toBe('string')
    expect(typeof c.group).toBe('string')
    expect(c.label.en).toBeTruthy()
    expect(Array.isArray(c.prefix)).toBe(true)
    expect(Array.isArray(c.suffix)).toBe(true)
  })

  it('CraftMod 含 textCn/textTw 字段', () => {
    const withMod = data.craft.classes.find((c) => c.prefix.length > 0)!
    const m = withMod.prefix[0]
    expect(m).toHaveProperty('textEn')
    expect(m).toHaveProperty('textCn')
    expect(m).toHaveProperty('textTw')
    expect(typeof m.textEn).toBe('string')
  })

  it('Waystone Low 类目存在且 mod 池非空', () => {
    const ws = data.craft.classes.find((c) => c.code === 'Waystone Low')
    expect(ws).toBeTruthy()
    expect(ws!.prefix.length + ws!.suffix.length).toBeGreaterThan(0)
  })

  it('权重/互斥/别名/家族标题均已载入', () => {
    expect(Object.keys(data.craft.weights).length).toBeGreaterThan(0)
    expect(data.craft.exclusions.length).toBeGreaterThan(0)
    expect(Object.keys(data.craft.currencyAlias).length).toBeGreaterThan(0)
    expect(data.craft.familyLabels['LocalAttributeRequirements']).toEqual({ cn: '降低属性需求', tw: '降低屬性需求' })
  })

  it('currencyEffects 三语形状（poe2db 游戏内表述）', () => {
    const eff = data.craft.currencyEffects
    expect(Object.keys(eff).length).toBeGreaterThan(0)
    // 每条为 { en, cn, tw }（可空）
    const some = eff['Chaos Orb']
    expect(some).toBeTruthy()
    expect(some).toHaveProperty('en')
    expect(some).toHaveProperty('cn')
    expect(some).toHaveProperty('tw')
    // 至少一条中文表述非空
    expect(Object.values(eff).some((e) => e.cn)).toBe(true)
  })

  it('currencyImages 为 name_en → 相对图标路径（poe2db 本地优先、官方 CDN 回退双源）', () => {
    const img = data.craft.currencyImages
    expect(Object.keys(img).length).toBeGreaterThan(0)
    // 值为 poe2db 本地相对路径（item-icons/）或官方 CDN 相对路径（/ 开头），均非完整 URL
    for (const v of Object.values(img).slice(0, 50)) {
      expect(typeof v).toBe('string')
      expect(v.startsWith('item-icons/') || v.startsWith('/')).toBe(true)
      expect(v.startsWith('http')).toBe(false)
    }
    // 一个确定存在的通货有图标
    expect(img['Exalted Orb']).toBeTruthy()
  })
})
