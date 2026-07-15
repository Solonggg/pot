/**
 * ⚠️ 已完成迁移的一次性脚本，不可对现行库再运行：本脚本假设 resources/game.db 为「旧 26 表 schema」，
 * 迁移已随 commit 131b075 落地后现行库即新 schema（stat_base 等旧表名已不存在），再跑必然报错。
 * 仅作里程碑 A 参照实现归档；class-map.mjs 是本目录唯一仍被生产管线引用的活模块。
 *
 * 里程碑 A · 库内重组参照实现：旧库 26 表 → 新库 26 表
 * （doc/archive/designs/20260714-game-db-redesign.md §5 DDL / §10 对齐规则；
 * §9.6 修正 3：trade/通货 4 张查找表保留不物品化，item 脊柱经 item_ref 桥接身份）。
 * 只读 resources/game.db，写 /tmp/game-new.db（每次先删重建，幂等），产出 align-report.json + stdout 摘要。
 * 运行：node pipeline/build-item-graph/rebuild.mjs
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  COARSE_CLASSES, POE2DB_CLS_TO_CLASS, GENERIC_CLS, GENERIC_CLS_NAME_FALLBACK,
  POE2DB_CLS_TO_COARSE, TRADE2_CAT_TO_COARSE,
} from './class-map.mjs'
import { itemId } from '../lib/item-id.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const OLD_DB = join(HERE, '../../resources/game.db')
const NEW_DB = '/tmp/game-new.db'
const REPORT = join(HERE, 'align-report.json')

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '')

// ---- 新库 26 表 DDL（物品域 9 / 词缀与做装 solver 域 8 / 交易通货查找域 7 / 单行 2） ----
const NEW_SCHEMA = `
PRAGMA user_version = 4;
CREATE TABLE item_class (
  code TEXT PRIMARY KEY, group_code TEXT NOT NULL, sort INTEGER NOT NULL,
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT
) WITHOUT ROWID;

CREATE TABLE item (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('base','unique','currency','gem','socketable')),
  class_code TEXT NOT NULL REFERENCES item_class(code),
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT,
  base_type_en TEXT, base_type_cn TEXT, base_type_tw TEXT,
  icon TEXT, sort INTEGER NOT NULL,
  UNIQUE (kind, name_en)
);

CREATE TABLE item_ref (
  source TEXT NOT NULL, ext_key TEXT NOT NULL,
  item_id INTEGER NOT NULL REFERENCES item(id),
  PRIMARY KEY (source, ext_key)
) WITHOUT ROWID;

CREATE TABLE item_base_detail (
  item_id INTEGER PRIMARY KEY REFERENCES item(id),
  slug TEXT NOT NULL, cls TEXT NOT NULL, grp TEXT NOT NULL, icon TEXT,
  tt_en TEXT, tt_cn TEXT, tt_tw TEXT
);
CREATE TABLE item_unique_detail (
  item_id INTEGER PRIMARY KEY REFERENCES item(id),
  grp TEXT NOT NULL, base_en TEXT, base_cn TEXT, base_tw TEXT, icon TEXT,
  tt_en TEXT NOT NULL, tt_cn TEXT, tt_tw TEXT
);
CREATE TABLE item_gem_detail (
  item_id INTEGER PRIMARY KEY REFERENCES item(id),
  attr TEXT NOT NULL DEFAULT 'none', gem_kind TEXT NOT NULL DEFAULT 'active',
  color TEXT, hover_bg TEXT,
  tt_en TEXT NOT NULL, tt_cn TEXT, tt_tw TEXT
);
CREATE TABLE item_currency_detail (
  item_id INTEGER PRIMARY KEY REFERENCES item(id),
  stack_max INTEGER, variant TEXT,
  tt_en TEXT NOT NULL, tt_cn TEXT, tt_tw TEXT
);
CREATE TABLE item_currency_effect (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES item(id),
  class_code TEXT NOT NULL REFERENCES item_class(code),
  kind TEXT NOT NULL CHECK (kind IN ('essence','socketable')),
  gen TEXT CHECK (gen IN ('prefix','suffix')),
  is_perfect INTEGER NOT NULL DEFAULT 0, removes INTEGER NOT NULL DEFAULT 0,
  stat_id TEXT, text_en TEXT NOT NULL, text_cn TEXT, text_tw TEXT
);

CREATE TABLE item_skill_effect (
  dir TEXT PRIMARY KEY,
  item_id INTEGER REFERENCES item(id),
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT,
  common INTEGER NOT NULL DEFAULT 0, icon TEXT
) WITHOUT ROWID;

CREATE TABLE modifier_stat_group (
  id TEXT PRIMARY KEY, sort INTEGER NOT NULL,
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT
) WITHOUT ROWID;

CREATE TABLE modifier_stat (
  hash TEXT NOT NULL, text_en TEXT NOT NULL,
  translated INTEGER NOT NULL CHECK (translated IN (0,1)),
  text_cn TEXT, text_tw TEXT, sort INTEGER NOT NULL,
  in_pseudo INTEGER NOT NULL DEFAULT 0, in_explicit INTEGER NOT NULL DEFAULT 0,
  in_implicit INTEGER NOT NULL DEFAULT 0, in_fractured INTEGER NOT NULL DEFAULT 0,
  in_crafted INTEGER NOT NULL DEFAULT 0, in_enchant INTEGER NOT NULL DEFAULT 0,
  in_rune INTEGER NOT NULL DEFAULT 0, in_desecrated INTEGER NOT NULL DEFAULT 0,
  in_sanctum INTEGER NOT NULL DEFAULT 0, in_skill INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (hash, text_en, translated)
) WITHOUT ROWID;

CREATE TABLE modifier_family (
  family TEXT PRIMARY KEY, name_cn TEXT, name_tw TEXT
) WITHOUT ROWID;

CREATE TABLE modifier (
  id INTEGER PRIMARY KEY,
  class_code TEXT NOT NULL REFERENCES item_class(code),
  pool TEXT NOT NULL CHECK (pool IN ('normal','desecrated','corrupted')),
  gen TEXT NOT NULL CHECK (gen IN ('prefix','suffix','implicit')),
  family TEXT NOT NULL REFERENCES modifier_family(family),
  name TEXT NOT NULL, tier INTEGER NOT NULL, ilvl INTEGER NOT NULL, weight INTEGER NOT NULL,
  stat_scope TEXT, stat_hash TEXT,
  text_en TEXT NOT NULL, text_cn TEXT, text_tw TEXT
);

CREATE TABLE modifier_tag (
  kind TEXT NOT NULL CHECK (kind IN ('stat','family')),
  key TEXT NOT NULL, tag TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('trade2','community')),
  PRIMARY KEY (kind, key, tag, source)
) WITHOUT ROWID;

CREATE TABLE modifier_exclusion (
  group_no INTEGER NOT NULL, tmpl_key TEXT NOT NULL,
  PRIMARY KEY (group_no, tmpl_key)
) WITHOUT ROWID;

CREATE TABLE modifier_weight (
  base TEXT NOT NULL, gen TEXT NOT NULL, tmpl_key TEXT NOT NULL,
  tier INTEGER NOT NULL, weight INTEGER NOT NULL,
  PRIMARY KEY (base, gen, tmpl_key, tier)
) WITHOUT ROWID;

CREATE TABLE currency_craft (
  id TEXT PRIMARY KEY,
  item_id INTEGER REFERENCES item(id),
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT,
  category TEXT NOT NULL, subtype TEXT, deterministic INTEGER,
  rarity_pre TEXT, slot TEXT, min_mod_level INTEGER,
  direction TEXT, since_version TEXT, confidence TEXT
) WITHOUT ROWID;

CREATE TABLE trade_item (
  id INTEGER PRIMARY KEY,
  category TEXT NOT NULL, is_unique INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL,
  type_en TEXT NOT NULL, type_cn TEXT, type_tw TEXT,
  name_en TEXT, name_cn TEXT, name_tw TEXT
);
CREATE TABLE currency (
  id TEXT PRIMARY KEY, sort INTEGER NOT NULL,
  name_en TEXT NOT NULL, name_cn TEXT, name_tw TEXT, image TEXT
) WITHOUT ROWID;
CREATE TABLE currency_alias (
  name_en TEXT PRIMARY KEY, name_cn TEXT, name_tw TEXT, source TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE currency_effect (
  name_en TEXT PRIMARY KEY, effect_en TEXT, effect_cn TEXT, effect_tw TEXT, source TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE filter (
  group_id TEXT NOT NULL, id TEXT NOT NULL, sort INTEGER NOT NULL,
  name_en TEXT, name_cn TEXT, name_tw TEXT,
  PRIMARY KEY (group_id, id)
) WITHOUT ROWID;
CREATE TABLE filter_option (
  group_id TEXT NOT NULL, filter_id TEXT NOT NULL, option_id TEXT, sort INTEGER NOT NULL,
  name_en TEXT, name_cn TEXT, name_tw TEXT,
  FOREIGN KEY (group_id, filter_id) REFERENCES filter(group_id, id)
);
CREATE TABLE league (
  id TEXT PRIMARY KEY, realm TEXT NOT NULL, sort INTEGER NOT NULL, text TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE atlas_payload (
  key TEXT PRIMARY KEY CHECK(key='data'), json TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
`

// 优先级 put：field 存 pri，pri 大者胜（空值忽略）
function put(obj, field, val, pri) {
  if (val == null || val === '') return
  const pf = field + '__pri'
  if (obj[pf] == null || pri > obj[pf]) { obj[field] = val; obj[pf] = pri }
}

function main() {
  if (existsSync(NEW_DB)) rmSync(NEW_DB)
  const old = new DatabaseSync(OLD_DB, { readOnly: true })
  const db = new DatabaseSync(NEW_DB)
  db.exec(NEW_SCHEMA)

  const report = {}
  const craftClassCodes = new Set(old.prepare('SELECT code FROM craft_class').all().map((r) => r.code))

  // ---------- item_class ----------
  const insClass = db.prepare('INSERT INTO item_class VALUES (?,?,?,?,?,?)')
  for (const r of old.prepare('SELECT code,group_code,sort,name_en,name_cn,name_tw FROM craft_class').all()) {
    insClass.run(r.code, r.group_code, r.sort, r.name_en, r.name_cn, r.name_tw)
  }
  for (const c of COARSE_CLASSES) insClass.run(c.code, c.group_code, c.sort, c.name_en, c.name_cn, c.name_tw)
  const classCodes = new Set(db.prepare('SELECT code FROM item_class').all().map((r) => r.code))

  // ---------- 物品全集归并 ----------
  const items = new Map() // key = kind + '\0' + norm(name)
  const itemOf = (kind, rawName) => {
    const key = kind + '\0' + norm(rawName)
    let it = items.get(key)
    if (!it) { it = { kind, id: -1 }; items.set(key, it) }
    return it
  }
  const refs = [] // {source, ext_key, kind, rawName}

  // base — trade2 item(base) + poe2db item_detail(grp!=currency)
  for (const r of old.prepare("SELECT type_en,type_cn,type_tw,category FROM item WHERE is_unique=0 AND category NOT IN ('currency','gem')").all()) {
    const it = itemOf('base', r.type_en)
    put(it, 'name_en', r.type_en, 1); put(it, 'name_cn', r.type_cn, 1); put(it, 'name_tw', r.type_tw, 1)
    put(it, 'trade2cat', r.category, 1)
    refs.push({ source: 'trade2-item', ext_key: r.type_en, kind: 'base', rawName: r.type_en })
  }
  for (const r of old.prepare("SELECT slug,cls,icon,name_en,tt_en,tt_cn,tt_tw FROM item_detail WHERE grp!='currency'").all()) {
    const it = itemOf('base', r.name_en)
    put(it, 'name_en', r.name_en, 2); put(it, 'icon', r.icon, 2); put(it, 'cls', r.cls, 2)
    refs.push({ source: 'poe2db-item', ext_key: r.slug, kind: 'base', rawName: r.name_en })
  }

  // gem — trade2 item(gem) + fx_gem_detail
  for (const r of old.prepare("SELECT type_en,type_cn,type_tw FROM item WHERE category='gem'").all()) {
    const it = itemOf('gem', r.type_en)
    put(it, 'name_en', r.type_en, 1); put(it, 'name_cn', r.type_cn, 1); put(it, 'name_tw', r.type_tw, 1)
    refs.push({ source: 'trade2-item', ext_key: r.type_en, kind: 'gem', rawName: r.type_en })
  }
  for (const r of old.prepare('SELECT gem_id,icon FROM fx_gem_detail').all()) {
    const nm = r.gem_id.replace(/_/g, ' ')
    const it = itemOf('gem', nm)
    put(it, 'name_en', nm, 0); put(it, 'icon', r.icon, 1)
    refs.push({ source: 'poe2db-gem', ext_key: r.gem_id, kind: 'gem', rawName: nm })
  }

  // currency — trade2 item(currency) + currency + currency_detail + poe2db item_detail(grp=currency)
  for (const r of old.prepare("SELECT type_en,type_cn,type_tw FROM item WHERE category='currency'").all()) {
    const it = itemOf('currency', r.type_en)
    put(it, 'name_en', r.type_en, 1); put(it, 'name_cn', r.type_cn, 1); put(it, 'name_tw', r.type_tw, 1)
  }
  for (const r of old.prepare('SELECT id,name_en,name_cn,name_tw FROM currency').all()) {
    const it = itemOf('currency', r.name_en)
    put(it, 'name_en', r.name_en, 1); put(it, 'name_cn', r.name_cn, 1); put(it, 'name_tw', r.name_tw, 1)
    refs.push({ source: 'trade2-currency', ext_key: r.id, kind: 'currency', rawName: r.name_en })
  }
  for (const r of old.prepare('SELECT name_en,name_cn,name_tw FROM currency_detail').all()) {
    const it = itemOf('currency', r.name_en)
    put(it, 'name_en', r.name_en, 2); put(it, 'name_cn', r.name_cn, 2); put(it, 'name_tw', r.name_tw, 2)
    refs.push({ source: 'poe2db-currency', ext_key: r.name_en, kind: 'currency', rawName: r.name_en })
  }
  for (const r of old.prepare("SELECT name_en,icon FROM item_detail WHERE grp='currency'").all()) {
    const it = itemOf('currency', r.name_en)
    put(it, 'name_en', r.name_en, 2); put(it, 'icon', r.icon, 2)
  }

  // unique — trade2 item(unique) + unique_detail
  for (const r of old.prepare('SELECT name_en,name_cn,name_tw,type_en,type_cn,type_tw FROM item WHERE is_unique=1').all()) {
    const it = itemOf('unique', r.name_en)
    put(it, 'name_en', r.name_en, 1); put(it, 'name_cn', r.name_cn, 1); put(it, 'name_tw', r.name_tw, 1)
    put(it, 'base_type_en', r.type_en, 1); put(it, 'base_type_cn', r.type_cn, 1); put(it, 'base_type_tw', r.type_tw, 1)
    refs.push({ source: 'trade2-unique', ext_key: r.name_en, kind: 'unique', rawName: r.name_en })
  }
  for (const r of old.prepare('SELECT name_en,name_cn,name_tw,grp,icon,base_en,base_cn,base_tw FROM unique_detail').all()) {
    const it = itemOf('unique', r.name_en)
    put(it, 'name_en', r.name_en, 2); put(it, 'name_cn', r.name_cn, 2); put(it, 'name_tw', r.name_tw, 2)
    put(it, 'base_type_en', r.base_en, 2); put(it, 'base_type_cn', r.base_cn, 2); put(it, 'base_type_tw', r.base_tw, 2)
    put(it, 'icon', r.icon, 2); put(it, 'grp', r.grp, 2)
    refs.push({ source: 'poe2db-unique', ext_key: r.name_en, kind: 'unique', rawName: r.name_en })
  }

  // ---------- class_code 归属 ----------
  const unmapped = []
  const baseByNorm = new Map()
  for (const it of items.values()) if (it.kind === 'base') baseByNorm.set(norm(it.name_en), it)

  const resolveBase = (it) => {
    if (it.cls) {
      if (POE2DB_CLS_TO_CLASS[it.cls]) return POE2DB_CLS_TO_CLASS[it.cls]
      if (GENERIC_CLS.has(it.cls)) {
        if (craftClassCodes.has(it.name_en)) return it.name_en
        if (GENERIC_CLS_NAME_FALLBACK[it.name_en]) return GENERIC_CLS_NAME_FALLBACK[it.name_en]
        return null
      }
      if (POE2DB_CLS_TO_COARSE[it.cls]) return POE2DB_CLS_TO_COARSE[it.cls]
      return null
    }
    if (craftClassCodes.has(it.name_en)) return it.name_en
    if (TRADE2_CAT_TO_COARSE[it.trade2cat]) return TRADE2_CAT_TO_COARSE[it.trade2cat]
    return null
  }
  // base/gem/currency 先定 class，unique 依赖 base
  for (const it of items.values()) {
    if (it.kind === 'gem') it.class_code = 'Gem'
    else if (it.kind === 'currency') it.class_code = 'Currency'
    else if (it.kind === 'base') {
      const c = resolveBase(it)
      if (c) it.class_code = c
      else { it.class_code = 'Currency'; unmapped.push({ kind: 'base', name: it.name_en, cls: it.cls || null, cat: it.trade2cat || null }) }
    }
  }
  let uniqueFallback = 0
  for (const it of items.values()) {
    if (it.kind !== 'unique') continue
    const b = it.base_type_en ? baseByNorm.get(norm(it.base_type_en)) : null
    if (b && b.class_code) it.class_code = b.class_code
    else { it.class_code = 'Unique'; uniqueFallback++ }
  }

  // ---------- 分配 id（itemId(kind,name_en) 确定性 hash，与里程碑 B 管线 writer/datasync 同算法，
  // 保证单表增量同步 INSERT OR IGNORE 收敛到同一脊柱；sort 另存展示序，按 kind,name_en 稳定排序 0 起） ----------
  const all = [...items.values()].sort((a, b) =>
    a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.name_en < b.name_en ? -1 : a.name_en > b.name_en ? 1 : 0)
  all.forEach((it, i) => { it.id = itemId(it.kind, it.name_en); it.sort = i })

  const insItem = db.prepare('INSERT INTO item (id,kind,class_code,name_en,name_cn,name_tw,base_type_en,base_type_cn,base_type_tw,icon,sort) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
  for (const it of all) {
    insItem.run(it.id, it.kind, it.class_code, it.name_en, it.name_cn ?? null, it.name_tw ?? null,
      it.base_type_en ?? null, it.base_type_cn ?? null, it.base_type_tw ?? null, it.icon ?? null, it.sort)
  }
  const idOf = (kind, rawName) => items.get(kind + '\0' + norm(rawName))?.id ?? null

  // ---------- item_ref（PK 去重） ----------
  const insRef = db.prepare('INSERT OR IGNORE INTO item_ref VALUES (?,?,?)')
  for (const r of refs) {
    const id = idOf(r.kind, r.rawName)
    if (id != null) insRef.run(r.source, r.ext_key, id)
  }

  // ---------- detail 子表 ----------
  // item_base_detail：修正 4，覆盖全部 poe2db item_detail 行（含 grp='currency' 通货行，不再按 grp 剔除），
  // slug/cls/grp/icon 原样保留（ItemsView 分组/键依赖）；item_id 按 grp 分流到 base/currency 两种 kind；
  // 通货行 tt_en 本就为 NULL（旧库「重名行置 NULL，读侧 JOIN currency_detail 取单源」约定），列已放开可空。
  const insBase = db.prepare('INSERT INTO item_base_detail VALUES (?,?,?,?,?,?,?,?)')
  let baseNullTt = 0
  for (const r of old.prepare('SELECT slug,cls,grp,icon,name_en,tt_en,tt_cn,tt_tw FROM item_detail').all()) {
    if (r.tt_en == null) baseNullTt++
    const kind = r.grp === 'currency' ? 'currency' : 'base'
    insBase.run(idOf(kind, r.name_en), r.slug, r.cls, r.grp, r.icon, r.tt_en, r.tt_cn, r.tt_tw)
  }

  const insUniq = db.prepare('INSERT INTO item_unique_detail VALUES (?,?,?,?,?,?,?,?,?)')
  for (const r of old.prepare('SELECT name_en,grp,base_en,base_cn,base_tw,icon,tt_en,tt_cn,tt_tw FROM unique_detail').all()) {
    insUniq.run(idOf('unique', r.name_en), r.grp, r.base_en, r.base_cn, r.base_tw, r.icon, r.tt_en, r.tt_cn, r.tt_tw)
  }

  // gem color 由 fx_skill 上移（同 gem 多行 color 一致，取任一 red/green/blue）
  const colorByGem = new Map()
  for (const r of old.prepare("SELECT gem_id,color FROM fx_skill WHERE gem_id IS NOT NULL AND gem_id!='' AND color IN ('red','green','blue')").all()) {
    colorByGem.set(norm(r.gem_id.replace(/_/g, ' ')), r.color)
  }
  const insGem = db.prepare('INSERT INTO item_gem_detail VALUES (?,?,?,?,?,?,?,?)')
  for (const r of old.prepare('SELECT gem_id,attr,kind,hover_bg,tt_en,tt_cn,tt_tw FROM fx_gem_detail').all()) {
    const nm = r.gem_id.replace(/_/g, ' ')
    insGem.run(idOf('gem', nm), r.attr, r.kind, colorByGem.get(norm(nm)) ?? null, r.hover_bg, r.tt_en, r.tt_cn, r.tt_tw)
  }

  const insCur = db.prepare('INSERT INTO item_currency_detail VALUES (?,?,?,?,?,?)')
  for (const r of old.prepare('SELECT name_en,stack_max,variant,tt_en,tt_cn,tt_tw FROM currency_detail').all()) {
    insCur.run(idOf('currency', r.name_en), r.stack_max, r.variant, r.tt_en, r.tt_cn, r.tt_tw)
  }

  // ---------- currency_craft ← craft_currency（solver 单一事实源，全 204 行原样搬，item_id 仅软连接） ----------
  const insCraft = db.prepare('INSERT INTO currency_craft VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
  let craftHit = 0
  for (const r of old.prepare('SELECT * FROM craft_currency').all()) {
    const id = idOf('currency', r.name_en)
    if (id != null) craftHit++
    insCraft.run(r.id, id, r.name_en, r.name_cn, r.name_tw, r.category, r.subtype, r.deterministic, r.rarity_pre, r.slot, r.min_mod_level, r.direction, r.since_version, r.confidence)
  }

  // ---------- item_currency_effect ← craft_essence + craft_socketable ----------
  const insEff = db.prepare('INSERT INTO item_currency_effect (id,item_id,class_code,kind,gen,is_perfect,removes,stat_id,text_en,text_cn,text_tw) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
  let effId = 1
  const effMiss = { essence: [], socketable: [] }
  for (const r of old.prepare('SELECT class_code,gen,name_en,is_perfect,removes,stat_id,text_en,text_cn,text_tw FROM craft_essence').all()) {
    const id = idOf('currency', r.name_en)
    if (id == null) { effMiss.essence.push(r.name_en); continue }
    insEff.run(effId++, id, r.class_code, 'essence', r.gen, r.is_perfect, r.removes, r.stat_id, r.text_en, r.text_cn, r.text_tw)
  }
  for (const r of old.prepare('SELECT class_code,name_en,stat_id,text_en,text_cn,text_tw FROM craft_socketable').all()) {
    const id = idOf('currency', r.name_en)
    if (id == null) { effMiss.socketable.push(r.name_en); continue }
    insEff.run(effId++, id, r.class_code, 'socketable', null, 0, 0, r.stat_id, r.text_en, r.text_cn, r.text_tw)
  }

  // ---------- item_skill_effect ← fx_skill（color 丢弃） ----------
  const insSkill = db.prepare('INSERT INTO item_skill_effect VALUES (?,?,?,?,?,?,?)')
  for (const r of old.prepare('SELECT dir,gem_id,name_en,name_cn,name_tw,common,icon FROM fx_skill').all()) {
    const id = (r.gem_id && r.gem_id !== '') ? idOf('gem', r.gem_id.replace(/_/g, ' ')) : null
    insSkill.run(r.dir, id, r.name_en, r.name_cn, r.name_tw, r.common, r.icon)
  }

  // ---------- 词缀域 ----------
  const insSg = db.prepare('INSERT INTO modifier_stat_group VALUES (?,?,?,?,?)')
  for (const r of old.prepare('SELECT id,sort,name_en,name_cn,name_tw FROM stat_group').all()) insSg.run(r.id, r.sort, r.name_en, r.name_cn, r.name_tw)

  const statCols = 'hash,text_en,translated,text_cn,text_tw,sort,in_pseudo,in_explicit,in_implicit,in_fractured,in_crafted,in_enchant,in_rune,in_desecrated,in_sanctum,in_skill'
  const insStat = db.prepare(`INSERT INTO modifier_stat (${statCols}) VALUES (${statCols.split(',').map(() => '?').join(',')})`)
  for (const r of old.prepare(`SELECT ${statCols} FROM stat_base`).all()) insStat.run(...statCols.split(',').map((c) => r[c]))

  const famLabel = new Map()
  for (const r of old.prepare('SELECT family,name_cn,name_tw FROM craft_family_label').all()) famLabel.set(r.family, r)
  const insFam = db.prepare('INSERT INTO modifier_family VALUES (?,?,?)')
  for (const r of old.prepare('SELECT DISTINCT family FROM craft_mod').all()) {
    const l = famLabel.get(r.family)
    insFam.run(r.family, l?.name_cn ?? null, l?.name_tw ?? null)
  }

  const insMod = db.prepare('INSERT INTO modifier (id,class_code,pool,gen,family,name,tier,ilvl,weight,stat_scope,stat_hash,text_en,text_cn,text_tw) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
  for (const r of old.prepare('SELECT * FROM craft_mod').all()) {
    let scope = null, hash = null
    if (r.stat_id != null) {
      const i = r.stat_id.indexOf('.')
      if (i < 0) { hash = r.stat_id } else { scope = r.stat_id.slice(0, i); hash = r.stat_id.slice(i + 1) }
    }
    insMod.run(r.id, r.class_code, r.pool, r.gen, r.family, r.name, r.tier, r.ilvl, r.weight, scope, hash, r.text_en, r.text_cn, r.text_tw)
  }

  const insTag = db.prepare('INSERT OR IGNORE INTO modifier_tag VALUES (?,?,?,?)')
  for (const r of old.prepare('SELECT hash,tag FROM stat_tag').all()) insTag.run('stat', r.hash, r.tag, 'trade2')
  for (const r of old.prepare('SELECT kind,key,tag FROM craft_tag').all()) {
    const key = (r.kind === 'stat' && /^\d+$/.test(r.key)) ? 'stat_' + r.key : r.key
    insTag.run(r.kind, key, r.tag, 'community')
  }

  const insExcl = db.prepare('INSERT INTO modifier_exclusion VALUES (?,?)')
  for (const r of old.prepare('SELECT group_no,tmpl_key FROM craft_exclusion').all()) insExcl.run(r.group_no, r.tmpl_key)

  const insWeight = db.prepare('INSERT INTO modifier_weight VALUES (?,?,?,?,?)')
  for (const r of old.prepare('SELECT base,gen,tmpl_key,tier,weight FROM craft_weight').all()) {
    insWeight.run(r.base, r.gen, r.tmpl_key, r.tier, r.weight)
  }

  // ---------- 交易/通货查找域 + 交易镜像 + 单行 原样照搬（§9.6 修正 3：不并入 item 脊柱） ----------
  const copy = (table, cols, fromTable = table) => {
    const ph = cols.map(() => '?').join(',')
    const ins = db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${ph})`)
    for (const r of old.prepare(`SELECT ${cols.join(',')} FROM ${fromTable}`).all()) ins.run(...cols.map((c) => r[c]))
  }
  copy('trade_item', ['id', 'category', 'is_unique', 'sort', 'type_en', 'type_cn', 'type_tw', 'name_en', 'name_cn', 'name_tw'], 'item')
  copy('currency', ['id', 'sort', 'name_en', 'name_cn', 'name_tw', 'image'])
  copy('currency_alias', ['name_en', 'name_cn', 'name_tw', 'source'])
  copy('currency_effect', ['name_en', 'effect_en', 'effect_cn', 'effect_tw', 'source'])
  copy('filter', ['group_id', 'id', 'sort', 'name_en', 'name_cn', 'name_tw'])
  copy('filter_option', ['group_id', 'filter_id', 'option_id', 'sort', 'name_en', 'name_cn', 'name_tw'])
  copy('league', ['id', 'realm', 'sort', 'text'])
  copy('atlas_payload', ['key', 'json'])
  copy('meta', ['key', 'value'])

  // ==================== 硬验收 ====================
  const cnt = (t) => db.prepare(`SELECT count(*) n FROM ${t}`).get().n
  const lines = []
  let pass = true
  const check = (label, ok, extra = '') => { if (!ok) pass = false; lines.push(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ' — ' + extra : ''}`) }

  const NEW_TABLES = ['item_class', 'item', 'item_ref', 'item_base_detail', 'item_unique_detail', 'item_gem_detail', 'item_currency_detail', 'item_currency_effect', 'item_skill_effect', 'modifier_stat_group', 'modifier_stat', 'modifier_family', 'modifier', 'modifier_tag', 'modifier_exclusion', 'modifier_weight', 'currency_craft', 'trade_item', 'currency', 'currency_alias', 'currency_effect', 'filter', 'filter_option', 'league', 'atlas_payload', 'meta']

  lines.push('==== 表行数对账 ====')
  const rowCounts = {}
  for (const t of NEW_TABLES) { rowCounts[t] = cnt(t); lines.push(`  ${t.padEnd(22)} ${rowCounts[t]}`) }
  check(`26 表全部建成`, NEW_TABLES.length === 26 && NEW_TABLES.every((t) => rowCounts[t] != null))

  lines.push('==== item_ref 各来源行数（= 各来源 distinct ext_key，无遗漏） ====')
  const qold = (sql) => old.prepare(sql).get().n
  const refExpect = {
    'trade2-item': qold("SELECT count(DISTINCT type_en) n FROM item WHERE (is_unique=0 AND category NOT IN ('currency','gem')) OR category='gem'"),
    'trade2-unique': qold('SELECT count(DISTINCT name_en) n FROM item WHERE is_unique=1'),
    'trade2-currency': qold('SELECT count(DISTINCT id) n FROM currency'),
    'poe2db-item': qold("SELECT count(DISTINCT slug) n FROM item_detail WHERE grp!='currency'"),
    'poe2db-unique': qold('SELECT count(DISTINCT name_en) n FROM unique_detail'),
    'poe2db-currency': qold('SELECT count(DISTINCT name_en) n FROM currency_detail'),
    'poe2db-gem': qold('SELECT count(DISTINCT gem_id) n FROM fx_gem_detail'),
  }
  for (const [src, exp] of Object.entries(refExpect)) {
    const got = db.prepare('SELECT count(*) n FROM item_ref WHERE source=?').get(src).n
    check(`item_ref[${src}]=${got}`, got === exp, `期望 ${exp}`)
  }

  lines.push('==== 关键行数约束 ====')
  check(`modifier=${rowCounts.modifier}`, rowCounts.modifier === 7376)
  check(`modifier_stat=${rowCounts.modifier_stat}`, rowCounts.modifier_stat === 4959)
  check(`item_currency_effect=${rowCounts.item_currency_effect}`, rowCounts.item_currency_effect === 884 + 4065)
  check(`modifier_weight=${rowCounts.modifier_weight}`, rowCounts.modifier_weight === 7745)
  check(`modifier_exclusion=${rowCounts.modifier_exclusion}`, rowCounts.modifier_exclusion === 102)
  check(`modifier_family=${rowCounts.modifier_family}`, rowCounts.modifier_family === 497)
  const baseDetailExp = old.prepare('SELECT count(*) n FROM item_detail').get().n
  check(`item_base_detail=${rowCounts.item_base_detail}`, rowCounts.item_base_detail === baseDetailExp, `期望 ${baseDetailExp}（含 tt_en 为空的通货行 ${baseNullTt} 条，不再跳过）`)
  check(`item_unique_detail=${rowCounts.item_unique_detail}`, rowCounts.item_unique_detail === 445)
  check(`item_gem_detail=${rowCounts.item_gem_detail}`, rowCounts.item_gem_detail === 963)
  check(`currency_craft=${rowCounts.currency_craft}`, rowCounts.currency_craft === 204)
  check(`trade_item=${rowCounts.trade_item}`, rowCounts.trade_item === qold('SELECT count(*) n FROM item'))
  check(`currency=${rowCounts.currency}`, rowCounts.currency === 748)
  check(`currency_alias=${rowCounts.currency_alias}`, rowCounts.currency_alias === 808)
  check(`currency_effect=${rowCounts.currency_effect}`, rowCounts.currency_effect === 181)

  lines.push('==== 零悬空检查（必须全 0） ====')
  const dang = [
    ['item_ref.item_id', 'SELECT count(*) n FROM item_ref WHERE item_id NOT IN (SELECT id FROM item)'],
    ['item.class_code', 'SELECT count(*) n FROM item WHERE class_code NOT IN (SELECT code FROM item_class)'],
    ['modifier.class_code', 'SELECT count(*) n FROM modifier WHERE class_code NOT IN (SELECT code FROM item_class)'],
    ['modifier.family', 'SELECT count(*) n FROM modifier WHERE family NOT IN (SELECT family FROM modifier_family)'],
    ['modifier.stat_hash', 'SELECT count(*) n FROM modifier WHERE stat_hash IS NOT NULL AND stat_hash NOT IN (SELECT hash FROM modifier_stat)'],
    ['item_currency_effect.item_id', 'SELECT count(*) n FROM item_currency_effect WHERE item_id NOT IN (SELECT id FROM item)'],
    ['item_currency_effect.class_code', 'SELECT count(*) n FROM item_currency_effect WHERE class_code NOT IN (SELECT code FROM item_class)'],
    ['item_base_detail.item_id', 'SELECT count(*) n FROM item_base_detail WHERE item_id NOT IN (SELECT id FROM item)'],
    ['item_unique_detail.item_id', 'SELECT count(*) n FROM item_unique_detail WHERE item_id NOT IN (SELECT id FROM item)'],
    ['item_gem_detail.item_id', 'SELECT count(*) n FROM item_gem_detail WHERE item_id NOT IN (SELECT id FROM item)'],
    ['item_currency_detail.item_id', 'SELECT count(*) n FROM item_currency_detail WHERE item_id NOT IN (SELECT id FROM item)'],
    ['currency_craft.item_id', 'SELECT count(*) n FROM currency_craft WHERE item_id IS NOT NULL AND item_id NOT IN (SELECT id FROM item)'],
    ['item_skill_effect.item_id', 'SELECT count(*) n FROM item_skill_effect WHERE item_id IS NOT NULL AND item_id NOT IN (SELECT id FROM item)'],
  ]
  for (const [label, sql] of dang) { const n = db.prepare(sql).get().n; check(`零悬空 ${label}=${n}`, n === 0) }

  // ---------- 报告 ----------
  const itemsByKind = {}
  for (const r of db.prepare('SELECT kind,count(*) n FROM item GROUP BY kind').all()) itemsByKind[r.kind] = r.n
  report.itemTotal = all.length
  report.itemsByKind = itemsByKind
  report.rowCounts = rowCounts
  report.itemRefBySource = refExpect
  report.unmappedClass = unmapped
  report.uniqueClassFallback = uniqueFallback
  report.baseDetailNullTt = baseNullTt
  report.currencyCraftItemHit = { hit: craftHit, total: rowCounts.currency_craft }
  report.essenceSocketableMiss = { essence: effMiss.essence.length, socketable: effMiss.socketable.length }
  writeFileSync(REPORT, JSON.stringify(report, null, 2))

  lines.push('==== 对齐报告摘要 ====')
  lines.push(`  物品总数 ${report.itemTotal}  按 kind ${JSON.stringify(itemsByKind)}`)
  lines.push(`  unmappedClass（class 兜底 Currency） ${unmapped.length} 项`)
  lines.push(`  unique class 兜底 'Unique'（base 找不到） ${uniqueFallback} 项`)
  lines.push(`  item_base_detail 全量入库（含通货行），其中 tt_en 为空 ${baseNullTt} 行`)
  lines.push(`  currency_craft 全 ${rowCounts.currency_craft} 行入库，item_id 软连接命中 ${craftHit}/${rowCounts.currency_craft}`)
  lines.push(`  essence 漏 ${effMiss.essence.length} / socketable 漏 ${effMiss.socketable.length}`)

  console.log(lines.join('\n'))
  console.log('\n' + (pass ? '==== 全部硬验收 PASS ====' : '==== 存在 FAIL，见上 ===='))
  console.log(`报告已写入 ${REPORT}`)
  db.close(); old.close()
  process.exit(pass ? 0 : 1)
}

main()
