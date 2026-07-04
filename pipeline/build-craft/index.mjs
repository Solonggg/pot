/**
 * 做装词缀库构建管线：poe2db 各基底类别页 → 词缀池（normal）→ 推导 tier → craft.json
 * 每条 normal 词缀含 Name / str(文本+数值区间) / Level(ilvl) / ModFamilyList(互斥家族)
 * / ModGenerationTypeID(1前缀/2后缀) / DropChance(spawn 权重)；tier = 同 family 按 ilvl 降序序号。
 * 英文模板回查 resources/lexicon.json 关联 stat id，运行时由 id 取 cn/tw（craft.json 不冗余三语）。
 * 用法：node pipeline/build-craft/index.mjs [类别名…]（省略=全量；如 Bows Wands 仅跑子集验证）
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeCraftDb } from './write-db.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const CACHE_DIR = resolve(ROOT, 'pipeline/build-craft/cache')
const GAME_DB_PATH = resolve(ROOT, 'resources/game.db')
const CRAFT_JSON = resolve(ROOT, 'src/renderer/src/assets/craft.json')
const WEIGHTS_JSON = resolve(ROOT, 'src/renderer/src/assets/craft-weights.json')
const TAGS_JSON = resolve(ROOT, 'src/renderer/src/assets/craft-tags.json')
const EXCLUSIONS_JSON = resolve(ROOT, 'src/renderer/src/assets/craft-exclusions.json')
const REPORT = resolve(ROOT, 'pipeline/build-craft/report.json')
const POE2DB = 'https://poe2db.tw/us'

// --from-json <path>：离线引导 craft 快照路径（assets/craft.json 已删除，快照由旧库导出）
const fromJsonIdx = process.argv.indexOf('--from-json')
const FROM_JSON = fromJsonIdx >= 0
const FROM_JSON_PATH =
  FROM_JSON && process.argv[fromJsonIdx + 1] && !process.argv[fromJsonIdx + 1].startsWith('-')
    ? resolve(process.argv[fromJsonIdx + 1])
    : null
// --community <path>：社区数据快照（单 JSON {weights,tags,exclusions}）；缺省读 assets 三 JSON
const communityIdx = process.argv.indexOf('--community')
const COMMUNITY_PATH =
  communityIdx >= 0 && process.argv[communityIdx + 1] ? resolve(process.argv[communityIdx + 1]) : null

/** 读社区数据（--from-json 与正常流程共用）：快照单文件优先，否则 assets 三 JSON */
function loadCommunity() {
  if (COMMUNITY_PATH) {
    const c = JSON.parse(readFileSync(COMMUNITY_PATH, 'utf8'))
    return { weights: c.weights ?? {}, tags: c.tags ?? {}, exclusions: c.exclusions ?? [] }
  }
  return {
    weights: JSON.parse(readFileSync(WEIGHTS_JSON, 'utf8')),
    tags: JSON.parse(readFileSync(TAGS_JSON, 'utf8')),
    exclusions: JSON.parse(readFileSync(EXCLUSIONS_JSON, 'utf8'))
  }
}

/** 写做装域 + 翻译覆盖率报告（--from-json 与正常流程共用） */
function persistCraft(craftObj) {
  if (!existsSync(GAME_DB_PATH)) {
    console.error(`❌ 找不到 ${GAME_DB_PATH}；请先运行 build-lexicon（craft 预翻译依赖 stat 表）`)
    process.exit(1)
  }
  const db = new DatabaseSync(GAME_DB_PATH)
  db.exec('PRAGMA foreign_keys = ON')
  const st = writeCraftDb(db, craftObj, loadCommunity())
  // 单独统计 craft_mod（normal/desecrated/corrupted）三语覆盖率（design §4 阈值对象）
  const modRow = db
    .prepare(
      'SELECT COUNT(*) t, SUM(text_cn IS NOT NULL) cn, SUM(text_tw IS NOT NULL) tw FROM craft_mod'
    )
    .get()
  db.close()
  const modCnPct = modRow.t ? Number(((modRow.cn / modRow.t) * 100).toFixed(2)) : 0
  const modTwPct = modRow.t ? Number(((modRow.tw / modRow.t) * 100).toFixed(2)) : 0
  const rep = {
    version: craftObj.version,
    builtAt: craftObj.builtAt ?? new Date().toISOString(),
    rows: { craft_class: st.classes, craft_mod: st.mod, craft_essence: st.essence, craft_socketable: st.socketable, craft_family_label: st.familyLabel, craft_weight: st.weight, craft_exclusion: st.exclusion, craft_tag: st.tag },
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

// ---- --from-json 引导模式：读 craft 快照 + 社区数据喂同一 writer ----
if (FROM_JSON) {
  console.log('== 做装词缀库构建（--from-json 离线引导）==')
  if (!FROM_JSON_PATH || !existsSync(FROM_JSON_PATH)) {
    console.error('❌ --from-json 需要跟一个 craft 快照 JSON 路径（craft.json 同形状对象）')
    process.exit(1)
  }
  const craftObj = JSON.parse(readFileSync(FROM_JSON_PATH, 'utf8'))
  persistCraft(craftObj)
  process.exit(0)
}

/**
 * 基础类别页名：武器类单页即 ItemClass 页含词缀池；护甲/盾等聚合页无池，
 * 自动回退抓属性变体页（_str/_dex/_int/...），按 ItemClassesCode 聚合去重。
 */
const BASES = [
  'Wands', 'Bows', 'Crossbows', 'Quarterstaves', 'Staves', 'One_Hand_Maces', 'Two_Hand_Maces',
  'Sceptres', 'Spears', 'Daggers', 'Claws', 'One_Hand_Swords', 'Two_Hand_Swords', 'One_Hand_Axes', 'Two_Hand_Axes',
  'Bucklers', 'Quivers', 'Foci', 'Shields',
  'Helmets', 'Body_Armours', 'Gloves', 'Boots',
  'Amulets', 'Rings', 'Belts',
  'Life_Flasks', 'Mana_Flasks', 'Charms', 'Relics', 'Talismans',
  // 珠宝词缀在具体基底页（同 ItemClass=Jewel，聚合去重）
  'Emerald', 'Sapphire', 'Ruby', 'Diamond', 'Time-Lost_Emerald', 'Time-Lost_Sapphire', 'Time-Lost_Ruby', 'Time-Lost_Diamond',
  // 2026-07 补全：连枷(0.3 新武器)/陷阱/换界石三档/碑牌八种
  'Flails', 'Traps',
  'Waystones_low_tier', 'Waystones_mid_tier', 'Waystones_top_tier',
  'Breach_Tablet', 'Expedition_Tablet', 'Delirium_Tablet', 'Ritual_Tablet',
  'Irradiated_Tablet', 'Overseer_Tablet', 'Abyss_Tablet', 'Temple_Tablet'
]

/**
 * slug → 强制类目代码：Waystone 三档共享 ItemClassesCode=Map、八种碑牌共享 TowerAugmentation，
 * 按 proximity 聚合会把不同池错误合并（三档换界石/八种碑牌的池各不相同），改用页面级拆分。
 */
const CLS_OVERRIDE = {
  Waystones_low_tier: 'Waystone Low', Waystones_mid_tier: 'Waystone Mid', Waystones_top_tier: 'Waystone Top',
  Breach_Tablet: 'Breach Tablet', Expedition_Tablet: 'Expedition Tablet', Delirium_Tablet: 'Delirium Tablet',
  Ritual_Tablet: 'Ritual Tablet', Irradiated_Tablet: 'Irradiated Tablet', Overseer_Tablet: 'Overseer Tablet',
  Abyss_Tablet: 'Abyss Tablet', Temple_Tablet: 'Temple Tablet'
}
/** 属性变体后缀（基础页无词缀池时尝试，覆盖 str/dex/int 单双属性护甲） */
const VARIANTS = ['', '_str', '_dex', '_int', '_str_dex', '_str_int', '_dex_int']

/** ItemClassesCode → [简中, 繁中]（缺失回退英文 cls 原文，不丢数据） */
const CLASS_LABELS = {
  Wand: ['法杖', '法杖'], Bow: ['弓', '弓'], Crossbow: ['弩', '弩'],
  Warstaff: ['长棍', '長棍'], Staff: ['长杖', '長杖'],
  'One Hand Mace': ['单手锤', '單手錘'], 'Two Hand Mace': ['双手锤', '雙手錘'],
  'One Hand Sword': ['单手剑', '單手劍'], 'Two Hand Sword': ['双手剑', '雙手劍'],
  'One Hand Axe': ['单手斧', '單手斧'], 'Two Hand Axe': ['双手斧', '雙手斧'],
  Dagger: ['匕首', '匕首'], Claw: ['爪', '爪'],
  Sceptre: ['权杖', '權杖'], Spear: ['长矛', '長矛'],
  Buckler: ['小圆盾', '小圓盾'], Quiver: ['箭袋', '箭袋'], Focus: ['法器', '法器'], Shield: ['盾', '盾'],
  Helmet: ['头部', '頭部'], 'Body Armour': ['胸甲', '胸甲'], Gloves: ['手套', '手套'], Boots: ['鞋子', '鞋子'],
  Amulet: ['项链', '項鍊'], Ring: ['戒指', '戒指'], Belt: ['腰带', '腰帶'],
  LifeFlask: ['生命药剂', '生命藥劑'], ManaFlask: ['魔力药剂', '魔力藥劑'],
  UtilityFlask: ['护符', '護符'], Jewel: ['珠宝', '珠寶'],
  SanctumSpecialRelic: ['圣物', '聖物'], Talisman: ['护身符', '護身符'],
  Flail: ['链锤', '鏈錘'], TrapTool: ['陷阱', '陷阱'],
  'Waystone Low': ['换界石·低阶', '換界石·低階'], 'Waystone Mid': ['换界石·中阶', '換界石·中階'], 'Waystone Top': ['换界石·高阶', '換界石·高階'],
  'Breach Tablet': ['裂痕碑牌', '裂痕碑牌'], 'Expedition Tablet': ['探险碑牌', '探險碑牌'],
  'Delirium Tablet': ['谵妄碑牌', '譫妄碑牌'], 'Ritual Tablet': ['祭祀碑牌', '祭祀碑牌'],
  'Irradiated Tablet': ['辐照碑牌', '輻照碑牌'], 'Overseer Tablet': ['总督碑牌', '總督碑牌'],
  'Abyss Tablet': ['深渊碑牌', '深淵碑牌'], 'Temple Tablet': ['神庙碑牌', '神廟碑牌']
}

const want = process.argv.slice(2)
const targets = want.length ? BASES.filter((b) => want.includes(b)) : BASES

mkdirSync(CACHE_DIR, { recursive: true })

async function fetchPage(page) {
  const cache = resolve(CACHE_DIR, `${page}.html`)
  if (existsSync(cache)) return readFileSync(cache, 'utf8')
  for (let attempt = 1; attempt <= 4; attempt++) {
    await new Promise((r) => setTimeout(r, 500 * attempt)) // 礼貌限速 + 退避
    const res = await fetch(`${POE2DB}/${page}`, { headers: { 'User-Agent': 'Mozilla/5.0' } })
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

/** 从 start 处的 '[' 起做方括号状态机匹配，返回完整数组源串（正确跳过字符串内括号） */
function extractArray(s, start) {
  const j = s.indexOf('[', start)
  let depth = 0, instr = false, esc = false
  for (let p = j; p < s.length; p++) {
    const c = s[p]
    if (esc) { esc = false; continue }
    if (c === '\\') { esc = true; continue }
    if (c === '"') { instr = !instr; continue }
    if (instr) continue
    if (c === '[') depth++
    else if (c === ']') { if (--depth === 0) return s.slice(j, p + 1) }
  }
  return null
}

/**
 * 做装途径对应的词缀池：
 * normal=基础通货RNG / desecrated=墓园 / corrupted=瓦尔（三者有 tier）
 * essence+perfect_essence=精华保证mod / socketable+bonded=符文魂晶镶嵌（无 tier）
 */
const ALL_POOLS = ['normal', 'desecrated', 'corrupted', 'essence', 'perfect_essence', 'socketable', 'bonded']

/** 提取页面内全部词缀池块，每块带 ItemClassesCode 与池类型 */
function extractAllPools(html) {
  const blocks = []
  for (const key of ALL_POOLS) {
    let idx = 0
    for (;;) {
      // 带前引号精确匹配："essence":[{ 不会误命中 "perfect_essence":[{
      const nk = html.indexOf(`"${key}":[{`, idx)
      if (nk < 0) break
      idx = nk + key.length + 4
      const arr = extractArray(html, nk)
      if (!arr) continue
      let mods
      try { mods = JSON.parse(arr) } catch { continue }
      if (!mods.length) continue
      let cls = '', best = Infinity
      for (const m of html.matchAll(/"ItemClassesCode":"([^"]*)"/g)) {
        const d = Math.abs(m.index - nk)
        if (d < best) { best = d; cls = m[1] }
      }
      blocks.push({ cls, key, mods })
    }
  }
  return blocks
}

/** HTML 词缀文本 → 纯文本（保留数值区间，去标签与实体） */
function cleanStr(s) {
  return s
    .replace(/<span class="ndash">—<\/span>/g, '—')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ').trim()
}

/** 关联键：仅留小写字母与空格（消去数值/符号/#），en 模板与 poe2db 文本对齐 */
function normKey(s) {
  return s.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()
}

// ---- game.db 英文模板 → stat id（关联三语；lexicon 域已由 build-lexicon 落库）----
// Schema v2：stat_group_map 重组完整前缀 id（prefix || '.' || hash），ORDER BY sort
// 复现旧 stat 表插入序，保证同 normKey 多候选时"先到先得"结果与 v1 一致。
if (!existsSync(GAME_DB_PATH)) {
  console.error(`❌ 找不到 ${GAME_DB_PATH}；请先运行 build-lexicon`)
  process.exit(1)
}
const enToStat = new Map()
{
  const dbo = new DatabaseSync(GAME_DB_PATH, { readOnly: true })
  for (const r of dbo
    .prepare("SELECT prefix || '.' || hash AS id, text_en FROM stat_group_map ORDER BY sort")
    .all()) {
    const k = normKey(r.text_en)
    if (k && !enToStat.has(k)) enToStat.set(k, r.id)
  }
  dbo.close()
}

console.log('== 做装词缀库构建 ==')
const version = `poe2-craft-${new Date().toISOString().slice(0, 10)}`
const report = { version, builtAt: new Date().toISOString(), classes: {}, unmappedClasses: [], statLinked: 0, statTotal: 0 }

// ---- 1. 抓取 + 按 ItemClassesCode × 池类型 聚合（跨属性变体页合并）----
/** cls -> { normal/desecrated/corrupted/essence/socketable: Map(dedupKey -> raw) } */
const byClass = new Map()
const classBag = (cls) => {
  if (!byClass.has(cls)) byClass.set(cls, { normal: new Map(), desecrated: new Map(), corrupted: new Map(), essence: new Map(), socketable: new Map() })
  return byClass.get(cls)
}

/** 一块词缀按池类型归并到对应 bag（去重，tier 池同词缀取较大权重） */
function ingest(blocks, forcedCls) {
  let hit = 0
  for (const { cls: pageCls, key, mods } of blocks) {
    const cls = forcedCls ?? pageCls
    if (!cls) continue
    const bag = classBag(cls)
    if (key === 'normal' || key === 'desecrated') {
      const map = bag[key]
      for (const m of mods) {
        const gen = m.ModGenerationTypeID
        if (gen !== '1' && gen !== '2') continue
        if (!cleanStr(m.str || '')) continue // 过滤空文本内部 mod（如换界石 MapWildwoodWisp*）
        const fam = (m.ModFamilyList || []).join('+') || cleanStr(m.Name || '')
        const ilvl = Number(m.Level) || 1
        const weight = Number(m.DropChance) || 0
        const dk = `${gen}|${fam}|${m.Name}|${ilvl}`
        const prev = map.get(dk)
        if (prev) { if (weight > prev.weight) prev.weight = weight; continue }
        map.set(dk, { gen, fam, name: cleanStr(m.Name || ''), ilvl, weight, textEn: cleanStr(m.str || '') })
      }
    } else if (key === 'corrupted') {
      // 瓦尔腐化 = corrupted implicit（gen=5，不分前后缀）
      const map = bag.corrupted
      for (const m of mods) {
        const fam = (m.ModFamilyList || []).join('+') || cleanStr(m.Name || '')
        const ilvl = Number(m.Level) || 1
        const weight = Number(m.DropChance) || 0
        const textEn = cleanStr(m.str || '')
        if (!textEn) continue
        const dk = `${fam}|${m.Name}|${ilvl}`
        const prev = map.get(dk)
        if (prev) { if (weight > prev.weight) prev.weight = weight; continue }
        map.set(dk, { fam, name: cleanStr(m.Name || ''), ilvl, weight, textEn })
      }
    } else if (key === 'essence' || key === 'perfect_essence') {
      const map = bag.essence
      for (const m of mods) {
        const gen = m.ModGenerationTypeID
        if (gen !== '1' && gen !== '2') continue
        const essenceName = cleanStr(m.Name || '')
        const textEn = cleanStr(m.str || '')
        if (!textEn) continue
        const isPerfect = key === 'perfect_essence' || m.IsPerfect === '1' || m.IsPerfect === 1 ? 1 : 0
        const removes = m.Removes === true || m.Removes === 'true' ? 1 : 0
        const dk = `${isPerfect}|${gen}|${essenceName}|${textEn}`
        if (!map.has(dk)) map.set(dk, { gen, essenceName, textEn, isPerfect, removes })
      }
    } else if (key === 'socketable' || key === 'bonded') {
      const map = bag.socketable
      for (const m of mods) {
        const name = cleanStr(m.Name || '')
        const textEn = cleanStr(m.str || '')
        if (!textEn) continue
        const dk = `${name}|${textEn}`
        if (!map.has(dk)) map.set(dk, { name, textEn })
      }
    }
    hit++
  }
  return hit
}

for (const base of targets) {
  const forced = CLS_OVERRIDE[base]
  const first = await fetchPage(base)
  const firstBlocks = first ? extractAllPools(first) : []
  // 聚合页（无 normal 池）回退抓属性变体
  const pages = firstBlocks.some((b) => b.key === 'normal') ? [''] : VARIANTS.filter((v) => v)
  process.stdout.write(`抓取 ${base}${pages.length > 1 ? '（属性变体）' : ''} ... `)
  let hit = 0
  for (const v of pages) {
    if (v === '') { hit += ingest(firstBlocks, forced); continue }
    const html = await fetchPage(base + v)
    if (html) hit += ingest(extractAllPools(html), forced)
  }
  console.log(hit ? `OK (${hit} 块)` : '无词缀池')
}

// ---- 2. 每类别：tier 推导 + 三语关联 + 各池落紧凑数组 ----
const statId = (textEn) => enToStat.get(normKey(textEn)) ?? null
const countLink = (id) => { report.statTotal++; if (id) report.statLinked++ }

/** tier 池（normal/desecrated/corrupted）→ {prefix,suffix}，行 [family,name,tier,ilvl,weight,textEn,statId] */
function emitTierPool(map) {
  const rows = [...map.values()]
  const fams = new Map()
  for (const r of rows) {
    const k = `${r.gen}|${r.fam}`
    if (!fams.has(k)) fams.set(k, [])
    fams.get(k).push(r)
  }
  for (const lst of fams.values()) {
    lst.sort((a, b) => b.ilvl - a.ilvl || b.weight - a.weight)
    lst.forEach((r, i) => (r.tier = i + 1))
  }
  const prefix = [], suffix = []
  for (const r of rows) {
    const id = statId(r.textEn)
    countLink(id)
    ;(r.gen === '1' ? prefix : suffix).push([r.fam, r.name, r.tier, r.ilvl, r.weight, r.textEn, id])
  }
  const order = (a, b) => a[0].localeCompare(b[0]) || a[2] - b[2]
  prefix.sort(order); suffix.sort(order)
  return { prefix, suffix }
}

/** 不分前后缀的 tier 池（corrupted implicit）→ flat 行 [family,name,tier,ilvl,weight,textEn,statId] */
function emitFlatPool(map) {
  const rows = [...map.values()]
  const fams = new Map()
  for (const r of rows) {
    if (!fams.has(r.fam)) fams.set(r.fam, [])
    fams.get(r.fam).push(r)
  }
  for (const lst of fams.values()) {
    lst.sort((a, b) => b.ilvl - a.ilvl || b.weight - a.weight)
    lst.forEach((r, i) => (r.tier = i + 1))
  }
  return rows.map((r) => { const id = statId(r.textEn); countLink(id); return [r.fam, r.name, r.tier, r.ilvl, r.weight, r.textEn, id] })
    .sort((a, b) => a[0].localeCompare(b[0]) || a[2] - b[2])
}

const classes = {}
for (const [cls, bag] of byClass) {
  const normal = emitTierPool(bag.normal)
  const desecrated = emitTierPool(bag.desecrated)
  const corrupted = emitFlatPool(bag.corrupted)
  // 精华：[gen(p/s), essenceName, textEn, statId, isPerfect, removes]
  const essence = [...bag.essence.values()].map((e) => { const id = statId(e.textEn); countLink(id); return [e.gen === '1' ? 'p' : 's', e.essenceName, e.textEn, id, e.isPerfect, e.removes] })
  // 镶嵌：[name, textEn, statId]
  const socketable = [...bag.socketable.values()].map((s) => { const id = statId(s.textEn); countLink(id); return [s.name, s.textEn, id] })

  const label = CLASS_LABELS[cls]
  if (!label) report.unmappedClasses.push(cls)
  classes[cls] = {
    label: { en: cls, cn: label?.[0] ?? cls, tw: label?.[1] ?? cls },
    // prefix/suffix 保持 normal 池，兼容词缀库与旧版模拟
    prefix: normal.prefix, suffix: normal.suffix,
    desecrated, corrupted, essence, socketable
  }
  report.classes[cls] = {
    normal: normal.prefix.length + normal.suffix.length,
    desecrated: desecrated.prefix.length + desecrated.suffix.length,
    corrupted: corrupted.length,
    essence: essence.length, socketable: socketable.length
  }
}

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

const linkPct = report.statTotal ? ((report.statLinked / report.statTotal) * 100).toFixed(1) : '0'
console.log(`
== 抓取聚合完成 ==
类别:     ${Object.keys(classes).length} 个
词缀总数: ${report.statTotal}，关联 stat 三语 ${report.statLinked}（${linkPct}%）
`)

// ---- 4. 写 game.db 做装域（唯一持久产物；旧 craft.json 不再输出，现存文件保留）----
const craft = { version, builtAt: report.builtAt, classes }
persistCraft(craft)
