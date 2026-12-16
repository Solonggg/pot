/**
 * 异界标记数据构建管线：解包的游戏文件 → shared/data/game.db 的 atlas_mark_affix / expedition_rumour / atlas_map。
 * 用法：
 *   node pipeline/build-atlas-marks/index.mjs [解包根目录]     # 缺省读环境变量 POT_GAME_UNPACKED，再缺省 E:/poe2-unpacked/steam
 * 解包方法见 doc/research/game/game-files-layout.md（desktop/tools/unpack-game.mjs）。
 *
 * 词缀池（调研：doc/research/game/affix-marks-csd.md、tablet-presets.md）：
 *   - 碑牌：mods Domain=36（Tower，0.5.5 原为 34，1.0.0 迁移至 36），生成类型 1/2（前缀/后缀），出现权重 > 0 的标签决定碑牌类别；
 *     含 default 标签的为所有碑牌共用的通用词缀。
 *   - 换界石：mods Domain=6（地图，出现标签 map_key_* / default）或 28（深渊/渎灵，出现标签 map），
 *     生成类型 1/2，对应标签权重 > 0。
 *   - 每个词缀的每个 stat，只要在该物品的描述文件链里有可见规则就成为一行（按 对象 + stat 聚合各阶）；
 *     `*_final_from_map` 是换界石顶部汇总行的来源，不单独标记，排除。
 *   - 三语模板取自描述文件：碑牌链 tablet → map → stat，换界石链 map → stat（后定义覆盖先定义）。
 * mods 表偏移（0.5.5 实测，社区 schema 从数值列起整体偏移 16 字节，已按实测修正）：
 *   Id 0、Stat1–4 30/46/62/78、Domain 94、GenerationType 106、Stat1–4 的 min/max 126 起每 8 字节一对、
 *   SpawnWeight 标签 158（foreignrow 数组）、SpawnWeight 权重 677（i32 数组）。
 * 传言（调研：doc/research/game/expedition-rumours.md）：endgamemaps 偏移 227 传言、偏移 0 → worldareas（Id 0、Name 8）。
 * 异界地图（调研：doc/research/game/atlas-map-beacon.md）：endgamemaplocations（偏移 0 → endgamemaps、20 生物群系数组）里
 *   能在异界随机生成（生物群系非空）的地图，按 endgamemaps 偏移 60 的图钉只收普通地图、异界塔、传奇地图和隐藏地图；
 *   藏身处、商人营地、任务区域、城塞与各玩法枢纽、探险日志岛屿不收。
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as OpenCC from 'opencc-js'
import { ATLAS_MARKS_DDL, ATLAS_MARKS_TABLES } from '../lib/schema.mjs'
import { AFFIX_PRESETS, RUMOUR_PRESETS } from './presets.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const GAME_DB = resolve(ROOT, '../shared/data/game.db')
const GAME = process.argv[2] || process.env.POT_GAME_UNPACKED || 'E:/poe2-unpacked/steam'
const tw2s = OpenCC.Converter({ from: 'tw', to: 'cn' })

const fail = (msg) => {
  console.error(`❌ ${msg}`)
  process.exit(1)
}

// ---------- datc64 最小读取器 ----------
function dat(rel) {
  const file = join(GAME, rel)
  if (!existsSync(file)) fail(`找不到 ${file}；请先解包游戏文件`)
  const b = readFileSync(file)
  const n = b.readUInt32LE(0)
  const vb = b.indexOf(Buffer.alloc(8, 0xbb))
  const rl = n ? (vb - 4) / n : 0
  const at = (r, o) => 4 + r * rl + o
  const str = (off) => {
    const s = vb + off
    let e = s
    while (e + 1 < b.length && !(b[e] === 0 && b[e + 1] === 0)) e += 2
    return b.toString('utf16le', s, e)
  }
  const fk = (r, o) => {
    const lo = b.readUInt32LE(at(r, o))
    const hi = b.readUInt32LE(at(r, o) + 4)
    return (lo === 0xfefefefe && hi === 0xfefefefe) || hi !== 0 ? null : lo
  }
  const arr = (r, o, width, read) => {
    const cnt = Number(b.readBigUInt64LE(at(r, o)))
    const off = Number(b.readBigUInt64LE(at(r, o) + 8))
    const out = []
    for (let i = 0; i < cnt; i++) out.push(read(vb + off + i * width))
    return out
  }
  return {
    n,
    rl,
    s: (r, o) => str(b.readUInt32LE(at(r, o))),
    u32: (r, o) => b.readUInt32LE(at(r, o)),
    i32: (r, o) => b.readInt32LE(at(r, o)),
    fk,
    fkArr: (r, o) => arr(r, o, 16, (p) => Number(b.readBigUInt64LE(p))),
    i32Arr: (r, o) => arr(r, o, 4, (p) => b.readInt32LE(p))
  }
}

// ---------- csd ----------
function csd(name) {
  const file = join(GAME, 'data/statdescriptions', name)
  if (!existsSync(file)) fail(`找不到 ${file}`)
  let t = readFileSync(file).toString('utf16le')
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1)
  const byStat = new Map()
  for (const bk of t.replace(/\r/g, '').split(/\n(?=description)/)) {
    const lines = bk.split('\n')
    if (lines[0].trim() !== 'description') continue
    const head = lines[1].trim().split(/\s+/)
    const stats = head.slice(1, Number(head[0]) + 1)
    for (const s of stats) byStat.set(s, { stats, lines })
  }
  return byStat
}

/** 语言段规则：lang=null 为英文基准段。 */
function sectionRules(block, lang) {
  let cur = null
  const out = []
  for (const l of block.lines.slice(2)) {
    const m = /^\s*lang\s+"([^"]*)"/.exec(l)
    if (m) {
      cur = m[1]
      continue
    }
    if (cur !== lang) continue
    const q = /^\s*((?:[^\s"]+\s+)+)"(.*)"(.*)$/.exec(l)
    if (q) out.push({ head: q[1].trim().split(/\s+/), text: q[2], tail: q[3] })
  }
  return out
}

/** 区间 token → [lo, hi]。 */
function parseRange(token) {
  if (!token || token === '#') return [-Infinity, Infinity]
  const pipe = token.indexOf('|')
  if (pipe < 0) return [Number(token), Number(token)]
  const lo = token.slice(0, pipe) === '#' ? -Infinity : Number(token.slice(0, pipe))
  const hi = token.slice(pipe + 1) === '#' ? Infinity : Number(token.slice(pipe + 1))
  return [lo, hi]
}

/** 取规范规则行渲染为模板（数值写作 #，去掉关键词链接标记）；优先取覆盖词缀实际取值范围的规则。 */
function template(block, statId, lang, lo, hi) {
  let rules = sectionRules(block, lang)
  if (!rules.length) return null
  const idx = block.stats.indexOf(statId)
  const hit = rules.filter((r) => {
    const [a, b] = parseRange(r.head[idx])
    return a <= hi && b >= lo
  })
  if (hit.length) rules = hit
  // 固定取值（如 -100）优先取专为该值写的规则（「總是含有獎勵」）；否则同游戏一样取第一条命中最大取值的规则
  // （怪物群规模块末尾有兜底的「減少」# 规则且不带 negate，取最后一条会误中）；再退回规范行
  const exact = lo === hi ? rules.find((r) => parseRange(r.head[idx]).every((v) => v === lo)) : undefined
  const atMax = rules.find((r) => {
    const [a, b] = parseRange(r.head[idx])
    return a <= hi && hi <= b
  })
  const rule = exact ?? atMax ?? rules.find((r) => /\bcanonical_line\b/.test(r.tail)) ?? rules[rules.length - 1]
  const text = rule.text
    .replace(/\{\d+(?::[^}]*)?\}/g, '#')
    .replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2')
    .replace(/\[([^\]]*)\]/g, '$1')
    .replace(/<[^>]*>\{([^}]*)\}/g, '$1')
    .replace(/\\n/g, ' ')
  return { text, handlers: valueHandlers(rule.tail, idx) }
}

/** 规则尾部作用在第 idx 个 stat（0 起）上的数值处理器原文：处理器后跟 1 起的 stat 序号；canonical_line 等标志不算。 */
function valueHandlers(tail, idx) {
  const tok = tail.trim().split(/\s+/).filter(Boolean)
  const out = []
  for (let i = 0; i + 1 < tok.length; i++) {
    if (!/^\d+$/.test(tok[i]) && /^\d+$/.test(tok[i + 1]) && Number(tok[i + 1]) === idx + 1) out.push(tok[i])
  }
  return out
}

/** 数值处理器 → 原始值 ÷ 显示值（同编年史的显示）；小数位变体（_1dp、_2dp_if_required 等）同除数。 */
const HANDLER_SCALE = { negate: -1, divide_by_ten: 10, divide_by_one_hundred: 100, milliseconds_to_seconds: 1000, per_minute_to_per_second: 60 }
function valueScale(handlers, statId) {
  let scale = 1
  for (const h of handlers) {
    const base = h.replace(/_\d?dp(_if_required)?$/, '')
    if (!(base in HANDLER_SCALE)) fail(`词缀 ${statId} 的描述规则用了未支持的数值处理器 ${h}：需在 HANDLER_SCALE 补换算`)
    scale *= HANDLER_SCALE[base]
  }
  return scale
}

// ---------- 词缀池 ----------
console.log(`== pot 异界标记数据构建（解包目录 ${GAME}）==`)
const mods = dat('data/balance/mods.datc64')
const stats = dat('data/balance/stats.datc64')
const tags = dat('data/balance/tags.datc64')
const tabletCsd = csd('tablet_stat_descriptions.csd')
const mapCsd = csd('map_stat_descriptions.csd')
const globalCsd = csd('stat_descriptions.csd')

/** 词缀出现标签 → 碑牌类别（出现标签与碑牌基底标签不同名，0.5.5 实测）。 */
const KIND_BY_TAG = {
  tower_augment_breach: 'breach',
  tower_augment_abyss: 'abyss',
  tower_augment_ritual: 'ritual',
  tower_augment_delirium: 'delirium',
  tower_augment_incursion: 'temple',
  tower_augment_map_boss: 'overseer',
  tower_augment_expedition: 'expedition'
}
const KIND_ORDER = ['common', 'breach', 'abyss', 'ritual', 'delirium', 'temple', 'overseer', 'expedition']

const pool = new Map() // key → row
for (let r = 0; r < mods.n; r++) {
  const domain = mods.u32(r, 94)
  const gen = mods.u32(r, 106)
  if (gen !== 1 && gen !== 2) continue
  let target = null
  if (domain === 36) target = 'tablet'
  else if (domain === 6 || domain === 28) target = 'waystone'
  else continue
  const tagIds = mods.fkArr(r, 158).map((i) => tags.s(i, 0))
  const weights = mods.i32Arr(r, 677)
  const live = tagIds.filter((_, i) => (weights[i] ?? 0) > 0)
  let kinds = []
  if (target === 'tablet') {
    if (live.includes('default')) kinds = ['common']
    else kinds = [...new Set(live.map((t) => KIND_BY_TAG[t]).filter(Boolean))]
    if (!kinds.length) continue
  } else if (!live.some((t) => t === 'map' || t === 'default' || t.startsWith('map_key_'))) continue

  const modId = mods.s(r, 0)
  const chain = target === 'tablet' ? [tabletCsd, mapCsd, globalCsd] : [mapCsd, globalCsd]
  for (let k = 0; k < 4; k++) {
    const statRow = mods.fk(r, 30 + k * 16)
    if (statRow === null) continue
    const statId = stats.s(statRow, 0)
    if (/_final_from_map$/.test(statId)) continue
    const block = chain.map((c) => c.get(statId)).find(Boolean)
    if (!block) continue
    const lo = Math.min(mods.i32(r, 126 + k * 8), mods.i32(r, 130 + k * 8))
    const hi = Math.max(mods.i32(r, 126 + k * 8), mods.i32(r, 130 + k * 8))
    // 取值恒为 0 的 stat 游戏里不显示（如额外神龛词缀附带的怪物群规模 0），不计入范围与文案
    if (lo === 0 && hi === 0) continue
    const enRule = template(block, statId, null, lo, hi)
    if (!enRule) continue
    const en = enRule.text
    const tw = template(block, statId, 'Traditional Chinese', lo, hi)?.text ?? en
    const cn = template(block, statId, 'Simplified Chinese', lo, hi)?.text ?? tw2s(tw)
    const key = `${target}:${statId}`
    const row = pool.get(key) ?? {
      target,
      statId,
      kinds: new Set(),
      gen: gen === 1 ? 'prefix' : 'suffix',
      modIds: new Set(),
      min: Infinity,
      max: -Infinity,
      handlers: enRule.handlers,
      scale: valueScale(enRule.handlers, statId),
      en,
      tw,
      cn
    }
    for (const kd of kinds) row.kinds.add(kd)
    row.modIds.add(modId)
    row.min = Math.min(row.min, lo)
    row.max = Math.max(row.max, hi)
    pool.set(key, row)
  }
}

// 通用词缀不再重复记为专属
for (const row of pool.values()) if (row.kinds.has('common')) row.kinds = new Set(['common'])

for (const key of Object.keys(AFFIX_PRESETS)) {
  if (!pool.has(key)) fail(`预设词缀 ${key} 不在词缀池里：游戏数据或预设需要更新`)
}

const kindRank = (row) => Math.min(...[...row.kinds].map((k) => KIND_ORDER.indexOf(k)), 99)
const affixRows = [...pool.values()].sort(
  (a, b) =>
    a.target.localeCompare(b.target) ||
    kindRank(a) - kindRank(b) ||
    a.gen.localeCompare(b.gen) ||
    a.en.localeCompare(b.en)
)

// ---------- 传言 ----------
const egmEn = dat('data/balance/endgamemaps.datc64')
const egmTw = dat('data/balance/traditional chinese/endgamemaps.datc64')
const waEn = dat('data/balance/worldareas.datc64')
const waTw = dat('data/balance/traditional chinese/worldareas.datc64')
const rumours = []
for (let r = 0; r < egmEn.n; r++) {
  const en = egmEn.s(r, 227)
  if (!en) continue
  const wa = egmEn.fk(r, 0)
  if (wa === null) continue
  const areaId = waEn.s(wa, 0)
  const preset = RUMOUR_PRESETS[areaId]
  if (!preset) continue
  const tw = egmTw.s(r, 227)
  const mapTw = waTw.s(wa, 8)
  rumours.push({
    areaId,
    en,
    tw,
    cn: tw2s(tw),
    mapEn: waEn.s(wa, 8),
    mapTw,
    mapCn: tw2s(mapTw),
    alias: preset.alias,
    grade: preset.grade
  })
}
const missingRumours = Object.keys(RUMOUR_PRESETS).filter((id) => !rumours.some((r) => r.areaId === id))
if (missingRumours.length) fail(`预设传言在游戏数据里找不到：${missingRumours.join(', ')}`)
const GRADE_ORDER = ['S+', 'S', 'A+', 'A', 'B+', 'B', 'C', 'D']
rumours.sort((a, b) => GRADE_ORDER.indexOf(a.grade) - GRADE_ORDER.indexOf(b.grade) || a.areaId.localeCompare(b.areaId))

// ---------- 异界地图 ----------
const EGM_MAP_PIN = 60
const LOC_MAP = 0
const LOC_BIOMES = 20
const pins = dat('data/balance/endgamemappins.datc64')
const locs = dat('data/balance/endgamemaplocations.datc64')
/** 收录的图钉：普通地图、异界塔、传奇地图（商人营地另按区域 Id 排除）、隐藏地图。 */
const MAP_PIN = /^(DefaultMap|DefaultTower|UniqueMap[A-Za-z]*|Hidden(Sandstorm|Mansion|Vault))$/
const spawnable = new Set()
for (let r = 0; r < locs.n; r++) {
  const m = locs.fk(r, LOC_MAP)
  if (m !== null && locs.fkArr(r, LOC_BIOMES).length > 0) spawnable.add(m)
}
const atlasMaps = new Map()
for (let r = 0; r < egmEn.n; r++) {
  if (!spawnable.has(r)) continue
  const wa = egmEn.fk(r, 0)
  if (wa === null) continue
  const areaId = waEn.s(wa, 0)
  if (!/^Map[A-Z]/.test(areaId) || /_Quest|_Claimable|UberBoss|UniqueMerchant|Mothersoul|InitialTower/.test(areaId)) continue
  const pin = egmEn.fk(r, EGM_MAP_PIN)
  if (pin === null || !MAP_PIN.test(pins.s(pin, 0)) || atlasMaps.has(areaId)) continue
  const tw = waTw.s(wa, 8)
  atlasMaps.set(areaId, { areaId, en: waEn.s(wa, 8), tw, cn: tw2s(tw) })
}
for (const id of ['MapRiverside', 'MapLostTowers', 'MapUniqueLake', 'MapVaalVault']) {
  if (!atlasMaps.has(id)) fail(`异界地图里找不到 ${id}：endgamemaps / endgamemaplocations 列偏移可能已变，需重新核对`)
}

// ---------- 写库 ----------
if (!existsSync(GAME_DB)) fail(`找不到 ${GAME_DB}；请先运行 pipeline:modifier`)
const db = new DatabaseSync(GAME_DB)
db.exec('BEGIN')
try {
  for (const t of ATLAS_MARKS_TABLES) db.exec(`DROP TABLE IF EXISTS ${t}`)
  db.exec('DROP TABLE IF EXISTS atlas_payload')
  db.exec(ATLAS_MARKS_DDL)
  const insA = db.prepare(`INSERT INTO atlas_mark_affix
    (target, stat_id, kinds, gen, mod_ids, range_min, range_max, value_handlers, value_scale, text_en, text_tw, text_cn, preset, preset_min, sort)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  affixRows.forEach((row, i) => {
    const key = `${row.target}:${row.statId}`
    // 取值范围总是写入（标记按范围选规则）；界面按模板是否含 # 决定是否提供数值条件
    const known = Number.isFinite(row.min)
    const isPreset = key in AFFIX_PRESETS
    insA.run(
      row.target,
      row.statId,
      [...row.kinds].sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b)).join(','),
      row.gen,
      [...row.modIds].join(','),
      known ? row.min : null,
      known ? row.max : null,
      row.handlers.join(' '),
      row.scale,
      row.en,
      row.tw,
      row.cn,
      isPreset ? 1 : 0,
      isPreset ? AFFIX_PRESETS[key] : null,
      i
    )
  })
  const insR = db.prepare(`INSERT INTO expedition_rumour
    (area_id, rumour_en, rumour_tw, rumour_cn, map_en, map_tw, map_cn, alias_cn, grade, sort)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
  rumours.forEach((r, i) => insR.run(r.areaId, r.en, r.tw, r.cn, r.mapEn, r.mapTw, r.mapCn, r.alias, r.grade, i))
  const insM = db.prepare('INSERT INTO atlas_map (area_id, name_en, name_tw, name_cn, sort) VALUES (?,?,?,?,?)')
  ;[...atlasMaps.values()].forEach((m, i) => insM.run(m.areaId, m.en, m.tw, m.cn, i))
  db.exec('COMMIT')
} catch (e) {
  db.exec('ROLLBACK')
  throw e
}
db.close()

const count = (t) => affixRows.filter((r) => r.target === t).length
console.log(`✅ atlas_mark_affix：换界石 ${count('waystone')} 条、碑牌 ${count('tablet')} 条（预设 ${Object.keys(AFFIX_PRESETS).length}）`)
for (const kd of KIND_ORDER) {
  const n = affixRows.filter((r) => r.target === 'tablet' && r.kinds.has(kd)).length
  console.log(`   碑牌 ${kd.padEnd(10)} ${n}`)
}
console.log(`✅ expedition_rumour：${rumours.length} 条`)
console.log(`✅ atlas_map：${atlasMaps.size} 张`)
