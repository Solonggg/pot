/**
 * ⚠️ 已完成迁移的一次性脚本，不可对现行库再运行（前提「resources/game.db 为旧 schema」已失效，详见 rebuild.mjs 头注）。
 *
 * 里程碑 C 只读诊断：对拍 loadGameData(旧库 resources/game.db) 与「按 design.md 从新库 /tmp/game-new.db 重组」，
 * 验证新 26 表（§9.6 修正 3：trade/通货 4 张查找表保留不物品化）能否无损重建 GameData，验收门槛为全部块 MATCH。
 * 纯诊断，不修改任何现有代码/schema；只产出 equiv-report.json + stdout 摘要。
 * 运行：node pipeline/build-item-graph/equiv-check.mjs
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const OLD_DB = join(HERE, '../../resources/game.db')
const NEW_DB = '/tmp/game-new.db'
const REPORT = join(HERE, 'equiv-report.json')

// load.ts 的 null/空归一语义（严格复刻）
const s = (v) => (v == null ? '' : String(v))
const sn = (v) => (v == null ? null : String(v))
const num = (v) => (v == null ? 0 : Number(v))
const norm = (v) => (v || '').toLowerCase().replace(/[^a-z0-9]+/g, '')

// 新库 item_class 中「新增粗类」的 code（class-map.mjs COARSE_CLASSES），用于把 58 装备类从 66 行里筛回
const COARSE_CODES = new Set(['Gem', 'Currency', 'Charm', 'Map Fragment', 'Vault Key', 'Jewel', 'Unique', 'Wombgift'])
const STAT_PREFIX_ORDER = ['pseudo', 'explicit', 'implicit', 'fractured', 'crafted', 'enchant', 'rune', 'desecrated', 'sanctum', 'skill']
const PREFIX_GROUP = { rune: 'augment' }

// ============ 旧库组装（严格复刻 load.ts） ============
function loadOld(db) {
  const meta = {}
  for (const r of db.prepare('SELECT key, value FROM meta').all()) meta[s(r.key)] = s(r.value)

  // --- modifier ---
  const statGroups = db.prepare('SELECT id, name_en, name_tw, name_cn FROM stat_group ORDER BY sort').all()
    .filter((r) => !(s(r.name_en) === s(r.id) && r.name_tw == null && r.name_cn == null))
    .map((r) => ({ id: s(r.id), en: s(r.name_en), tw: sn(r.name_tw), cn: sn(r.name_cn) }))

  const tagMap = new Map()
  for (const r of db.prepare('SELECT hash, tag FROM stat_tag').all()) {
    const h = s(r.hash)
    ;(tagMap.get(h) ?? tagMap.set(h, []).get(h)).push(s(r.tag))
  }
  const stats = []
  for (const prefix of STAT_PREFIX_ORDER) {
    const gid = PREFIX_GROUP[prefix] ?? prefix
    for (const r of db.prepare(`SELECT hash, text_en, text_tw, text_cn FROM stat_base WHERE in_${prefix}=1 ORDER BY sort`).all()) {
      const h = s(r.hash)
      stats.push([`${prefix}.${h}`, gid, s(r.text_en), sn(r.text_tw), sn(r.text_cn), tagMap.get(h) ?? []])
    }
  }

  const items = db.prepare('SELECT category, type_en, name_en, type_tw, type_cn, name_tw, name_cn, is_unique FROM item ORDER BY sort').all()
    .map((r) => [s(r.category), s(r.type_en), sn(r.name_en), sn(r.type_tw), sn(r.type_cn), sn(r.name_tw), sn(r.name_cn), num(r.is_unique)])

  const currencies = db.prepare('SELECT id, name_en, name_tw, name_cn, image FROM currency ORDER BY sort').all()
    .map((r) => ({ id: s(r.id), en: s(r.name_en), tw: sn(r.name_tw), cn: sn(r.name_cn), image: sn(r.image) }))

  const optByFilter = new Map()
  for (const r of db.prepare('SELECT group_id, filter_id, option_id, name_en, name_tw, name_cn FROM filter_option ORDER BY sort').all()) {
    const key = s(r.group_id) + ' ' + s(r.filter_id)
    ;(optByFilter.get(key) ?? optByFilter.set(key, []).get(key)).push({ id: s(r.option_id), en: s(r.name_en), tw: sn(r.name_tw), cn: sn(r.name_cn) })
  }
  const filters = db.prepare('SELECT group_id, id, name_en, name_tw, name_cn FROM filter ORDER BY sort').all().map((r) => {
    const key = s(r.group_id) + ' ' + s(r.id)
    return { group: s(r.group_id), id: s(r.id), en: sn(r.name_en), tw: sn(r.name_tw), cn: sn(r.name_cn), options: optByFilter.get(key) ?? null }
  })

  const leagues = db.prepare('SELECT id, realm, text FROM league ORDER BY sort').all().map((r) => ({ id: s(r.id), realm: s(r.realm), text: s(r.text) }))

  const modifier = { version: meta['modifier_version'] ?? '', statGroups, stats, filters, currencies, items, leagues }

  // --- craft ---
  const classList = db.prepare('SELECT code, group_code, name_en, name_cn, name_tw FROM craft_class ORDER BY sort').all()
    .map((r) => ({ code: s(r.code), group: s(r.group_code), label: { en: s(r.name_en), cn: s(r.name_cn) || s(r.name_en), tw: s(r.name_tw) || s(r.name_en) } }))
  const classByCode = new Map()
  for (const c of classList) classByCode.set(c.code, { code: c.code, group: c.group, label: c.label, prefix: [], suffix: [], desecrated: { prefix: [], suffix: [] }, corrupted: [], essence: [], socketable: [] })
  for (const r of db.prepare('SELECT class_code, pool, gen, family, name, tier, ilvl, weight, stat_id, text_en, text_cn, text_tw FROM craft_mod ORDER BY id').all()) {
    const cls = classByCode.get(s(r.class_code)); if (!cls) continue
    const mod = { family: s(r.family), name: s(r.name), tier: num(r.tier), ilvl: num(r.ilvl), weight: num(r.weight), textEn: s(r.text_en), textCn: sn(r.text_cn), textTw: sn(r.text_tw), statId: sn(r.stat_id) }
    const pool = s(r.pool), gen = s(r.gen)
    if (pool === 'normal') (gen === 'prefix' ? cls.prefix : cls.suffix).push(mod)
    else if (pool === 'desecrated') (gen === 'prefix' ? cls.desecrated.prefix : cls.desecrated.suffix).push(mod)
    else if (pool === 'corrupted') cls.corrupted.push(mod)
  }
  for (const r of db.prepare('SELECT class_code, gen, name_en, is_perfect, removes, stat_id, text_en, text_cn, text_tw FROM craft_essence ORDER BY id').all()) {
    const cls = classByCode.get(s(r.class_code)); if (!cls) continue
    cls.essence.push({ gen: s(r.gen) === 'prefix' ? 'prefix' : 'suffix', essenceName: s(r.name_en), isPerfect: num(r.is_perfect) === 1, removes: num(r.removes) === 1, statId: sn(r.stat_id), textEn: s(r.text_en), textCn: sn(r.text_cn), textTw: sn(r.text_tw) })
  }
  for (const r of db.prepare('SELECT class_code, name_en, stat_id, text_en, text_cn, text_tw FROM craft_socketable ORDER BY id').all()) {
    const cls = classByCode.get(s(r.class_code)); if (!cls) continue
    cls.socketable.push({ name: s(r.name_en), statId: sn(r.stat_id), textEn: s(r.text_en), textCn: sn(r.text_cn), textTw: sn(r.text_tw) })
  }
  const classes = [...classByCode.values()]

  const familyLabels = {}
  for (const r of db.prepare('SELECT family, name_cn, name_tw FROM craft_family_label').all()) familyLabels[s(r.family)] = { cn: s(r.name_cn), tw: s(r.name_tw) }

  const currencyAlias = {}
  for (const r of db.prepare('SELECT name_en, name_cn, name_tw FROM currency_alias').all()) currencyAlias[s(r.name_en)] = { cn: sn(r.name_cn), tw: sn(r.name_tw) }

  const currencyEffects = {}
  for (const r of db.prepare('SELECT name_en, effect_en, effect_cn, effect_tw FROM currency_effect').all()) currencyEffects[s(r.name_en)] = { en: sn(r.effect_en), cn: sn(r.effect_cn), tw: sn(r.effect_tw) }

  const currencyImages = {}
  for (const r of db.prepare('SELECT name_en, image FROM currency WHERE image IS NOT NULL').all()) {
    const en = s(r.name_en); if (en && !(en in currencyImages)) currencyImages[en] = s(r.image)
  }

  const weights = {}
  for (const r of db.prepare('SELECT base, gen, tmpl_key, tier, weight FROM craft_weight ORDER BY base, gen, tmpl_key, tier').all()) {
    const byGen = (weights[s(r.base)] ??= {}); const byKey = (byGen[s(r.gen)] ??= {}); const arr = (byKey[s(r.tmpl_key)] ??= [])
    arr[num(r.tier) - 1] = num(r.weight)
  }

  const exclMap = new Map()
  for (const r of db.prepare('SELECT group_no, tmpl_key FROM craft_exclusion ORDER BY group_no').all()) {
    const g = num(r.group_no); (exclMap.get(g) ?? exclMap.set(g, []).get(g)).push(s(r.tmpl_key))
  }
  const exclusions = [...exclMap.keys()].sort((a, b) => a - b).map((k) => exclMap.get(k))

  const tags = { byStat: {}, byFamily: {} }
  for (const r of db.prepare('SELECT kind, key, tag FROM craft_tag').all()) {
    const bucket = s(r.kind) === 'stat' ? tags.byStat : tags.byFamily
    ;(bucket[s(r.key)] ??= []).push(s(r.tag))
  }

  const craft = { version: meta['craft_version'] ?? '', classes, weights, exclusions, tags, familyLabels, currencyAlias, currencyEffects, currencyImages }

  const craftCurrencies = db.prepare('SELECT id, name_en, name_cn, name_tw, category, subtype, deterministic, rarity_pre, slot, min_mod_level, direction, since_version, confidence FROM craft_currency').all()
    .map((r) => ({ id: s(r.id), name_en: s(r.name_en), name_cn: sn(r.name_cn), name_tw: sn(r.name_tw), category: s(r.category), subtype: sn(r.subtype), deterministic: r.deterministic == null ? null : Number(r.deterministic) === 1, rarity_pre: r.rarity_pre == null ? null : String(r.rarity_pre).split(','), slot: sn(r.slot), min_mod_level: r.min_mod_level == null ? null : num(r.min_mod_level), direction: sn(r.direction), since_version: sn(r.since_version), confidence: sn(r.confidence) }))

  const atlasRow = db.prepare("SELECT json FROM atlas_payload WHERE key='data'").all()
  const atlas = atlasRow.length ? JSON.parse(s(atlasRow[0].json)) : null

  return { modifier, craft, craftCurrencies, atlas, meta }
}

// ============ 新库组装（按 doc/archive/designs/20260714-game-db-redesign.md §6 迁移映射重组同形状） ============
function loadNew(db) {
  const meta = {}
  for (const r of db.prepare('SELECT key, value FROM meta').all()) meta[s(r.key)] = s(r.value)

  // statGroups ← modifier_stat_group（同占位组过滤）
  const statGroups = db.prepare('SELECT id, name_en, name_tw, name_cn FROM modifier_stat_group ORDER BY sort').all()
    .filter((r) => !(s(r.name_en) === s(r.id) && r.name_tw == null && r.name_cn == null))
    .map((r) => ({ id: s(r.id), en: s(r.name_en), tw: sn(r.name_tw), cn: sn(r.name_cn) }))

  // stats ← modifier_stat；tags ← modifier_tag WHERE kind='stat' AND source='trade2'
  const tagMap = new Map()
  for (const r of db.prepare("SELECT key, tag FROM modifier_tag WHERE kind='stat' AND source='trade2'").all()) {
    const h = s(r.key); (tagMap.get(h) ?? tagMap.set(h, []).get(h)).push(s(r.tag))
  }
  const stats = []
  for (const prefix of STAT_PREFIX_ORDER) {
    const gid = PREFIX_GROUP[prefix] ?? prefix
    for (const r of db.prepare(`SELECT hash, text_en, text_tw, text_cn FROM modifier_stat WHERE in_${prefix}=1 ORDER BY sort`).all()) {
      const h = s(r.hash)
      stats.push([`${prefix}.${h}`, gid, s(r.text_en), sn(r.text_tw), sn(r.text_cn), tagMap.get(h) ?? []])
    }
  }

  // items ← trade_item（§9.6 修正 3：旧 item 表原样保留改名，与旧库同源）
  const items = db.prepare('SELECT category, type_en, name_en, type_tw, type_cn, name_tw, name_cn, is_unique FROM trade_item ORDER BY sort').all()
    .map((r) => [s(r.category), s(r.type_en), sn(r.name_en), sn(r.type_tw), sn(r.type_cn), sn(r.name_tw), sn(r.name_cn), num(r.is_unique)])

  // currencies ← currency（§9.6 修正 3：旧表原样保留，与旧库同源）
  const currencies = db.prepare('SELECT id, name_en, name_tw, name_cn, image FROM currency ORDER BY sort').all()
    .map((r) => ({ id: s(r.id), en: s(r.name_en), tw: sn(r.name_tw), cn: sn(r.name_cn), image: sn(r.image) }))

  // filters/leagues ← 原样
  const optByFilter = new Map()
  for (const r of db.prepare('SELECT group_id, filter_id, option_id, name_en, name_tw, name_cn FROM filter_option ORDER BY sort').all()) {
    const key = s(r.group_id) + ' ' + s(r.filter_id)
    ;(optByFilter.get(key) ?? optByFilter.set(key, []).get(key)).push({ id: s(r.option_id), en: s(r.name_en), tw: sn(r.name_tw), cn: sn(r.name_cn) })
  }
  const filters = db.prepare('SELECT group_id, id, name_en, name_tw, name_cn FROM filter ORDER BY sort').all().map((r) => {
    const key = s(r.group_id) + ' ' + s(r.id)
    return { group: s(r.group_id), id: s(r.id), en: sn(r.name_en), tw: sn(r.name_tw), cn: sn(r.name_cn), options: optByFilter.get(key) ?? null }
  })
  const leagues = db.prepare('SELECT id, realm, text FROM league ORDER BY sort').all().map((r) => ({ id: s(r.id), realm: s(r.realm), text: s(r.text) }))

  const modifier = { version: meta['modifier_version'] ?? '', statGroups, stats, filters, currencies, items, leagues }

  // classes ← item_class（剔除 8 粗类还原 58 装备类）+ modifier + item_currency_effect
  const classList = db.prepare('SELECT code, group_code, sort, name_en, name_cn, name_tw FROM item_class ORDER BY sort').all()
    .filter((r) => !COARSE_CODES.has(s(r.code)))
    .map((r) => ({ code: s(r.code), group: s(r.group_code), label: { en: s(r.name_en), cn: s(r.name_cn) || s(r.name_en), tw: s(r.name_tw) || s(r.name_en) } }))
  const classByCode = new Map()
  for (const c of classList) classByCode.set(c.code, { code: c.code, group: c.group, label: c.label, prefix: [], suffix: [], desecrated: { prefix: [], suffix: [] }, corrupted: [], essence: [], socketable: [] })
  for (const r of db.prepare('SELECT class_code, pool, gen, family, name, tier, ilvl, weight, stat_scope, stat_hash, text_en, text_cn, text_tw FROM modifier ORDER BY id').all()) {
    const cls = classByCode.get(s(r.class_code)); if (!cls) continue
    // statId 由 stat_scope + stat_hash 还原（scope 有则 scope.hash，否则 hash）
    let statId = null
    if (r.stat_hash != null) statId = r.stat_scope != null ? `${s(r.stat_scope)}.${s(r.stat_hash)}` : s(r.stat_hash)
    const mod = { family: s(r.family), name: s(r.name), tier: num(r.tier), ilvl: num(r.ilvl), weight: num(r.weight), textEn: s(r.text_en), textCn: sn(r.text_cn), textTw: sn(r.text_tw), statId }
    const pool = s(r.pool), gen = s(r.gen)
    if (pool === 'normal') (gen === 'prefix' ? cls.prefix : cls.suffix).push(mod)
    else if (pool === 'desecrated') (gen === 'prefix' ? cls.desecrated.prefix : cls.desecrated.suffix).push(mod)
    else if (pool === 'corrupted') cls.corrupted.push(mod)
  }
  // essence/socketable ← item_currency_effect（essenceName/name 经 item.name_en 反查）
  for (const r of db.prepare("SELECT e.class_code, e.gen, e.is_perfect, e.removes, e.stat_id, e.text_en, e.text_cn, e.text_tw, i.name_en AS item_name FROM item_currency_effect e JOIN item i ON i.id=e.item_id WHERE e.kind='essence' ORDER BY e.id").all()) {
    const cls = classByCode.get(s(r.class_code)); if (!cls) continue
    cls.essence.push({ gen: s(r.gen) === 'prefix' ? 'prefix' : 'suffix', essenceName: s(r.item_name), isPerfect: num(r.is_perfect) === 1, removes: num(r.removes) === 1, statId: sn(r.stat_id), textEn: s(r.text_en), textCn: sn(r.text_cn), textTw: sn(r.text_tw) })
  }
  for (const r of db.prepare("SELECT e.class_code, e.stat_id, e.text_en, e.text_cn, e.text_tw, i.name_en AS item_name FROM item_currency_effect e JOIN item i ON i.id=e.item_id WHERE e.kind='socketable' ORDER BY e.id").all()) {
    const cls = classByCode.get(s(r.class_code)); if (!cls) continue
    cls.socketable.push({ name: s(r.item_name), statId: sn(r.stat_id), textEn: s(r.text_en), textCn: sn(r.text_cn), textTw: sn(r.text_tw) })
  }
  const classes = [...classByCode.values()]

  // familyLabels ← modifier_family WHERE name_cn IS NOT NULL
  const familyLabels = {}
  for (const r of db.prepare('SELECT family, name_cn, name_tw FROM modifier_family WHERE name_cn IS NOT NULL').all()) familyLabels[s(r.family)] = { cn: s(r.name_cn), tw: s(r.name_tw) }

  // currencyAlias ← currency_alias（§9.6 修正 3：旧表原样保留，与旧库同源）
  const currencyAlias = {}
  for (const r of db.prepare('SELECT name_en, name_cn, name_tw FROM currency_alias').all()) currencyAlias[s(r.name_en)] = { cn: sn(r.name_cn), tw: sn(r.name_tw) }

  // currencyEffects ← currency_effect（§9.6 修正 3：旧表原样保留，与旧库同源）
  const currencyEffects = {}
  for (const r of db.prepare('SELECT name_en, effect_en, effect_cn, effect_tw FROM currency_effect').all()) currencyEffects[s(r.name_en)] = { en: sn(r.effect_en), cn: sn(r.effect_cn), tw: sn(r.effect_tw) }

  // currencyImages ← currency（§9.6 修正 3：旧表原样保留，与旧库同源）
  const currencyImages = {}
  for (const r of db.prepare('SELECT name_en, image FROM currency WHERE image IS NOT NULL').all()) {
    const en = s(r.name_en); if (en && !(en in currencyImages)) currencyImages[en] = s(r.image)
  }

  // weights ← modifier_weight
  const weights = {}
  for (const r of db.prepare('SELECT base, gen, tmpl_key, tier, weight FROM modifier_weight ORDER BY base, gen, tmpl_key, tier').all()) {
    const byGen = (weights[s(r.base)] ??= {}); const byKey = (byGen[s(r.gen)] ??= {}); const arr = (byKey[s(r.tmpl_key)] ??= [])
    arr[num(r.tier) - 1] = num(r.weight)
  }

  // exclusions ← modifier_exclusion（WITHOUT ROWID → PK 序，组内 tmpl_key 顺序可能异于旧插入序）
  const exclMap = new Map()
  for (const r of db.prepare('SELECT group_no, tmpl_key FROM modifier_exclusion ORDER BY group_no').all()) {
    const g = num(r.group_no); (exclMap.get(g) ?? exclMap.set(g, []).get(g)).push(s(r.tmpl_key))
  }
  const exclusions = [...exclMap.keys()].sort((a, b) => a - b).map((k) => exclMap.get(k))

  // tags ← modifier_tag WHERE source='community'；kind=stat 的数字键需去 'stat_' 前缀还原
  const tags = { byStat: {}, byFamily: {} }
  for (const r of db.prepare("SELECT kind, key, tag FROM modifier_tag WHERE source='community'").all()) {
    const kind = s(r.kind); let key = s(r.key)
    if (kind === 'stat' && /^stat_\d+$/.test(key)) key = key.slice(5)
    const bucket = kind === 'stat' ? tags.byStat : tags.byFamily
    ;(bucket[key] ??= []).push(s(r.tag))
  }

  const craft = { version: meta['craft_version'] ?? '', classes, weights, exclusions, tags, familyLabels, currencyAlias, currencyEffects, currencyImages }

  const craftCurrencies = db.prepare('SELECT id, name_en, name_cn, name_tw, category, subtype, deterministic, rarity_pre, slot, min_mod_level, direction, since_version, confidence FROM currency_craft').all()
    .map((r) => ({ id: s(r.id), name_en: s(r.name_en), name_cn: sn(r.name_cn), name_tw: sn(r.name_tw), category: s(r.category), subtype: sn(r.subtype), deterministic: r.deterministic == null ? null : Number(r.deterministic) === 1, rarity_pre: r.rarity_pre == null ? null : String(r.rarity_pre).split(','), slot: sn(r.slot), min_mod_level: r.min_mod_level == null ? null : num(r.min_mod_level), direction: sn(r.direction), since_version: sn(r.since_version), confidence: sn(r.confidence) }))

  const atlasRow = db.prepare("SELECT json FROM atlas_payload WHERE key='data'").all()
  const atlas = atlasRow.length ? JSON.parse(s(atlasRow[0].json)) : null

  return { modifier, craft, craftCurrencies, atlas, meta }
}

// ============ 对拍工具 ============
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** 数组按 index 深比，收前 N 差异 */
function cmpArray(label, oldA, newA, N = 10) {
  const diffs = []
  const n = Math.max(oldA.length, newA.length)
  for (let i = 0; i < n && diffs.length < N; i++) {
    if (!eq(oldA[i], newA[i])) diffs.push({ index: i, old: oldA[i] ?? null, new: newA[i] ?? null })
  }
  let total = 0
  for (let i = 0; i < n; i++) if (!eq(oldA[i], newA[i])) total++
  return { label, oldLen: oldA.length, newLen: newA.length, diffCount: total, samples: diffs, status: oldA.length === newA.length && total === 0 ? 'MATCH' : `DIFF(${total})` }
}

/** Record 按键集合 + 值深比 */
function cmpRecord(label, oldR, newR, N = 10) {
  const ok = Object.keys(oldR), nk = Object.keys(newR)
  const oks = new Set(ok), nks = new Set(nk)
  const onlyOld = ok.filter((k) => !nks.has(k))
  const onlyNew = nk.filter((k) => !oks.has(k))
  const valDiffs = []
  for (const k of ok) if (nks.has(k) && !eq(oldR[k], newR[k]) && valDiffs.length < N) valDiffs.push({ key: k, old: oldR[k], new: newR[k] })
  let valTotal = 0
  for (const k of ok) if (nks.has(k) && !eq(oldR[k], newR[k])) valTotal++
  const status = onlyOld.length === 0 && onlyNew.length === 0 && valTotal === 0 ? 'MATCH' : `DIFF(缺${onlyOld.length}/多${onlyNew.length}/值${valTotal})`
  return { label, oldKeys: ok.length, newKeys: nk.length, onlyOld: onlyOld.slice(0, N), onlyNew: onlyNew.slice(0, N), valDiffCount: valTotal, valSamples: valDiffs, status }
}

// ============ 主流程 ============
function main() {
  const oldDb = new DatabaseSync(OLD_DB, { readOnly: true })
  const newDb = new DatabaseSync(NEW_DB, { readOnly: true })
  const O = loadOld(oldDb)
  const Nw = loadNew(newDb)

  const blocks = {}

  // --- modifier 块 ---
  blocks['modifier.version'] = { status: O.modifier.version === Nw.modifier.version ? 'MATCH' : 'DIFF', old: O.modifier.version, new: Nw.modifier.version }
  blocks['modifier.statGroups'] = cmpArray('statGroups', O.modifier.statGroups, Nw.modifier.statGroups)
  blocks['modifier.stats'] = cmpArray('stats', O.modifier.stats, Nw.modifier.stats)
  blocks['modifier.filters'] = cmpArray('filters', O.modifier.filters, Nw.modifier.filters)
  blocks['modifier.leagues'] = cmpArray('leagues', O.modifier.leagues, Nw.modifier.leagues)

  // items ← 新库 trade_item（§9.6 修正 3：与旧库 item 表同源，仅表名 item→trade_item）
  blocks['modifier.items'] = cmpArray('items', O.modifier.items, Nw.modifier.items)

  // currencies ← 新库 currency（同源原样保留，含 image 官方 CDN）
  blocks['modifier.currencies'] = cmpArray('currencies', O.modifier.currencies, Nw.modifier.currencies)

  // --- craft 块 ---
  blocks['craft.version'] = { status: O.craft.version === Nw.craft.version ? 'MATCH' : 'DIFF', old: O.craft.version, new: Nw.craft.version }
  blocks['craft.classes'] = cmpArray('classes', O.craft.classes, Nw.craft.classes)
  blocks['craft.weights'] = { label: 'weights', status: eq(O.craft.weights, Nw.craft.weights) ? 'MATCH' : 'DIFF', oldBases: Object.keys(O.craft.weights).length, newBases: Object.keys(Nw.craft.weights).length }
  blocks['craft.exclusions'] = cmpArray('exclusions', O.craft.exclusions, Nw.craft.exclusions)
  blocks['craft.tags.byStat'] = cmpRecord('tags.byStat', O.craft.tags.byStat, Nw.craft.tags.byStat)
  blocks['craft.tags.byFamily'] = cmpRecord('tags.byFamily', O.craft.tags.byFamily, Nw.craft.tags.byFamily)
  blocks['craft.familyLabels'] = cmpRecord('familyLabels', O.craft.familyLabels, Nw.craft.familyLabels)
  blocks['craft.currencyAlias'] = cmpRecord('currencyAlias', O.craft.currencyAlias, Nw.craft.currencyAlias)
  blocks['craft.currencyEffects'] = cmpRecord('currencyEffects', O.craft.currencyEffects, Nw.craft.currencyEffects)
  blocks['craft.currencyImages'] = cmpRecord('currencyImages', O.craft.currencyImages, Nw.craft.currencyImages)

  // --- craftCurrencies / atlas / meta ---
  blocks['craftCurrencies'] = cmpArray('craftCurrencies', O.craftCurrencies, Nw.craftCurrencies)
  blocks['atlas'] = { status: eq(O.atlas, Nw.atlas) ? 'MATCH' : (O.atlas == null && Nw.atlas == null ? 'MATCH' : 'DIFF') }
  blocks['meta'] = cmpRecord('meta', O.meta, Nw.meta)

  writeFileSync(REPORT, JSON.stringify(blocks, null, 2))

  // ---- stdout 摘要 ----
  const line = (k) => {
    const b = blocks[k]
    let d = ''
    if (b.oldLen != null) d = `old=${b.oldLen} new=${b.newLen}`
    else if (b.oldKeys != null) d = `oldKeys=${b.oldKeys} newKeys=${b.newKeys}`
    console.log(`  ${k.padEnd(26)} ${String(b.status).padEnd(20)} ${d}`)
  }
  console.log('==== GameData 对拍摘要（old=load.ts旧库 / new=新26表重组） ====')
  for (const k of Object.keys(blocks)) line(k)

  const allMatch = Object.values(blocks).every((b) => b.status === 'MATCH')
  console.log('\n' + (allMatch ? '==== 全部块 MATCH ====' : '==== 存在非 MATCH 块，见上 ===='))
  console.log(`报告已写入 ${REPORT}`)
  oldDb.close(); newDb.close()
}

main()
