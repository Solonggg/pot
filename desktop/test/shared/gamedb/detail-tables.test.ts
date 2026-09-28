/**
 * 游戏内容详情五表读取器单测：sql.js 打开真实 shared/data/game.db，
 * 断言 item_skill_effect / item_gem_detail / item_currency_detail / item_unique_detail / 异界标记两表
 * 行数阈值 + 一条抽样（tt_en 可解析出 lines 数组、Detonate Dead 四目录经 item_ref 反查）。
 * 物品中心重设计后详情表并入 item 脊柱（item_id 关联），gem_id 经 item_ref(source='poe2db-gem') 还原。
 * author: wangjie
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import initSqlJs from 'sql.js'

const RES = resolve(__dirname, '../../../resources')
const SHARED_DATA = resolve(__dirname, '../../../../shared/data')

type SqlValue = string | number | Uint8Array | null
interface Db {
  exec(sql: string): { columns: string[]; values: SqlValue[][] }[]
  close(): void
}

let db: Db
beforeAll(async () => {
  const SQL = await initSqlJs({ wasmBinary: readFileSync(resolve(RES, 'sql-wasm.wasm')) })
  db = new SQL.Database(readFileSync(resolve(SHARED_DATA, 'game.db')))
})

/** 单值查询 */
function one(sql: string): SqlValue {
  const r = db.exec(sql)
  return r.length && r[0].values.length ? r[0].values[0][0] : null
}

describe('game.db 游戏内容详情五表', () => {
  it('五表行数达阈值', () => {
    expect(Number(one('SELECT COUNT(*) FROM item_skill_effect'))).toBeGreaterThanOrEqual(600)
    expect(Number(one('SELECT COUNT(*) FROM item_gem_detail'))).toBeGreaterThanOrEqual(100)
    expect(Number(one('SELECT COUNT(*) FROM item_currency_detail'))).toBeGreaterThanOrEqual(594)
    expect(Number(one('SELECT COUNT(*) FROM item_unique_detail'))).toBeGreaterThanOrEqual(400)
    expect(Number(one('SELECT COUNT(*) FROM expedition_rumour'))).toBe(20)
  })

  it('item_skill_effect：Detonate Dead 关联 4 个目录（经 item_ref 反查 gem_id）', () => {
    expect(
      Number(
        one(
          "SELECT COUNT(*) FROM item_skill_effect s JOIN item_ref r ON r.item_id = s.item_id AND r.source = 'poe2db-gem' WHERE r.ext_key = 'Detonate_Dead'"
        )
      )
    ).toBe(4)
  })

  it('item_currency_detail：抽一条 tt_en 可解析出 lines 数组', () => {
    const tt = one('SELECT tt_en FROM item_currency_detail WHERE tt_en IS NOT NULL LIMIT 1')
    const obj = JSON.parse(String(tt))
    expect(Array.isArray(obj.lines)).toBe(true)
    expect(obj.lines.length).toBeGreaterThan(0)
  })

  it('item_currency_detail：镶嵌物带三语类别', () => {
    expect(one("SELECT category_en || '|' || category_tw FROM item_currency_detail d JOIN item i ON i.id = d.item_id WHERE i.name_en = 'Iron Rune'")).toBe('Rune|符文')
    expect(one("SELECT category_en FROM item_currency_detail d JOIN item i ON i.id = d.item_id WHERE i.name_en = 'Raven-Touched Shard'")).toBe('Congealed Mist')
  })

  it('item_currency_effect：精髓 / 镶嵌物效果译文取自 poe2db 详情页原文，保留游戏内换行', () => {
    const cn = (en: string) =>
      one(`SELECT e.text_cn FROM item_currency_effect e JOIN item i ON i.id = e.item_id WHERE i.name_en = '${en}' LIMIT 1`)
    expect(cn('Essence of the Abyss')).toBe('深渊领主的印记')
    expect(cn('Greater Essence of the Infinite')).toBe('力量、敏捷或智慧 +(25—27)')
    expect(one("SELECT text_cn FROM item_currency_effect WHERE text_en LIKE '+(142%Spell Skills' LIMIT 1")).toBe('+(142—188) 魔力上限\n所有法术技能等级 +1')
    expect(Number(one('SELECT COUNT(*) FROM item_currency_effect WHERE text_cn IS NULL OR text_tw IS NULL'))).toBe(0)
  })

  it('item_unique_detail：抽一条 tt_en 可解析出 lines 数组', () => {
    const tt = one('SELECT tt_en FROM item_unique_detail LIMIT 1')
    const obj = JSON.parse(String(tt))
    expect(Array.isArray(obj.lines)).toBe(true)
    expect(obj.lines.length).toBeGreaterThan(0)
  })

  it('atlas_mark_affix：换界石与碑牌都有词缀，预设带下限', () => {
    expect(Number(one("SELECT COUNT(*) FROM atlas_mark_affix WHERE target = 'waystone'"))).toBeGreaterThan(0)
    expect(Number(one("SELECT COUNT(*) FROM atlas_mark_affix WHERE target = 'tablet'"))).toBeGreaterThan(0)
    expect(
      Number(one("SELECT preset_min FROM atlas_mark_affix WHERE target = 'waystone' AND stat_id = 'map_abyss_overrun_extra_pits'"))
    ).toBe(3)
  })
})
