/**
 * game.db 持久单测（游戏数据 SQLite 化 · 第一阶段验收 3）
 * 用 node:sqlite 打开 resources/game.db，断言表齐全/行数>0、翻译覆盖率、
 * 已知词缀精确值、家族标题、currency_alias manual 覆盖。
 * author: wangjie
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'

const DB_PATH = resolve(__dirname, '../../resources/game.db')

let db: DatabaseSync
beforeAll(() => { db = new DatabaseSync(DB_PATH, { readOnly: true }) })
afterAll(() => { db.close() })

const count = (t: string): number => (db.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as { c: number }).c

const EXPECTED_TABLES = [
  'meta', 'stat_group', 'stat', 'stat_tag', 'item', 'currency', 'currency_alias',
  'filter', 'filter_option', 'league',
  'craft_class', 'craft_mod', 'craft_essence', 'craft_socketable',
  'craft_family_label', 'craft_weight', 'craft_exclusion', 'craft_tag'
]

describe('game.db 结构与行数', () => {
  it('全部预期表存在且行数 > 0', () => {
    const existing = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((r) => r.name)
    )
    for (const t of EXPECTED_TABLES) {
      expect(existing.has(t), `缺表 ${t}`).toBe(true)
      expect(count(t), `${t} 行数为 0`).toBeGreaterThan(0)
    }
  })

  it('stat 保留全部 8054 行（含同 id 多文本变体）', () => {
    expect(count('stat')).toBe(8054)
  })

  it('外键完好（foreign_key_check 干净）', () => {
    const v = db.prepare('PRAGMA foreign_key_check').all()
    expect(v.length).toBe(0)
  })
})

describe('craft_mod 翻译覆盖率', () => {
  it('text_cn 覆盖率 ≥ 92%（金标核验证明与旧运行时逐字节相同，真实上限 ~93%）', () => {
    const row = db.prepare('SELECT COUNT(*) t, SUM(text_cn IS NOT NULL) cn FROM craft_mod').get() as { t: number; cn: number }
    const pct = (row.cn / row.t) * 100
    expect(pct).toBeGreaterThanOrEqual(92)
  })
})

describe('已知词缀精确翻译值', () => {
  it('Ring 池 +(31—33) to Dexterity → +(31—33)点敏捷', () => {
    const r = db
      .prepare("SELECT text_cn FROM craft_mod WHERE class_code='Ring' AND text_en='+(31—33) to Dexterity' LIMIT 1")
      .get() as { text_cn: string } | undefined
    expect(r?.text_cn).toBe('+(31—33)点敏捷')
  })

  it('Waystone Low 池存在且含已译词缀', () => {
    const total = (db.prepare("SELECT COUNT(*) c FROM craft_mod WHERE class_code='Waystone Low'").get() as { c: number }).c
    const cn = (db.prepare("SELECT COUNT(*) c FROM craft_mod WHERE class_code='Waystone Low' AND text_cn IS NOT NULL").get() as { c: number }).c
    expect(total).toBeGreaterThan(0)
    expect(cn).toBeGreaterThan(0)
  })

  it('某敏捷词缀翻译数值区间原样保留', () => {
    const r = db
      .prepare("SELECT text_en, text_cn FROM craft_mod WHERE text_en='+(28—30) to Dexterity' AND text_cn IS NOT NULL LIMIT 1")
      .get() as { text_en: string; text_cn: string } | undefined
    expect(r?.text_cn).toBe('+(28—30)点敏捷')
  })
})

describe('craft_family_label 与 currency_alias', () => {
  it('LocalAttributeRequirements = 降低属性需求 / 降低屬性需求', () => {
    const r = db.prepare("SELECT name_cn, name_tw FROM craft_family_label WHERE family='LocalAttributeRequirements'").get() as
      | { name_cn: string; name_tw: string }
      | undefined
    expect(r?.name_cn).toBe('降低属性需求')
    expect(r?.name_tw).toBe('降低屬性需求')
  })

  it("currency_alias 'Exalted Orb' → 崇高石 且 manual 覆盖生效", () => {
    const r = db.prepare("SELECT name_cn, source FROM currency_alias WHERE name_en='Exalted Orb'").get() as
      | { name_cn: string; source: string }
      | undefined
    expect(r?.name_cn).toBe('崇高石')
    expect(r?.source).toBe('manual')
  })
})
