/**
 * 搜索串单测：生成规则（简繁互转、拼音首字母、多音字、归一化与共用规则一致）+ game.db 实际落库抽样。
 * author: wangjie
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'
import { buildSearchKey, initials, normalizeForMatch } from '../../pipeline/lib/search-key.mjs'
import { normalizeForMatch as sharedNormalize } from '../../src/shared/modifier/normalize'

const DB_PATH = resolve(__dirname, '../../../shared/data/game.db')

/** 查询串按两端同一规则归一后是否命中搜索串 */
const hits = (key: string, q: string): boolean => key.includes(sharedNormalize(q))

describe('搜索串生成规则', () => {
  it('剥离石：国服名、国服名转繁、繁中名、繁中转简、两种拼音首字母、英文都能搜到', () => {
    const key = buildSearchKey('Orb of Annulment', ['剥离石'], ['無效石'])
    for (const q of ['剥离石', '剝離石', '无效石', '無效石', 'bls', 'wxs', 'orb of annul', 'Annulment']) expect(hits(key, q)).toBe(true)
    expect(hits(key, '崇高石')).toBe(false)
  })

  it('多音字展开多种读音，结合上下文的读音排第一', () => {
    const list = initials('长杖')
    expect(list[0]).toBe('cz')
    expect(list).toContain('zz')
    expect(initials('火焰伤害提高 #%')[0]).toBe('hyshtg')
    expect(initials('local maximum')).toEqual([])
  })

  it('多音字展开最多 8 种', () => {
    expect(initials('长长长长长').length).toBeLessThanOrEqual(8)
  })

  it('词缀文本去掉数值与符号后匹配', () => {
    const key = buildSearchKey('+(31—33) to Dexterity', ['+(31—33) 敏捷'], ['+(31—33) 敏捷'])
    expect(hits(key, '敏捷')).toBe(true)
    expect(hits(key, 'mj')).toBe(true)
    expect(hits(key, 'dexterity')).toBe(true)
  })

  it('归一化与 src/shared/modifier/normalize.ts 一致', () => {
    for (const s of ['Orb of Annulment', '+(31—33) 敏捷', 'Ａｔｚｉｒｉ\'s', '火焰伤害提高 #%', '###', '  ']) {
      expect(normalizeForMatch(s)).toBe(sharedNormalize(s))
    }
  })
})

describe('game.db 搜索串落库', () => {
  let db: DatabaseSync
  beforeAll(() => { db = new DatabaseSync(DB_PATH, { readOnly: true }) })
  afterAll(() => { db.close() })
  const one = (sql: string): string => String((db.prepare(sql).get() as { k: string }).k)

  it('物品：剥离石各种写法', () => {
    const key = one("SELECT search_key k FROM item WHERE name_en = 'Orb of Annulment'")
    for (const q of ['剥离石', '剝離石', '无效石', '無效石', 'bls', 'wxs']) expect(hits(key, q)).toBe(true)
  })

  it('词缀与精髓效果：简繁、拼音首字母', () => {
    const mod = one("SELECT search_key k FROM modifier WHERE text_cn LIKE '火焰伤害提高%' LIMIT 1")
    for (const q of ['火焰伤害', '火焰傷害', 'hysh']) expect(hits(mod, q)).toBe(true)
    const eff = one("SELECT e.search_key k FROM item_currency_effect e JOIN item i ON i.id = e.item_id WHERE i.name_en = 'Greater Essence of the Infinite' LIMIT 1")
    for (const q of ['力量', 'll', 'strength']) expect(hits(eff, q)).toBe(true)
  })

  it('物品类别：简繁、拼音首字母、英文', () => {
    const key = one("SELECT search_key k FROM item_class WHERE code = 'Belt'")
    for (const q of ['腰带', '腰帶', 'yd', 'belt']) expect(hits(key, q)).toBe(true)
  })

  it('词缀目录：伪属性简繁、拼音首字母、英文', () => {
    const key = one("SELECT search_key k FROM modifier_stat WHERE hash = 'pseudo_total_elemental_resistance'")
    for (const q of ['元素抗性', 'yskx', 'elemental resistance']) expect(hits(key, q)).toBe(true)
  })
})
