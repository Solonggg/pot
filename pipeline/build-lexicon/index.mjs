/**
 * 词库构建管线：官方 trade2 数据(en + zh-TW) → 合并 → OpenCC 简中 → resources/game.db（词库域）
 * 产物随应用版本打包分发，用户侧零重复处理（implementation-plan D1/D3）
 * 用法：
 *   node pipeline/build-lexicon/index.mjs              # 联网抓取官方数据后写库
 *   node pipeline/build-lexicon/index.mjs --from-json  # 离线：读现存 assets/lexicon.json 直接写库（零漂移迁移）
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as OpenCC from 'opencc-js'
import { writeLexiconDb } from './write-db.mjs'
import { loadCraftCurrencyNames, loadCraftCurrencyEffects } from '../lib/craft-currency-names.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const GAME_DB_PATH = resolve(ROOT, 'resources/game.db')
const TERMS_PATH = resolve(ROOT, 'resources/terms.json')
const REPORT_PATH = resolve(ROOT, 'pipeline/build-lexicon/report.json')

// --from-json <path>：离线引导快照路径（assets/lexicon.json 已删除，快照由旧库导出）
const fromJsonIdx = process.argv.indexOf('--from-json')
const FROM_JSON = fromJsonIdx >= 0
const FROM_JSON_PATH =
  FROM_JSON && process.argv[fromJsonIdx + 1] && !process.argv[fromJsonIdx + 1].startsWith('-')
    ? resolve(process.argv[fromJsonIdx + 1])
    : null

/** 建空库（rm 旧文件），返回 DatabaseSync 句柄 */
function freshGameDb() {
  mkdirSync(dirname(GAME_DB_PATH), { recursive: true })
  if (existsSync(GAME_DB_PATH)) rmSync(GAME_DB_PATH)
  return new DatabaseSync(GAME_DB_PATH)
}

// ---- --from-json 引导模式：跳过网络，读 lexicon 快照 JSON 喂同一 writer ----
if (FROM_JSON) {
  console.log('== pot 词库构建（--from-json 离线引导）==')
  if (!FROM_JSON_PATH || !existsSync(FROM_JSON_PATH)) {
    console.error('❌ --from-json 需要跟一个 lexicon 快照 JSON 路径（lexicon.json 同形状对象）')
    process.exit(1)
  }
  const lexiconObj = JSON.parse(readFileSync(FROM_JSON_PATH, 'utf8'))
  const craftCurrencyNames = loadCraftCurrencyNames()
  const craftCurrencyEffects = loadCraftCurrencyEffects()
  const db = freshGameDb()
  const stat = writeLexiconDb(db, lexiconObj, craftCurrencyNames, craftCurrencyEffects)
  db.close()
  console.log(`词库版本: ${lexiconObj.version}`)
  console.log(
    `stat_group ${stat.statGroups} / stat_base ${stat.statBase} / stat_tag ${stat.statTags} / item ${stat.items} / ` +
      `currency ${stat.currencies} / filter ${stat.filters} / filter_option ${stat.filterOptions} / league ${stat.leagues} / ` +
      `currency_alias ${stat.alias} / currency_effect ${stat.effects}`
  )
  console.log(`词库域已写入: ${GAME_DB_PATH}`)
  process.exit(0)
}

const UA = 'pot/0.1'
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

console.log('== pot 词库构建 ==')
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

// ---- 2. 建装配缓冲库（内存态，仅作 fetch → lexiconJson 组装用；不再落盘旧 schema lexicon.db）----
const db = new DatabaseSync(':memory:')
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

// ---- 3.9 poe2db 三语物品名词典 ----
// 官方 trade 双语 items 无稳定 ID（仅条数一致的分类能按 index 对齐，覆盖极低）；
// poe2db 的 us/cn/tw 页面共享内部数据键（data-hover="?s=Data\..."），可精确配对；
// 其 cn 是官方简中（腾讯版）翻译，质量高于 OpenCC 繁→简直译，故 cn 优先取 poe2db
const POE2DB = 'https://poe2db.tw'
const POE2DB_PAGES = [
  'Unique_item', 'Skill_Gems', 'Support_Gems', 'Spirit_Gems',
  'Wands', 'Bows', 'Crossbows', 'Quarterstaves', 'Staves', 'One_Hand_Maces', 'Two_Hand_Maces',
  'Sceptres', 'Spears', 'Bucklers', 'Quivers',
  'Helmets', 'Body_Armours', 'Gloves', 'Boots', 'Shields', 'Foci',
  'Amulets', 'Rings', 'Belts', 'Life_Flasks', 'Mana_Flasks', 'Charms', 'Jewels', 'Waystones',
  // 以下页面可能随版本增减，404 时跳过
  'Tablets', 'Relics', 'Soul_Cores', 'Talismans'
]
const CACHE_DIR = resolve(ROOT, 'pipeline/build-lexicon/cache')
mkdirSync(CACHE_DIR, { recursive: true })

const decodeEntities = (s) =>
  s.replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim()

async function fetchPoe2db(lang, page) {
  const cacheFile = resolve(CACHE_DIR, `${lang}-${page}.html`)
  if (existsSync(cacheFile)) return readFileSync(cacheFile, 'utf8')
  for (let attempt = 1; attempt <= 4; attempt++) {
    await new Promise((r) => setTimeout(r, 500 * attempt)) // 限速礼貌抓取，被限流时退避
    const res = await fetch(`${POE2DB}/${lang}/${page}`, { headers: { 'User-Agent': 'Mozilla/5.0' } })
    if (res.status === 404) return null // 页面随版本增减，404 正常跳过
    if (res.ok) {
      const html = await res.text()
      writeFileSync(cacheFile, html)
      return html
    }
    console.warn(`  poe2db ${lang}/${page} HTTP ${res.status}，重试 ${attempt}/4`)
  }
  console.warn(`  poe2db ${lang}/${page} 多次失败，跳过（覆盖率受影响）`)
  return null
}

/** 解析单页：返回 { uniques: Map<key,{name,base}>, plains: Map<key,text> } */
function parsePoe2db(html) {
  const uniques = new Map()
  const plains = new Map()
  if (!html) return { uniques, plains }
  // 配对键用 href slug（如 /cn/Brynhands_Mark 的 Brynhands_Mark）：
  // cn 页的 data-hover 是 CDN 哈希而非内部键，只有 slug 三语一致
  const reUnique = /<a class="UniqueItem" data-hover="[^"]*"[^>]*href="(?:\/[a-z]{2}\/)?([^"/]+)"><span class="uniqueName">([^<]+)<\/span> <span class="uniqueTypeLine">([^<]+)<\/span><\/a>/g
  let m
  while ((m = reUnique.exec(html))) {
    const key = m[1]
    if (!uniques.has(key)) uniques.set(key, { name: decodeEntities(m[2]), base: decodeEntities(m[3]) })
  }
  // 基底/宝石：data-hover 携带 Data\ 内部键、链接文本为显示名（同 key 的 img 包装链接文本为空，自动跳过）
  const rePlain = /<a [^>]*data-hover="\?s=(Data%5C[^"]+)"[^>]*>([^<>]+)<\/a>/g
  while ((m = rePlain.exec(html))) {
    const key = decodeURIComponent(m[1].replace(/\+/g, ' '))
    const text = decodeEntities(m[2])
    if (text && !plains.has(key)) plains.set(key, text)
  }
  return { uniques, plains }
}

const poe2db = { us: { uniques: new Map(), plains: new Map() }, cn: { uniques: new Map(), plains: new Map() }, tw: { uniques: new Map(), plains: new Map() } }
for (const lang of ['us', 'cn', 'tw']) {
  for (const page of POE2DB_PAGES) {
    process.stdout.write(`拉取 poe2db ${lang}/${page} ... `)
    const parsed = parsePoe2db(await fetchPoe2db(lang, page))
    for (const [k, v] of parsed.uniques) if (!poe2db[lang].uniques.has(k)) poe2db[lang].uniques.set(k, v)
    for (const [k, v] of parsed.plains) if (!poe2db[lang].plains.has(k)) poe2db[lang].plains.set(k, v)
    console.log(`OK (累计 unique ${poe2db[lang].uniques.size} / base ${poe2db[lang].plains.size})`)
  }
}

// 词典：EN 显示名 → {cn, tw}（名称与基底类型分开）
const dictName = new Map()
const dictType = new Map()
for (const [key, u] of poe2db.us.uniques) {
  const c = poe2db.cn.uniques.get(key)
  const t = poe2db.tw.uniques.get(key)
  if (!dictName.has(u.name)) dictName.set(u.name, { cn: c?.name ?? null, tw: t?.name ?? null })
  if (!dictType.has(u.base)) dictType.set(u.base, { cn: c?.base ?? null, tw: t?.base ?? null })
}
for (const [key, text] of poe2db.us.plains) {
  const c = poe2db.cn.plains.get(key) ?? null
  const t = poe2db.tw.plains.get(key) ?? null
  if ((c || t) && !dictType.has(text)) dictType.set(text, { cn: c, tw: t })
}
console.log(`poe2db 词典: 名称 ${dictName.size} 条 / 基底 ${dictType.size} 条`)

// ---- 4. items：poe2db 词典按 EN 名精确配对（主）；条数一致分类 index 对齐（兜底） ----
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
    const twIdx = canAlign ? twEntries[i] : null
    const dn = e.name ? dictName.get(e.name) : null
    const dt = dictType.get(e.type)
    const nameTw = dn?.tw ?? twIdx?.name ?? null
    const nameCn = dn?.cn ?? cn(nameTw) // poe2db 官方简中优先，缺失时繁中 OpenCC 直译兜底
    const typeTw = dt?.tw ?? twIdx?.type ?? null
    const typeCn = dt?.cn ?? cn(typeTw)
    // 对齐标准：可搜索字段有译文（传奇看名称，基底看类型）
    if (e.name ? (nameCn || nameTw) : (typeCn || typeTw)) itemAligned++
    insItem.run(
      group.id, i, e.type, e.name ?? null,
      typeTw, nameTw, typeCn, nameCn,
      e.flags ? JSON.stringify(e.flags) : null,
      (e.name ? (nameCn || nameTw) : (typeCn || typeTw)) ? 1 : 0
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
  items: [], // [category, type_en, name_en, type_tw, type_cn, name_tw, name_cn, unique(0/1)]
  leagues: data.en_leagues.result.map((l) => ({ id: l.id, realm: l.realm, text: l.text }))
}
{
  // 从内存装配库组装 lexiconJson（形状与 --from-json 读入的 lexicon.json 一致）
  for (const r of db.prepare('SELECT id, type, text_en, text_tw, text_cn, tags FROM stats').all())
    lexiconJson.stats.push([r.id, r.type, r.text_en, r.text_tw, r.text_cn, JSON.parse(r.tags)])
  for (const r of db.prepare('SELECT group_id, filter_id, title_en, title_tw, title_cn, options_json FROM filters_meta').all())
    lexiconJson.filters.push({ group: r.group_id, id: r.filter_id, en: r.title_en, tw: r.title_tw, cn: r.title_cn, options: r.options_json ? JSON.parse(r.options_json) : null })
  // 标价可用任意静态组条目（符文/精华/催化剂/蒸馏情绪等），全量导出；Currency 组优先占 id
  const seenCur = new Set()
  for (const r of db
    .prepare("SELECT group_id, entry_id, text_en, text_tw, text_cn, image FROM static_meta ORDER BY CASE group_id WHEN 'Currency' THEN 0 ELSE 1 END")
    .all()) {
    if (seenCur.has(r.entry_id)) continue
    seenCur.add(r.entry_id)
    lexiconJson.currencies.push({ id: r.entry_id, en: r.text_en, tw: r.text_tw, cn: r.text_cn, image: r.image })
  }
  for (const r of db.prepare('SELECT category, type_en, name_en, type_tw, type_cn, name_tw, name_cn, flags_json FROM items_meta').all())
    lexiconJson.items.push([
      r.category, r.type_en, r.name_en, r.type_tw, r.type_cn, r.name_tw, r.name_cn,
      r.flags_json && JSON.parse(r.flags_json).unique ? 1 : 0
    ])
}

// ---- 10. 报告用缺失样本（组装库仍在，先取样再落 game.db）----
const missingSample = []
for (const row of db.prepare('SELECT id, text_en FROM stats WHERE text_tw IS NULL LIMIT 10').all())
  missingSample.push(row)
db.close() // 组装缓冲库释放

// ---- 11. 写 resources/game.db 词库域（唯一持久产物；旧 lexicon.db/lexicon.json 不再输出）----
{
  const gameDb = freshGameDb()
  const craftCurrencyNames = loadCraftCurrencyNames()
  const craftCurrencyEffects = loadCraftCurrencyEffects()
  writeLexiconDb(gameDb, lexiconJson, craftCurrencyNames, craftCurrencyEffects)
  gameDb.close()
}

const report = {
  version,
  built_at: new Date().toISOString(),
  stats: { total: statTotal, tw_covered: statTwHit, tw_coverage_pct: Number(coverage), missing: statTotal - statTwHit },
  items: {
    total: itemTotal,
    aligned: itemAligned,
    poe2db_dict: { names: dictName.size, types: dictType.size },
    unaligned_categories: unalignedCats
  },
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
物品:   ${itemTotal} 条，有译文 ${itemAligned}（${((itemAligned / itemTotal) * 100).toFixed(1)}%）；poe2db 词典 名称${dictName.size}/基底${dictType.size}
筛选:   ${filterTotal} 个字段
静态:   ${staticTotal} 条（货币/可换物，含官方图标路径）
联盟:   ${report.leagues.join(', ')}
术语表: ${terms.length} 条 → resources/terms.json
词库:   ${GAME_DB_PATH}（词库域）
报告:   ${REPORT_PATH}
`)
