/**
 * 词库构建管线：官方 trade2 数据(en + zh-TW) → 合并 → OpenCC 简中 → shared/data/game.db（词库域）
 * 产物随应用版本打包分发，用户侧零重复处理。
 * 抓取（五端点）与「原始 JSON → modifierJson」变换抽入 ../lib/modifier-fetch.mjs 与 ../lib/modifier-transform.mjs，
 * 与运行时应用内同步（datasync modifier 域）共用同一实现；本入口另附 poe2db 三语词典增强（运行时不含）。
 * 用法：
 *   node pipeline/build-modifier/index.mjs              # 联网抓取官方数据后写库
 *   node pipeline/build-modifier/index.mjs --from-json  # 离线：读现存 modifier 快照 JSON 直接写库（零漂移迁移）
 *   POT_MODIFIER_DB=/tmp/x.db node pipeline/build-modifier/index.mjs   # 重定向产物到临时路径（非破坏性验证）
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, writeFileSync, renameSync, existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as OpenCC from 'opencc-js'
import { writeModifierDb } from './write-db.mjs'
import { fetchModifierEndpoints } from '../lib/modifier-fetch.mjs'
import { transformModifier } from '../lib/modifier-transform.mjs'
import { loadCraftCurrencyNames } from '../lib/craft-currency-names.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
// 产物路径默认写 resources/（打包分发）；POT_MODIFIER_* 环境变量可重定向到临时路径，
// 供非破坏性验证（不覆盖已含做装/异界域的 shared/data/game.db）。
const GAME_DB_PATH = process.env.POT_MODIFIER_DB ? resolve(process.env.POT_MODIFIER_DB) : resolve(ROOT, '../shared/data/game.db')
const TERMS_PATH = process.env.POT_MODIFIER_TERMS ? resolve(process.env.POT_MODIFIER_TERMS) : resolve(ROOT, 'resources/terms.json')
const REPORT_PATH = process.env.POT_MODIFIER_REPORT ? resolve(process.env.POT_MODIFIER_REPORT) : resolve(ROOT, 'pipeline/build-modifier/report.json')

// --from-json <path>：离线引导快照路径（assets/modifier.json 已删除，快照由旧库导出）
const fromJsonIdx = process.argv.indexOf('--from-json')
const FROM_JSON = fromJsonIdx >= 0
const FROM_JSON_PATH =
  FROM_JSON && process.argv[fromJsonIdx + 1] && !process.argv[fromJsonIdx + 1].startsWith('-')
    ? resolve(process.argv[fromJsonIdx + 1])
    : null

/** 建空库（旧库改名为 .prev 留给后续管线恢复本机重建不了的表），返回 DatabaseSync 句柄 */
function freshGameDb() {
  mkdirSync(dirname(GAME_DB_PATH), { recursive: true })
  if (existsSync(GAME_DB_PATH)) renameSync(GAME_DB_PATH, GAME_DB_PATH + '.prev')
  return new DatabaseSync(GAME_DB_PATH)
}

// ---- --from-json 引导模式：跳过网络，读 modifier 快照 JSON 喂同一 writer ----
if (FROM_JSON) {
  console.log('== pot 词库构建（--from-json 离线引导）==')
  if (!FROM_JSON_PATH || !existsSync(FROM_JSON_PATH)) {
    console.error('❌ --from-json 需要跟一个 modifier 快照 JSON 路径（modifier.json 同形状对象）')
    process.exit(1)
  }
  const modifierObj = JSON.parse(readFileSync(FROM_JSON_PATH, 'utf8'))
  const craftCurrencyNames = loadCraftCurrencyNames()
  const db = freshGameDb()
  const stat = writeModifierDb(db, modifierObj, craftCurrencyNames)
  db.close()
  console.log(`词库版本: ${modifierObj.version}`)
  console.log(
    `stat_group ${stat.statGroups} / stat_base ${stat.statBase} / stat_tag ${stat.statTags} / item ${stat.items} / ` +
      `currency ${stat.currencies} / filter ${stat.filters} / filter_option ${stat.filterOptions} / league ${stat.leagues} / ` +
      `currency_alias ${stat.alias}`
  )
  console.log(`词库域已写入: ${GAME_DB_PATH}`)
  process.exit(0)
}

const tw2cn = OpenCC.Converter({ from: 'tw', to: 'cn' })
/** 繁→简直译；空值透传 */
const cn = (text) => (text == null ? null : tw2cn(text))

console.log('== pot 词库构建 ==')
const version = `poe2-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`
console.log(`词库版本: ${version}`)

// ---- 1. 拉取官方 trade2 五端点（EN + TW）——共享抓取层 ----
const raw = await fetchModifierEndpoints({
  onEndpoint: ({ ep, lang }) => console.log(`拉取 ${lang}/${ep} ... OK`)
})

// ---- 2. poe2db 三语物品名词典（管线专属增强；运行时同步不含此步，item cn 退化为 OpenCC 直译） ----
// 官方 trade 双语 items 无稳定 ID（仅条数一致的分类能按 index 对齐，覆盖极低）；
// poe2db 的 us/cn/tw 页面共享内部数据键（data-hover="?s=Data\..."），可精确配对；
// 其 cn 是官方简中（腾讯版）翻译，质量高于 OpenCC 繁→简直译，故 cn 优先取 poe2db
const POE2DB = 'https://poe2db.tw'
const POE2DB_PAGES = [
  'Unique_item', 'Skill_Gems', 'Support_Gems', 'Spirit_Gems', 'Lineage_Supports', 'Meta_Skill_Gem',
  'Wands', 'Bows', 'Crossbows', 'Quarterstaves', 'Staves',
  'One_Hand_Maces', 'Two_Hand_Maces', 'One_Hand_Swords', 'Two_Hand_Swords',
  'One_Hand_Axes', 'Two_Hand_Axes', 'Daggers', 'Claws', 'Flails', 'Traps',
  'Sceptres', 'Spears', 'Bucklers', 'Quivers', 'Tower_Shields', 'Targes', 'Crest_Shields', 'Foci',
  'Helmets', 'Body_Armours', 'Gloves', 'Boots',
  'Amulets', 'Rings', 'Belts', 'Talismans',
  'Life_Flasks', 'Mana_Flasks', 'Charms', 'Jewels',
  'Stackable_Currency', 'Augment', 'Omen', 'Incubators', 'Liquid_Emotions', 'Essence', 'Splinter', 'Catalysts',
  'Waystones', 'Tablet', 'Map_Fragments', 'Misc_Map_Items', 'Inscribed_Ultimatum', 'Trial_Coins', 'Pinnacle_Keys',
  'Vault_Keys', 'Relics', 'Soul_Cores'
]
const CACHE_DIR = resolve(ROOT, 'pipeline/build-modifier/cache')
mkdirSync(CACHE_DIR, { recursive: true })

const decodeEntities = (s) =>
  s.replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim()

const REFRESH = process.env.POT_REFRESH === '1'

async function fetchPoe2db(lang, page) {
  const cacheFile = resolve(CACHE_DIR, `${lang}-${page}.html`)
  if (!REFRESH && existsSync(cacheFile)) return readFileSync(cacheFile, 'utf8')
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
  // 基底/通货/宝石：poe2db 已将 data-hover 迁至 CDN 哈希，但 href slug（如 Golden_Mantle / Divine_Orb / Unearth）
  // 在 us/cn/tw 三语页严格一致；同时保留旧版 ?s=Data\... 兼容匹配。
  const reSlugItem = /<a\s+class="(?:whiteitem|item_currency|gem_[a-z]+|magicitem|rareitem)[^"]*"[^>]*href="(?:\/[a-z]{2}\/)?([^"/#?]+)"[^>]*>(?:<img[^>]*>\s*)?([^<>]+)<\/a>/g
  while ((m = reSlugItem.exec(html))) {
    const key = `slug:${decodeURIComponent(m[1])}`
    const text = decodeEntities(m[2])
    if (text && !plains.has(key)) plains.set(key, text)
  }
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

// ---- 3. 原始 JSON → modifierJson + terms + 统计（共享纯变换，注入 poe2db 词典）----
const { modifierJson, terms, stats } = transformModifier(raw, { cn, dictName, dictType, version })

// ---- 4. 术语对照表（供 build-patches 翻译 prompt 使用）----
writeFileSync(TERMS_PATH, JSON.stringify({ version, terms }, null, 2))

// ---- 5. 写 game.db 词库域（唯一持久产物；旧 modifier.db/modifier.json 不再输出）----
{
  const gameDb = freshGameDb()
  const craftCurrencyNames = loadCraftCurrencyNames()
  writeModifierDb(gameDb, modifierJson, craftCurrencyNames)
  // 若本机暂未重跑 build-atlas-marks / build-builds，先从 game.db.prev 承接异界与 Build 表，避免空表；后续跑对应 pipeline 会全量覆盖
  const prevPath = GAME_DB_PATH + '.prev'
  if (existsSync(prevPath)) {
    try {
      gameDb.prepare('ATTACH DATABASE ? AS prev').run(prevPath)
      for (const tbl of ['atlas_mark_affix', 'expedition_rumour', 'atlas_map', 'build_archetype', 'build_entry', 'build_stage', 'build_slot_item']) {
        const exists = gameDb.prepare("SELECT 1 FROM prev.sqlite_master WHERE type='table' AND name=?").get(tbl)
        if (exists) gameDb.exec(`INSERT OR IGNORE INTO main.${tbl} SELECT * FROM prev.${tbl}`)
      }
      gameDb.exec('DETACH DATABASE prev')
    } catch (e) {
      console.warn('  ⚠ 从 game.db.prev 承接异界/Build 表失败（可后续重跑 pipeline:atlas / pipeline:builds）:', e instanceof Error ? e.message : e)
    }
  }
  gameDb.close()
}

// ---- 6. 报告 ----
const coverage = ((stats.statTwHit / stats.statTotal) * 100).toFixed(1)
const report = {
  version,
  built_at: new Date().toISOString(),
  stats: {
    total: stats.statTotal,
    tw_covered: stats.statTwHit,
    tw_coverage_pct: Number(coverage),
    missing: stats.statTotal - stats.statTwHit
  },
  items: {
    total: stats.itemTotal,
    aligned: stats.itemAligned,
    poe2db_dict: { names: dictName.size, types: dictType.size },
    unaligned_categories: stats.unalignedCats
  },
  filters: { total: stats.filterTotal },
  static: { total: stats.staticTotal },
  leagues: stats.leagues,
  terms_exported: terms.length,
  missing_tw_sample: stats.missingSample
}
writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2))

console.log(`
== 构建完成 ==
词缀:   ${stats.statTotal} 条，繁中覆盖 ${stats.statTwHit}（${coverage}%），缺失 ${stats.statTotal - stats.statTwHit}
物品:   ${stats.itemTotal} 条，有译文 ${stats.itemAligned}（${((stats.itemAligned / stats.itemTotal) * 100).toFixed(1)}%）；poe2db 词典 名称${dictName.size}/基底${dictType.size}
筛选:   ${stats.filterTotal} 个字段
静态:   ${stats.staticTotal} 条（货币/可换物，含官方图标路径）
联盟:   ${report.leagues.join(', ')}
术语表: ${terms.length} 条 → resources/terms.json
词库:   ${GAME_DB_PATH}（词库域）
报告:   ${REPORT_PATH}
`)
