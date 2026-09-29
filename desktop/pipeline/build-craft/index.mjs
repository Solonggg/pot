/**
 * 做装词缀库构建管线：poe2db 各基底类别页 → 词缀池（normal）→ 推导 tier → craft.json
 * 每条 normal 词缀含 Name / str(文本+数值区间) / Level(ilvl) / ModFamilyList(互斥家族)
 * / ModGenerationTypeID(1前缀/2后缀) / DropChance(spawn 权重)；tier = 同 family 按 ilvl 降序序号。
 * 英文模板回查 resources/modifier.json 关联 stat id，运行时由 id 取 cn/tw（craft.json 不冗余三语）。
 * 用法：node pipeline/build-craft/index.mjs [类别名…]（省略=全量；如 Bows Wands 仅跑子集验证）
 *   POT_REFRESH=1 node pipeline/build-craft/index.mjs   # 游戏更新后：忽略旧缓存重新抓取
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeCraftDb } from './write-db.mjs'
import { statStreamSql } from '../lib/schema.mjs'
import { BASES, CLS_OVERRIDE, aggregateCraftClasses, normKey } from '../lib/craft-scrape.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const CACHE_DIR = resolve(ROOT, 'pipeline/build-craft/cache')
// 产物默认写 shared/data/game.db；POT_CRAFT_DB 可重定向到临时路径做非破坏性验证（不覆盖已含各域的实库）。
const GAME_DB_PATH = process.env.POT_CRAFT_DB ? resolve(process.env.POT_CRAFT_DB) : resolve(ROOT, '../shared/data/game.db')
const CRAFT_JSON = resolve(ROOT, 'src/renderer/src/assets/craft.json')
const EXCLUSIONS_JSON = resolve(ROOT, 'pipeline/lib/data/craft-exclusions-local.json')
const REPORT = resolve(ROOT, 'pipeline/build-craft/report.json')
const POE2DB_ROOT = 'https://poe2db.tw'

// --from-json <path>：离线引导 craft 快照路径（assets/craft.json 已删除，快照由旧库导出）
const fromJsonIdx = process.argv.indexOf('--from-json')
const FROM_JSON = fromJsonIdx >= 0
const FROM_JSON_PATH =
  FROM_JSON && process.argv[fromJsonIdx + 1] && !process.argv[fromJsonIdx + 1].startsWith('-')
    ? resolve(process.argv[fromJsonIdx + 1])
    : null
// --community <path>：附加数据快照（单 JSON {weights,tags,exclusions}，旧库导出）；仅 --from-json 引导流需要
const communityIdx = process.argv.indexOf('--community')
const COMMUNITY_PATH =
  communityIdx >= 0 && process.argv[communityIdx + 1] ? resolve(process.argv[communityIdx + 1]) : null

/** 本地维护的游戏互斥机制知识（跨 family 互斥组，如 +所有技能等级 × +近战技能等级；人工核对游戏内规则维护） */
const loadExclusions = () => JSON.parse(readFileSync(EXCLUSIONS_JSON, 'utf8'))

/**
 * 从现库导出既有 weights/tags（子集运行合并兜底用，writeCraftDb 全清重写不致丢未重抓类目的数据）。
 * 形状与 craft-scrape 聚合产出一致；tags 只导 poe2db 行（stat 键剥 'stat_' 前缀还原 bare hash）。
 */
function exportExistingAux(db) {
  const weights = {}
  for (const r of db.prepare('SELECT base, gen, tmpl_key, tier, weight FROM modifier_weight ORDER BY base, gen, tmpl_key, tier').all()) {
    const byGen = (weights[r.base] ??= {})
    const byKey = (byGen[r.gen] ??= {})
    ;(byKey[r.tmpl_key] ??= [])[r.tier - 1] = r.weight
  }
  const tags = { byStat: {}, byFamily: {} }
  for (const r of db.prepare("SELECT kind, key, tag FROM modifier_tag WHERE source='poe2db'").all()) {
    let key = r.key
    if (r.kind === 'stat' && /^stat_\d+$/.test(key)) key = key.slice(5)
    const bucket = r.kind === 'stat' ? tags.byStat : tags.byFamily
    ;(bucket[key] ??= []).push(r.tag)
  }
  return { weights, tags }
}

/** 写做装域 + 翻译覆盖率报告（--from-json 与正常流程共用） */
function persistCraft(craftObj, aux) {
  if (!existsSync(GAME_DB_PATH)) {
    console.error(`❌ 找不到 ${GAME_DB_PATH}；请先运行 build-modifier（craft 预翻译依赖 stat 表）`)
    process.exit(1)
  }
  const db = new DatabaseSync(GAME_DB_PATH)
  db.exec('PRAGMA foreign_keys = ON')
  const st = writeCraftDb(db, craftObj, aux)
  // 单独统计 modifier（normal/desecrated/corrupted）三语覆盖率（design §4 阈值对象）
  const modRow = db
    .prepare(
      'SELECT COUNT(*) t, SUM(text_cn IS NOT NULL) cn, SUM(text_tw IS NOT NULL) tw FROM modifier'
    )
    .get()
  db.close()
  const modCnPct = modRow.t ? Number(((modRow.cn / modRow.t) * 100).toFixed(2)) : 0
  const modTwPct = modRow.t ? Number(((modRow.tw / modRow.t) * 100).toFixed(2)) : 0
  const rep = {
    version: craftObj.version,
    builtAt: craftObj.builtAt ?? new Date().toISOString(),
    rows: { item_class: st.classes, modifier: st.mod, essence: st.essence, socketable: st.socketable, modifier_family: st.familyLabel, modifier_weight: st.weight, modifier_exclusion: st.exclusion, modifier_tag: st.tag },
    translation: {
      all_text_total: st.modTotal, all_cn: st.modCn, all_tw: st.modTw, all_cn_pct: st.cnPct, all_tw_pct: st.twPct,
      craft_mod_total: modRow.t, craft_mod_cn: modRow.cn, craft_mod_tw: modRow.tw, craft_mod_cn_pct: modCnPct, craft_mod_tw_pct: modTwPct
    },
    essence_name: { total: st.essName, resolved_via_alias: st.essNameResolved }
  }
  writeFileSync(REPORT, JSON.stringify(rep, null, 2))
  console.log(
    `做装域已写入 ${GAME_DB_PATH}\n` +
      `  craft_class ${st.classes} / craft_mod ${st.mod} / craft_essence ${st.essence} / craft_socketable ${st.socketable}\n` +
      `  craft_family_label ${st.familyLabel} / craft_weight ${st.weight} / craft_exclusion ${st.exclusion} / craft_tag ${st.tag}\n` +
      `  翻译覆盖率 craft_mod: cn ${modCnPct}% (${modRow.cn}/${modRow.t}) / tw ${modTwPct}%\n` +
      `  全部文本行: cn ${st.cnPct}% / tw ${st.twPct}%（含 essence/socketable）\n` +
      `报告: ${REPORT}`
  )
}

// ---- --from-json 引导模式：读 craft 快照 + 附加数据快照喂同一 writer ----
if (FROM_JSON) {
  console.log('== 做装词缀库构建（--from-json 离线引导）==')
  if (!FROM_JSON_PATH || !existsSync(FROM_JSON_PATH)) {
    console.error('❌ --from-json 需要跟一个 craft 快照 JSON 路径（craft.json 同形状对象）')
    process.exit(1)
  }
  const craftObj = JSON.parse(readFileSync(FROM_JSON_PATH, 'utf8'))
  // weights/tags 由 --community 快照（旧库导出）提供；无快照时为空（引导流兜底，正常抓取流会重灌）
  const snap = COMMUNITY_PATH ? JSON.parse(readFileSync(COMMUNITY_PATH, 'utf8')) : {}
  if (!COMMUNITY_PATH) console.warn('⚠ 无 --community 快照：weights/tags 落空，需再跑一次正常抓取流补齐')
  persistCraft(craftObj, { weights: snap.weights ?? {}, tags: snap.tags ?? {}, exclusions: snap.exclusions ?? loadExclusions() })
  process.exit(0)
}

// BASES / CLS_OVERRIDE / VARIANTS 与抓取+解析+聚合（extractAllPools/cleanStr/normKey/tier 推导）
// 已上移至 ../lib/craft-scrape.mjs——抓取流与 datasync craft 运行时域共用同一实现（照 build-modifier 先例）。
// CLASS_LABELS 权威定义在 write-db.mjs（抓取流与 --from-json 快照流共用同一命名源，§22）。

// 子集类目 = 位置参数；须剔除 --from-json/--community 及其值（否则被误判为子集运行 → 目标为空 → 写出空做装域）
const flagVals = new Set([fromJsonIdx, fromJsonIdx + 1, communityIdx, communityIdx + 1].filter((i) => i >= 2))
const want = process.argv.slice(2).filter((a, i) => !flagVals.has(i + 2) && !a.startsWith('-'))
const targets = want.length ? BASES.filter((b) => want.includes(b)) : BASES

mkdirSync(CACHE_DIR, { recursive: true })

// POT_REFRESH=1：游戏更新后重跑用，忽略旧缓存重新抓取并覆盖（与 build-fx-skills/http.mjs 同一开关）
const REFRESH = process.env.POT_REFRESH === '1'

/** 抓 poe2db 类别页；lang 为 us（英文，缓存 cache/<页>.html）或 cn / tw（缓存 cache/<语言>/<页>.html） */
async function fetchPage(page, lang = 'us') {
  const dir = lang === 'us' ? CACHE_DIR : resolve(CACHE_DIR, lang)
  mkdirSync(dir, { recursive: true })
  const cache = resolve(dir, `${page}.html`)
  if (existsSync(cache) && !REFRESH) return readFileSync(cache, 'utf8')
  for (let attempt = 1; attempt <= 4; attempt++) {
    await new Promise((r) => setTimeout(r, 500 * attempt)) // 礼貌限速 + 退避
    const res = await fetch(`${POE2DB_ROOT}/${lang}/${page}`, { headers: { 'User-Agent': 'Mozilla/5.0' } })
    if (res.status === 404) return null
    if (res.ok) {
      const html = await res.text()
      writeFileSync(cache, html)
      return html
    }
    console.warn(`  ${page} HTTP ${res.status}，重试 ${attempt}/4`)
  }
  return null
}

// ---- game.db 英文模板 → stat id（关联三语；modifier 域已由 build-modifier 落库）----
// Schema v3：stat_base 布尔列按固定块序重组完整前缀 id（前缀.hash），块内 ORDER BY sort，
// 同 normKey 多候选"先到先得"。块间序不变，仅 7 策展组组内序改为首次出现序（设计 §9 偏离）。
if (!existsSync(GAME_DB_PATH)) {
  console.error(`❌ 找不到 ${GAME_DB_PATH}；请先运行 build-modifier`)
  process.exit(1)
}
const enToStat = new Map()
{
  const dbo = new DatabaseSync(GAME_DB_PATH, { readOnly: true })
  for (const r of dbo.prepare(statStreamSql()).all()) {
    const k = normKey(r.text_en)
    if (k && !enToStat.has(k)) enToStat.set(k, r.id)
  }
  dbo.close()
}

console.log('== 做装词缀库构建 ==')
const version = `poe2-craft-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`
const report = { version, builtAt: new Date().toISOString(), classes: {}, unmappedClasses: [], statLinked: 0, statTotal: 0 }

// ---- 1-2. 抓取 + 按 ItemClassesCode × 池类型聚合 + tier 推导 + 三语 stat 关联 ----
// 抓取/解析/聚合逻辑在 ../lib/craft-scrape.mjs（与 datasync craft 运行时域共用）；本入口注入
// 磁盘缓存 fetchPage 与打包库 stat 流 statId，行为与拆分前逐字等价（emit/tier 排序全保留）。
const statId = (textEn) => enToStat.get(normKey(textEn)) ?? null
const agg = await aggregateCraftClasses({
  targets,
  fetchPage,
  fetchPageCn: (page) => fetchPage(page, 'cn'),
  fetchPageTw: (page) => fetchPage(page, 'tw'),
  statId,
  log: (msg) => console.log(msg)
})
const classes = agg.classes
report.classes = agg.classCounts
report.unmappedClasses = agg.unmappedClasses
report.statTotal = agg.statTotal
report.statLinked = agg.statLinked

// ---- 3. 护栏：与上次 report 对比，类目消失或 normal 条数跌幅>50% 视为抓取异常（FORCE=1 跳过）----
const isSubset = want.length > 0
const prevReport = existsSync(REPORT) ? JSON.parse(readFileSync(REPORT, 'utf8')) : null
if (prevReport) {
  const prev = prevReport
  const errs = []
  for (const [k, p] of Object.entries(prev.classes ?? {})) {
    const cur = report.classes[k]
    if (!cur) { if (!isSubset) errs.push(`${k}: 类目消失（上次 normal=${p.normal}）`); continue }
    if (p.normal > 0 && cur.normal < p.normal * 0.5) errs.push(`${k}: normal ${p.normal} → ${cur.normal}，跌幅超 50%`)
  }
  if (errs.length && process.env.FORCE !== '1') {
    console.error('❌ 数据护栏：疑似 poe2db 页面结构变化/抓取失败，拒绝写出产物（FORCE=1 可跳过）')
    for (const e of errs) console.error('   - ' + e)
    process.exit(1)
  }
}
// 子集运行：合并既有 craft.json 的其余类目，避免覆盖丢失（历史事故：子集验证曾覆盖全量数据）
if (isSubset && existsSync(CRAFT_JSON)) {
  const old = JSON.parse(readFileSync(CRAFT_JSON, 'utf8'))
  for (const [k, v] of Object.entries(old.classes ?? {})) if (!classes[k]) { classes[k] = v }
  console.log(`子集运行：保留既有 ${Object.keys(old.classes ?? {}).length} 类目中未重抓的部分`)
}

// 附加数据：weights/tags 用本次聚合产出；子集运行时以现库既有数据兜底合并（聚合结果优先），
// 否则 writeCraftDb 全清重写会丢未重抓类目的 weight/tag。exclusions 恒为本地维护 JSON。
const aux = { weights: agg.weights, tags: agg.tags, exclusions: loadExclusions(), textCn: agg.textCn, pools: agg.pools }
if (isSubset && existsSync(GAME_DB_PATH)) {
  const rdb = new DatabaseSync(GAME_DB_PATH, { readOnly: true })
  const prev = exportExistingAux(rdb)
  // 未重抓类目的词缀简中沿用现库
  for (const r of rdb.prepare('SELECT text_en, text_cn FROM modifier WHERE text_cn IS NOT NULL').all())
    if (!(r.text_en in aux.textCn)) aux.textCn[r.text_en] = r.text_cn
  // 未重抓类目的池名沿用现库
  for (const r of rdb.prepare('SELECT pool, sort, name_en, name_cn, name_tw FROM modifier_pool').all())
    if (!aux.pools.some((p) => p.pool === r.pool)) aux.pools.push({ pool: r.pool, sort: r.sort, en: r.name_en, cn: r.name_cn, tw: r.name_tw })
  rdb.close()
  for (const [base, byGen] of Object.entries(prev.weights)) if (!aux.weights[base]) aux.weights[base] = byGen
  for (const [k, v] of Object.entries(prev.tags.byStat)) if (!aux.tags.byStat[k]) aux.tags.byStat[k] = v
  for (const [k, v] of Object.entries(prev.tags.byFamily)) if (!aux.tags.byFamily[k]) aux.tags.byFamily[k] = v
}

const linkPct = report.statTotal ? ((report.statLinked / report.statTotal) * 100).toFixed(1) : '0'
console.log(`
== 抓取聚合完成 ==
类别:     ${Object.keys(classes).length} 个
词缀总数: ${report.statTotal}，关联 stat 三语 ${report.statLinked}（${linkPct}%）
`)

// ---- 4. 写 game.db 做装域（唯一持久产物；旧 craft.json 不再输出，现存文件保留）----
const craft = { version, builtAt: report.builtAt, classes }
persistCraft(craft, aux)
