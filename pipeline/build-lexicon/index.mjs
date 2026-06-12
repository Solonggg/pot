/**
 * 词库构建管线：官方 trade2 数据(en + zh-TW) → 合并 → OpenCC 简中 → resources/lexicon.db
 * 产物随应用版本打包分发，用户侧零重复处理（implementation-plan D1/D3）
 * 用法：node pipeline/build-lexicon/index.mjs
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as OpenCC from 'opencc-js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const DB_PATH = resolve(ROOT, 'resources/lexicon.db')
const TERMS_PATH = resolve(ROOT, 'resources/terms.json')
const REPORT_PATH = resolve(ROOT, 'pipeline/build-lexicon/report.json')

const UA = 'PoePocket/0.1 (contact: qq723201931@gmail.com)'
const EN_BASE = 'https://www.pathofexile.com/api/trade2/data'
const TW_BASE = 'https://pathofexile.tw/api/trade2/data'
const ENDPOINTS = ['stats', 'items', 'filters', 'static', 'leagues']

const tw2cn = OpenCC.Converter({ from: 'tw', to: 'cn' })
/** 繁→简直译；空值透传 */
const cn = (text) => (text == null ? null : tw2cn(text))

async function fetchJson(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } })
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
      return await res.json()
    } catch (err) {
      if (attempt === retries) throw err
      console.warn(`  重试 ${attempt}/${retries}: ${url} (${err.message})`)
      await new Promise((r) => setTimeout(r, 2000 * attempt))
    }
  }
}

console.log('== PoePocket 词库构建 ==')
const version = `poe2-${new Date().toISOString().slice(0, 10)}`
console.log(`词库版本: ${version}`)

// ---- 1. 拉取真实官方数据 ----
const data = {}
for (const ep of ENDPOINTS) {
  process.stdout.write(`拉取 en/${ep} ... `)
  data[`en_${ep}`] = await fetchJson(`${EN_BASE}/${ep}`)
  console.log('OK')
  if (ep !== 'leagues') {
    process.stdout.write(`拉取 tw/${ep} ... `)
    data[`tw_${ep}`] = await fetchJson(`${TW_BASE}/${ep}`)
    console.log('OK')
  }
}

// ---- 2. 建库 ----
mkdirSync(dirname(DB_PATH), { recursive: true })
if (existsSync(DB_PATH)) rmSync(DB_PATH)
const db = new DatabaseSync(DB_PATH)
db.exec(`
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  -- 同一 stat id 存在多条显示文本变体（如 "...in this Area" / "...in Map"），
  -- 官方查询只认 id，文本是显示层；故主键为 (id, text_en)，variant_index 记录变体序
  CREATE TABLE stats (
    id            TEXT NOT NULL,
    variant_index INTEGER NOT NULL DEFAULT 0,
    type          TEXT NOT NULL,
    text_en       TEXT NOT NULL,
    text_tw       TEXT,
    text_cn       TEXT,
    tags          TEXT NOT NULL DEFAULT '[]',
    version       TEXT NOT NULL,
    PRIMARY KEY (id, text_en)
  );
  CREATE TABLE stat_groups (
    id      TEXT PRIMARY KEY,
    sort    INTEGER NOT NULL,
    text_en TEXT NOT NULL,
    text_tw TEXT,
    text_cn TEXT
  );
  CREATE INDEX idx_stats_type ON stats(type);
  CREATE TABLE items_meta (
    category    TEXT NOT NULL,
    entry_index INTEGER NOT NULL,
    type_en     TEXT NOT NULL,
    name_en     TEXT,
    type_tw     TEXT,
    name_tw     TEXT,
    type_cn     TEXT,
    name_cn     TEXT,
    flags_json  TEXT,
    aligned     INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (category, entry_index)
  );
  CREATE TABLE filters_meta (
    group_id     TEXT NOT NULL,
    filter_id    TEXT PRIMARY KEY,
    title_en     TEXT,
    title_tw     TEXT,
    title_cn     TEXT,
    options_json TEXT
  );
  CREATE TABLE static_meta (
    group_id TEXT NOT NULL,
    entry_id TEXT NOT NULL,
    text_en  TEXT NOT NULL,
    text_tw  TEXT,
    text_cn  TEXT,
    image    TEXT,
    PRIMARY KEY (group_id, entry_id)
  );
  CREATE TABLE leagues (
    id    TEXT PRIMARY KEY,
    realm TEXT NOT NULL,
    text  TEXT NOT NULL
  );
`)

// ---- 2.5 官方词缀分组 label（一级分类，官方双语数据） ----
const twGroupLabel = new Map(data.tw_stats.result.map((g) => [g.id, g.label]))
const statGroups = data.en_stats.result.map((g) => ({
  id: g.id,
  en: g.label ?? g.id,
  tw: twGroupLabel.get(g.id) ?? null,
  cn: cn(twGroupLabel.get(g.id) ?? null)
}))

// ---- 2.6 二级语义标签（对齐官方 Advanced Mod tags 体系，规则推断，一条词缀可多标签） ----
const TAG_RULES = [
  ['physical', /Physical/i],
  ['fire', /Fire|Ignite|Burning/i],
  ['cold', /Cold|Freeze|Chill/i],
  ['lightning', /Lightning|Shock|Electrocute/i],
  ['chaos', /Chaos|Poison|Wither/i],
  ['elemental', /Elemental/i],
  ['damage', /Damage/i],
  ['attack', /Attack|Accuracy/i],
  ['spell', /Spell|Cast/i],
  ['life', /\bLife\b/i],
  ['mana', /\bMana\b/i],
  ['energy-shield', /Energy Shield/i],
  ['defences', /Armour|Evasion|Block|Shield(?! Charge)/i],
  ['resistance', /Resistance/i],
  ['attribute', /Strength|Dexterity|Intelligence|Attributes/i],
  ['speed', /Speed/i],
  ['critical', /Critical/i],
  ['minion', /Minion|Summon|Spectre|Skeleton/i],
  ['projectile', /Projectile|Arrow|Bolt/i],
  ['area', /Area of Effect|\bArea\b/i],
  ['aura', /Aura|Presence/i],
  ['curse', /Curse|Hex|Mark/i],
  ['charge', /Charge|Frenzy|Endurance|Power/i],
  ['ailment', /Ailment|Bleed|Stun|Daze/i],
  ['flask', /Flask|Charm/i],
  ['gem', /\bGem\b|Skill Level|Level of all/i],
  ['drop', /Rarity of Items|Quantity of Items|Gold/i],
  ['leech', /Leech|on Kill|on Hit/i],
  ['regen', /Regenerat|Recover|Recoup/i],
  ['waystone', /Waystone|Map|Pack Size|Magic Monsters|Rare Monsters/i]
]
function semanticTags(textEn) {
  const tags = []
  for (const [tag, re] of TAG_RULES) if (re.test(textEn)) tags.push(tag)
  return tags.length ? tags : ['other']
}

// ---- 3. stats：按稳定 stat id 对齐；同 id 多文本变体按变体序号对齐 ----
const twStatTexts = new Map() // id -> text[]（按出现顺序）
for (const group of data.tw_stats.result)
  for (const e of group.entries) {
    if (!twStatTexts.has(e.id)) twStatTexts.set(e.id, [])
    twStatTexts.get(e.id).push(e.text)
  }

const insGroup = db.prepare('INSERT INTO stat_groups VALUES (?,?,?,?,?)')
db.exec('BEGIN')
statGroups.forEach((g, i) => insGroup.run(g.id, i, g.en, g.tw, g.cn))
db.exec('COMMIT')

const insStat = db.prepare('INSERT OR IGNORE INTO stats VALUES (?,?,?,?,?,?,?,?)')
let statTotal = 0
let statTwHit = 0
const variantCursor = new Map() // id -> 已写入的变体数
db.exec('BEGIN')
for (const group of data.en_stats.result) {
  for (const e of group.entries) {
    const vi = variantCursor.get(e.id) ?? 0
    variantCursor.set(e.id, vi + 1)
    const tw = twStatTexts.get(e.id)?.[vi] ?? twStatTexts.get(e.id)?.[0] ?? null
    if (tw) statTwHit++
    insStat.run(e.id, vi, e.type, e.text, tw, cn(tw), JSON.stringify(semanticTags(e.text)), version)
    statTotal++
  }
}
db.exec('COMMIT')

// ---- 4. items：条数一致的分类按 index 对齐，不一致标记 unaligned ----
const twItemCats = new Map(data.tw_items.result.map((g) => [g.id, g.entries]))
const insItem = db.prepare('INSERT INTO items_meta VALUES (?,?,?,?,?,?,?,?,?,?)')
let itemTotal = 0
let itemAligned = 0
const unalignedCats = []
db.exec('BEGIN')
for (const group of data.en_items.result) {
  const twEntries = twItemCats.get(group.id) ?? []
  const canAlign = twEntries.length === group.entries.length
  if (!canAlign) unalignedCats.push({ category: group.id, en: group.entries.length, tw: twEntries.length })
  group.entries.forEach((e, i) => {
    const tw = canAlign ? twEntries[i] : null
    if (tw) itemAligned++
    insItem.run(
      group.id, i, e.type, e.name ?? null,
      tw?.type ?? null, tw?.name ?? null,
      cn(tw?.type), cn(tw?.name),
      e.flags ? JSON.stringify(e.flags) : null,
      tw ? 1 : 0
    )
    itemTotal++
  })
}
db.exec('COMMIT')

// ---- 5. filters：按 filter id 对齐，选项 en/tw/cn 三语合并进 options_json ----
const twFilters = new Map()
for (const group of data.tw_filters.result)
  for (const f of group.filters) twFilters.set(f.id, f)

const insFilter = db.prepare('INSERT INTO filters_meta VALUES (?,?,?,?,?,?)')
let filterTotal = 0
db.exec('BEGIN')
for (const group of data.en_filters.result) {
  for (const f of group.filters) {
    const tw = twFilters.get(f.id)
    let optionsJson = null
    if (f.option?.options) {
      const twOpts = new Map((tw?.option?.options ?? []).map((o) => [o.id, o.text]))
      optionsJson = JSON.stringify(
        f.option.options.map((o) => ({
          id: o.id,
          en: o.text,
          tw: twOpts.get(o.id) ?? null,
          cn: cn(twOpts.get(o.id) ?? null)
        }))
      )
    }
    insFilter.run(group.id, f.id, f.title ?? f.text ?? null, tw?.title ?? tw?.text ?? null, cn(tw?.title ?? tw?.text ?? null), optionsJson)
    filterTotal++
  }
}
db.exec('COMMIT')

// ---- 6. static：按 entry id 对齐（货币等，含官方图标路径） ----
const twStatic = new Map()
for (const group of data.tw_static.result)
  for (const e of group.entries) twStatic.set(`${group.id}/${e.id}`, e.text)

const insStatic = db.prepare('INSERT INTO static_meta VALUES (?,?,?,?,?,?)')
let staticTotal = 0
db.exec('BEGIN')
for (const group of data.en_static.result) {
  for (const e of group.entries) {
    if (e.id === 'sep') continue // UI 分隔符条目，非数据
    const tw = twStatic.get(`${group.id}/${e.id}`) ?? null
    insStatic.run(group.id, e.id, e.text, tw, cn(tw), e.image ?? null)
    staticTotal++
  }
}
db.exec('COMMIT')

// ---- 7. leagues ----
const insLeague = db.prepare('INSERT INTO leagues VALUES (?,?,?)')
db.exec('BEGIN')
for (const l of data.en_leagues.result) insLeague.run(l.id, l.realm, l.text)
db.exec('COMMIT')

// ---- 8. meta 与统计 ----
const coverage = ((statTwHit / statTotal) * 100).toFixed(1)
const insMeta = db.prepare('INSERT INTO meta VALUES (?,?)')
insMeta.run('version', version)
insMeta.run('built_at', new Date().toISOString())
insMeta.run('stats_total', String(statTotal))
insMeta.run('stats_tw_covered', String(statTwHit))
insMeta.run('items_total', String(itemTotal))
insMeta.run('items_aligned', String(itemAligned))
db.close()

// ---- 9. 术语对照表（供 build-patches 翻译 prompt 使用） ----
const terms = []
for (const group of data.en_static.result) {
  for (const e of group.entries) {
    const tw = twStatic.get(`${group.id}/${e.id}`)
    if (tw) terms.push({ en: e.text, tw, cn: cn(tw) })
  }
}
for (const l of data.en_leagues.result) terms.push({ en: l.text, tw: null, cn: null })
writeFileSync(TERMS_PATH, JSON.stringify({ version, terms }, null, 2))

// ---- 9.5 renderer 用精简词库 JSON（避免运行时 native SQLite 依赖；user.db 才用 SQLite） ----
const lexiconJson = {
  version,
  statGroups,
  stats: [],
  filters: [],
  currencies: [],
  leagues: data.en_leagues.result.map((l) => ({ id: l.id, realm: l.realm, text: l.text }))
}
{
  const dbo = new DatabaseSync(DB_PATH, { readOnly: true })
  for (const r of dbo.prepare('SELECT id, type, text_en, text_tw, text_cn, tags FROM stats').all())
    lexiconJson.stats.push([r.id, r.type, r.text_en, r.text_tw, r.text_cn, JSON.parse(r.tags)])
  for (const r of dbo.prepare('SELECT group_id, filter_id, title_en, title_tw, title_cn, options_json FROM filters_meta').all())
    lexiconJson.filters.push({ group: r.group_id, id: r.filter_id, en: r.title_en, tw: r.title_tw, cn: r.title_cn, options: r.options_json ? JSON.parse(r.options_json) : null })
  for (const r of dbo.prepare("SELECT entry_id, text_en, text_tw, text_cn, image FROM static_meta WHERE group_id = 'Currency'").all())
    lexiconJson.currencies.push({ id: r.entry_id, en: r.text_en, tw: r.text_tw, cn: r.text_cn, image: r.image })
  dbo.close()
}
const lexJsonStr = JSON.stringify(lexiconJson)
writeFileSync(resolve(ROOT, 'src/renderer/src/assets/lexicon.json'), lexJsonStr)
writeFileSync(resolve(ROOT, 'resources/lexicon.json'), lexJsonStr) // main 进程（Overlay）同源数据

// ---- 10. 报告 ----
const missingSample = []
const dbr = new DatabaseSync(DB_PATH, { readOnly: true })
for (const row of dbr.prepare('SELECT id, text_en FROM stats WHERE text_tw IS NULL LIMIT 10').all())
  missingSample.push(row)
dbr.close()

const report = {
  version,
  built_at: new Date().toISOString(),
  stats: { total: statTotal, tw_covered: statTwHit, tw_coverage_pct: Number(coverage), missing: statTotal - statTwHit },
  items: { total: itemTotal, aligned: itemAligned, unaligned_categories: unalignedCats },
  filters: { total: filterTotal },
  static: { total: staticTotal },
  leagues: data.en_leagues.result.map((l) => l.id),
  terms_exported: terms.length,
  missing_tw_sample: missingSample
}
writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2))

console.log(`
== 构建完成 ==
词缀:   ${statTotal} 条，繁中覆盖 ${statTwHit}（${coverage}%），缺失 ${statTotal - statTwHit}
物品:   ${itemTotal} 条，对齐 ${itemAligned}；条数不一致分类 ${unalignedCats.length} 个（详见报告）
筛选:   ${filterTotal} 个字段
静态:   ${staticTotal} 条（货币/可换物，含官方图标路径）
联盟:   ${report.leagues.join(', ')}
术语表: ${terms.length} 条 → resources/terms.json
词库:   ${DB_PATH}
报告:   ${REPORT_PATH}
`)
