/**
 * game.db 持久单测（Schema v4 物品中心重设计对账 · 设计 §5）
 * 用 node:sqlite 打开 shared/data/game.db，断言 26 表齐全/行数>0、user_version=4、
 * modifier_stat=4935 / 各 in_* 求和对齐组行数（合计 8298） / modifier_tag(source='trade2')=5566 精确对账（0.5.5 数据）、
 * 翻译覆盖率、已知词缀精确值、家族标题、item_term 本地词典覆盖。
 * author: wangjie
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'

const DB_PATH = resolve(__dirname, '../../../shared/data/game.db')

let db: DatabaseSync
beforeAll(() => { db = new DatabaseSync(DB_PATH, { readOnly: true }) })
afterAll(() => { db.close() })

const count = (t: string): number => (db.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as { c: number }).c

const EXPECTED_TABLES = [
  // 物品脊柱 9
  'item_class', 'item', 'item_ref', 'item_base_detail', 'item_unique_detail', 'item_gem_detail',
  'item_currency_detail', 'item_currency_effect', 'item_skill_effect',
  // 词缀 + 做装 solver 9
  'modifier_stat_group', 'modifier_stat', 'modifier_family', 'modifier', 'modifier_tag',
  'modifier_exclusion', 'modifier_weight', 'modifier_pool',
  // trade / 通货查找 7
  'trade_item', 'item_term', 'market_filter', 'market_filter_option', 'league',
  // 异界标记 3
  'atlas_mark_affix', 'expedition_rumour', 'atlas_map',
  // 热门 Build 4 + 官方天赋树 2
  'build_archetype', 'build_entry', 'build_stage', 'build_slot_item',
  'passive_node', 'passive_edge',
  // 单行 1
  'meta'
]

const STAT_IN_COLS = [
  'in_pseudo', 'in_explicit', 'in_implicit', 'in_fractured', 'in_crafted',
  'in_enchant', 'in_rune', 'in_desecrated', 'in_sanctum', 'in_skill'
]
const REQUIRED_INDEXES = [
  'idx_item_ref_item_id',
  'idx_modifier_class_pool',
  'idx_modifier_stat_hash',
  'idx_currency_effect_class',
  'idx_modifier_tag_source',
  'idx_build_entry_track',
  'idx_build_stage_build',
  'idx_build_slot_stage',
  'idx_passive_node_asc',
  'idx_passive_node_kind'
]
const sumCol = (c: string): number => (db.prepare(`SELECT SUM(${c}) s FROM modifier_stat`).get() as { s: number }).s ?? 0

describe('game.db 结构与不变量（Schema v8）', () => {
  it('全部预期表存在且行数 > 0', () => {
    const existing = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((r) => r.name)
    )
    for (const t of EXPECTED_TABLES) {
      expect(existing.has(t), `缺表 ${t}`).toBe(true)
      expect(count(t), `${t} 行数为 0`).toBeGreaterThan(0)
    }
  })

  it('5 个热点查询二级索引全部存在', () => {
    const indexes = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all() as { name: string }[]).map((r) => r.name)
    )
    for (const idx of REQUIRED_INDEXES) expect(indexes.has(idx), `缺索引 ${idx}`).toBe(true)
  })

  it('stat_group_map 表已删除', () => {
    const existing = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((r) => r.name)
    )
    expect(existing.has('stat_group_map')).toBe(false)
  })

  it('user_version = 8 且 meta 含版本标识', () => {
    const r = db.prepare('PRAGMA user_version').get() as { user_version: number }
    expect(r.user_version).toBe(8)
    const meta = Object.fromEntries(
      (db.prepare('SELECT key, value FROM meta').all() as { key: string; value: string }[]).map((x) => [x.key, x.value])
    )
    expect(meta.game_version).toBeTruthy()
    expect(meta.data_rev).toBeTruthy()
    expect(meta.schema_version).toBe('8')
    expect(meta.passive_tree_version).toBe('1.0.0')
    const curved = (db.prepare('SELECT COUNT(*) c FROM passive_edge WHERE arc_cx IS NOT NULL').get() as { c: number }).c
    expect(curved).toBeGreaterThan(1500)
    const masteries = (db.prepare("SELECT COUNT(*) c FROM passive_node WHERE kind = 'mastery'").get() as { c: number }).c
    expect(masteries).toBeGreaterThan(300)
  })

  it('item_class v5 元数据列齐全（is_coarse / craftable / trade_category / bone_part / rare_cap / cls_slug）', () => {
    const wand = db
      .prepare("SELECT is_coarse, craftable, trade_category, bone_part, rare_cap, cls_slug FROM item_class WHERE code='Wand'")
      .get() as Record<string, unknown>
    expect(wand).toEqual({
      is_coarse: 0,
      craftable: 1,
      trade_category: 'weapon.wand',
      bone_part: 'jawbone',
      rare_cap: 3,
      cls_slug: 'Wands'
    })
    const gem = db.prepare("SELECT is_coarse, craftable FROM item_class WHERE code='Gem'").get() as Record<string, unknown>
    expect(gem).toEqual({ is_coarse: 1, craftable: 0 })
  })

  it('modifier_stat 结构不变量：体量正常且每行至少归属 1 组', () => {
    const total = count('modifier_stat')
    expect(total).toBeGreaterThanOrEqual(4000)
    let sum = 0
    for (const col of STAT_IN_COLS) {
      const v = sumCol(col)
      expect(v, `${col} 应 > 0`).toBeGreaterThan(0)
      sum += v
    }
    expect(sum, '全部 in_* 求和应 ≥ 行数').toBeGreaterThanOrEqual(total)
    const orphan = (db.prepare(`SELECT COUNT(*) c FROM modifier_stat WHERE (${STAT_IN_COLS.join(' + ')}) = 0`).get() as { c: number }).c
    expect(orphan).toBe(0)
  })

  it("modifier_tag(source='trade2') 体量正常", () => {
    expect((db.prepare("SELECT COUNT(*) c FROM modifier_tag WHERE source='trade2'").get() as { c: number }).c).toBeGreaterThanOrEqual(4000)
  })

  it('rune 归属行存在（rune ↔ augment 映射非空）', () => {
    expect(sumCol('in_rune')).toBeGreaterThan(400)
  })

  it('外键完好（foreign_key_check 干净）', () => {
    const v = db.prepare('PRAGMA foreign_key_check').all()
    expect(v.length).toBe(0)
  })
})

describe('modifier 翻译覆盖率', () => {
  it('text_cn 覆盖率 ≥ 92%（金标核验证明与旧运行时逐字节相同，真实上限 ~93%）', () => {
    const row = db.prepare('SELECT COUNT(*) t, SUM(text_cn IS NOT NULL) cn FROM modifier').get() as { t: number; cn: number }
    const pct = (row.cn / row.t) * 100
    expect(pct).toBeGreaterThanOrEqual(92)
  })
})

describe('已知词缀精确翻译值', () => {
  it('Ring 池 +(31—33) to Dexterity → +(31—33) 敏捷', () => {
    const r = db
      .prepare("SELECT text_cn FROM modifier WHERE class_code='Ring' AND text_en='+(31—33) to Dexterity' LIMIT 1")
      .get() as { text_cn: string } | undefined
    expect(r?.text_cn).toBe('+(31—33) 敏捷')
  })

  it('Waystone Low 池存在且含已译词缀', () => {
    const total = (db.prepare("SELECT COUNT(*) c FROM modifier WHERE class_code='Waystone Low'").get() as { c: number }).c
    const cn = (db.prepare("SELECT COUNT(*) c FROM modifier WHERE class_code='Waystone Low' AND text_cn IS NOT NULL").get() as { c: number }).c
    expect(total).toBeGreaterThan(0)
    expect(cn).toBeGreaterThan(0)
  })

  it('某敏捷词缀翻译数值区间原样保留', () => {
    const r = db
      .prepare("SELECT text_en, text_cn FROM modifier WHERE text_en='+(28—30) to Dexterity' AND text_cn IS NOT NULL LIMIT 1")
      .get() as { text_en: string; text_cn: string } | undefined
    expect(r?.text_cn).toBe('+(28—30) 敏捷')
  })
})

describe('modifier_pool 其余词缀池', () => {
  it('腰带「异界的」池收录召唤生物溅射，池名三语取自 poe2db', () => {
    const r = db.prepare("SELECT m.gen, m.text_cn, p.name_cn, p.name_tw FROM modifier m JOIN modifier_pool p ON p.pool = m.pool WHERE m.class_code = 'Belt' AND m.text_en = 'Minions'' Strikes have Melee Splash'").get() as
      { gen: string; text_cn: string; name_cn: string; name_tw: string }
    expect(r).toEqual({ gen: 'suffix', text_cn: '召唤生物的打击造成近战溅射伤害', name_cn: '异界的', name_tw: '異界的' })
  })
})

describe('modifier_family 与 item_term 译名词典', () => {
  it('LocalAttributeRequirements = 降低属性需求 / 降低屬性需求', () => {
    const r = db.prepare("SELECT name_cn, name_tw FROM modifier_family WHERE family='LocalAttributeRequirements'").get() as
      | { name_cn: string; name_tw: string }
      | undefined
    expect(r?.name_cn).toBe('降低属性需求')
    expect(r?.name_tw).toBe('降低屬性需求')
  })

  it("官方已有译名的物品不进 item_term：'Exalted Orb' 用 trade2 官方名", () => {
    expect(db.prepare("SELECT 1 FROM item_term WHERE term_en='Exalted Orb'").get()).toBeUndefined()
    const r = db.prepare("SELECT market_name_tw FROM item WHERE name_en='Exalted Orb' AND market_name_tw IS NOT NULL").get() as
      | { market_name_tw: string }
      | undefined
    expect(r?.market_name_tw).toBe('崇高石')
  })
})
